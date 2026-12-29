import type * as THREE from "three";
import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import type { BeveledStoneOptions, GeometryBatcher, RgbColor } from "./geometryBatcher.js";
import type { MasonryReliefStyle, WallKeepOutRect } from "./types.js";

function hashStone(a: number, b: number, seed: number): number {
  let h =
    Math.imul(a ^ 0x9e3779b9, 2654435761) ^
    Math.imul(b ^ 0x85ebca6b, 2246822519) ^
    Math.imul(seed + 17, 3266489917);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Pass 1 — Pure FrontSide mortar/backing wall shell at `z = -tileSize/2`.
 * Supports 0, 1, or multiple vertically-disjoint rectangular cutouts (e.g. arched alcove or
 * low drainage grate + upper air vent) by emitting exact non-overlapping surround quads.
 */
export function emitWallBaseShell(
  batcher: GeometryBatcher,
  mat: THREE.Material,
  tileSize: number,
  wallHeight: number,
  worldU0: number,
  cutouts: readonly WallKeepOutRect[] = []
): void {
  const halfS = tileSize * 0.5;
  const z = -halfS;
  const uvX = worldU0 + halfS;

  if (cutouts.length === 0) {
    const midY = wallHeight * 0.5;
    batcher.addFrontRect(mat, -halfS, halfS, 0, midY, z, uvX, 0, 1.0, 0.68, 0.88);
    batcher.addFrontRect(mat, -halfS, halfS, midY, wallHeight, z, uvX, 0, 1.0, 0.88, 0.72);
    return;
  }

  // Sort cutouts bottom-to-top and emit clean horizontal bands + left/right jamb strips
  const sorted = [...cutouts].sort((a, b) => a.minY - b.minY);
  let curY = 0;

  for (const c of sorted) {
    const cMinX = Math.max(-halfS, c.minX);
    const cMaxX = Math.min(halfS, c.maxX);
    const cMinY = Math.max(curY, c.minY);
    const cMaxY = Math.min(wallHeight, c.maxY);

    if (cMinY > curY + 1e-4) {
      batcher.addFrontRect(mat, -halfS, halfS, curY, cMinY, z, uvX, 0, 1.0, curY === 0 ? 0.68 : 0.86, 0.86);
    }
    if (cMaxY > cMinY + 1e-4) {
      batcher.addFrontRect(mat, -halfS, cMinX, cMinY, cMaxY, z, uvX, 0, 1.0, 0.86, 0.86);
      batcher.addFrontRect(mat, cMaxX, halfS, cMinY, cMaxY, z, uvX, 0, 1.0, 0.86, 0.86);
    }
    curY = Math.max(curY, cMaxY);
  }

  if (wallHeight > curY + 1e-4) {
    batcher.addFrontRect(mat, -halfS, halfS, curY, wallHeight, z, uvX, 0, 1.0, 0.86, 0.72);
  }
}

interface HorizontalSpan {
  readonly x0: number;
  readonly x1: number;
}

/** Subtract all overlapping keep-out rectangles horizontally from `[x0, x1]`. */
function subtractKeepOuts(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  keepOuts: readonly WallKeepOutRect[]
): HorizontalSpan[] {
  let spans: HorizontalSpan[] = [{ x0, x1 }];
  for (const k of keepOuts) {
    if (y1 <= k.minY || y0 >= k.maxY) continue;
    const next: HorizontalSpan[] = [];
    for (const sp of spans) {
      if (sp.x1 <= k.minX || sp.x0 >= k.maxX) {
        next.push(sp);
        continue;
      }
      if (sp.x0 < k.minX) next.push({ x0: sp.x0, x1: k.minX });
      if (sp.x1 > k.maxX) next.push({ x0: k.maxX, x1: sp.x1 });
    }
    spans = next;
    if (spans.length === 0) break;
  }
  return spans;
}

/**
 * Weathered quarry limestone tonal variation: natural spread of dark damp slate, weathered
 * umber, and muted warm limestone, plus organic damp grime & mossy crevices along lower courses.
 */
function stoneTone(col: number, row: number, seed: number, yCenter: number): RgbColor {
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

/** Uneven arrises and a broad chiseled crown with steeply shadowed roots. All samples belong
 * to the quarry block, never to the tile that happens to contain a fragment. */
function emitRock(batch: GeometryBatcher, mat: THREE.Material, o: BeveledStoneOptions, seed: number) {
  const { x0, x1, y0, y1, depth, zBase, tone = [1, 1, 1] } = o;
  const w = x1 - x0, h = y1 - y0;
  const rand = (i: number) => hashStone(i, 61, seed);
  const dampBand = Math.max(0, 1 - (y0 + h * 0.5) / 1.35);
  const hasMossLedge = dampBand > 0.08 && rand(91) < 0.65;
  const vertex = (x: number, y: number, z: number, ao: number, mossHint = 0) => {
    const u = x + o.uvPhaseX;
    // Warp the bed joints in a common coordinate field across every course.
    const v = y + 0.016 * Math.sin(u * 6 + y * 13) + 0.008 * Math.cos(u * 11 - y * 7);
    const p = [x + 0.018 * Math.sin(u * 9 + y * 9), v, zBase + z] as const;
    const m = hasMossLedge ? mossHint * dampBand : 0;
    const tr = tone[0] * (1 - m * 0.46) * ao;
    const tg = tone[1] * (1 + m * 0.16) * ao;
    const tb = tone[2] * (1 - m * 0.58) * ao;
    return { p, uv: [(p[0] + o.uvPhaseX) * 1.55 + rand(86), v * 1.55 + rand(87)] as const,
      c: [tr, tg, tb] as const };
  };
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
  const rim = (layer: number) => corners.flatMap(([x, y], i) => {
    const dx = (0.032 + rand(4 + i) * 0.098) * w;
    const dy = (0.036 + rand(8 + i) * 0.122) * h;
    const points = x === y ? [[0, dy], [dx, 0], [w * 0.5, 0]]
                           : [[dx, 0], [0, dy], [0, h * 0.5]];
    return points.map(([a, b], j) => {
      const k = i * 3 + j;
      // Contract along rays toward one interior point so an unusually deep
      // chip cannot fold the adjacent corner back over the front face.
      const bite = 0.095 + rand(20 + k) * 0.235;
      const t = layer === 0 ? 0 : layer === 1 ? bite * 0.46 : bite;
      // Keep the outer shoulder (layer 2) proud & crisp while plunging layer 0/1 deep into mortar.
      const z = layer === 0 ? 0 : depth * (layer === 1 ? 0.34 + rand(40 + k) * 0.26 : 0.74 + rand(60 + k) * 0.26);
      const ao = layer === 0 ? 0.042 : layer === 1 ? 0.23 + rand(k) * 0.24 : 0.86 + rand(32 + k) * 0.22;
      // Moss clings to the top horizontal ledge (y === 1) of shadowed crevices.
      const mossHint = layer === 1 && y === 1 ? 0.72 : layer === 2 && y === 1 ? 0.28 : 0;
      return vertex(x0 + w / 2 + (x ? 1 : -1) * (w / 2 - a!) * (1 - t),
        y0 + h / 2 + (y ? 1 : -1) * (h / 2 - b!) * (1 - t),
        z, ao, mossHint);
    });
  });
  const rings = [rim(0), rim(1), rim(2)];
  const crown = vertex(x0 + w / 2 + (rand(94) - 0.5) * w * 0.16,
    y0 + h / 2 + (rand(95) - 0.5) * h * 0.16, depth * (0.94 + rand(96) * 0.08), 1.02);

  // Compute area-weighted smooth vertex normals per boulder to eliminate hard internal
  // radial triangle creases while keeping sharp visual depth at the dark mortar roots.
  type RockVert = ReturnType<typeof vertex> & { n?: RgbColor };
  const allVerts: RockVert[] = [...rings[0]!, ...rings[1]!, ...rings[2]!, crown];
  const acc = allVerts.map(() => [0, 0, 0] as [number, number, number]);
  const triList: [number, number, number][] = [];
  const idxOf = (layer: number, i: number) => layer * 12 + i;
  const crownIdx = 36;
  for (let i = 0; i < 12; i++) {
    const j = (i + 1) % 12;
    for (let k = 0; k < 2; k++) {
      triList.push([idxOf(k, i), idxOf(k, j), idxOf(k + 1, i)]);
      triList.push([idxOf(k + 1, i), idxOf(k, j), idxOf(k + 1, j)]);
    }
    triList.push([idxOf(2, i), idxOf(2, j), crownIdx]);
  }
  for (const [ia, ib, ic] of triList) {
    const pa = allVerts[ia]!.p, pb = allVerts[ib]!.p, pc = allVerts[ic]!.p;
    const e1x = pb[0] - pa[0], e1y = pb[1] - pa[1], e1z = pb[2] - pa[2];
    const e2x = pc[0] - pa[0], e2y = pc[1] - pa[1], e2z = pc[2] - pa[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    for (const id of [ia, ib, ic]) {
      const a = acc[id]!;
      a[0] += nx;
      a[1] += ny;
      a[2] += nz;
    }
  }
  for (let i = 0; i < allVerts.length; i++) {
    const [nx, ny, nz] = acc[i]!;
    const len = Math.hypot(nx, ny, nz);
    allVerts[i]!.n = len > 1e-9 ? [nx / len, ny / len, nz / len] : [0, 0, 1];
  }
  for (const [ia, ib, ic] of triList) {
    batch.addTriangle(mat, allVerts[ia]!, allVerts[ib]!, allVerts[ic]!);
  }
}

/** Two fracture faces follow the same stepped break down to the mortar.
 * Work inside a single unobstructed block so the crack cannot cross a slot. */
function emitFracture(batch: GeometryBatcher, mat: THREE.Material, o: BeveledStoneOptions, seed: number) {
  const { x0, x1, y0, y1, depth, zBase, tone = [1, 1, 1], bevel } = o;
  const w = x1 - x0;
  const split = x0 + w * (0.36 + hashStone(seed, 9, 0) * 0.28);
  const tilt = (hashStone(seed, 3, 5) > 0.5 ? 1 : -1) * Math.min(0.024, w * 0.15);
  const edge: RgbColor = [tone[0] * 0.43, tone[1] * 0.43, tone[2] * 0.43];
  const point = (x: number, y: number, z: number) => [x, y, z] as const;
  type P = ReturnType<typeof point>;
  const uv = ([x, y]: P) => [x + o.uvPhaseX, y] as const;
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

// Exact returns at 4% of a tile from each end when tapering for a corner or mixed seam.
// At every vertex the setback is smaller than the distance to the end, even on a 50 cm tile.
// Along a continuous straight deep-stone wall (`deepEdgeL` / `deepEdgeR`), the taper is skipped
// on that side so deep mortar crevices flow continuously across tile seams without pinching.
export const QUARRY_SETBACK = 0.048;
function quarryProfile(s: number, deepEdgeL = false, deepEdgeR = false) {
  const half = s / 2;
  const edge = 0.46 * s, shoulder = 0.32 * s;
  const invSpan = 1 / (edge - shoulder);
  const cuts: number[] = [-half];
  if (!deepEdgeL) cuts.push(-edge, -shoulder);
  if (!deepEdgeR) cuts.push(shoulder, edge);
  cuts.push(half);
  const reliefRange = 0.017;
  const reliefExp = 1.85;
  const deform = ([x, y, z]: RgbColor): RgbColor => {
    const tL = deepEdgeL ? 1 : Math.max(0, Math.min(1, (edge + x) * invSpan));
    const tR = deepEdgeR ? 1 : Math.max(0, Math.min(1, (edge - x) * invSpan));
    const t = Math.min(tL, tR);
    // Keep proud rock faces & shoulders out near the passage while plunging roots sharply into mortar.
    const relief = Math.max(0, Math.min(1, (z + half) / reliefRange));
    const rootWeight = Math.pow(1 - relief, reliefExp);
    return [x, y, z - QUARRY_SETBACK * t * rootWeight];
  };
  // Exact inverse-transpose Jacobian of (x, y, z) -> (x, y, z + g(x, z)) so smooth boulder
  // normals stay continuous across every internal triangle edge even inside tapered panels.
  const deformNormal = ([x, _y, z]: RgbColor, [nx, ny, nz]: RgbColor): RgbColor => {
    const rawL = deepEdgeL ? 2 : (edge + x) * invSpan;
    const rawR = deepEdgeR ? 2 : (edge - x) * invSpan;
    const tL = Math.max(0, Math.min(1, rawL));
    const tR = Math.max(0, Math.min(1, rawR));
    const t = Math.min(tL, tR);
    const dtDx = rawL <= rawR
      ? (!deepEdgeL && rawL > 0 && rawL < 1 ? invSpan : 0)
      : (!deepEdgeR && rawR > 0 && rawR < 1 ? -invSpan : 0);
    const rawRel = (z + half) / reliefRange;
    const relief = Math.max(0, Math.min(1, rawRel));
    const oneMinus = 1 - relief;
    const rootWeight = Math.pow(oneMinus, reliefExp);
    const gx = -QUARRY_SETBACK * dtDx * rootWeight;
    const gz = rawRel > 0 && rawRel < 1
      ? QUARRY_SETBACK * t * (reliefExp / reliefRange) * Math.pow(oneMinus, reliefExp - 1)
      : 0;
    const onePlusGz = 1 + gz;
    const rx = nx * onePlusGz - nz * gx;
    const ry = ny * onePlusGz;
    const rz = nz;
    const len = Math.hypot(rx, ry, rz);
    return len > 1e-9 ? [rx / len, ry / len, rz / len] : [nx, ny, nz];
  };
  return { cuts, deform, deformNormal };
}

/**
 * Continuous deep quarry mortar lining with closed top and bottom returns.
 * Supports rectangular cutouts (for recessed bays and drainage vents) so feature walls share the
 * same deep shadowed joints as plain stone walls.
 */
export function emitQuarryBacking(
  batch: GeometryBatcher,
  mat: THREE.Material,
  s: number,
  h: number,
  u: number,
  cutouts: readonly WallKeepOutRect[] = [],
  deepEdgeL = false,
  deepEdgeR = false
) {
  const { cuts, deform } = quarryProfile(s, deepEdgeL, deepEdgeR);
  const at = (x: number, y: number) => deform([x, y, -s / 2]);
  const uv = (x: number, y: number) => [u + x + s / 2, y] as const;
  const dark: RgbColor = [0.34, 0.34, 0.35];

  // Collect all X breakpoints (profile cuts + cutout vertical edges) and Y bands
  const xSet = new Set<number>(cuts);
  const ySet = new Set<number>([0, h * 0.5, h]);
  for (const c of cutouts) {
    const x0 = Math.max(-s / 2, Math.min(s / 2, c.minX));
    const x1 = Math.max(-s / 2, Math.min(s / 2, c.maxX));
    const y0 = Math.max(0, Math.min(h, c.minY));
    const y1 = Math.max(0, Math.min(h, c.maxY));
    xSet.add(x0);
    xSet.add(x1);
    ySet.add(y0);
    ySet.add(y1);
  }
  const xs = [...xSet].sort((a, b) => a - b);
  const ys = [...ySet].sort((a, b) => a - b);

  for (let i = 1; i < xs.length; i++) {
    const a = xs[i - 1]!, b = xs[i]!;
    if (b - a < 1e-5) continue;
    const midX = (a + b) * 0.5;
    for (let j = 1; j < ys.length; j++) {
      const bot = ys[j - 1]!, top = ys[j]!;
      if (top - bot < 1e-5) continue;
      const midY = (bot + top) * 0.5;
      if (cutouts.some(c => midX > c.minX && midX < c.maxX && midY > c.minY && midY < c.maxY)) continue;
      batch.addQuad(mat, at(a, bot), at(b, bot), at(b, top), at(a, top),
        uv(a, bot), uv(b, bot), uv(b, top), uv(a, top), dark, dark, dark, dark);
    }
    const za = at(a, 0)[2], zb = at(b, 0)[2];
    if (za >= -s / 2 - 1e-6 && zb >= -s / 2 - 1e-6) continue;
    for (const y of [0, h]) {
      const [l, r] = y === 0 ? [a, b] : [b, a];
      const p = (x: number, z: number) => ({ p: [x, y, z] as const, uv: uv(x, z), c: dark });
      const bl = p(l, -s / 2), br = p(r, -s / 2);
      const tl = p(l, at(l, y)[2]), tr = p(r, at(r, y)[2]);
      batch.addTriangle(mat, bl, br, tr);
      batch.addTriangle(mat, bl, tr, tl);
    }
  }
}

export interface MasonryReliefInput {
  readonly deepStone?: boolean;
  readonly deepEdgeL?: boolean;
  readonly deepEdgeR?: boolean;
  readonly style: MasonryReliefStyle;
  readonly tileSize: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly insetL: number;
  readonly insetR: number;
  readonly worldU0: number;
  readonly seed: number;
  readonly keepOuts: readonly WallKeepOutRect[];
}

/** Build in wall-line coordinates, then clip to independently streamed slices.
 * Only whole, unshared blocks may use the local fracture overrides. */
export function emitMasonryRelief(batch: GeometryBatcher, mats: MaterialLibrary, input: MasonryReliefInput): void {
  const { tileSize, seed, worldU0, yMin, yMax, keepOuts } = input;
  const half = tileSize / 2, phase = worldU0 + half;
  const left = -half + input.insetL, right = half - input.insetR;
  const cuts = [yMin, ...keepOuts.flatMap(k => [k.minY, k.maxY]).filter(y => y > yMin && y < yMax), yMax]
    .sort((a, b) => a - b);
  const spans = cuts.slice(1).flatMap((top, i) => {
    const bottom = cuts[i]!;
    if (bottom >= top) return [];
    return subtractKeepOuts(left, right, bottom, top, keepOuts)
      .map(({ x0, x1 }) => ({ left: x0, right: x1, bottom, top, axis: 1 as const }));
  });
  const profile = input.deepStone ? quarryProfile(tileSize, input.deepEdgeL, input.deepEdgeR) : null;
  const windows = profile ? spans.flatMap(w => profile.cuts.slice(1).map((end, i) => {
    const start = profile.cuts[i]!;
    const flatStrip = (!input.deepEdgeL && i === 0) || (!input.deepEdgeR && i === profile.cuts.length - 2);
    return {
      ...w, left: Math.max(w.left, start), right: Math.min(w.right, end),
      deform: flatStrip ? undefined : profile.deform,
      deformNormal: flatStrip ? undefined : profile.deformNormal,
    };
  }).filter(p => p.right > p.left)) : spans;
  const pitch = 0.432;
  let y = 0.025;
  for (let row = 0; y < yMax + 0.025; row++) {
    const next = y + 0.196 + hashStone(row, 17, seed) * 0.185;
    const stagger = (row % 2 + hashStone(row, 41, seed) * 0.7) * pitch / 2;
    const joint = (col: number) => col * pitch + stagger + (hashStone(col, row, seed + 53) - 0.5) * 0.213 - phase;
    for (let col = Math.floor((phase + left - stagger) / pitch) - 1; joint(col) < right + 0.019; col++) {
      const x0 = joint(col) + 0.002, x1 = joint(col + 1) - 0.002;
      if (x1 < left - 0.019) continue;
      const whole = x0 > -half + 0.02 && x1 < half - 0.02;
      const rock: BeveledStoneOptions = {
        x0, x1, y0: y + 0.002, y1: next - 0.002, zBase: -half,
        depth: 0.013 + 0.009 * hashStone(col, row, seed + 71), bevel: 0.014,
        uvPhaseX: phase, uvPhaseY: 0, tone: stoneTone(col, row, seed, (y + next) / 2),
      };
      const fracture = whole && input.style === "cracked_bond" && hashStone(col, row, seed + 131) < 0.5;
      const emit = () => (fracture ? emitFracture : emitRock)(batch, mats.stoneBlock, rock, seed + row * 137 + col * 27);
      const relevant = windows.filter(w => w.bottom < next + 0.025 && w.top > y - 0.025
        && w.left < x1 + 0.019 && w.right > x0 - 0.019);
      if (!profile && relevant.some(w => w.left < x0 - 0.019 && w.right > x1 + 0.019 && w.bottom < y - 0.025 && w.top > next + 0.025)) emit();
      else if (relevant.length) batch.withClipWindows(relevant, emit);
    }
    y = next;
  }
}

/**
 * Real 3D beveled stone flagstone floor (zero extra draw calls — shares `stoneBlock` + `stoneMortarBed`!).
 * Slabs sit flush around `y = 0` (`yBase = -0.007 m`, peaking at `-0.001 .. +0.0018 m`) with
 * seamless global cross-tile alignment, subtle slab-to-slab tilt, and recessed mortar AO.
 */
export function emitFlagstoneFloor(
  batcher: GeometryBatcher,
  mats: MaterialLibrary,
  tileSize: number,
  virtualCoord: readonly [number, number],
  variant: "flagstone" | "cobble" | "room",
  worldSeed: number
): void {
  const halfS = tileSize * 0.5;
  const yMortar = -0.007;
  // World-space origin of this tile's local (0, 0) in grid-aligned meters
  // Note: Grid +gy maps to World -Z, so local +Z corresponds to -gy!
  const worldX0 = virtualCoord[0] * tileSize;
  const worldZ0 = -virtualCoord[1] * tileSize;
  const uvPhaseX = worldX0 + halfS;
  const uvPhaseZ = worldZ0 + halfS;

  // Recessed mortar bed plane strictly inside [-halfS, +halfS]^2
  batcher.addHorizontalRect(
    mats.stoneMortarBed,
    -halfS,
    halfS,
    -halfS,
    halfS,
    yMortar,
    true,
    uvPhaseX,
    uvPhaseZ,
    1.0,
    0.66
  );

  const stoneMat = mats.stoneBlock;
  // Use one pavement grid. Only subdivide complete cells for local cobbles.
  const seed = worldSeed * 43 + 3;
  const slabW = 0.326, slabD = 0.281, gap = 0.006, bevel = 0.0065, jitterScale = 0.04;

  const uMin = worldX0 - halfS;
  const uMax = worldX0 + halfS;
  const vMin = worldZ0 - halfS;
  const vMax = worldZ0 + halfS;

  const rStart = Math.floor(vMin / slabD) - 1;
  const rEnd = Math.ceil(vMax / slabD) + 1;

  for (let row = rStart; row <= rEnd; row++) {
    const zJ0 = (hashStone(row, 19, seed) - 0.5) * jitterScale * 0.5;
    const zJ1 = (hashStone(row + 1, 19, seed) - 0.5) * jitterScale * 0.5;
    const gZ0 = row * slabD + zJ0 + gap * 0.5;
    const gZ1 = (row + 1) * slabD + zJ1 - gap * 0.5;
    const rawZ0 = gZ0 - worldZ0;
    const rawZ1 = gZ1 - worldZ0;
    if (rawZ1 <= -halfS || rawZ0 >= halfS) continue;

    const stagger = (row % 2) * slabW * 0.48;
    const cStart = Math.floor((uMin - stagger) / slabW) - 1;
    const cEnd = Math.ceil((uMax - stagger) / slabW) + 1;

    for (let col = cStart; col <= cEnd; col++) {
      const xJ0 = (hashStone(col, row, seed + 61) - 0.5) * jitterScale;
      const xJ1 = (hashStone(col + 1, row, seed + 61) - 0.5) * jitterScale;
      const gX0 = col * slabW + stagger + xJ0 + gap * 0.5;
      const gX1 = (col + 1) * slabW + stagger + xJ1 - gap * 0.5;
      const rawX0 = gX0 - worldX0;
      const rawX1 = gX1 - worldX0;
      if (rawX1 <= -halfS || rawX0 >= halfS) continue;
      const whole = rawX0 >= -halfS && rawX1 <= halfS && rawZ0 >= -halfS && rawZ1 <= halfS;
      const dressed = whole && variant === "room";

      const hRand = hashStone(col, row, seed + 97);
      // Peak smoothly around y = -0.0008 .. +0.0015 m (flush with Rapier floor collider at y = 0!)
      const thickness = 0.0062 + hRand * 0.0024;
      const damp = hashStone(col, row, seed + 83);
      const luma = ((dressed ? 0.76 : 0.62) + hashStone(col, row, seed + 31) * 0.28) * (1 - damp * 0.18);
      const warm = (hashStone(col, row, seed + 47) - 0.5) * 0.08;
      const mossBit = !dressed && damp > 0.72 ? 0.12 : 0;
      const tone: RgbColor = [luma + warm - mossBit * 0.4, luma + warm * 0.2 + mossBit * 0.25, luma - warm * 0.72 - mossBit * 0.45];

      const tAmp = dressed ? 0.0006 : 0.0012;
      const tilt: readonly [number, number, number, number] = [
        (hashStone(col, row, seed + 131) - 0.5) * tAmp,
        (hashStone(col, row, seed + 137) - 0.5) * tAmp,
        (hashStone(col, row, seed + 139) - 0.5) * tAmp,
        (hashStone(col, row, seed + 149) - 0.5) * tAmp,
      ];

      const slab = (x0: number, x1: number, z0: number, z1: number) =>
        batcher.addBeveledFloorSlab(stoneMat, {
          x0, x1, z0, z1, yBase: yMortar, thickness, bevel, uvPhaseX, uvPhaseZ,
          tone, aoBase: 0.34, aoTop: 0.94, cornerTilt: tilt,
        });
      if (whole && variant === "cobble") {
        const mx = (rawX0 + rawX1) / 2, mz = (rawZ0 + rawZ1) / 2;
        for (const [a, b] of [[rawX0, mx - gap / 2], [mx + gap / 2, rawX1]] as const) {
          slab(a, b, rawZ0, mz - gap / 2);
          slab(a, b, mz + gap / 2, rawZ1);
        }
      } else if (whole) slab(rawX0, rawX1, rawZ0, rawZ1);
      else batcher.withClipWindows([{ left: -halfS, right: halfS, bottom: -halfS, top: halfS, axis: 2 }],
        () => slab(rawX0, rawX1, rawZ0, rawZ1));
    }
  }
}

/**
 * Sculpted concave 90-degree corner quoin stack (alternating beveled limestone blocks)
 * seated strictly inside `[cx - size/2, cx + size/2] x [cz - size/2, cz + size/2]`.
 */
export function emitCornerQuoinColumn(
  batcher: GeometryBatcher,
  mat: THREE.Material,
  cx: number,
  cz: number,
  size: number,
  height: number,
  seed: number
): void {
  const courseH = 0.21;
  const gap = 0.004;
  let y = 0;
  let idx = 0;

  while (y < height - 0.02) {
    let nextY = y + courseH;
    if (height - nextY < courseH * 0.45) nextY = height;
    const blockH = nextY - y - gap;
    if (blockH > 0.02) {
      const shrink = idx % 2 === 0 ? 0 : 0.004;
      const sBlock = size - shrink;
      const shade = 0.9 + hashStone(idx, seed, 511) * 0.14;
      batcher.addBox(mat, {
        cx,
        cy: y + blockH * 0.5 + gap * 0.5,
        cz,
        sx: sBlock,
        sy: blockH,
        sz: sBlock,
        metersPerRepeat: 0.85,
        uvPhaseX: 0,
        uvPhaseY: y,
        tone: [shade, shade, shade],
        aoFront: 1.0,
        aoSide: 0.92,
        aoBack: 0.7,
      });
    }
    y = nextY;
    idx++;
  }

  const coreS = Math.max(0.01, size - 0.012);
  batcher.addBox(mat, {
    cx,
    cy: height * 0.5,
    cz,
    sx: coreS,
    sy: height,
    sz: coreS,
    metersPerRepeat: 0.85,
    aoFront: 0.56,
    aoSide: 0.56,
    aoBack: 0.56,
  });
}
