import type * as THREE from "three";
import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import type { ClipWindow, EdgeFinish, GeometryBatcher, RgbColor } from "./geometryBatcher.js";
import { bedWarp, emitRock, hashStone, stoneTone, type RockOptions } from "./quarryRock.js";
import {
  CORNICE_DEPTH, CORNICE_HEIGHT, PLINTH_DEPTH, PLINTH_HEIGHT,
  type MasonryReliefStyle, type WallKeepOutRect,
} from "./types.js";
import { cornerCourse, emitCornerEdge, type OutsideCorner } from "./wallCorners.js";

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
    const t = Math.max(0, Math.min(1, deepEdgeL ? 1 : (edge + x) * invSpan, deepEdgeR ? 1 : (edge - x) * invSpan));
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
    const t = Math.max(0, Math.min(1, rawL, rawR));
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
    return [nx * onePlusGz - nz * gx, ny * onePlusGz, nz];
  };
  // Blocks are bent vertex by vertex. Only the outer bend needs an exact cut: a chord across it
  // would dip behind the backing, while one across the shoulder stays in front.
  const bends = [...(deepEdgeL ? [] : [-edge]), ...(deepEdgeR ? [] : [edge])];
  return { cuts, bends, deform, deformNormal };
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
  const ySet = new Set<number>([0, h]);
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
      batch.addPolygon(mat, [p(l, -s / 2), p(r, -s / 2), p(r, at(r, y)[2]), p(l, at(l, y)[2])]);
    }
  }
}

/** Bed joints are shared by every wall of a dungeon so courses line up around corners. */
function* courses(worldSeed: number, yMax: number) {
  for (let row = 0, y = 0.025; y < yMax + 0.025; row++) {
    const next = y + 0.196 + hashStone(row, 17, worldSeed) * 0.185;
    yield { row, y0: y + 0.002, y1: next - 0.002 };
    y = next;
  }
}

/** An outside corner on this wall line, `tiles` whole tiles beyond the end of this face. */
export interface WallLineEnd {
  readonly tiles: number;
  readonly corner: OutsideCorner;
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
  readonly endL?: WallLineEnd;
  readonly endR?: WallLineEnd;
  readonly worldU0: number;
  readonly worldSeed: number;
  /** Shared by every tile along one straight wall line. */
  readonly seed: number;
  readonly keepOuts: readonly WallKeepOutRect[];
}

const PITCH = 0.432, JOINT_JITTER = 0.213;
/** Shortest leg of a stone that wraps an outside corner. */
const MIN_CORNER_LEG = 0.11;
/** Distance over which a wall's own undulation settles onto the shared corner height. */
const CORNER_BLEND = 0.26;

/** Build in wall-line coordinates, then clip to independently streamed slices.
 * Only whole, unshared blocks may use local overrides. */
export function emitMasonryRelief(batch: GeometryBatcher, mats: MaterialLibrary, input: MasonryReliefInput): void {
  const { tileSize, seed, worldU0, worldSeed, yMin, yMax, keepOuts, endL, endR } = input;
  const half = tileSize / 2, phase = worldU0 + half;
  const left = -half + input.insetL, right = half - input.insetR;
  const lineL = endL ? -half - endL.tiles * tileSize : -Infinity;
  const lineR = endR ? half + endR.tiles * tileSize : Infinity;
  const bed = (x: number, y: number) => {
    let offset = bedWarp(x + phase, y);
    for (const [end, at] of [[endL, lineL], [endR, lineR]] as const) {
      const t = 1 - Math.abs(x - at) / CORNER_BLEND;
      if (end && t > 0) offset += (end.corner.bed(y) - offset) * Math.min(1, t * t * (3 - 2 * t));
    }
    return offset;
  };
  const profile = input.deepStone ? quarryProfile(tileSize, input.deepEdgeL, input.deepEdgeR) : undefined;
  const cuts = [yMin, ...keepOuts.flatMap(k => [k.minY, k.maxY]).filter(y => y > yMin && y < yMax), yMax]
    .sort((a, b) => a - b);
  const windows: ClipWindow[] = cuts.slice(1).flatMap((top, i) => {
    const bottom = cuts[i]!;
    if (bottom >= top) return [];
    return subtractKeepOuts(left, right, bottom, top, keepOuts).flatMap(({ x0, x1 }) => {
      const xs = [x0, ...(profile?.bends.filter(x => x > x0 && x < x1) ?? []), x1];
      return xs.slice(1).map((x, j) => ({ left: xs[j]!, right: x, bottom, top, axis: 1 as const, warp: profile }));
    });
  });

  for (const { row, y0, y1 } of courses(worldSeed, yMax)) {
    const stagger = (row % 2 + hashStone(row, 41, seed) * 0.7) * PITCH / 2;
    const joint = (col: number) =>
      col * PITCH + stagger + (hashStone(col, row, seed + 53) - 0.5) * JOINT_JITTER - phase;
    // Joints crowding an outside corner are dropped so its stone keeps a solid leg on both walls.
    // Leaning joints turn blocks into wedges instead of rectangles.
    const lean = (c: number) => (hashStone(c, row, seed + 59) - 0.5) * 0.07;
    const joints: { x: number; col: number }[] = [];
    let col = Math.floor((phase + (endL ? lineL : left) - stagger) / PITCH) - 2;
    if (endL) joints.push({ x: lineL, col: col - 1 });
    for (; ; col++) {
      const x = joint(col);
      if (x > lineR - MIN_CORNER_LEG) break;
      if (x >= lineL + MIN_CORNER_LEG) joints.push({ x, col });
      if (x > right + 0.8) break;
    }
    if (endR) {
      // A lone pier between two corners still needs one joint of its own.
      if (endL && joints.length === 1) joints.push({ x: (lineL + lineR) / 2 + (hashStone(row, 43, seed) - 0.5) * 0.1, col });
      joints.push({ x: lineR, col: col + 1 });
    }

    for (let i = 1; i < joints.length; i++) {
      const a = joints[i - 1]!, b = joints[i]!;
      const cornerL = endL && a.x === lineL ? cornerCourse(endL.corner, row, y0, y1) : undefined;
      const cornerR = endR && b.x === lineR ? cornerCourse(endR.corner, row, y0, y1) : undefined;
      const x0 = cornerL ? a.x : a.x + 0.002, x1 = cornerR ? b.x : b.x - 0.002;
      const relevant = windows.filter(w => w.bottom < y1 + 0.027 && w.top > y0 - 0.027
        && w.left < x1 + 0.055 && w.right > x0 - 0.055);
      if (!relevant.length) continue;
      const corner = cornerL ?? cornerR;
      const rock: RockOptions = {
        x0, x1, y0, y1, zBase: -half, phase, bed, cornerL, cornerR,
        depth: corner?.depth ?? 0.013 + 0.009 * hashStone(a.col, row, seed + 71),
        tone: corner?.tone ?? stoneTone(a.col, row, seed, (y0 + y1) / 2),
        seed: seed + row * 137 + a.col * 27, wallSeed: seed,
        leanL: cornerL ? 0 : lean(a.col), leanR: cornerR ? 0 : lean(b.col),
      };
      // A cracked block has split into two pieces that still share their tone and joint.
      const whole = x0 > -half + 0.055 && x1 < half - 0.055;
      const cracked = whole && input.style === "cracked_bond" && hashStone(a.col, row, seed + 131) < 0.5;
      const split = x0 + (x1 - x0) * (0.36 + hashStone(rock.seed, 9, 0) * 0.28);
      const leanM = (hashStone(rock.seed, 3, 5) > 0.5 ? 1 : -1) * 0.03;
      const pieces: RockOptions[] = cracked ? [
        { ...rock, x1: split, leanR: leanM },
        { ...rock, x0: split, leanL: leanM, depth: rock.depth * 0.8, seed: rock.seed + 13 },
      ] : [rock];
      batch.withClipWindows(relevant, () => pieces.forEach(piece => emitRock(batch, mats.stoneBlock, piece)));
    }
  }
}

/** Turn tile's share of an outside corner. Drawn in the frame of the wall whose right end
 * lies on the corner, which puts the corner at `(-half, -half)`. */
export function emitOutsideCorner(batch: GeometryBatcher, mats: MaterialLibrary, input: {
  readonly corner: OutsideCorner;
  readonly tileSize: number;
  readonly wallHeight: number;
  readonly worldSeed: number;
}): void {
  const { corner, tileSize, wallHeight: h, worldSeed } = input;
  const half = tileSize / 2, yMax = h - CORNICE_HEIGHT;
  batch.withClipWindows([{ left: -half, right: half, bottom: PLINTH_HEIGHT, top: yMax, axis: 1 }], () => {
    for (const { row, y0, y1 } of courses(worldSeed, yMax)) {
      emitCornerEdge(batch, mats.stoneBlock, half, corner, cornerCourse(corner, row, y0, y1), row);
    }
  });
  // Carry the plinth and cornice profile round the edge, matching the bevel of the wall bands.
  const e = (mats.trimStone.userData as EdgeFinish).chamfer ?? 0;
  const band = (y0: number, y1: number, d: number, plinth: boolean) => {
    const bevel = Math.min(e, (y1 - y0) * 0.22, d * 0.4);
    const profile = [
      ...(plinth ? [] : [[0, y0]]),
      [d - bevel, y0], [d, y0 + bevel], [d, y1 - bevel], [d - bevel, y1],
      ...(plinth ? [[0, y1]] : []),
    ] as [number, number][];
    const c: RgbColor = [0.86, 0.86, 0.86];
    let run = 0;
    for (let i = 1; i < profile.length; i++) {
      const [o0, a0] = profile[i - 1]!, [o1, a1] = profile[i]!;
      const next = run + Math.hypot(o1 - o0, a1 - a0);
      const wear = o0 !== o1 && a0 !== a1 ? 1 : 0;
      const at = (o: number, y: number, corner: boolean, first: boolean) =>
        [corner || !first ? -half + o : -half, y, corner || first ? -half + o : -half] as const;
      for (const first of [true, false]) {
        const p = first
          ? [at(o0, a0, false, true), at(o0, a0, true, true), at(o1, a1, true, true), at(o1, a1, false, true)]
          : [at(o0, a0, true, false), at(o0, a0, false, false), at(o1, a1, false, false), at(o1, a1, true, false)];
        const u = first ? [0, o0, o1, 0] : [d - o0, d, d, d - o1];
        batch.addPolygon(mats.trimStone, p.map((q, k) => ({ p: q, uv: [u[k]!, k < 2 ? run : next] as const, c, wear })));
      }
      run = next;
    }
  };
  band(0, PLINTH_HEIGHT, PLINTH_DEPTH, true);
  band(yMax, h, CORNICE_DEPTH, false);
}
