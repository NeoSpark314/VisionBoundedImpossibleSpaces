import {
  emitMasonryRelief,
  emitWallBaseShell,
  stoneMaterialForTier,
} from "../core/masonryRelief.js";
import type { WallKitSpec } from "../core/registry.js";
import { CORNICE_HEIGHT, PLINTH_HEIGHT, type WallKeepOutRect } from "../core/types.js";
import { deterministicRand, wallWorldUOrigin } from "../core/uvTools.js";
import {
  clearSpan,
  collectWallKeepOuts,
  defaultReliefForTier,
  emitRecessedCavity,
  emitSocketTrimBands,
  wallLineSeed,
} from "./shared.js";

export const sconceWallKit: WallKitSpec = {
  id: "sconce_wall",
  label: "Wall Sconce Mount",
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
      keepOuts: collectWallKeepOuts(ctx),
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

    const sy = 1.56;
    const plateZ = zFace + 0.011;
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

export const drainageVentKit: WallKitSpec = {
  id: "drainage_vent",
  label: "Drainage Grate & Air Vent",
  recessHalfWidthRatio: 0.21,
  recessDepthRatio: 0.16,
  maxChestProtrusionRatio: 0.045,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);

    const grateW = s * (drainageVentKit.recessHalfWidthRatio * 2);
    const grateHw = grateW * 0.5;
    const grateBot = 0.16;
    const grateTop = 0.46;
    const grateDepth = s * drainageVentKit.recessDepthRatio;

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
      keepOuts: collectWallKeepOuts(ctx, brickKeepOuts),
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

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

export const timberBracedKit: WallKitSpec = {
  id: "timber_braced",
  label: "Timber-Braced Masonry",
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
      keepOuts: collectWallKeepOuts(ctx),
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
