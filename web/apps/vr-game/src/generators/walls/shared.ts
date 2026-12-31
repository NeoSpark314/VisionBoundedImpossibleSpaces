import type * as THREE from "three";
import type { GeometryBatcher } from "../core/geometryBatcher.js";
import { emitMasonryRelief, emitQuarryBacking, emitWallBaseShell, QUARRY_SETBACK, type WallLineEnd } from "../core/masonryRelief.js";
import type { WallBuildContext } from "../core/registry.js";
import {
  CORNICE_DEPTH,
  CORNICE_HEIGHT,
  PLINTH_DEPTH,
  PLINTH_HEIGHT,
  slotKeepOutRect,
  type MasonryReliefStyle,
  type WallKeepOutRect,
} from "../core/types.js";
import { hashStone } from "../core/quarryRock.js";
import { FACE_RIGHT, wallEndCorner } from "../core/wallCorners.js";

const CORNER_LEG = 0.075;

export function clearSpan(ctx: WallBuildContext): { width: number; centerX: number } {
  const width = Math.max(0.08, ctx.tileSize - ctx.insetL - ctx.insetR);
  const centerX = (ctx.insetL - ctx.insetR) * 0.5;
  return { width, centerX };
}

/** Shared seed along a straight wall line so straddling 3D stones match depth & tone across tiles. */
export function wallLineSeed(ctx: WallBuildContext): number {
  const lineCoord =
    ctx.cardinal === "N" || ctx.cardinal === "S" ? ctx.virtualCoord[1] : ctx.virtualCoord[0];
  const dirSalt =
    ctx.cardinal === "N" ? 1 : ctx.cardinal === "E" ? 2 : ctx.cardinal === "S" ? 3 : 4;
  return ctx.worldSeed * 31 + lineCoord * 131 + dirSalt * 19;
}

function wallLineEnd(ctx: WallBuildContext, side: -1 | 1): WallLineEnd | undefined {
  const tiles = ctx.lineEnds?.[side < 0 ? 0 : 1];
  if (tiles === undefined) return;
  const [x, y] = ctx.virtualCoord, [rx, ry] = FACE_RIGHT[ctx.cardinal];
  const end = [x + side * tiles * rx, y + side * tiles * ry] as const;
  return { tiles, corner: wallEndCorner(end, ctx.cardinal, side, ctx.tileSize, ctx.worldSeed) };
}

/** Width at each end of this face that belongs to a wrapping corner stone. Kits keep their own
 * posts, beams and jambs clear of it. */
export function cornerLegs(ctx: WallBuildContext): readonly [number, number] {
  return [ctx.lineEnds?.[0] === 0 ? CORNER_LEG : 0, ctx.lineEnds?.[1] === 0 ? CORNER_LEG : 0];
}

export function wallRelief(ctx: WallBuildContext): MasonryReliefStyle {
  return ctx.faceSeed % 3 === 0 ? "cracked_bond" : "running_bond";
}

/** Combine any gameplay-declared `ctx.slot` keep-out with kit-specific keep-out rectangles. */
export function collectWallKeepOuts(
  ctx: WallBuildContext,
  extra: readonly WallKeepOutRect[] = [],
  slotPadding = 0.012
): WallKeepOutRect[] {
  const out = [...extra];
  const slotRect = slotKeepOutRect(ctx.slot, slotPadding);
  if (slotRect) out.push(slotRect);
  return out;
}

/** Mortar bed between cut stones and whatever is set into the wall. It fills `area`, leaves
 * `opening` free and stands `proud` of the wall face. */
export function emitMortarBed(
  batcher: GeometryBatcher,
  ctx: WallBuildContext,
  deep: boolean,
  area: WallKeepOutRect,
  opening?: WallKeepOutRect,
  proud = 0.006
): void {
  const half = ctx.tileSize / 2;
  // Seat it on the recessed backing without reaching into the wall around the corner.
  const seat = deep ? Math.max(0, Math.min(QUARRY_SETBACK, half - Math.max(-area.minX, area.maxX) - 0.02)) : 0;
  const { minX, maxX, minY, maxY } = area;
  const pieces: WallKeepOutRect[] = opening ? [
    { minX, maxX, minY, maxY: opening.minY },
    { minX, maxX, minY: opening.maxY, maxY },
    { minX, maxX: opening.minX, minY: opening.minY, maxY: opening.maxY },
    { minX: opening.maxX, maxX, minY: opening.minY, maxY: opening.maxY },
  ] : [area];
  for (const p of pieces) {
    batcher.addBox(ctx.mats.stoneMortarBed, {
      cx: (p.minX + p.maxX) / 2, cy: (p.minY + p.maxY) / 2, cz: -half + (proud - seat) / 2,
      sx: p.maxX - p.minX, sy: p.maxY - p.minY, sz: proud + seat,
      omitBack: true, uvPhaseX: p.minX, uvPhaseY: p.minY, aoFront: 0.66, aoSide: 0.5,
    });
  }
}

/** Emit 5 strictly inward-facing cavity planes for any rectangular recessed wall opening. */
export function emitRecessedCavity(
  batcher: GeometryBatcher,
  sideMat: THREE.Material,
  trimMat: THREE.Material,
  backMat: THREE.Material,
  hw: number,
  yBot: number,
  yTop: number,
  zFace: number,
  depth: number
): void {
  const zBack = zFace - depth;
  const w = hw * 2;

  batcher.addFrontRect(backMat, -hw, hw, yBot, yTop, zBack, 0, 0, 1.0, 0.44, 0.56);

  batcher.addQuad(
    sideMat,
    [-hw, yBot, zFace],
    [-hw, yBot, zBack],
    [-hw, yTop, zBack],
    [-hw, yTop, zFace],
    [0, yBot],
    [depth, yBot],
    [depth, yTop],
    [0, yTop],
    [0.88, 0.88, 0.88],
    [0.46, 0.46, 0.46],
    [0.46, 0.46, 0.46],
    [0.88, 0.88, 0.88]
  );

  batcher.addQuad(
    sideMat,
    [hw, yBot, zBack],
    [hw, yBot, zFace],
    [hw, yTop, zFace],
    [hw, yTop, zBack],
    [0, yBot],
    [depth, yBot],
    [depth, yTop],
    [0, yTop],
    [0.46, 0.46, 0.46],
    [0.88, 0.88, 0.88],
    [0.88, 0.88, 0.88],
    [0.46, 0.46, 0.46]
  );

  batcher.addQuad(
    trimMat,
    [-hw, yTop, zBack],
    [hw, yTop, zBack],
    [hw, yTop, zFace],
    [-hw, yTop, zFace],
    [0, 0],
    [w, 0],
    [w, depth],
    [0, depth],
    [0.42, 0.42, 0.42],
    [0.42, 0.42, 0.42],
    [0.82, 0.82, 0.82],
    [0.82, 0.82, 0.82]
  );

  batcher.addQuad(
    trimMat,
    [-hw, yBot, zFace],
    [hw, yBot, zFace],
    [hw, yBot, zBack],
    [-hw, yBot, zBack],
    [0, 0],
    [w, 0],
    [w, depth],
    [0, depth],
    [0.9, 0.9, 0.9],
    [0.9, 0.9, 0.9],
    [0.46, 0.46, 0.46],
    [0.46, 0.46, 0.46]
  );
}

/**
 * Shared wall shell + 3D quarry masonry helper: uses deep recessed mortar backing whenever
 * `ctx.deepStone` is active and no gameplay `ctx.slot` requires a flat mount surface.
 */
export function emitWallMasonryShell(
  batcher: GeometryBatcher,
  ctx: WallBuildContext,
  opts: {
    readonly style: MasonryReliefStyle;
    readonly worldU0: number;
    readonly cutouts?: readonly WallKeepOutRect[];
    readonly keepOuts?: readonly WallKeepOutRect[];
    readonly insetL?: number;
    readonly insetR?: number;
  }
): boolean {
  const s = ctx.tileSize;
  const h = ctx.wallHeight;
  const cutouts = opts.cutouts ?? [];
  const keepOuts = opts.keepOuts ?? collectWallKeepOuts(ctx);
  const deepStone = Boolean(ctx.deepStone) && (!ctx.slot || ctx.slot.kind === "none");
  const deepEdgeL = deepStone && Boolean(ctx.deepEdgeL);
  const deepEdgeR = deepStone && Boolean(ctx.deepEdgeR);

  if (deepStone) {
    emitQuarryBacking(batcher, ctx.mats.stoneMortarBed, s, h, opts.worldU0, cutouts, deepEdgeL, deepEdgeR);
  } else {
    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, h, opts.worldU0, cutouts);
  }
  emitMasonryRelief(batcher, ctx.mats, {
    style: opts.style,
    deepStone,
    deepEdgeL,
    deepEdgeR,
    tileSize: s,
    yMin: PLINTH_HEIGHT,
    yMax: h - CORNICE_HEIGHT,
    insetL: opts.insetL ?? ctx.insetL,
    insetR: opts.insetR ?? ctx.insetR,
    endL: wallLineEnd(ctx, -1),
    endR: wallLineEnd(ctx, 1),
    worldU0: opts.worldU0,
    worldSeed: ctx.worldSeed,
    seed: wallLineSeed(ctx),
    keepOuts,
  });
  return deepStone;
}

/** Pass 3: plinth and cornice laid as separate worn blocks along the wall line. */
export function emitSocketTrimBands(
  batcher: GeometryBatcher,
  ctx: WallBuildContext,
  worldU0: number,
  useTimberCornice: boolean
): void {
  const h = ctx.wallHeight, half = ctx.tileSize / 2, zFace = -half;
  const left = -half + ctx.insetL, right = half - ctx.insetR;
  const phase = worldU0 + half, seed = wallLineSeed(ctx);
  // A corner is a joint too, so its blocks end there and the turn tile caps them.
  const lineL = ctx.lineEnds?.[0] === undefined ? -Infinity : -half - ctx.lineEnds[0] * ctx.tileSize;
  const lineR = ctx.lineEnds?.[1] === undefined ? Infinity : half + ctx.lineEnds[1] * ctx.tileSize;
  const band = (y0: number, y1: number, depth: number, timber: boolean, salt: number) => {
    const pitch = timber ? 1.1 : 0.37;
    const joint = (i: number) => (i + (hashStone(i, salt, seed) - 0.5) * 0.5) * pitch - phase;
    batcher.withClipWindows([{ left, right, bottom: y0, top: y1, axis: 1 }], () => {
      for (let i = Math.floor((left + phase) / pitch) - 1; joint(i) < right; i++) {
        const x0 = Math.max(lineL, joint(i)), x1 = Math.min(lineR, joint(i + 1));
        if (x1 <= left || x1 - x0 < 1e-4) continue;
        // Blocks have settled unevenly, except where a corner piece has to meet them.
        const settled = timber || x0 === lineL || x1 === lineR ? 0 : hashStone(i, salt + 3, seed);
        const drop = settled * 0.011 * (y0 === 0 ? 1 : 0), sz = depth - settled * 0.005;
        const shade = 0.86 + hashStone(i, salt + 1, seed) * 0.2;
        batcher.addBox(timber ? ctx.mats.timberWood : ctx.mats.trimStone, {
          cx: (x0 + x1) / 2, cy: (y0 + y1 - drop) / 2, cz: zFace + sz / 2,
          sx: x1 - x0, sy: y1 - y0 - drop, sz,
          uvPhaseX: x0 + phase + hashStone(i, salt + 2, seed), uvPhaseY: 0,
          alignVToLongest: timber, omitBack: true, tone: [shade, shade, shade],
          aoFront: 0.93, aoSide: 0.7, aoBack: 0.5,
        });
      }
    });
  };
  band(0, PLINTH_HEIGHT, PLINTH_DEPTH, false, 301);
  band(h - CORNICE_HEIGHT, h, CORNICE_DEPTH, useTimberCornice, 311);
}
