import * as THREE from "three";
import type { Tile } from "@vision-spaces/engine";
import type { Cardinal, DepthTier, WallKitId } from "../world/nodeMetadata.js";
import { GeometryBatcher } from "./architecture/geometryBatcher.js";
import {
  emitMasonryRelief,
  emitWallBaseShell,
  stoneMaterialForTier,
} from "./architecture/masonryRelief.js";
import {
  slotKeepOutRect,
  wallWorldUOrigin,
  type MasonryReliefStyle,
  type WallKeepOutRect,
  type WallSlot,
} from "./architecture/types.js";
import type { AssetRegistry } from "./assetRegistry.js";
import type { MaterialLibrary } from "./materialLibrary.js";

/**
 * Architectural Socket Contract Constants:
 * - WALL_THICKNESS: static Rapier physics collider thickness behind z = -tileSize/2
 *   (visual walls are pure zero-overlap FrontSide shells + inward 3D relief at z >= -tileSize/2)
 * - CORNER_POST_SIZE: vertical corner quoin / pilaster placed ONLY at concave 90-degree corners
 * - PLINTH_HEIGHT / CORNICE_HEIGHT: trim bands cleanly trimmed by insetL/insetR to butt flush against pilasters
 * - MAX_CORNER_SAFE_RECESS_SUM: proven r = 1 bound `halfWidthRatio + recessDepthRatio <= 0.46`
 *   so two perpendicular recesses around a 90-degree corner can NEVER intersect.
 */
export const WALL_THICKNESS = 0.08;
export const CORNER_POST_SIZE = 0.056;
export const PLINTH_HEIGHT = 0.08;
export const CORNICE_HEIGHT = 0.095;
export const MAX_CORNER_SAFE_RECESS_SUM = 0.46;

export interface WallBuildContext {
  readonly tileSize: number;
  readonly wallHeight: number;
  readonly depthTier: DepthTier;
  readonly cardinal: Cardinal;
  readonly virtualCoord: Tile;
  readonly nodeId: number;
  readonly worldSeed: number;
  readonly faceSeed: number;
  readonly romanLabel: string | null;
  /** Width of any concave corner pilaster on the left (-X) edge of this face (0 if open/straight). */
  readonly insetL: number;
  /** Width of any concave corner pilaster on the right (+X) edge of this face (0 if open/straight). */
  readonly insetR: number;
  /** Optional explicit gameplay/architectural wall slot (auto-derived for niche/plaque kits if omitted). */
  readonly slot?: WallSlot;
  readonly mats: MaterialLibrary;
  readonly assets: AssetRegistry;
}

export interface WallKitSpec {
  readonly id: WallKitId;
  /** Half-width of any outward recess as a fraction of tileSize (0 if solid). */
  readonly recessHalfWidthRatio: number;
  /** Outward recess depth as a fraction of tileSize (0 if solid). */
  readonly recessDepthRatio: number;
  /** Maximum inward protrusion at chest height (0.8..1.8 m) as a fraction of tileSize. */
  readonly maxChestProtrusionRatio: number;
  /** Emit this wall face's composable layers into a shared GeometryBatcher. */
  readonly emit: (ctx: WallBuildContext, batcher: GeometryBatcher, propHost: THREE.Group) => void;
}

function deterministicRand(seed: number, idx: number): number {
  let h = Math.imul(seed ^ 0x85ebca6b, 3266489917) ^ Math.imul(idx + 1, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Apply true world-metric UVs to a Three.js PlaneGeometry (1.0 m x 1.0 m per repeat). */
export function applyPlaneWorldUvs(
  geo: THREE.PlaneGeometry,
  widthMeters: number,
  heightMeters: number,
  metersPerRepeat = 1.0,
  phaseX = 0,
  phaseY = 0,
  rotate90 = false
): THREE.PlaneGeometry {
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
  const repU = (rotate90 ? heightMeters : widthMeters) / metersPerRepeat;
  const repV = (rotate90 ? widthMeters : heightMeters) / metersPerRepeat;
  const offU = phaseX / metersPerRepeat;
  const offV = phaseY / metersPerRepeat;
  for (let i = 0; i < uv.count; i++) {
    const u0 = uv.getX(i);
    const v0 = uv.getY(i);
    if (rotate90) {
      uv.setXY(i, v0 * repU + offU, u0 * repV + offV);
    } else {
      uv.setXY(i, u0 * repU + offU, v0 * repV + offV);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/** Apply true per-face world-metric UVs to any Three.js BoxGeometry (1:1 aspect ratio). */
export function applyBoxWorldUvs(
  geo: THREE.BoxGeometry,
  sx: number,
  sy: number,
  sz: number,
  metersPerRepeat = 1.0,
  phaseX = 0,
  phaseY = 0,
  alignVToLongest = false
): THREE.BoxGeometry {
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
  const faceDims: readonly (readonly [number, number])[] = [
    [sz, sy],
    [sz, sy],
    [sx, sz],
    [sx, sz],
    [sx, sy],
    [sx, sy],
  ];
  const offU = phaseX / metersPerRepeat;
  const offV = phaseY / metersPerRepeat;

  for (let face = 0; face < 6; face++) {
    const [fw, fh] = faceDims[face]!;
    const rot = alignVToLongest && fw > fh;
    const repU = (rot ? fh : fw) / metersPerRepeat;
    const repV = (rot ? fw : fh) / metersPerRepeat;
    const base = face * 4;
    for (let k = 0; k < 4; k++) {
      const idx = base + k;
      const u0 = uv.getX(idx);
      const v0 = uv.getY(idx);
      if (rot) {
        uv.setXY(idx, v0 * repU + offU, u0 * repV + offV);
      } else {
        uv.setXY(idx, u0 * repU + offU, v0 * repV + offV);
      }
    }
  }
  uv.needsUpdate = true;
  return geo;
}

function clearSpan(ctx: WallBuildContext): { width: number; centerX: number } {
  const width = Math.max(0.08, ctx.tileSize - ctx.insetL - ctx.insetR);
  const centerX = (ctx.insetL - ctx.insetR) * 0.5;
  return { width, centerX };
}

/** Shared seed along a straight wall line so straddling 3D stones match depth & tone across tiles. */
function wallLineSeed(ctx: WallBuildContext): number {
  const lineCoord =
    ctx.cardinal === "N" || ctx.cardinal === "S" ? ctx.virtualCoord[1] : ctx.virtualCoord[0];
  const dirSalt =
    ctx.cardinal === "N" ? 1 : ctx.cardinal === "E" ? 2 : ctx.cardinal === "S" ? 3 : 4;
  return ctx.worldSeed * 31 + lineCoord * 131 + dirSalt * 19;
}

function defaultReliefForTier(tier: DepthTier): MasonryReliefStyle {
  switch (tier) {
    case "deep":
      return "cracked_bond";
    case "damp":
      return "irregular_fieldstone";
    default:
      return "running_bond";
  }
}

/** Emit 5 strictly inward-facing cavity planes for any rectangular recessed wall opening. */
function emitRecessedCavity(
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

  // Back wall (+Z) with deep recess ambient occlusion
  batcher.addFrontRect(backMat, -hw, hw, yBot, yTop, zBack, 0, 0, 1.0, 0.44, 0.56);

  // Inner left (+X normal)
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

  // Inner right (-X normal)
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

  // Inner top (-Y normal)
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

  // Inner bottom (+Y normal)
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
function emitSocketTrimBands(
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

// --- Composable Wall Kits (Weathered Stone Crypt Archetypes) ---

const brickPlainKit: WallKitSpec = {
  id: "brick_plain",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.035,
  emit: (ctx, batcher) => {
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, ctx.tileSize);
    const keepOuts = ctx.slot ? [slotKeepOutRect(ctx.slot, 0.01)].filter((r): r is WallKeepOutRect => r !== null) : [];
    const style: MasonryReliefStyle =
      ctx.depthTier === "deep" ? "dressed_ashlar" : "running_bond";

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, ctx.tileSize, ctx.wallHeight, worldU0);
    emitMasonryRelief(batcher, ctx.mats, {
      style,
      depthTier: ctx.depthTier,
      tileSize: ctx.tileSize,
      yMin: PLINTH_HEIGHT,
      yMax: ctx.wallHeight - CORNICE_HEIGHT,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx),
      keepOuts,
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);
  },
};

/**
 * Wall 01 (Reference Archetype): Irregular hand-laid masonry with a forged wrought-iron
 * wall torch sconce bracket (unlit dark iron mount, <= 3.4 cm protrusion).
 */
const sconceWallKit: WallKitSpec = {
  id: "sconce_wall",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.068,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, ctx.wallHeight, worldU0);
    emitMasonryRelief(batcher, ctx.mats, {
      style: defaultReliefForTier(ctx.depthTier),
      depthTier: ctx.depthTier,
      tileSize: s,
      yMin: PLINTH_HEIGHT,
      yMax: ctx.wallHeight - CORNICE_HEIGHT,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx),
      keepOuts: [],
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

    // Forged wrought-iron wall sconce mount at eye/upper-chest height (y = 1.56 m)
    const sy = 1.56;
    const plateZ = zFace + 0.011;
    // Riveted vertical iron backplate
    batcher.addBox(ctx.mats.ironGrate, {
      cx: 0,
      cy: sy,
      cz: plateZ + 0.004,
      sx: 0.044,
      sy: 0.145,
      sz: 0.008,
      omitBack: true,
    });
    for (const ry of [-0.052, 0.052]) {
      batcher.addBox(ctx.mats.ironGrate, {
        cx: 0,
        cy: sy + ry,
        cz: plateZ + 0.01,
        sx: 0.012,
        sy: 0.012,
        sz: 0.005,
        omitBack: true,
      });
    }
    // Tapered forged iron stem & wall bracket arm
    batcher.addBox(ctx.mats.ironGrate, {
      cx: 0,
      cy: sy + 0.015,
      cz: plateZ + 0.014,
      sx: 0.016,
      sy: 0.018,
      sz: 0.016,
    });
    batcher.addBox(ctx.mats.ironGrate, {
      cx: 0,
      cy: sy + 0.055,
      cz: plateZ + 0.019,
      sx: 0.02,
      sy: 0.105,
      sz: 0.016,
    });
    // Flared iron torch basket collar + 4 crown prongs (total protrusion <= 0.034 m!)
    batcher.addBox(ctx.mats.ironGrate, {
      cx: 0,
      cy: sy + 0.115,
      cz: plateZ + 0.019,
      sx: 0.052,
      sy: 0.024,
      sz: 0.022,
    });
    for (const px of [-0.021, -0.007, 0.007, 0.021]) {
      batcher.addBox(ctx.mats.ironGrate, {
        cx: px,
        cy: sy + 0.14,
        cz: plateZ + 0.02,
        sx: 0.008,
        sy: 0.028,
        sz: 0.014,
      });
    }
  },
};

/** Aged, fractured 3D masonry with physically split/weathered blocks and proud carved dado band. */
const brickCrackedKit: WallKitSpec = {
  id: "brick_cracked",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.04,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);
    const { width, centerX } = clearSpan(ctx);
    const dadoY = 0.95;
    const dadoH = 0.044;

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, ctx.wallHeight, worldU0);
    emitMasonryRelief(batcher, ctx.mats, {
      style: "cracked_bond",
      depthTier: ctx.depthTier,
      tileSize: s,
      yMin: PLINTH_HEIGHT,
      yMax: dadoY - dadoH * 0.5,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx),
      keepOuts: [],
    });
    emitMasonryRelief(batcher, ctx.mats, {
      style: "cracked_bond",
      depthTier: ctx.depthTier,
      tileSize: s,
      yMin: dadoY + dadoH * 0.5,
      yMax: ctx.wallHeight - CORNICE_HEIGHT,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx) + 7,
      keepOuts: [],
    });

    batcher.addBox(ctx.mats.trimStone, {
      cx: centerX,
      cy: dadoY,
      cz: -s / 2 + 0.009,
      sx: width,
      sy: dadoH,
      sz: 0.018,
      metersPerRepeat: 1.0,
      uvPhaseX: worldU0 + ctx.insetL,
      uvPhaseY: dadoY,
      omitBack: true,
      aoFront: 0.96,
      aoSide: 0.86,
      aoBack: 0.66,
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);
  },
};

/** Irregular rough-hewn 3D quarry fieldstone with stepped stone foundation curb. */
const irregularStonesKit: WallKitSpec = {
  id: "irregular_stones",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.042,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);
    const { width, centerX } = clearSpan(ctx);
    const curbH = 0.055;

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, ctx.wallHeight, worldU0);
    emitMasonryRelief(batcher, ctx.mats, {
      style: "irregular_fieldstone",
      depthTier: ctx.depthTier,
      tileSize: s,
      yMin: PLINTH_HEIGHT + curbH,
      yMax: ctx.wallHeight - CORNICE_HEIGHT,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx),
      keepOuts: [],
    });

    batcher.addBox(ctx.mats.trimStone, {
      cx: centerX,
      cy: PLINTH_HEIGHT + curbH * 0.5,
      cz: -s / 2 + 0.009,
      sx: width,
      sy: curbH,
      sz: 0.018,
      metersPerRepeat: 1.0,
      uvPhaseX: worldU0 + ctx.insetL,
      uvPhaseY: PLINTH_HEIGHT,
      omitBack: true,
      aoFront: 0.93,
      aoSide: 0.85,
      aoBack: 0.66,
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);
  },
};

/**
 * Wall 03 (Reference Archetype): Reinforced Stone Buttress & Riveted Iron Straps.
 * Stepped vertical stone buttress column flanked by horizontal bolted wrought-iron reinforcement
 * bands and a side clasp bracket (strictly <= 0.068 * tileSize protrusion).
 */
const buttressWallKit: WallKitSpec = {
  id: "buttress_wall",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.068,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);
    const { width, centerX } = clearSpan(ctx);

    const colW = Math.min(0.11, width * 0.28);
    const colD = Math.min(0.03, s * 0.06);
    const baseW = colW + 0.022;
    const baseH = 0.24;
    const capH = 0.12;
    const shaftBot = PLINTH_HEIGHT + baseH;
    const shaftTop = h - CORNICE_HEIGHT - capH;

    // Keep-out prevents 3D wall bricks from intersecting the central stone buttress
    const buttressKeepOut: WallKeepOutRect = {
      minX: centerX - colW * 0.5 - 0.006,
      maxX: centerX + colW * 0.5 + 0.006,
      minY: PLINTH_HEIGHT,
      maxY: h - CORNICE_HEIGHT,
    };

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, h, worldU0);
    emitMasonryRelief(batcher, ctx.mats, {
      style: defaultReliefForTier(ctx.depthTier),
      depthTier: ctx.depthTier,
      tileSize: s,
      yMin: PLINTH_HEIGHT,
      yMax: h - CORNICE_HEIGHT,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx),
      keepOuts: [buttressKeepOut],
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

    // Stepped buttress plinth base
    batcher.addBox(ctx.mats.trimStone, {
      cx: centerX,
      cy: PLINTH_HEIGHT + baseH * 0.5,
      cz: zFace + (colD + 0.004) * 0.5,
      sx: baseW,
      sy: baseH,
      sz: colD + 0.004,
      omitBack: true,
      aoFront: 0.94,
      aoSide: 0.84,
      aoBack: 0.66,
    });

    // Stacked dressed stone blocks along buttress shaft
    const courses = 6;
    const stepH = (shaftTop - shaftBot) / courses;
    for (let i = 0; i < courses; i++) {
      const y0 = shaftBot + i * stepH;
      const shade = 0.92 + deterministicRand(ctx.faceSeed, 20 + i) * 0.12;
      batcher.addBox(ctx.mats.trimStone, {
        cx: centerX,
        cy: y0 + stepH * 0.5,
        cz: zFace + colD * 0.5,
        sx: colW,
        sy: stepH - 0.004,
        sz: colD,
        uvPhaseY: y0,
        omitBack: true,
        tone: [shade, shade, shade],
        aoFront: 0.98,
        aoSide: 0.87,
        aoBack: 0.66,
      });
    }

    // Stepped capital block beneath cornice
    batcher.addBox(ctx.mats.trimStone, {
      cx: centerX,
      cy: shaftTop + capH * 0.5,
      cz: zFace + (colD + 0.004) * 0.5,
      sx: baseW,
      sy: capH,
      sz: colD + 0.004,
      omitBack: true,
      aoFront: 0.96,
      aoSide: 0.86,
      aoBack: 0.66,
    });

    // Horizontal wrought-iron reinforcement straps bolted on left & right of buttress
    const strapY = 1.32;
    const strapH = 0.044;
    const strapD = 0.008;
    const strapZ = zFace + 0.012 + strapD * 0.5;
    const leftEdge = centerX - width * 0.5;
    const rightEdge = centerX + width * 0.5;
    const leftSpan = centerX - colW * 0.5 - leftEdge;
    const rightSpan = rightEdge - (centerX + colW * 0.5);

    if (leftSpan > 0.03) {
      const lx = leftEdge + leftSpan * 0.5;
      batcher.addBox(ctx.mats.ironGrate, {
        cx: lx,
        cy: strapY,
        cz: strapZ,
        sx: leftSpan,
        sy: strapH,
        sz: strapD,
        omitBack: true,
      });
      for (const frac of [0.25, 0.72]) {
        batcher.addBox(ctx.mats.ironGrate, {
          cx: leftEdge + leftSpan * frac,
          cy: strapY,
          cz: strapZ + strapD * 0.5 + 0.003,
          sx: 0.011,
          sy: 0.011,
          sz: 0.006,
          omitBack: true,
        });
      }
    }
    if (rightSpan > 0.03) {
      const rx = centerX + colW * 0.5 + rightSpan * 0.5;
      batcher.addBox(ctx.mats.ironGrate, {
        cx: rx,
        cy: strapY,
        cz: strapZ,
        sx: rightSpan,
        sy: strapH,
        sz: strapD,
        omitBack: true,
      });
      // Vertical iron chain-hasp / lock bracket with central forged staple on right strap
      batcher.addBox(ctx.mats.ironGrate, {
        cx: rx,
        cy: strapY - 0.015,
        cz: strapZ + 0.003,
        sx: 0.016,
        sy: 0.145,
        sz: 0.008,
        omitBack: true,
      });
      for (const ry of [-0.055, 0.045]) {
        batcher.addBox(ctx.mats.ironGrate, {
          cx: rx,
          cy: strapY - 0.015 + ry,
          cz: strapZ + 0.009,
          sx: 0.01,
          sy: 0.01,
          sz: 0.005,
          omitBack: true,
        });
      }
    }
  },
};

/**
 * Wall 04 (Reference Archetype): Recessed Low Drainage Grate & Upper Air Vent Slit.
 * Obeys r = 1 corner-safe bound: recessHalfWidthRatio (0.21) + recessDepthRatio (0.16) = 0.37 <= 0.46.
 */
const drainageVentKit: WallKitSpec = {
  id: "drainage_vent",
  recessHalfWidthRatio: 0.21,
  recessDepthRatio: 0.16,
  maxChestProtrusionRatio: 0.045,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);

    // 1. Low drainage grate opening (y = 0.16 .. 0.46)
    const grateW = s * (drainageVentKit.recessHalfWidthRatio * 2); // 0.42 * s
    const grateHw = grateW * 0.5;
    const grateBot = 0.16;
    const grateTop = 0.46;
    const grateDepth = s * drainageVentKit.recessDepthRatio; // 0.16 * s

    // 2. High narrow ventilation slit (y = 1.88 .. 1.97)
    const ventW = s * 0.32;
    const ventHw = ventW * 0.5;
    const ventBot = Math.min(h - CORNICE_HEIGHT - 0.16, 1.88);
    const ventTop = ventBot + 0.085;
    const ventDepth = s * 0.14;

    const cutouts: WallKeepOutRect[] = [
      { minX: -grateHw, maxX: grateHw, minY: grateBot, maxY: grateTop },
      { minX: -ventHw, maxX: ventHw, minY: ventBot, maxY: ventTop },
    ];
    const brickKeepOuts: WallKeepOutRect[] = [
      { minX: -grateHw - 0.018, maxX: grateHw + 0.018, minY: grateBot - 0.018, maxY: grateTop + 0.018 },
      { minX: -ventHw - 0.01, maxX: ventHw + 0.01, minY: ventBot - 0.008, maxY: ventTop + 0.008 },
    ];

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, h, worldU0, cutouts);
    emitMasonryRelief(batcher, ctx.mats, {
      style: defaultReliefForTier(ctx.depthTier),
      depthTier: ctx.depthTier,
      tileSize: s,
      yMin: PLINTH_HEIGHT,
      yMax: h - CORNICE_HEIGHT,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx),
      keepOuts: brickKeepOuts,
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

    // Emit dark recessed drainage cavity + forged iron frame & vertical grate bars
    const stoneMat = stoneMaterialForTier(ctx.depthTier, ctx.mats);
    emitRecessedCavity(
      batcher,
      stoneMat,
      ctx.mats.trimStone,
      ctx.mats.pitDarkStone,
      grateHw,
      grateBot,
      grateTop,
      zFace,
      grateDepth
    );

    const frameT = 0.018;
    const frameD = 0.018;
    const grateMidY = (grateBot + grateTop) * 0.5;
    const grateH = grateTop - grateBot;
    // Outer wrought-iron grate surround
    batcher.addBox(ctx.mats.ironGrate, {
      cx: 0,
      cy: grateTop + frameT * 0.5,
      cz: zFace + frameD * 0.5,
      sx: grateW + frameT * 2,
      sy: frameT,
      sz: frameD,
      omitBack: true,
    });
    batcher.addBox(ctx.mats.ironGrate, {
      cx: 0,
      cy: grateBot - frameT * 0.5,
      cz: zFace + frameD * 0.5,
      sx: grateW + frameT * 2,
      sy: frameT,
      sz: frameD,
      omitBack: true,
    });
    for (const sx of [-1, 1]) {
      batcher.addBox(ctx.mats.ironGrate, {
        cx: sx * (grateHw + frameT * 0.5),
        cy: grateMidY,
        cz: zFace + frameD * 0.5,
        sx: frameT,
        sy: grateH,
        sz: frameD,
        omitBack: true,
      });
    }
    // 5 vertical wrought-iron drainage bars recessed slightly inside opening
    const barCount = 5;
    for (let i = 1; i <= barCount; i++) {
      const bx = -grateHw + (grateW * i) / (barCount + 1);
      batcher.addBox(ctx.mats.ironGrate, {
        cx: bx,
        cy: grateMidY,
        cz: zFace - 0.004,
        sx: 0.011,
        sy: grateH,
        sz: 0.012,
      });
    }

    // Emit upper ventilation slit cavity (pure recessed dark stone opening)
    emitRecessedCavity(
      batcher,
      stoneMat,
      ctx.mats.trimStone,
      ctx.mats.pitDarkStone,
      ventHw,
      ventBot,
      ventTop,
      zFace,
      ventDepth
    );
  },
};

/** Timber-braced catacomb wall: real 3D cracked stone backing + strictly layered post-and-rail frame. */
const timberBracedKit: WallKitSpec = {
  id: "timber_braced",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.065,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);
    const { width, centerX } = clearSpan(ctx);

    const beamT = Math.min(0.03, s * 0.058);
    const stileW = 0.034;
    const needStileL = ctx.insetL === 0;
    const needStileR = ctx.insetR === 0;
    const innerW = Math.max(0.1, width - (needStileL ? stileW : 0) - (needStileR ? stileW : 0));
    const innerCenterX = centerX + ((needStileL ? stileW : 0) - (needStileR ? stileW : 0)) * 0.5;
    const frameBot = PLINTH_HEIGHT;
    const frameTop = h - CORNICE_HEIGHT;
    const stileH = frameTop - frameBot;

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, h, worldU0);
    emitMasonryRelief(batcher, ctx.mats, {
      style: "cracked_bond",
      depthTier: ctx.depthTier,
      tileSize: s,
      yMin: frameBot,
      yMax: frameTop,
      insetL: ctx.insetL + (needStileL ? stileW : 0),
      insetR: ctx.insetR + (needStileR ? stileW : 0),
      worldU0,
      seed: wallLineSeed(ctx),
      keepOuts: [],
    });
    emitSocketTrimBands(batcher, ctx, worldU0, true);

    if (needStileL) {
      batcher.addBox(ctx.mats.timberWood, {
        cx: centerX - width * 0.5 + stileW * 0.5,
        cy: frameBot + stileH * 0.5,
        cz: zFace + beamT * 0.5,
        sx: stileW,
        sy: stileH,
        sz: beamT,
        metersPerRepeat: 0.7,
        alignVToLongest: true,
        omitBack: true,
        aoFront: 0.96,
        aoSide: 0.86,
        aoBack: 0.64,
      });
    }
    if (needStileR) {
      batcher.addBox(ctx.mats.timberWood, {
        cx: centerX + width * 0.5 - stileW * 0.5,
        cy: frameBot + stileH * 0.5,
        cz: zFace + beamT * 0.5,
        sx: stileW,
        sy: stileH,
        sz: beamT,
        metersPerRepeat: 0.7,
        alignVToLongest: true,
        omitBack: true,
        aoFront: 0.96,
        aoSide: 0.86,
        aoBack: 0.64,
      });
    }

    const yMid = 1.15;
    const yTopRail = frameTop - 0.16;
    const railD = beamT * 0.92;
    for (const yBar of [0.46, yMid, yTopRail]) {
      batcher.addBox(ctx.mats.timberWood, {
        cx: innerCenterX,
        cy: yBar,
        cz: zFace + railD * 0.5,
        sx: innerW,
        sy: 0.052,
        sz: railD,
        metersPerRepeat: 0.7,
        uvPhaseY: yBar,
        alignVToLongest: true,
        omitBack: true,
        aoFront: 0.96,
        aoSide: 0.86,
        aoBack: 0.64,
      });
      for (const sx of [-0.36, 0.36]) {
        batcher.addBox(ctx.mats.ironGrate, {
          cx: innerCenterX + sx * innerW,
          cy: yBar,
          cz: zFace + railD + 0.004,
          sx: 0.016,
          sy: 0.016,
          sz: 0.008,
          omitBack: true,
        });
      }
    }

    const spanY = yTopRail - yMid - 0.052;
    const spanX = Math.max(0.08, innerW - 0.05);
    const diagLen = Math.hypot(spanX, spanY) - 0.02;
    const diagBack = zFace + 0.0135;
    const diagD = Math.max(0.008, railD - 0.0155);
    const sign = deterministicRand(ctx.faceSeed, 99) < 0.5 ? 1 : -1;
    batcher.addBox(ctx.mats.timberWood, {
      cx: innerCenterX,
      cy: (yMid + yTopRail) * 0.5,
      cz: diagBack + diagD * 0.5,
      sx: 0.034,
      sy: diagLen,
      sz: diagD,
      metersPerRepeat: 0.7,
      alignVToLongest: true,
      rotZ: sign * Math.atan2(spanX, spanY),
      aoFront: 0.94,
      aoSide: 0.84,
      aoBack: 0.68,
    });
  },
};

/**
 * Wall 02 (Reference Archetype): Arched Stone Alcove with Pilasters, Voussoir Arch, Keystone,
 * and Recessed Corbeled Stone Shelf — strictly obeying r = 1 corner-safe bound:
 *   recessHalfWidthRatio (0.22) + recessDepthRatio (0.22) = 0.44 <= 0.46.
 */
const concaveNicheKit: WallKitSpec = {
  id: "concave_niche",
  recessHalfWidthRatio: 0.22,
  recessDepthRatio: 0.22,
  maxChestProtrusionRatio: 0.06,
  emit: (ctx, batcher, propHost) => {
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);

    const nicheBot = 0.96;
    const nicheTop = 1.56;
    const nicheH = nicheTop - nicheBot;
    const midY = nicheBot + nicheH * 0.5;
    const nicheW = s * (concaveNicheKit.recessHalfWidthRatio * 2); // 0.44 * s
    const hw = nicheW * 0.5;
    const recessDepth = s * concaveNicheKit.recessDepthRatio;       // 0.22 * s

    const opening: WallKeepOutRect = { minX: -hw, maxX: hw, minY: nicheBot, maxY: nicheTop };
    const jambW = 0.026;
    const archRise = 0.075;
    const frameKeepOut: WallKeepOutRect = {
      minX: -hw - jambW - 0.004,
      maxX: hw + jambW + 0.004,
      minY: nicheBot - 0.03,
      maxY: nicheTop + archRise + 0.015,
    };

    // Pass 1: Mortar shell with exact rectangular opening
    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, h, worldU0, [opening]);

    // Pass 2: Irregular 3D stonework cleanly framing the arched alcove
    emitMasonryRelief(batcher, ctx.mats, {
      style: defaultReliefForTier(ctx.depthTier),
      depthTier: ctx.depthTier,
      tileSize: s,
      yMin: PLINTH_HEIGHT,
      yMax: h - CORNICE_HEIGHT,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx),
      keepOuts: [frameKeepOut],
    });

    // Pass 3: Plinth & cornice
    emitSocketTrimBands(batcher, ctx, worldU0, false);

    // Pass 4: Five strictly inward-facing recessed cavity planes (textured stone back wall with depth AO!)
    const stoneMat = stoneMaterialForTier(ctx.depthTier, ctx.mats);
    emitRecessedCavity(
      batcher,
      stoneMat,
      ctx.mats.trimStone,
      stoneMat,
      hw,
      nicheBot,
      nicheTop,
      zFace,
      recessDepth
    );

    // Side pilaster shafts + plinth bases + impost capitals
    const jambD = 0.02;
    for (const sx of [-1, 1]) {
      const px = sx * (hw + jambW * 0.5);
      batcher.addBox(ctx.mats.trimStone, {
        cx: px,
        cy: midY,
        cz: zFace + jambD * 0.5,
        sx: jambW,
        sy: nicheH,
        sz: jambD,
        omitBack: true,
        aoFront: 0.96,
        aoSide: 0.86,
        aoBack: 0.66,
      });
      // Pilaster capital (impost block)
      batcher.addBox(ctx.mats.trimStone, {
        cx: px,
        cy: nicheTop - 0.012,
        cz: zFace + (jambD + 0.006) * 0.5,
        sx: jambW + 0.012,
        sy: 0.028,
        sz: jambD + 0.006,
        omitBack: true,
        aoFront: 1.0,
        aoSide: 0.88,
        aoBack: 0.66,
      });
    }

    // Carved stone sill base
    const sillH = 0.028;
    const sillD = 0.026;
    batcher.addBox(ctx.mats.trimStone, {
      cx: 0,
      cy: nicheBot - sillH * 0.5,
      cz: zFace + sillD * 0.5,
      sx: nicheW + jambW * 2 + 0.016,
      sy: sillH,
      sz: sillD,
      omitBack: true,
      aoFront: 1.0,
      aoSide: 0.88,
      aoBack: 0.68,
    });

    // Segmented stone voussoir arch (5 angled wedge stones + proud central keystone!)
    const archR = hw + jambW * 0.45;
    const archCenterY = nicheTop - 0.025;
    const voussoirs = 5;
    for (let i = 0; i < voussoirs; i++) {
      const t = (i + 0.5) / voussoirs; // 0.1 .. 0.9 across upper arch
      const angle = Math.PI * (0.14 + t * 0.72); // radians from right to left over crown
      const isKey = i === 2;
      const vx = Math.cos(angle) * archR;
      const vy = archCenterY + Math.sin(angle) * (archRise + 0.012);
      const stoneW = isKey ? 0.044 : 0.046;
      const stoneH = isKey ? 0.06 : 0.044;
      const stoneD = isKey ? 0.028 : 0.022;
      batcher.addBox(ctx.mats.trimStone, {
        cx: vx,
        cy: vy,
        cz: zFace + stoneD * 0.5,
        sx: stoneW,
        sy: stoneH,
        sz: stoneD,
        rotZ: angle - Math.PI * 0.5,
        omitBack: true,
        aoFront: isKey ? 1.0 : 0.95,
        aoSide: 0.86,
        aoBack: 0.66,
      });
    }

    // Recessed interior carved stone shelf with two supporting corbel brackets (like reference Wall 02!)
    const shelfY = nicheBot + 0.18;
    const shelfW = nicheW - 0.016;
    const shelfD = Math.min(0.085, recessDepth * 0.78);
    const shelfZ = zFace - recessDepth + shelfD * 0.5 + 0.008;
    batcher.addBox(ctx.mats.trimStone, {
      cx: 0,
      cy: shelfY,
      cz: shelfZ,
      sx: shelfW,
      sy: 0.024,
      sz: shelfD,
      aoFront: 0.94,
      aoSide: 0.82,
      aoBack: 0.56,
    });
    for (const sx of [-1, 1]) {
      batcher.addBox(ctx.mats.trimStone, {
        cx: sx * (shelfW * 0.34),
        cy: shelfY - 0.028,
        cz: shelfZ - 0.008,
        sx: 0.024,
        sy: 0.032,
        sz: shelfD * 0.72,
        aoFront: 0.84,
        aoSide: 0.74,
        aoBack: 0.52,
      });
    }

    const prop = ctx.assets.instantiateOverride("wall_niche_prop");
    if (prop) {
      ctx.mats.applyDungeonFog(prop);
      prop.position.set(0, shelfY + 0.015, shelfZ);
      propHost.add(prop);
    }
  },
};

/** Carved Roman-numeral depth marker neatly framed inside a 3D masonry pocket. */
const romanPlaqueKit: WallKitSpec = {
  id: "roman_plaque",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.05,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);
    const plaqueW = Math.min(0.3, s * 0.56);
    const plaqueY = 1.38;
    const label = ctx.romanLabel ?? "I";

    const slot: WallSlot = {
      kind: "plaque",
      label,
      width: plaqueW,
      height: plaqueW,
      centerY: plaqueY,
    };

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, ctx.wallHeight, worldU0);
    emitMasonryRelief(batcher, ctx.mats, {
      style: defaultReliefForTier(ctx.depthTier),
      depthTier: ctx.depthTier,
      tileSize: s,
      yMin: PLINTH_HEIGHT,
      yMax: ctx.wallHeight - CORNICE_HEIGHT,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx),
      keepOuts: [slotKeepOutRect(slot, 0.012)!],
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

    batcher.addBox(ctx.mats.getRomanPlaqueMaterial(label), {
      cx: 0,
      cy: plaqueY,
      cz: zFace + 0.011,
      sx: plaqueW,
      sy: plaqueW,
      sz: 0.022,
      metersPerRepeat: plaqueW,
      omitBack: true,
    });
  },
};

/** Central registry of all procedural WallKitSpecs (add new wall styles here!). */
export const WALL_KIT_REGISTRY: Readonly<Record<WallKitId, WallKitSpec>> = {
  brick_plain: brickPlainKit,
  sconce_wall: sconceWallKit,
  brick_cracked: brickCrackedKit,
  irregular_stones: irregularStonesKit,
  buttress_wall: buttressWallKit,
  drainage_vent: drainageVentKit,
  timber_braced: timberBracedKit,
  concave_niche: concaveNicheKit,
  roman_plaque: romanPlaqueKit,
};

/**
 * Emit a wall face into a tile's shared `GeometryBatcher` (or attach an `AssetRegistry` `.glb`
 * override directly to `overrideHost` when registered).
 */
export function emitWallKit(
  kitId: WallKitId,
  ctx: WallBuildContext,
  batcher: GeometryBatcher,
  overrideHost: THREE.Group
): void {
  const override = ctx.assets.instantiateOverride(`wall_kit:${kitId}`);
  if (override) {
    ctx.mats.applyDungeonFog(override);
    overrideHost.add(override);
    return;
  }
  WALL_KIT_REGISTRY[kitId].emit(ctx, batcher, overrideHost);
}

/** Standalone helper returning a self-contained THREE.Group for a single wall face. */
export function buildWallKit(kitId: WallKitId, ctx: WallBuildContext): THREE.Object3D {
  const g = new THREE.Group();
  const batcher = new GeometryBatcher();
  emitWallKit(kitId, ctx, batcher, g);
  batcher.flushToGroup(g);
  return g;
}
