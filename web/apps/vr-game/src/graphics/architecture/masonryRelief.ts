import type * as THREE from "three";
import type { BiomeId } from "../../world/nodeMetadata.js";
import type { MaterialLibrary } from "../materialLibrary.js";
import type { GeometryBatcher, RgbColor } from "./geometryBatcher.js";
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

/** Pick the biome-appropriate micro-grain stone material (vertexColors enabled). */
export function stoneMaterialForBiome(biome: BiomeId, mats: MaterialLibrary): THREE.Material {
  switch (biome) {
    case "ancient_sanctum":
      return mats.stoneBlockSanctum;
    case "mossy_cistern":
      return mats.stoneBlockDamp;
    default:
      return mats.stoneBlockCrypt;
  }
}

/**
 * Pass 1 — Pure FrontSide mortar/backing wall shell at `z = -tileSize/2`.
 * When `cutout` is provided (e.g. a recessed niche or future peek window), emits 4 exact
 * non-overlapping surround quads instead of a full plane. Zero back faces or end-caps!
 */
export function emitWallBaseShell(
  batcher: GeometryBatcher,
  mat: THREE.Material,
  tileSize: number,
  wallHeight: number,
  worldU0: number,
  cutout: WallKeepOutRect | null
): void {
  const halfS = tileSize * 0.5;
  const z = -halfS;
  const uvX = worldU0 + halfS;

  if (!cutout) {
    // Split subtly at mid-height so floor/ceiling base edges get natural soft crevice AO
    const midY = wallHeight * 0.5;
    batcher.addFrontRect(mat, -halfS, halfS, 0, midY, z, uvX, 0, 1.0, 0.72, 0.88);
    batcher.addFrontRect(mat, -halfS, halfS, midY, wallHeight, z, uvX, 0, 1.0, 0.88, 0.74);
    return;
  }

  const cMinX = Math.max(-halfS, cutout.minX);
  const cMaxX = Math.min(halfS, cutout.maxX);
  const cMinY = Math.max(0, cutout.minY);
  const cMaxY = Math.min(wallHeight, cutout.maxY);

  // Bottom strip (0 .. cMinY)
  batcher.addFrontRect(mat, -halfS, halfS, 0, cMinY, z, uvX, 0, 1.0, 0.72, 0.86);
  // Top strip (cMaxY .. wallHeight)
  batcher.addFrontRect(mat, -halfS, halfS, cMaxY, wallHeight, z, uvX, 0, 1.0, 0.86, 0.74);
  // Left jamb (-halfS .. cMinX)
  batcher.addFrontRect(mat, -halfS, cMinX, cMinY, cMaxY, z, uvX, 0, 1.0, 0.86, 0.86);
  // Right jamb (cMaxX .. +halfS)
  batcher.addFrontRect(mat, cMaxX, halfS, cMinY, cMaxY, z, uvX, 0, 1.0, 0.86, 0.86);
}

interface HorizontalSpan {
  readonly x0: number;
  readonly x1: number;
}

/** Subtract a keep-out rectangle horizontally from `[x0, x1]` if `[y0, y1]` overlaps `keepOut`. */
function subtractKeepOut(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  keepOut: WallKeepOutRect | null
): HorizontalSpan[] {
  if (!keepOut || y1 <= keepOut.minY || y0 >= keepOut.maxY || x1 <= keepOut.minX || x0 >= keepOut.maxX) {
    return [{ x0, x1 }];
  }
  const spans: HorizontalSpan[] = [];
  if (x0 < keepOut.minX - 0.012) {
    spans.push({ x0, x1: keepOut.minX });
  }
  if (x1 > keepOut.maxX + 0.012) {
    spans.push({ x0: keepOut.maxX, x1 });
  }
  return spans;
}

function stoneTone(col: number, row: number, seed: number, biome: BiomeId, yCenter: number): RgbColor {
  const luma = 0.91 + hashStone(col, row, seed + 3) * 0.18; // 0.91 .. 1.09
  const warm = (hashStone(col, row, seed + 11) - 0.5) * 0.08;
  let r = luma + warm;
  let g = luma + warm * 0.25;
  let b = luma - warm * 0.75;

  // Damp mossy cistern lower courses acquire subtle earthy olive/slate patina near the floor
  if (biome === "mossy_cistern" && yCenter < 0.75) {
    const damp = (1 - yCenter / 0.75) * 0.22;
    r *= 1 - damp * 0.55;
    g *= 1 - damp * 0.18;
    b *= 1 - damp * 0.45;
  }
  return [r, g, b];
}

export interface MasonryReliefInput {
  readonly style: MasonryReliefStyle;
  readonly biome: BiomeId;
  readonly tileSize: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly insetL: number;
  readonly insetR: number;
  readonly worldU0: number;
  readonly seed: number;
  readonly keepOut: WallKeepOutRect | null;
}

/**
 * Pass 2 — Real 3D beveled stonework relief layer protruding strictly inward (`z >= -tileSize/2`).
 *
 * Key geometric properties:
 * - Zero back faces -> mathematically impossible to z-fight against the mortar shell.
 * - Strictly clipped to `[-tileSize/2 + insetL, +tileSize/2 - insetR]` -> zero overlap with
 *   concave pilasters or convex 90-degree turn neighbors.
 * - Global world-U brick indexing (`worldU0`) with flush tile-edge caps -> straight corridor
 *   seams flow continuously with matching brick depths and tones across adjacent tiles!
 * - Automatically cuts and frames cleanly around any `keepOut` slot (niches, plaques, levers).
 */
export function emitMasonryRelief(
  batcher: GeometryBatcher,
  mats: MaterialLibrary,
  input: MasonryReliefInput
): void {
  const stoneMat = stoneMaterialForBiome(input.biome, mats);
  const halfS = input.tileSize * 0.5;
  const zBase = -halfS;
  const minX = -halfS + input.insetL;
  const maxX = halfS - input.insetR;
  if (maxX - minX < 0.04 || input.yMax - input.yMin < 0.04) return;

  // World-space horizontal span covered by this tile face (for seamless cross-tile courses)
  const tileWorldMinU = input.worldU0;
  const tileWorldMaxU = input.worldU0 + input.tileSize;
  const uvPhaseX = input.worldU0 + halfS;

  const isAshlar = input.style === "dressed_ashlar";
  const isField = input.style === "irregular_fieldstone";
  const isCracked = input.style === "cracked_bond";

  // Course parameters calibrated for realistic hand-dressed dungeon stonework at 50..80 cm tiles
  // (~45-degree chamfer bevels catch grazing lantern light cleanly without harsh steep-edge black lines)
  const baseRowH = isAshlar ? 0.23 : isField ? 0.145 : 0.132;
  const mortarY = isAshlar ? 0.0055 : isField ? 0.009 : 0.0065;
  const mortarX = isAshlar ? 0.0055 : isField ? 0.009 : 0.0065;
  const baseBlockW = isAshlar ? 0.34 : isField ? 0.19 : 0.245;
  const bevel = isAshlar ? 0.0055 : isField ? 0.0072 : 0.0058;
  const minDepth = isAshlar ? 0.006 : isField ? 0.006 : 0.0058;
  const maxDepth = isAshlar ? 0.0092 : isField ? 0.012 : 0.0102;

  // Build deterministic vertical courses from yMin to yMax
  let curY = input.yMin;
  let row = 0;

  while (curY < input.yMax - 0.025) {
    // Fieldstone varies course height organically per row; ashlar/bricks stay architecturally level
    const rowJitter = isField ? (hashStone(row, 17, input.seed) - 0.5) * 0.055 : 0;
    let nextY = curY + baseRowH + rowJitter;
    if (input.yMax - nextY < baseRowH * 0.48) {
      nextY = input.yMax; // cleanly absorb remainder into top course instead of sliver
    }
    const y0 = curY + mortarY * 0.5;
    const y1 = nextY - mortarY * 0.5;
    const yMid = (y0 + y1) * 0.5;

    if (y1 - y0 > 0.018) {
      // Running-bond stagger in global world-U space so courses never reset at tile seams
      const stagger =
        isField
          ? hashStone(row, 41, input.seed) * baseBlockW
          : (row % 2) * baseBlockW * 0.5;

      const uSpanMin = input.worldU0 + (minX + halfS);
      const uSpanMax = input.worldU0 + (maxX + halfS);
      const startCol = Math.floor((uSpanMin - stagger) / baseBlockW) - 1;
      const endCol = Math.ceil((uSpanMax - stagger) / baseBlockW) + 1;

      for (let col = startCol; col <= endCol; col++) {
        // Per-column horizontal seam jitter for rough quarry fieldstone (consistent across tiles!)
        const seamJ0 = isField ? (hashStone(col, row, input.seed + 53) - 0.5) * 0.055 : 0;
        const seamJ1 = isField ? (hashStone(col + 1, row, input.seed + 53) - 0.5) * 0.055 : 0;
        const u0Global = col * baseBlockW + stagger + seamJ0 + mortarX * 0.5;
        const u1Global = (col + 1) * baseBlockW + stagger + seamJ1 - mortarX * 0.5;

        // Map from global wall-U space into local face X in [-halfS, +halfS]
        const rawX0 = u0Global - input.worldU0 - halfS;
        const rawX1 = u1Global - input.worldU0 - halfS;
        if (rawX1 <= minX + 0.008 || rawX0 >= maxX - 0.008) continue;

        const clippedX0 = Math.max(minX, rawX0);
        const clippedX1 = Math.min(maxX, rawX1);
        if (clippedX1 - clippedX0 < 0.016) continue;

        // Deterministic stone properties keyed ONLY by global (col, row) so straddling tiles match!
        const rDepth = hashStone(col, row, input.seed + 71);
        const weathered = isCracked && hashStone(col, row, input.seed + 89) < 0.09;
        const depth = weathered
          ? 0.0042
          : minDepth + rDepth * (maxDepth - minDepth);
        const tone = stoneTone(col, row, input.seed, input.biome, yMid);
        // Subtle darker AO on deeply weathered blocks and near floor/ceiling borders
        const edgeBandAo =
          yMid < input.yMin + 0.14 || yMid > input.yMax - 0.14 ? 0.93 : 1.0;
        const aoFace = (weathered ? 0.86 : 1.0) * edgeBandAo;
        const aoBase = weathered ? 0.6 : 0.68;

        // Check if this brick should physically fracture into two sub-stones (cracked_bond)
        const shouldCrack =
          isCracked &&
          !weathered &&
          clippedX1 - clippedX0 > 0.11 &&
          hashStone(col, row, input.seed + 131) < 0.24;

        const pieces: Array<{ x0: number; x1: number; dOff: number; flushL: boolean; flushR: boolean }> = [];
        // Flush vertical seam cap ONLY when the brick genuinely continues across the tile edge
        // (i.e. clipped at tile boundary with zero pilaster inset)
        const straddlesTileL = input.insetL === 0 && rawX0 < -halfS - 0.002 && tileWorldMinU === input.worldU0;
        const straddlesTileR = input.insetR === 0 && rawX1 > halfS + 0.002 && tileWorldMaxU === input.worldU0 + input.tileSize;

        if (shouldCrack) {
          const splitFrac = 0.36 + hashStone(col, row, input.seed + 137) * 0.28;
          const splitX = clippedX0 + (clippedX1 - clippedX0) * splitFrac;
          const crackGap = 0.005;
          pieces.push(
            {
              x0: clippedX0,
              x1: splitX - crackGap * 0.5,
              dOff: 0,
              flushL: straddlesTileL,
              flushR: false,
            },
            {
              x0: splitX + crackGap * 0.5,
              x1: clippedX1,
              dOff: -0.0018,
              flushL: false,
              flushR: straddlesTileR,
            }
          );
        } else {
          pieces.push({
            x0: clippedX0,
            x1: clippedX1,
            dOff: 0,
            flushL: straddlesTileL,
            flushR: straddlesTileR,
          });
        }

        for (const piece of pieces) {
          const spans = subtractKeepOut(piece.x0, piece.x1, y0, y1, input.keepOut);
          for (const sp of spans) {
            if (sp.x1 - sp.x0 < 0.014) continue;
            // Preserve flush cap only if this edge wasn't newly cut by a keep-out slot
            const flushLeft = piece.flushL && Math.abs(sp.x0 - piece.x0) < 1e-4;
            const flushRight = piece.flushR && Math.abs(sp.x1 - piece.x1) < 1e-4;
            batcher.addBeveledStone(stoneMat, {
              x0: sp.x0,
              x1: sp.x1,
              y0,
              y1,
              zBase,
              depth: Math.max(0.0035, depth + piece.dOff),
              bevel,
              uvPhaseX,
              uvPhaseY: 0,
              metersPerRepeat: 1.0,
              tone,
              aoBase,
              aoFace,
              flushLeft,
              flushRight,
            });
          }
        }
      }
    }

    curY = nextY;
    row++;
  }
}

/**
 * Sculpted concave 90-degree corner quoin stack (alternating beveled limestone blocks)
 * seated strictly inside `[cx - size/2, cx + size/2] x [cz - size/2, cz + size/2]`.
 * Zero poke behind wall planes and zero overlap with `insetL`/`insetR`-trimmed wall bands!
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
      // Subtle alternating stone block step (strictly <= size so it never exceeds pilaster socket!)
      const shrink = idx % 2 === 0 ? 0 : 0.004;
      const sBlock = size - shrink;
      const shade = 0.94 + hashStone(idx, seed, 511) * 0.1;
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
        aoSide: 0.93,
        aoBack: 0.72,
      });
    }
    y = nextY;
    idx++;
  }

  // Solid recessed mortar core strictly smaller than blocks so thin 4 mm horizontal seams stay watertight
  const coreS = Math.max(0.01, size - 0.012);
  batcher.addBox(mat, {
    cx,
    cy: height * 0.5,
    cz,
    sx: coreS,
    sy: height,
    sz: coreS,
    metersPerRepeat: 0.85,
    aoFront: 0.58,
    aoSide: 0.58,
    aoBack: 0.58,
  });
}
