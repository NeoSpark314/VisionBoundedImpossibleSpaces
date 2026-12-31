import type * as THREE from "three";
import type { GeometryBatcher, MeshVertex, RgbColor } from "./geometryBatcher.js";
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

/**
 * Weathered quarry limestone tonal variation: natural spread of dark damp slate, weathered
 * umber, and muted warm limestone, plus organic damp grime & mossy crevices along lower courses.
 */
export function stoneTone(col: number, row: number, seed: number, yCenter: number): RgbColor {
  const moisture = hashStone(col, row, seed + 76);
  const baseShift = 0.88 - 0.24 * moisture;
  const luma = (0.60 + hashStone(col, row, seed + 3) * 0.44) * baseShift;
  const temp = (hashStone(col, row, seed + 11) - 0.5) * 0.16;
  let r = luma + temp * 0.72;
  let g = luma + temp * 0.18;
  let b = luma - temp * 0.72;

  // Ground-contact dampness & subtle muted olive moss along lower courses
  const dampReach = 0.52 + moisture * 1.25;
  if (yCenter < dampReach) {
    const t = 1 - yCenter / dampReach;
    const mossRoll = hashStone(col, row, seed + 29);
    const grime = t * t * (0.18 + 0.42 * moisture);
    r *= 1 - grime * 0.88;
    g *= 1 - grime * (mossRoll > 0.36 ? 0.24 : 0.72);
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
  /** Height offset of the bed joints, common to every course so neighbors stay parallel. */
  readonly bed: (x: number, y: number) => number;
  /** Set when the block runs into an outside corner instead of ending in a mortar joint. */
  readonly cornerL?: CornerCourse;
  readonly cornerR?: CornerCourse;
}

// Three rings of twelve rim points run counterclockwise from the lower left, then the crown.
const RIM = 12, CROWN = RIM * 3;
// Rim points on the left and right ends, listed bottom, middle, top.
const LEFT_END = [0, 11, 10] as const, RIGHT_END = [4, 5, 6] as const;

/** Ends that continue round a corner have no side wall, so skip triangles lying in that end. */
function rockTriangles(openL: boolean, openR: boolean): readonly number[] {
  const inEnd = (end: readonly number[], tri: readonly number[]) =>
    tri.every(i => i < CROWN && end.includes(i % RIM));
  const out: number[] = [];
  const add = (...tri: [number, number, number]) => {
    if (!(openL && inEnd(LEFT_END, tri)) && !(openR && inEnd(RIGHT_END, tri))) out.push(...tri);
  };
  for (let i = 0; i < RIM; i++) {
    const j = (i + 1) % RIM;
    for (let k = 0; k < CROWN - RIM; k += RIM) {
      add(k + i, k + j, k + RIM + i);
      add(k + RIM + i, k + j, k + RIM + j);
    }
    add(2 * RIM + i, 2 * RIM + j, CROWN);
  }
  return out;
}
const ROCK_TRIANGLES = [false, true].map(l => [false, true].map(r => rockTriangles(l, r)));
const RIM_CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;

/** Uneven arrises and a broad chiseled crown with steeply shadowed roots. All samples belong
 * to the quarry block, never to the tile that happens to contain a fragment. */
export function emitRock(batch: GeometryBatcher, mat: THREE.Material, o: RockOptions): void {
  const { x0, x1, y0, y1, depth, zBase, phase, tone, cornerL, cornerR } = o;
  const w = x1 - x0, h = y1 - y0, mx = x0 + w / 2, my = y0 + h / 2;
  const rand = (i: number) => hashStone(i, 61, o.seed);
  const dampBand = Math.max(0, 1 - my / 1.35);
  const moss = dampBand > 0.08 && rand(91) < 0.65 ? dampBand : 0;
  // Corner blocks carry the grain across the edge instead of drawing their own offset.
  const uvX = cornerR ? cornerR.uv[0] - x1 * STONE_UV_SCALE
    : cornerL ? cornerL.uv[0] + (CORNER_ARC - x0) * STONE_UV_SCALE
    : phase * STONE_UV_SCALE + rand(86);
  const uvY = (cornerR ?? cornerL)?.uv[1] ?? rand(87);
  const minX = cornerL ? x0 + 0.012 : -Infinity, maxX = cornerR ? x1 - 0.012 : Infinity;

  const vertices: MeshVertex[] = [];
  const normals: [number, number, number][] = [];
  const push = (px: number, py: number, z: number, ao: number, mossHint: number) => {
    const y = py + o.bed(px, py);
    const x = Math.max(minX, Math.min(maxX, px + 0.018 * Math.sin((px + phase) * 9 + py * 9)));
    const m = moss * mossHint, n: [number, number, number] = [0, 0, 0];
    normals.push(n);
    vertices.push({
      p: [x, y, zBase + z], uv: [x * STONE_UV_SCALE + uvX, y * STONE_UV_SCALE + uvY], n,
      c: [tone[0] * (1 - m * 0.46) * ao, tone[1] * (1 + m * 0.16) * ao, tone[2] * (1 - m * 0.58) * ao],
    });
  };
  for (let layer = 0; layer < 3; layer++) {
    for (let i = 0; i < 4; i++) {
      const [sx, sy] = RIM_CORNERS[i]!;
      const dx = (0.032 + rand(4 + i) * 0.098) * w;
      const dy = (0.036 + rand(8 + i) * 0.122) * h;
      for (let j = 0; j < 3; j++) {
        const k = i * 3 + j;
        const a = sx === sy ? [0, dx, w / 2][j]! : [dx, 0, 0][j]!;
        const b = sx === sy ? [dy, 0, 0][j]! : [0, dy, h / 2][j]!;
        // Contract along rays toward one interior point so an unusually deep
        // chip cannot fold the adjacent corner back over the front face.
        const bite = 0.095 + rand(20 + k) * 0.235;
        const t = layer === 0 ? 0 : layer === 1 ? bite * 0.46 : bite;
        // Keep the outer shoulder (layer 2) proud & crisp while plunging layer 0/1 deep into mortar.
        const z = layer === 0 ? 0 : depth * (layer === 1 ? 0.34 + rand(40 + k) * 0.26 : 0.74 + rand(60 + k) * 0.26);
        const ao = layer === 0 ? 0.042 : layer === 1 ? 0.23 + rand(k) * 0.24 : 0.86 + rand(32 + k) * 0.22;
        // Moss clings to the top horizontal ledge of shadowed crevices.
        const mossHint = sy === 0 || layer === 0 ? 0 : layer === 1 ? 0.72 : 0.28;
        push(mx + (sx ? 1 : -1) * (w / 2 - a) * (1 - t), my + (sy ? 1 : -1) * (h / 2 - b) * (1 - t), z, ao, mossHint);
      }
    }
  }
  push(mx + (rand(94) - 0.5) * w * 0.16, my + (rand(95) - 0.5) * h * 0.16, depth * (0.94 + rand(96) * 0.08), 1.02, 0);

  const shareEnd = (course: CornerCourse, end: readonly [number, number, number], x: number, side: -1 | 1) => {
    for (let layer = 0; layer < 3; layer++) {
      [layer, 3, 6 - layer].forEach((at, i) => {
        const q = course.points[at]!, index = layer * RIM + end[i]!;
        vertices[index] = {
          p: [x, q.y, zBase + q.z], uv: [x * STONE_UV_SCALE + uvX, q.y * STONE_UV_SCALE + uvY],
          c: [tone[0] * q.ao, tone[1] * q.ao, tone[2] * q.ao], n: cornerEdgeNormal(q, side),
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
  batch.addMesh(mat, vertices, triangles);
}

/** Two fracture faces follow the same stepped break down to the mortar.
 * Work inside a single unobstructed block so the crack cannot cross a slot. */
export function emitFracture(batch: GeometryBatcher, mat: THREE.Material, o: RockOptions): void {
  const { x0, x1, y0, y1, depth, zBase, tone, seed } = o;
  const bevel = 0.014;
  const w = x1 - x0;
  const split = x0 + w * (0.36 + hashStone(seed, 9, 0) * 0.28);
  const tilt = (hashStone(seed, 3, 5) > 0.5 ? 1 : -1) * Math.min(0.024, w * 0.15);
  const edge: RgbColor = [tone[0] * 0.43, tone[1] * 0.43, tone[2] * 0.43];
  const point = (x: number, y: number, z: number) => [x, y, z] as const;
  type P = ReturnType<typeof point>;
  const uv = ([x, y]: P) => [x + o.phase, y] as const;
  const quad = (a: P, b: P, c: P, d: P, shade = tone) =>
    batch.addQuad(mat, a, b, c, d, uv(a), uv(b), uv(c), uv(d), shade, shade, tone, tone);
  for (const sign of [-1, 1]) {
    const z = zBase + depth * (sign < 0 ? 1 : 0.76);
    const rows = [0, 0.4, 0.57, 1].map((t, i) => {
      const cut = split + tilt * [-1, 0.36, -0.29, 1][i]!;
      const y = y0 + (y1 - y0) * t;
      const frontY = y + (i === 0 ? bevel : i === 3 ? -bevel : 0);
      const left = sign < 0 ? x0 : cut + 0.001;
      const right = sign < 0 ? cut - 0.001 : x1;
      return {
        l: point(left, y, zBase), r: point(right, y, zBase),
        a: point(left + (sign < 0 ? bevel : 0.002), frontY, z),
        b: point(right - (sign < 0 ? 0.002 : bevel), frontY, z),
      };
    });
    const first = rows[0]!, last = rows[3]!;
    quad(first.l, first.r, first.b, first.a, edge);
    quad(last.r, last.l, last.a, last.b, edge);
    for (let i = 0; i < 3; i++) {
      const p = rows[i]!, q = rows[i + 1]!;
      quad(p.a, p.b, q.b, q.a);
      quad(p.r, q.r, q.b, p.b, edge);
      quad(q.l, p.l, p.a, q.a, edge);
    }
  }
}
