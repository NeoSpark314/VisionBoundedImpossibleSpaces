import type { MeshVertex, RgbColor } from "./geometryBatcher.js";
import { CORNER_ARC, cornerEdgeNormal, type CornerCourse } from "./wallCorners.js";

export function hashStone(a: number, b: number, seed: number): number {
  let h =
    Math.imul(a ^ 0x9e3779b9, 2654435761) ^
    Math.imul(b ^ 0x85ebca6b, 2246822519) ^
    Math.imul(seed + 17, 3266489917);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Rock texture repeats per metre. */
export const STONE_UV_SCALE = 1.55;

/** Vertical undulation of the bed joints at wall coordinate `u`. */
export function bedWarp(u: number, y: number): number {
  return 0.016 * Math.sin(u * 6 + y * 13) + 0.008 * Math.cos(u * 11 - y * 7);
}

/** Smooth 0..1 noise on a 45 cm lattice. Moss grows in patches that ignore stone and tile bounds. */
export function mossField(u: number, y: number, seed: number): number {
  const a = u / 0.45, b = y / 0.45, i = Math.floor(a), j = Math.floor(b);
  const s = (a - i) ** 2 * (3 - 2 * (a - i)), t = (b - j) ** 2 * (3 - 2 * (b - j));
  const at = (x: number, z: number) => hashStone(i + x, j + z, seed + 907);
  const n = (at(0, 0) * (1 - s) + at(1, 0) * s) * (1 - t) + (at(0, 1) * (1 - s) + at(1, 1) * s) * t;
  // Damp gathers low on the wall.
  return Math.max(0, Math.min(1, (n - 0.44 + 0.2 * Math.max(0, 1 - y / 1.3)) * 3.4));
}

/** Depth to which joints are drawn when unrolling the texture over a stone's sides. Kept the
 * same for shallow walls so neighboring tiles agree. */
const JOINT_DEPTH = 0.048;
/** Distance out of the joint at height `z` above the mortar, for texture mapping only. */
export const unrolledDepth = (z: number) => z - JOINT_DEPTH * (1 - Math.min(1, z / 0.017)) ** 1.85;

/**
 * Weathered quarry limestone tonal variation: natural spread of dark damp slate, weathered
 * umber, and muted warm limestone, with damp grime along lower courses.
 */
export function stoneTone(col: number, row: number, seed: number, yCenter: number): RgbColor {
  const moisture = hashStone(col, row, seed + 76);
  const baseShift = 0.88 - 0.24 * moisture;
  const luma = (0.60 + hashStone(col, row, seed + 3) * 0.44) * baseShift;
  const temp = (hashStone(col, row, seed + 11) - 0.5) * 0.16;
  let r = luma + temp * 0.72;
  let g = luma + temp * 0.18;
  let b = luma - temp * 0.72;

  // Ground-contact dampness along lower courses
  const dampReach = 0.52 + moisture * 1.25;
  if (yCenter < dampReach) {
    const t = 1 - yCenter / dampReach;
    const grime = t * t * (0.18 + 0.42 * moisture);
    r *= 1 - grime * 0.88;
    g *= 1 - grime * 0.8;
    b *= 1 - grime * 0.92;
  }

  return [r, g, b];
}

/** One quarry block in wall-face coordinates. */
export interface RockOptions {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  readonly zBase: number;
  readonly depth: number;
  /** Offset from local x to the continuous wall-line coordinate. */
  readonly phase: number;
  readonly tone: RgbColor;
  readonly seed: number;
  /** Seed of the whole wall line, for features that cross from stone to stone. */
  readonly wallSeed: number;
  /** Sideways lean of the left and right joints: offset at the top edge, mirrored at the bottom. */
  readonly leanL: number;
  readonly leanR: number;
  /** Height offset of the bed joints, common to every course so neighbors stay parallel. */
  readonly bed: (x: number, y: number) => number;
  /** Set when the block runs into an outside corner instead of ending in a mortar joint. */
  readonly cornerL?: CornerCourse;
  readonly cornerR?: CornerCourse;
}

// Three rings of twelve rim points run counterclockwise from the lower left. Four face points,
// one per quadrant, then break the front into broad planes.
const RIM = 12, FACE = RIM * 3;
// Rim points on the left and right ends, listed bottom, middle, top.
const LEFT_END = [0, 11, 10] as const, RIGHT_END = [4, 5, 6] as const;

/** Ends that continue round a corner have no side wall, so skip triangles lying in that end. */
function rockTriangles(openL: boolean, openR: boolean): readonly number[] {
  const inEnd = (end: readonly number[], tri: readonly number[]) =>
    tri.every(i => i < FACE && end.includes(i % RIM));
  const out: number[] = [];
  const add = (...tri: [number, number, number]) => {
    if (!(openL && inEnd(LEFT_END, tri)) && !(openR && inEnd(RIGHT_END, tri))) out.push(...tri);
  };
  for (let i = 0; i < RIM; i++) {
    const j = (i + 1) % RIM;
    for (let k = 0; k < FACE - RIM; k += RIM) {
      add(k + i, k + j, k + RIM + i);
      add(k + RIM + i, k + j, k + RIM + j);
    }
    const near = Math.floor(i / 3), next = (near + 1) % 4;
    add(2 * RIM + i, 2 * RIM + j, FACE + near);
    if (i % 3 === 2) add(2 * RIM + j, FACE + next, FACE + near);
  }
  add(FACE, FACE + 1, FACE + 2);
  add(FACE, FACE + 2, FACE + 3);
  return out;
}
const ROCK_TRIANGLES = [false, true].map(l => [false, true].map(r => rockTriangles(l, r)));
const RIM_CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;

export interface RockMesh {
  readonly vertices: readonly MeshVertex[];
  readonly triangles: readonly number[];
}

/** Uneven arrises around a few broad cleaved planes with steeply shadowed roots. All samples
 * belong to the quarry block, never to the tile that happens to contain a fragment. */
export function rockMesh(o: RockOptions): RockMesh {
  const { x0, x1, y0, y1, depth, zBase, phase, tone, cornerL, cornerR, leanL, leanR } = o;
  const w = x1 - x0, h = y1 - y0, mx = x0 + w / 2, my = y0 + h / 2;
  const rand = (i: number) => hashStone(i, 61, o.seed);
  // Corner blocks carry the grain across the edge instead of drawing their own offset.
  const uvX = cornerR ? cornerR.uv[0] - x1 * STONE_UV_SCALE
    : cornerL ? cornerL.uv[0] + (CORNER_ARC - x0) * STONE_UV_SCALE
    : phase * STONE_UV_SCALE + rand(86);
  const uvY = (cornerR ?? cornerL)?.uv[1] ?? rand(87);
  const minX = cornerL ? x0 + 0.012 : -Infinity, maxX = cornerR ? x1 - 0.012 : Infinity;

  const vertices: MeshVertex[] = [];
  const normals: [number, number, number][] = [];
  const push = (px: number, py: number, z: number, ao: number, moss: number, wear: number) => {
    const y = py + o.bed(px, py);
    const lean = (leanL + (leanR - leanL) * (px - x0) / w) * ((py - y0) / h * 2 - 1);
    const x = Math.max(minX, Math.min(maxX, px + lean + 0.018 * Math.sin((px + phase) * 9 + py * 9)));
    const n: [number, number, number] = [0, 0, 0];
    normals.push(n);
    vertices.push({
      p: [x, y, zBase + z], uv: [x * STONE_UV_SCALE + uvX, y * STONE_UV_SCALE + uvY], n,
      c: [tone[0] * ao, tone[1] * ao, tone[2] * ao],
      moss: moss && moss * mossField(x + phase, y, o.wallSeed), wear,
    });
  };
  // The face tips one way as a whole. Often one corner has broken away.
  const tipX = (rand(94) - 0.5) * 0.7, tipY = (rand(95) - 0.5) * 0.55;
  const broken = rand(96) < 0.55 ? Math.floor(rand(97) * 4) : -1;
  for (let layer = 0; layer < 3; layer++) {
    for (let i = 0; i < 4; i++) {
      const [sx, sy] = RIM_CORNERS[i]!;
      const chip = i === broken ? 1.9 : 1;
      const dx = (0.032 + rand(4 + i) * 0.098) * chip * w;
      const dy = (0.036 + rand(8 + i) * 0.122) * chip * h;
      for (let j = 0; j < 3; j++) {
        const k = i * 3 + j;
        const a = sx === sy ? [0, dx, w / 2][j]! : [dx, 0, 0][j]!;
        const b = sx === sy ? [dy, 0, 0][j]! : [0, dy, h / 2][j]!;
        // Contract along rays toward one interior point so an unusually deep
        // chip cannot fold the adjacent corner back over the front face.
        const bite = 0.05 + rand(20 + k) * (i === broken ? 0.3 : 0.17);
        const t = layer === 0 ? 0 : layer === 1 ? bite * 0.46 : bite;
        // Keep the outer shoulder (layer 2) proud & crisp while plunging layer 0/1 deep into mortar.
        const z = layer === 0 ? 0 : depth * (layer === 1 ? 0.34 + rand(40 + k) * 0.26
          : Math.min(1, 0.68 + rand(60 + k) * 0.3 + (sx - 0.5) * tipX * 0.5 + (sy - 0.5) * tipY * 0.5));
        const ao = layer === 0 ? 0.2 : layer === 1 ? 0.36 + rand(k) * 0.24 : 0.86 + rand(32 + k) * 0.22;
        // Moss roots in the joints and spills onto the ledge along the top.
        const moss = layer === 2 ? (sy ? 0.72 : 0.3) : sy ? 1 : 0.8;
        push(mx + (sx ? 1 : -1) * (w / 2 - a) * (1 - t), my + (sy ? 1 : -1) * (h / 2 - b) * (1 - t),
          z, ao, moss, layer === 2 ? 0.8 + rand(110 + k) * 0.2 : 0);
      }
    }
  }
  for (let i = 0; i < 4; i++) {
    const [sx, sy] = RIM_CORNERS[i]!;
    const u = (sx - 0.5) * (0.34 + rand(70 + i) * 0.32), v = (sy - 0.5) * (0.3 + rand(74 + i) * 0.36);
    const z = 1.06 + u * 2 * tipX + v * 2 * tipY + (rand(78 + i) - 0.5) * 0.85;
    push(mx + u * w, my + v * h, depth * Math.max(0.7, Math.min(1.34, z)), 0.94 + rand(82 + i) * 0.12, 0, 0.3);
  }
  // Unroll the texture over the sides. A flat projection would smear it into the joint.
  for (let k = 0; k < RIM; k++) {
    const shoulder = vertices[2 * RIM + k]!.p, root = vertices[k]!.p;
    const ox = root[0] - shoulder[0], oy = root[1] - shoulder[1], len = Math.hypot(ox, oy) || 1;
    let run = 0, from = shoulder;
    for (const at of [RIM + k, k]) {
      const p = vertices[at]!.p;
      run += Math.hypot(p[0] - from[0], p[1] - from[1], unrolledDepth(p[2] - zBase) - unrolledDepth(from[2] - zBase));
      vertices[at] = { ...vertices[at]!, uv: [
        (shoulder[0] + ox / len * run) * STONE_UV_SCALE + uvX, (shoulder[1] + oy / len * run) * STONE_UV_SCALE + uvY] };
      from = p;
    }
  }

  const shareEnd = (course: CornerCourse, end: readonly [number, number, number], x: number, side: -1 | 1) => {
    for (let layer = 0; layer < 3; layer++) {
      [layer, 3, 6 - layer].forEach((at, i) => {
        const q = course.points[at]!, index = layer * RIM + end[i]!;
        vertices[index] = {
          p: [x, q.y, zBase + q.z], uv: [x * STONE_UV_SCALE + uvX, q.v * STONE_UV_SCALE + uvY],
          c: [tone[0] * q.ao, tone[1] * q.ao, tone[2] * q.ao], n: cornerEdgeNormal(q, side),
          moss: q.moss, wear: q.wear,
        };
      });
    }
  };
  if (cornerL) shareEnd(cornerL, LEFT_END, x0, -1);
  if (cornerR) shareEnd(cornerR, RIGHT_END, x1, 1);

  // Area-weighted smooth normals eliminate hard internal radial creases while keeping sharp
  // visual depth at the dark mortar roots. The batcher normalizes them.
  const triangles = ROCK_TRIANGLES[cornerL ? 1 : 0]![cornerR ? 1 : 0]!;
  for (let i = 0; i < triangles.length; i += 3) {
    const ia = triangles[i]!, ib = triangles[i + 1]!, ic = triangles[i + 2]!;
    const a = vertices[ia]!.p, b = vertices[ib]!.p, c = vertices[ic]!.p;
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    for (const id of [ia, ib, ic]) {
      const n = normals[id]!;
      n[0] += nx; n[1] += ny; n[2] += nz;
    }
  }
  return { vertices, triangles };
}
