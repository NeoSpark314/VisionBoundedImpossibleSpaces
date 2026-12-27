import { emitMasonryRelief, emitWallBaseShell } from "../core/masonryRelief.js";
import type { WallKitSpec } from "../core/registry.js";
import {
  CORNICE_HEIGHT,
  PLINTH_HEIGHT,
  type MasonryReliefStyle,
  type WallKeepOutRect,
} from "../core/types.js";
import { deterministicRand, wallWorldUOrigin } from "../core/uvTools.js";
import {
  clearSpan,
  collectWallKeepOuts,
  defaultReliefForTier,
  emitSocketTrimBands,
  wallLineSeed,
} from "./shared.js";

export const brickPlainKit: WallKitSpec = {
  id: "brick_plain",
  label: "Coursed Masonry",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.035,
  emit: (ctx, batcher) => {
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, ctx.tileSize);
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
      keepOuts: collectWallKeepOuts(ctx),
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);
  },
};

export const brickCrackedKit: WallKitSpec = {
  id: "brick_cracked",
  label: "Cracked Masonry & Dado",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.04,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);
    const { width, centerX } = clearSpan(ctx);
    const dadoY = 0.95;
    const dadoH = 0.044;
    const keepOuts = collectWallKeepOuts(ctx);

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
      keepOuts,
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
      keepOuts,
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

export const irregularStonesKit: WallKitSpec = {
  id: "irregular_stones",
  label: "Irregular Fieldstone",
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
      keepOuts: collectWallKeepOuts(ctx),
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

export const buttressWallKit: WallKitSpec = {
  id: "buttress_wall",
  label: "Reinforced Buttress & Iron Straps",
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
      keepOuts: collectWallKeepOuts(ctx, [buttressKeepOut]),
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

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
