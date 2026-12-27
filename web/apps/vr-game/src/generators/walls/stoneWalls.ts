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
  artStatus: "polished",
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
  artStatus: "polished",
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

    if (!keepOuts.some(k => k.minY < dadoY + dadoH / 2 && k.maxY > dadoY - dadoH / 2)) {
      batcher.addBeveledStone(ctx.mats.trimStone, {
        x0: centerX - width / 2, x1: centerX + width / 2, y0: dadoY - dadoH / 2, y1: dadoY + dadoH / 2,
        zBase: -s / 2, depth: 0.017, bevel: 0.005, uvPhaseX: worldU0 + s / 2, uvPhaseY: 0,
        flushLeft: !ctx.insetL, flushRight: !ctx.insetR,
      });
    }
    emitSocketTrimBands(batcher, ctx, worldU0, false);
  },
};

export const irregularStonesKit: WallKitSpec = {
  id: "irregular_stones",
  artStatus: "polished",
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
  artStatus: "polished",
  label: "Reinforced Buttress & Iron Straps",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.068,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);
    const { width, centerX: mid } = clearSpan(ctx);
    const rand = (i: number) => deterministicRand(ctx.faceSeed, i);
    const centerX = mid + (rand(1) < 0.5 ? -1 : 1) * width * (0.08 + rand(2) * 0.13);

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

    const stone = (y0: number, y1: number, w: number, d: number, shade = 1) =>
      batcher.addBeveledStone(ctx.mats.trimStone, {
        x0: centerX - w / 2, x1: centerX + w / 2, y0, y1, depth: d,
        bevel: 0.008, zBase: zFace, uvPhaseX: worldU0 + s / 2, uvPhaseY: 0,
        tone: [shade, shade * 0.96, shade * 0.87],
      });
    const rim = Math.min(0.033, 0.068 * s);
    stone(PLINTH_HEIGHT, shaftBot, baseW, rim);
    stone(shaftTop, shaftTop + capH, baseW, rim);
    const courses = 6 + Math.floor(rand(3) * 3);
    let y = shaftBot;
    for (let i = 1; i <= courses; i++) {
      const next = shaftBot + (shaftTop - shaftBot) * i / courses + (i < courses ? (rand(5 + i) - 0.5) * 0.084 : 0);
      stone(y, next - 0.003, colW, colD - rand(i + 15) * 0.004, 0.8 + rand(25 + i) * 0.31);
      y = next;
    }

    // Forged repairs run to different heights on either side of the pier.
    for (const sign of [-1, 1]) {
      const from = centerX + sign * (colW / 2 - 0.006);
      const to = mid + sign * (width / 2 - 0.009);
      const strapY = 1.17 + rand(40 + sign) * 0.48;
      const arm = Math.abs(to - from);
      if (arm < 0.036) continue;
      batcher.addBeveledStone(ctx.mats.ironGrate, {
        x0: Math.min(from, to), x1: Math.max(from, to), y0: strapY - 0.024, y1: strapY + 0.024,
        depth: 0.016, zBase: zFace + 0.006, bevel: 0.004, uvPhaseX: 0, uvPhaseY: 0,
      });
      const n = Math.max(1, Math.floor(arm / 0.07));
      for (let i = 0; i < n; i++) {
        batcher.addBox(ctx.mats.ironGrate, {
          cx: from + (to - from) * (i + 0.5) / n, cy: strapY, cz: zFace + 0.025,
          sx: 0.014, sy: 0.014, sz: 0.008, rotZ: rand(45 + i) * 1.6, omitBack: true,
          tone: [1.32, 1.12, 0.84],
        });
      }
    }
  },
};
