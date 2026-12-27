import type * as THREE from "three";
import type { GeometryBatcher } from "../core/geometryBatcher.js";
import type { WallBuildContext } from "../core/registry.js";
import {
  CORNICE_HEIGHT,
  PLINTH_HEIGHT,
  slotKeepOutRect,
  type DepthTier,
  type MasonryReliefStyle,
  type WallKeepOutRect,
} from "../core/types.js";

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

export function defaultReliefForTier(tier: DepthTier): MasonryReliefStyle {
  switch (tier) {
    case "deep":
      return "cracked_bond";
    case "damp":
      return "irregular_fieldstone";
    default:
      return "running_bond";
  }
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

/** Pass 3 — Plinth & cornice trimmed cleanly by `insetL`/`insetR` with omitted back-faces. */
export function emitSocketTrimBands(
  batcher: GeometryBatcher,
  ctx: WallBuildContext,
  worldU0: number,
  useTimberCornice: boolean
): void {
  const s = ctx.tileSize;
  const h = ctx.wallHeight;
  const zFace = -s / 2;
  const { width, centerX } = clearSpan(ctx);
  const uvX = worldU0 + ctx.insetL;

  batcher.addBox(ctx.mats.trimStone, {
    cx: centerX,
    cy: PLINTH_HEIGHT * 0.5,
    cz: zFace + 0.011,
    sx: width,
    sy: PLINTH_HEIGHT,
    sz: 0.022,
    metersPerRepeat: 1.0,
    uvPhaseX: uvX,
    uvPhaseY: 0,
    omitBack: true,
    aoFront: 0.92,
    aoSide: 0.84,
    aoBack: 0.64,
  });

  batcher.addBox(useTimberCornice ? ctx.mats.timberWood : ctx.mats.trimStone, {
    cx: centerX,
    cy: h - CORNICE_HEIGHT * 0.5,
    cz: zFace + 0.015,
    sx: width,
    sy: CORNICE_HEIGHT,
    sz: 0.03,
    metersPerRepeat: 1.0,
    uvPhaseX: uvX,
    uvPhaseY: 0,
    alignVToLongest: useTimberCornice,
    omitBack: true,
    aoFront: 0.94,
    aoSide: 0.85,
    aoBack: 0.65,
  });
}
