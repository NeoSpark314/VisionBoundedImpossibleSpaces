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
      if (sp.x0 < k.minX - 0.01) next.push({ x0: sp.x0, x1: k.minX });
      if (sp.x1 > k.maxX + 0.01) next.push({ x0: k.maxX, x1: sp.x1 });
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
  const baseShift = tier === "deep" ? 0.93 : tier === "damp" ? 0.96 : 1.0;
  const luma = (0.69 + hashStone(col, row, seed + 3) * 0.43) * baseShift;
  const temp = (hashStone(col, row, seed + 11) - 0.5) * 0.17;
  let r = luma + temp * 0.8;
  let g = luma + temp * 0.2;
  let b = luma - temp * 0.85;

  // Ground-contact dampness & subtle muted olive moss along lower courses (rises deeper down)
  const dampReach = tier === "damp" ? 0.84 : tier === "deep" ? 0.62 : 0.44;
  if (yCenter < dampReach) {
    const t = 1 - yCenter / dampReach;
    const mossRoll = hashStone(col, row, seed + 29);
    const grime = t * t * (tier === "damp" ? 0.26 : tier === "deep" ? 0.22 : 0.16);
    r *= 1 - grime * 0.85;
    g *= 1 - grime * (mossRoll > 0.42 ? 0.32 : 0.72);
    b *= 1 - grime * 0.9;
  }

  return [r, g, b];
}

/** Cut four unequal corners into a whole stone. Keep the rectangular path
 * for seam pieces so either neighbor can be rebuilt independently. */
function emitChippedBlock(batch: GeometryBatcher, mat: THREE.Material, o: BeveledStoneOptions, seed: number) {
  const { x0, x1, y0, y1, depth, zBase, tone = [1, 1, 1] } = o;
  const w = x1 - x0, h = y1 - y0;
  const rand = (i: number) => hashStone(i, 61, seed);
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
  const rim = (front: boolean) => corners.flatMap(([x, y], i) => {
    const bevel = front ? o.bevel * (0.72 + rand(i) * 0.6) : 0;
    const dx = (0.045 + rand(4 + i) * 0.2) * w;
    const dy = (0.05 + rand(8 + i) * 0.22) * h;
    const z = front ? zBase + depth * (0.85 + rand(12 + i) * 0.22) : zBase;
    const at = (u: number, v: number) => [
      x ? x1 - u - bevel : x0 + u + bevel,
      y ? y1 - v - bevel : y0 + v + bevel, z,
    ] as const;
    return x === y ? [at(0, dy), at(dx, 0)] : [at(dx, 0), at(0, dy)];
  });
  const points = [...rim(false), ...rim(true)];
  const uv = points.map(([x, y]) => [x + o.uvPhaseX, y + o.uvPhaseY] as const);
  const colors = points.map((_, i) => {
    const ao = i < 8 ? 0.43 : (o.aoFace ?? 1) * (0.89 + rand(16 + i) * 0.14);
    return [tone[0] * ao, tone[1] * ao, tone[2] * ao] as const;
  });
  const quad = (a: number, b: number, c: number, d: number) =>
    batch.addQuad(mat, points[a]!, points[b]!, points[c]!, points[d]!,
      uv[a]!, uv[b]!, uv[c]!, uv[d]!, colors[a]!, colors[b]!, colors[c]!, colors[d]!);
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    quad(i, j, j + 8, i + 8);
  }
  for (let i = 9; i < 15; i += 2) quad(8, i, i + 1, i + 2);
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

export interface MasonryReliefInput {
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

/**
 * Pass 2 — Organic, hand-laid 3D beveled stonework protruding strictly inward (`z >= -tileSize/2`).
 *
 * Combines:
 * - Variable stone block widths & subtle course-height variation (breaks rigid brick grids!)
 * - Deterministic per-corner front-face wobble (`±2–3.5 mm`) & face depth/tilt variation
 * - Global world-U indexing + flush seam caps -> seamless straight-wall continuity across tiles
 * - Multi-cutout keep-out framing around arched alcoves, buttresses, drainage grates, vents, and plaques
 */
export function emitMasonryRelief(
  batcher: GeometryBatcher,
  mats: MaterialLibrary,
  input: MasonryReliefInput
): void {
  const stoneMat = stoneMaterialForTier(input.depthTier, mats);
  const halfS = input.tileSize * 0.5;
  const zBase = -halfS;
  const minX = -halfS + input.insetL;
  const maxX = halfS - input.insetR;
  if (maxX - minX < 0.04 || input.yMax - input.yMin < 0.04) return;

  const uvPhaseX = input.worldU0 + halfS;
  const isAshlar = input.style === "dressed_ashlar";
  const isField = input.style === "irregular_fieldstone";
  const isCracked = input.style === "cracked_bond";

  // Organic hand-dressed stonework proportions (tighter joints + variable widths like reference!)
  const baseRowH = isAshlar ? 0.195 : isField ? 0.132 : 0.126;
  const mortarY = isAshlar ? 0.0045 : isField ? 0.007 : 0.0052;
  const mortarX = isAshlar ? 0.0045 : isField ? 0.007 : 0.0052;
  const baseBlockW = isAshlar ? 0.27 : isField ? 0.175 : 0.215;
  const bevel = isAshlar ? 0.005 : isField ? 0.007 : 0.0058;
  const minDepth = isAshlar ? 0.0055 : isField ? 0.0058 : 0.0055;
  const maxDepth = isAshlar ? 0.009 : isField ? 0.0125 : 0.0108;
  const seamJitterScale = isAshlar ? 0.032 : isField ? 0.068 : 0.052;
  const wobbleXY = isAshlar ? 0.0014 : isField ? 0.0034 : 0.0024;
  const wobbleZ = isAshlar ? 0.0009 : isField ? 0.0022 : 0.0016;

  let curY = input.yMin;
  let row = 0;

  while (curY < input.yMax - 0.025) {
    // Organic subtle row-height irregularity even on standard walls (authentic hand-cut courses!)
    const rowVarAmp = isAshlar ? 0.022 : isField ? 0.052 : 0.032;
    const rowJitter = (hashStone(row, 17, input.seed) - 0.5) * rowVarAmp;
    // Occasional narrow packing courses span a whole wall line.
    const packing = !isAshlar && hashStone(row, 36, input.seed) < (isField ? 0.24 : 0.1);
    let nextY = curY + baseRowH * (packing ? 0.57 : 1) + rowJitter;
    if (input.yMax - nextY < baseRowH * 0.48) {
      nextY = input.yMax;
    }
    const y0 = curY + mortarY * 0.5;
    const y1 = nextY - mortarY * 0.5;
    const yMid = (y0 + y1) * 0.5;

    if (y1 - y0 > 0.018) {
      const stagger =
        ((row % 2) * 0.5 + (hashStone(row, 41, input.seed) - 0.5) * 0.34) * baseBlockW;

      const uSpanMin = input.worldU0 + (minX + halfS);
      const uSpanMax = input.worldU0 + (maxX + halfS);
      const startCol = Math.floor((uSpanMin - stagger) / baseBlockW) - 1;
      const endCol = Math.ceil((uSpanMax - stagger) / baseBlockW) + 1;

      for (let col = startCol; col <= endCol; col++) {
        // Variable block widths in global world-U space (seamless across straight tile boundaries!)
        const seamJ0 = (hashStone(col, row, input.seed + 53) - 0.5) * seamJitterScale;
        const seamJ1 = (hashStone(col + 1, row, input.seed + 53) - 0.5) * seamJitterScale;
        const u0Global = col * baseBlockW + stagger + seamJ0 + mortarX * 0.5;
        const u1Global = (col + 1) * baseBlockW + stagger + seamJ1 - mortarX * 0.5;

        const rawX0 = u0Global - input.worldU0 - halfS;
        const rawX1 = u1Global - input.worldU0 - halfS;
        if (rawX1 <= minX + 0.008 || rawX0 >= maxX - 0.008) continue;

        const clippedX0 = Math.max(minX, rawX0);
        const clippedX1 = Math.min(maxX, rawX1);
        if (clippedX1 - clippedX0 < 0.016) continue;

        const rDepth = hashStone(col, row, input.seed + 71);
        const weathered = (isCracked || isField) && hashStone(col, row, input.seed + 89) < 0.1;
        const depth = weathered ? 0.0038 : minDepth + rDepth * (maxDepth - minDepth);
        const tone = stoneTone(col, row, input.seed, input.depthTier, yMid);

        const edgeBandAo = yMid < input.yMin + 0.15 || yMid > input.yMax - 0.15 ? 0.91 : 1.0;
        const aoFace = (weathered ? 0.82 : 1.0) * edgeBandAo;
        const aoBase = weathered ? 0.54 : 0.64;

        // Deterministic organic front-corner wobble (zero extra triangles, breaks sterile grid!)
        const wAt = (k: number, amp: number) => (hashStone(col * 13 + k, row * 7 + k, input.seed + 211) - 0.5) * 2 * amp;
        const cornerJitter: readonly [
          number, number, number,
          number, number, number,
          number, number, number,
          number, number, number,
        ] = [
          wAt(1, wobbleXY), wAt(2, wobbleXY), wAt(3, wobbleZ),
          wAt(4, wobbleXY), wAt(5, wobbleXY), wAt(6, wobbleZ),
          wAt(7, wobbleXY), wAt(8, wobbleXY), wAt(9, wobbleZ),
          wAt(10, wobbleXY), wAt(11, wobbleXY), wAt(12, wobbleZ),
        ];

        const shouldCrack =
          isCracked &&
          !weathered &&
          clippedX1 - clippedX0 > 0.1 &&
          hashStone(col, row, input.seed + 131) < 0.26;

        const straddlesTileL = input.insetL === 0 && rawX0 < -halfS - 0.002;
        const straddlesTileR = input.insetR === 0 && rawX1 > halfS + 0.002;

        const spans = subtractKeepOuts(clippedX0, clippedX1, y0, y1, input.keepOuts);
        for (const sp of spans) {
          if (sp.x1 - sp.x0 < 0.014) continue;
          const flushLeft = straddlesTileL && Math.abs(sp.x0 - clippedX0) < 1e-4;
          const flushRight = straddlesTileR && Math.abs(sp.x1 - clippedX1) < 1e-4;
          const block: BeveledStoneOptions = {
            x0: sp.x0,
            x1: sp.x1,
            y0,
            y1,
            zBase,
            depth,
            bevel,
            uvPhaseX,
            uvPhaseY: 0,
            metersPerRepeat: 1.0,
            tone,
            aoBase,
            aoFace,
            flushLeft,
            flushRight,
            cornerJitter,
          };
          const chipped = isField || hashStone(col, row, input.seed + 67) < (isCracked ? 0.53 : 0.16);
          const whole = !flushLeft && !flushRight && sp.x1 - sp.x0 > 0.078 && y1 - y0 > 0.061;
          if (shouldCrack && whole) {
            emitFracture(batcher, stoneMat, block, input.seed + row * 137 + col * 27);
          } else if (chipped && whole) {
            emitChippedBlock(batcher, stoneMat, block, input.seed + row * 137 + col * 27);
          } else {
            batcher.addBeveledStone(stoneMat, block);
          }
        }
      }
    }

    curY = nextY;
    row++;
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
  const seed = worldSeed * 43 + (variant === "room" ? 7 : variant === "cobble" ? 13 : 3);
  const slabW = variant === "cobble" ? 0.145 : variant === "room" ? 0.25 : 0.22;
  const slabD = variant === "cobble" ? 0.145 : variant === "room" ? 0.25 : 0.195;
  const gap = variant === "cobble" ? 0.0085 : variant === "room" ? 0.0055 : 0.007;
  const bevel = variant === "cobble" ? 0.008 : 0.0065;
  const jitterScale = variant === "room" ? 0.018 : variant === "cobble" ? 0.032 : 0.042;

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
    if (rawZ1 <= -halfS + 0.006 || rawZ0 >= halfS - 0.006) continue;

    const cZ0 = Math.max(-halfS, rawZ0);
    const cZ1 = Math.min(halfS, rawZ1);
    if (cZ1 - cZ0 < 0.016) continue;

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
      if (rawX1 <= -halfS + 0.006 || rawX0 >= halfS - 0.006) continue;

      const cX0 = Math.max(-halfS, rawX0);
      const cX1 = Math.min(halfS, rawX1);
      if (cX1 - cX0 < 0.016) continue;

      const hRand = hashStone(col, row, seed + 97);
      // Peak smoothly around y = -0.0008 .. +0.0015 m (flush with Rapier floor collider at y = 0!)
      const thickness = 0.0062 + hRand * 0.0024;
      const luma = (variant === "room" ? 0.88 : 0.78) + hashStone(col, row, seed + 31) * 0.22;
      const warm = (hashStone(col, row, seed + 47) - 0.5) * 0.07;
      const tone: RgbColor = [luma + warm, luma + warm * 0.2, luma - warm * 0.75];

      const tAmp = variant === "room" ? 0.0006 : 0.0012;
      const tilt: readonly [number, number, number, number] = [
        (hashStone(col, row, seed + 131) - 0.5) * tAmp,
        (hashStone(col, row, seed + 137) - 0.5) * tAmp,
        (hashStone(col, row, seed + 139) - 0.5) * tAmp,
        (hashStone(col, row, seed + 149) - 0.5) * tAmp,
      ];

      batcher.addBeveledFloorSlab(stoneMat, {
        x0: cX0,
        x1: cX1,
        z0: cZ0,
        z1: cZ1,
        yBase: yMortar,
        thickness,
        bevel,
        uvPhaseX,
        uvPhaseZ,
        metersPerRepeat: 1.0,
        tone,
        aoBase: 0.58,
        aoTop: 0.96,
        flushMinX: rawX0 < -halfS - 0.002,
        flushMaxX: rawX1 > halfS + 0.002,
        flushMinZ: rawZ0 < -halfS - 0.002,
        flushMaxZ: rawZ1 > halfS + 0.002,
        cornerTilt: tilt,
      });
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
