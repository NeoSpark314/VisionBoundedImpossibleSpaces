import type * as THREE from "three";
import type { GeometryBatcher } from "../core/geometryBatcher.js";
import { emitMasonryRelief, emitQuarryBacking, emitWallBaseShell, type WallLineEnd } from "../core/masonryRelief.js";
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
    cz: zFace + PLINTH_DEPTH / 2,
    sx: width,
    sy: PLINTH_HEIGHT,
    sz: PLINTH_DEPTH,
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
    cz: zFace + CORNICE_DEPTH / 2,
    sx: width,
    sy: CORNICE_HEIGHT,
    sz: CORNICE_DEPTH,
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
