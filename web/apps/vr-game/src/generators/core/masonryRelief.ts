import type * as THREE from "three";
import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import type { BeveledStoneOptions, GeometryBatcher, RgbColor } from "./geometryBatcher.js";
import type { DepthTier, MasonryReliefStyle, WallKeepOutRect } from "./types.js";

function hashStone(a: number, b: number, seed: number): number {
  let h =
    Math.imul(a ^ 0x9e3779b9, 2654435761) ^
    Math.imul(b ^ 0x85ebca6b, 2246822519) ^
    Math.imul(seed + 17, 3266489917);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Unified weathered-crypt micro-grain stone material (wear & dampness driven via vertex colors). */
export function stoneMaterialForTier(_tier: DepthTier, mats: MaterialLibrary): THREE.Material {
  return mats.stoneBlock;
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
 * Weathered quarry limestone tonal variation: natural spread of cool-slate, neutral taupe,
 * and warm sand stones, plus organic damp grime & subtle olive moss along the lower 45 cm.
 */
function stoneTone(col: number, row: number, seed: number, tier: DepthTier, yCenter: number): RgbColor {
  const baseShift = tier === "deep" ? 0.76 : tier === "damp" ? 0.72 : 0.94;
  const luma = (0.69 + hashStone(col, row, seed + 3) * 0.43) * baseShift;
  const temp = (hashStone(col, row, seed + 11) - 0.5) * 0.17;
  let r = luma + temp * 0.8;
  let g = luma + temp * 0.2;
  let b = luma - temp * 0.85;

  // Ground-contact dampness & subtle muted olive moss along lower courses (rises deeper down)
  const dampReach = tier === "damp" ? 1.65 : tier === "deep" ? 1.12 : 0.44;
  if (yCenter < dampReach) {
    const t = 1 - yCenter / dampReach;
    const mossRoll = hashStone(col, row, seed + 29);
    const grime = t * t * (tier === "damp" ? 0.56 : tier === "deep" ? 0.41 : 0.16);
    r *= 1 - grime * 0.85;
    g *= 1 - grime * (mossRoll > 0.42 ? 0.32 : 0.72);
    b *= 1 - grime * 0.9;
  }

  return [r, g, b];
}

/** Uneven arrises and a shallow broken crown. All samples belong to the
 * quarry block, never to the tile that happens to contain a fragment. */
function emitRock(batch: GeometryBatcher, mat: THREE.Material, o: BeveledStoneOptions, seed: number) {
  const { x0, x1, y0, y1, depth, zBase, tone = [1, 1, 1] } = o;
  const w = x1 - x0, h = y1 - y0;
  const rand = (i: number) => hashStone(i, 61, seed);
  const vertex = (x: number, y: number, z: number, ao: number) => {
    const u = x + o.uvPhaseX;
    // Warp the bed joints in a common coordinate field across every course.
    const v = y + 0.016 * Math.sin(u * 6 + y * 13) + 0.008 * Math.cos(u * 11 - y * 7);
    const p = [x + 0.018 * Math.sin(u * 9 + y * 9), v, zBase + z] as const;
    return { p, uv: [(p[0] + o.uvPhaseX) * 1.55 + rand(86), v * 1.55 + rand(87)] as const,
      c: [tone[0] * ao, tone[1] * ao, tone[2] * ao] as const };
  };
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
  const rim = (layer: number) => corners.flatMap(([x, y], i) => {
    const dx = (0.035 + rand(4 + i) * 0.101) * w;
    const dy = (0.04 + rand(8 + i) * 0.129) * h;
    const points = x === y ? [[0, dy], [dx, 0], [w * 0.5, 0]]
                           : [[dx, 0], [0, dy], [0, h * 0.5]];
    return points.map(([a, b], j) => {
      const k = i * 3 + j;
      // Contract along rays toward one interior point so an unusually deep
      // chip cannot fold the adjacent corner back over the front face.
      const bite = 0.112 + rand(20 + k) * 0.265;
      const t = layer === 0 ? 0 : layer === 1 ? bite * 0.4 : bite;
      const z = layer === 0 ? 0 : depth * (layer === 1 ? 0.25 + rand(40 + k) * 0.26 : 0.57 + rand(60 + k) * 0.43);
      return vertex(x0 + w / 2 + (x ? 1 : -1) * (w / 2 - a!) * (1 - t),
        y0 + h / 2 + (y ? 1 : -1) * (h / 2 - b!) * (1 - t),
        z, layer === 0 ? 0.065 : layer === 1 ? 0.29 + rand(k) * 0.29 : 0.87 + rand(32 + k) * 0.26);
    });
  });
  const rings = [rim(0), rim(1), rim(2)];
  const crown = vertex(x0 + w / 2, y0 + h / 2, depth, 1);
  for (let i = 0; i < 12; i++) {
    const j = (i + 1) % 12;
    for (let k = 0; k < 2; k++) {
      const a = rings[k]!, b = rings[k + 1]!;
      batch.addTriangle(mat, a[i]!, a[j]!, b[i]!);
      batch.addTriangle(mat, b[i]!, a[j]!, b[j]!);
    }
    batch.addTriangle(mat, rings[2]![i]!, rings[2]![j]!, crown);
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

// Exact returns at 4% of a tile from each end. At every vertex the setback
// is smaller than the distance to the end, even on a 50 cm tile. This also
// holds on each triangle by convexity. A rectangular bay begins >= 27% in.
export const QUARRY_SETBACK = 0.048;
function quarryProfile(s: number) {
  const edge = 0.46 * s, shoulder = 0.32 * s;
  const cuts = [-s / 2, -edge, -shoulder, shoulder, edge, s / 2];
  const deform = ([x, y, z]: RgbColor): RgbColor => {
    const t = Math.max(0, Math.min(1, (edge - Math.abs(x)) / (edge - shoulder)));
    // Keep proud crowns in place, pull the roots into the wall.
    const relief = Math.max(0, (z + s / 2) / 0.022);
    return [x, y, z - QUARRY_SETBACK * t * (1 - relief)];
  };
  return { cuts, deform };
}

/** A continuous five-panel lining, with closed top and bottom returns.
 * No flat shell behind the exposed joints, which would mask the relief. */
export function emitQuarryBacking(batch: GeometryBatcher, mat: THREE.Material, s: number, h: number, u: number) {
  const { cuts, deform } = quarryProfile(s);
  const at = (x: number, y: number) => deform([x, y, -s / 2]);
  const uv = (x: number, y: number) => [u + x + s / 2, y] as const;
  const dark: RgbColor = [0.45, 0.45, 0.45];
  for (let i = 1; i < cuts.length; i++) {
    const a = cuts[i - 1]!, b = cuts[i]!;
    for (const y of [0, h / 2]) {
      const top = y + h / 2;
      batch.addQuad(mat, at(a, y), at(b, y), at(b, top), at(a, top),
        uv(a, y), uv(b, y), uv(b, top), uv(a, top), dark, dark, dark, dark);
    }
    if (i === 1 || i === cuts.length - 1) continue;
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
  readonly style: MasonryReliefStyle;
  readonly depthTier: DepthTier;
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
 * Only whole, unshared blocks may use the local wear and fracture overrides. */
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
  const profile = input.deepStone ? quarryProfile(tileSize) : null;
  const windows = profile ? spans.flatMap(w => profile.cuts.slice(1).map((end, i) => ({
    ...w, left: Math.max(w.left, profile.cuts[i]!), right: Math.min(w.right, end),
    deform: i === 0 || i === 4 ? undefined : profile.deform,
  })).filter(p => p.right > p.left)) : spans;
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
      const tier = whole ? input.depthTier : hashStone(col, row, seed + 76) < 0.4 ? "damp" : "upper";
      const rock: BeveledStoneOptions = {
        x0, x1, y0: y + 0.002, y1: next - 0.002, zBase: -half,
        depth: 0.013 + 0.009 * hashStone(col, row, seed + 71), bevel: 0.014,
        uvPhaseX: phase, uvPhaseY: 0, tone: stoneTone(col, row, seed, tier, (y + next) / 2),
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
  depthTier: DepthTier,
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

  const stoneMat = stoneMaterialForTier(depthTier, mats);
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
      const luma = (dressed ? 0.88 : 0.78) + hashStone(col, row, seed + 31) * 0.22;
      const warm = (hashStone(col, row, seed + 47) - 0.5) * 0.07;
      const tone: RgbColor = [luma + warm, luma + warm * 0.2, luma - warm * 0.75];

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
          tone, aoBase: 0.58, aoTop: 0.96, cornerTilt: tilt,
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
