import * as THREE from "three";
import type { Tile } from "@vision-spaces/engine";
import type { BiomeId, Cardinal, WallKitId } from "../world/nodeMetadata.js";
import { GeometryBatcher } from "./architecture/geometryBatcher.js";
import {
  emitMasonryRelief,
  emitWallBaseShell,
  stoneMaterialForBiome,
} from "./architecture/masonryRelief.js";
import {
  slotKeepOutRect,
  wallWorldUOrigin,
  type MasonryReliefStyle,
  type WallSlot,
} from "./architecture/types.js";
import type { AssetRegistry } from "./assetRegistry.js";
import type { MaterialLibrary } from "./materialLibrary.js";

/**
 * Architectural Socket Contract Constants:
 * - WALL_THICKNESS: static Rapier physics collider thickness behind z = -tileSize/2
 *   (visual walls are pure zero-overlap FrontSide shells + inward 3D relief at z >= -tileSize/2)
 * - CORNER_POST_SIZE: vertical corner pilaster / quoin column placed ONLY at concave 90-degree corners
 * - PLINTH_HEIGHT / CORNICE_HEIGHT: trim bands cleanly trimmed by insetL/insetR to butt flush against pilasters
 * - MAX_CORNER_SAFE_RECESS_SUM: proven r = 1 bound `halfWidthRatio + recessDepthRatio <= 0.46`
 *   so two perpendicular niches around a 90-degree corner can NEVER intersect.
 */
export const WALL_THICKNESS = 0.08;
export const CORNER_POST_SIZE = 0.056;
export const PLINTH_HEIGHT = 0.08;
export const CORNICE_HEIGHT = 0.095;
export const MAX_CORNER_SAFE_RECESS_SUM = 0.46;

export interface WallBuildContext {
  readonly tileSize: number;
  readonly wallHeight: number;
  readonly biome: BiomeId;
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

/**
 * Apply true world-metric UVs to a Three.js PlaneGeometry (1.0 m x 1.0 m per repeat, zero stretching).
 */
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

/**
 * Apply true per-face world-metric UVs to any Three.js BoxGeometry so every face (+-X, +-Y, +-Z)
 * samples 1.0 m x 1.0 m textures at 1:1 physical aspect ratio with zero stretching.
 */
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

/** Compute clear horizontal span & center X after trimming for concave corner pilasters. */
function clearSpan(ctx: WallBuildContext): { width: number; centerX: number } {
  const width = Math.max(0.08, ctx.tileSize - ctx.insetL - ctx.insetR);
  const centerX = (ctx.insetL - ctx.insetR) * 0.5;
  return { width, centerX };
}

/**
 * Seed shared across all tiles along the same straight corridor/room wall line so bricks
 * straddling a tile seam receive the EXACT same depth, split, and quarry tone on both sides!
 */
function wallLineSeed(ctx: WallBuildContext): number {
  const lineCoord =
    ctx.cardinal === "N" || ctx.cardinal === "S" ? ctx.virtualCoord[1] : ctx.virtualCoord[0];
  const dirSalt =
    ctx.cardinal === "N" ? 1 : ctx.cardinal === "E" ? 2 : ctx.cardinal === "S" ? 3 : 4;
  return ctx.worldSeed * 31 + lineCoord * 131 + dirSalt * 19;
}

function defaultReliefForBiome(biome: BiomeId): MasonryReliefStyle {
  switch (biome) {
    case "ancient_sanctum":
      return "dressed_ashlar";
    case "mossy_cistern":
      return "irregular_fieldstone";
    case "timber_catacombs":
      return "cracked_bond";
    default:
      return "running_bond";
  }
}

/**
 * Pass 3 — Floor plinth & ceiling cornice trimmed cleanly by `insetL`/`insetR` so they butt
 * flush against concave corner pilasters with zero overlap and omitted hidden back-faces.
 */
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

  // Floor baseboard plinth (0 .. PLINTH_HEIGHT), proud of wall + 3D stone courses (+0.022 m)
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
    aoFront: 0.96,
    aoSide: 0.88,
    aoBack: 0.68,
  });

  // Ceiling cornice / timber header beam (h - CORNICE_HEIGHT .. h), proud at +0.030 m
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
    aoFront: 0.95,
    aoSide: 0.86,
    aoBack: 0.66,
  });
}

// --- Composable Kit Builders (Shell + 3D Macro Relief + Trim + Slot Insert) ---

const brickPlainKit: WallKitSpec = {
  id: "brick_plain",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.035,
  emit: (ctx, batcher) => {
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, ctx.tileSize);
    const keepOut = ctx.slot ? slotKeepOutRect(ctx.slot, 0.01) : null;
    const style: MasonryReliefStyle =
      ctx.biome === "ancient_sanctum" ? "dressed_ashlar" : "running_bond";

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, ctx.tileSize, ctx.wallHeight, worldU0, null);
    emitMasonryRelief(batcher, ctx.mats, {
      style,
      biome: ctx.biome,
      tileSize: ctx.tileSize,
      yMin: PLINTH_HEIGHT,
      yMax: ctx.wallHeight - CORNICE_HEIGHT,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx),
      keepOut,
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);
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
    const keepOut = ctx.slot ? slotKeepOutRect(ctx.slot, 0.01) : null;

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, ctx.wallHeight, worldU0, null);
    // Split 3D masonry cleanly below & above dado band -> zero overlap between stones and dado!
    emitMasonryRelief(batcher, ctx.mats, {
      style: "cracked_bond",
      biome: ctx.biome,
      tileSize: s,
      yMin: PLINTH_HEIGHT,
      yMax: dadoY - dadoH * 0.5,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx),
      keepOut,
    });
    emitMasonryRelief(batcher, ctx.mats, {
      style: "cracked_bond",
      biome: ctx.biome,
      tileSize: s,
      yMin: dadoY + dadoH * 0.5,
      yMax: ctx.wallHeight - CORNICE_HEIGHT,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx) + 7,
      keepOut,
    });

    // Chiseled dado string-course band proud of 3D masonry (+0.018 m)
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
      aoFront: 0.98,
      aoSide: 0.88,
      aoBack: 0.68,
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
    const keepOut = ctx.slot ? slotKeepOutRect(ctx.slot, 0.01) : null;

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, ctx.wallHeight, worldU0, null);
    emitMasonryRelief(batcher, ctx.mats, {
      style: "irregular_fieldstone",
      biome: ctx.biome,
      tileSize: s,
      yMin: PLINTH_HEIGHT + curbH,
      yMax: ctx.wallHeight - CORNICE_HEIGHT,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx),
      keepOut,
    });

    // Stepped stone foundation curb strictly between plinth and fieldstone courses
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
      aoFront: 0.95,
      aoSide: 0.86,
      aoBack: 0.68,
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);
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

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, h, worldU0, null);
    // 3D masonry neatly bounded INSIDE the timber stiles (zero brick/stile intersection!)
    emitMasonryRelief(batcher, ctx.mats, {
      style: "cracked_bond",
      biome: ctx.biome,
      tileSize: s,
      yMin: frameBot,
      yMax: frameTop,
      insetL: ctx.insetL + (needStileL ? stileW : 0),
      insetR: ctx.insetR + (needStileR ? stileW : 0),
      worldU0,
      seed: wallLineSeed(ctx),
      keepOut: ctx.slot ? slotKeepOutRect(ctx.slot, 0.01) : null,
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

    // Horizontal dark wood rails proud of the <= 1.35 cm 3D stonework, mortised between stiles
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

    // Diagonal timber strut cleanly layered between bricks (<= 0.0135) and rails (0.0276)
    const spanY = yTopRail - yMid - 0.052;
    const spanX = Math.max(0.08, innerW - 0.05);
    const diagLen = Math.hypot(spanX, spanY) - 0.02;
    const diagBack = zFace + 0.0145;
    const diagD = Math.max(0.008, railD - 0.0165);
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
 * Concave stone niche obeying the proven r = 1 corner-safe bound:
 *   recessHalfWidthRatio (0.22) + recessDepthRatio (0.22) = 0.44 <= 0.46
 * Pass 1 cuts the mortar shell; Pass 2 frames 3D beveled stones neatly around the niche keep-out;
 * Pass 4 emits 5 zero-overlap inward cavity planes (with corner AO) + carved surround jambs, sill, and lintel.
 */
const concaveNicheKit: WallKitSpec = {
  id: "concave_niche",
  recessHalfWidthRatio: 0.22,
  recessDepthRatio: 0.22,
  maxChestProtrusionRatio: 0.05,
  emit: (ctx, batcher, propHost) => {
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);

    const nicheBot = 1.02;
    const nicheTop = 1.54;
    const nicheH = nicheTop - nicheBot;
    const midY = nicheBot + nicheH * 0.5;
    const nicheW = s * (concaveNicheKit.recessHalfWidthRatio * 2); // 0.44 * s
    const recessDepth = s * concaveNicheKit.recessDepthRatio;       // 0.22 * s

    const slot: WallSlot = {
      kind: "recess_niche",
      width: nicheW,
      height: nicheH,
      centerY: midY,
      depth: recessDepth,
    };
    const opening = slotKeepOutRect(slot, 0)!;
    // Slightly expanded keep-out for 3D bricks so carved jamb/sill/lintel sit flush without intersecting bricks
    const frameKeepOut = {
      minX: opening.minX - 0.022,
      maxX: opening.maxX + 0.022,
      minY: opening.minY - 0.026,
      maxY: opening.maxY + 0.036,
    };

    // Pass 1: Mortar shell with exact rectangular opening
    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, h, worldU0, opening);

    // Pass 2: 3D beveled stonework framing cleanly around the niche surround
    emitMasonryRelief(batcher, ctx.mats, {
      style: defaultReliefForBiome(ctx.biome),
      biome: ctx.biome,
      tileSize: s,
      yMin: PLINTH_HEIGHT,
      yMax: h - CORNICE_HEIGHT,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx),
      keepOut: frameKeepOut,
    });

    // Pass 3: Plinth & cornice
    emitSocketTrimBands(batcher, ctx, worldU0, ctx.biome === "timber_catacombs");

    // Pass 4: Five zero-overlap inward-facing cavity planes with baked recess depth AO
    const stoneMat = stoneMaterialForBiome(ctx.biome, ctx.mats);
    const hw = nicheW * 0.5;
    const zBack = zFace - recessDepth;

    // Back wall of cavity (+Z)
    batcher.addFrontRect(ctx.mats.pitDarkStone, -hw, hw, nicheBot, nicheTop, zBack, 0, 0, 1.0, 0.72, 0.8);

    // Inner left cavity wall (+X normal: e1=(0,0,-1) x e2=(0,+1,0) = (+1,0,0))
    batcher.addQuad(
      stoneMat,
      [-hw, nicheBot, zFace],
      [-hw, nicheBot, zBack],
      [-hw, nicheTop, zBack],
      [-hw, nicheTop, zFace],
      [0, nicheBot],
      [recessDepth, nicheBot],
      [recessDepth, nicheTop],
      [0, nicheTop],
      [0.88, 0.88, 0.88],
      [0.48, 0.48, 0.48],
      [0.48, 0.48, 0.48],
      [0.88, 0.88, 0.88]
    );

    // Inner right cavity wall (-X normal: e1=(0,0,+1) x e2=(0,+1,0) = (-1,0,0))
    batcher.addQuad(
      stoneMat,
      [hw, nicheBot, zBack],
      [hw, nicheBot, zFace],
      [hw, nicheTop, zFace],
      [hw, nicheTop, zBack],
      [0, nicheBot],
      [recessDepth, nicheBot],
      [recessDepth, nicheTop],
      [0, nicheTop],
      [0.48, 0.48, 0.48],
      [0.88, 0.88, 0.88],
      [0.88, 0.88, 0.88],
      [0.48, 0.48, 0.48]
    );

    // Inner ceiling of cavity (-Y normal)
    batcher.addQuad(
      ctx.mats.trimStone,
      [-hw, nicheTop, zBack],
      [hw, nicheTop, zBack],
      [hw, nicheTop, zFace],
      [-hw, nicheTop, zFace],
      [0, 0],
      [nicheW, 0],
      [nicheW, recessDepth],
      [0, recessDepth],
      [0.42, 0.42, 0.42],
      [0.42, 0.42, 0.42],
      [0.82, 0.82, 0.82],
      [0.82, 0.82, 0.82]
    );

    // Inner floor of cavity (+Y normal)
    batcher.addQuad(
      ctx.mats.trimStone,
      [-hw, nicheBot, zFace],
      [hw, nicheBot, zFace],
      [hw, nicheBot, zBack],
      [-hw, nicheBot, zBack],
      [0, 0],
      [nicheW, 0],
      [nicheW, recessDepth],
      [0, recessDepth],
      [0.9, 0.9, 0.9],
      [0.9, 0.9, 0.9],
      [0.46, 0.46, 0.46],
      [0.46, 0.46, 0.46]
    );

    // Carved stone surround (side jambs, proud sill lip, and proud lintel header — zero overlap!)
    const jambW = 0.022;
    const jambD = 0.017;
    for (const sx of [-1, 1]) {
      batcher.addBox(ctx.mats.trimStone, {
        cx: sx * (hw + jambW * 0.5),
        cy: midY,
        cz: zFace + jambD * 0.5,
        sx: jambW,
        sy: nicheH,
        sz: jambD,
        omitBack: true,
        aoFront: 0.97,
        aoSide: 0.86,
        aoBack: 0.66,
      });
    }

    const sillW = nicheW + jambW * 2 + 0.012;
    const sillH = 0.026;
    const sillD = 0.024;
    batcher.addBox(ctx.mats.trimStone, {
      cx: 0,
      cy: nicheBot - sillH * 0.5,
      cz: zFace + sillD * 0.5,
      sx: sillW,
      sy: sillH,
      sz: sillD,
      omitBack: true,
      aoFront: 1.0,
      aoSide: 0.9,
      aoBack: 0.68,
    });

    const headW = nicheW + jambW * 2 + 0.016;
    const headH = 0.036;
    const headD = 0.024;
    batcher.addBox(ctx.mats.trimStone, {
      cx: 0,
      cy: nicheTop + headH * 0.5,
      cz: zFace + headD * 0.5,
      sx: headW,
      sy: headH,
      sz: headD,
      omitBack: true,
      aoFront: 1.0,
      aoSide: 0.88,
      aoBack: 0.66,
    });

    const prop = ctx.assets.instantiateOverride("wall_niche_prop");
    if (prop) {
      ctx.mats.applyDungeonFog(prop);
      prop.position.set(0, nicheBot + 0.005, zFace - recessDepth * 0.55);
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

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, ctx.wallHeight, worldU0, null);
    // 3D stonework cleanly frames a recessed pocket around the tablet
    emitMasonryRelief(batcher, ctx.mats, {
      style: defaultReliefForBiome(ctx.biome),
      biome: ctx.biome,
      tileSize: s,
      yMin: PLINTH_HEIGHT,
      yMax: ctx.wallHeight - CORNICE_HEIGHT,
      insetL: ctx.insetL,
      insetR: ctx.insetR,
      worldU0,
      seed: wallLineSeed(ctx),
      keepOut: slotKeepOutRect(slot, 0.012),
    });
    emitSocketTrimBands(batcher, ctx, worldU0, ctx.biome === "timber_catacombs");

    // Carved Roman tablet seated proud inside the masonry pocket (+0.022 m)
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
  brick_cracked: brickCrackedKit,
  irregular_stones: irregularStonesKit,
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
