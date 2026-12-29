import { hewnOak } from "../core/hewnOak.js";
import { QUARRY_SETBACK } from "../core/masonryRelief.js";
import type { WallKitSpec } from "../core/registry.js";
import { CORNICE_HEIGHT, PLINTH_HEIGHT, type WallKeepOutRect } from "../core/types.js";
import { deterministicRand, wallWorldUOrigin } from "../core/uvTools.js";
import {
  clearSpan,
  collectWallKeepOuts,
  emitWallMasonryShell,
  wallRelief,
  emitRecessedCavity,
  emitSocketTrimBands,
} from "./shared.js";

export const drainageVentKit: WallKitSpec = {
  id: "drainage_vent",
  artStatus: "polished",
  label: "Drainage Grate & Air Vent",
  recessHalfWidthRatio: 0.19,
  recessDepthRatio: 0.16,
  maxChestProtrusionRatio: 0.065,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);

    const grateW = s * (drainageVentKit.recessHalfWidthRatio * 2);
    const grateHw = grateW * 0.5;
    const grateBot = 0.16;
    const grateTop = 0.42 + deterministicRand(ctx.faceSeed, 41) * 0.13;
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

    const deep = emitWallMasonryShell(batcher, ctx, {
      style: wallRelief(ctx),
      worldU0,
      cutouts,
      keepOuts: collectWallKeepOuts(ctx, brickKeepOuts),
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

    const stoneMat = ctx.mats.stoneBlock;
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
    const frameBack = deep ? Math.max(0, Math.min(QUARRY_SETBACK, s * 0.5 - (grateHw + frameT) - 0.02)) : 0;
    const frameD = 0.018 + frameBack;
    const frameCz = zFace + (0.018 - frameBack) * 0.5;
    const grateMidY = (grateBot + grateTop) * 0.5;
    const grateH = grateTop - grateBot;
    batcher.addBox(ctx.mats.ironGrate, {
      cx: 0,
      cy: grateTop + frameT * 0.5,
      cz: frameCz,
      sx: grateW + frameT * 2,
      sy: frameT,
      sz: frameD,
      omitBack: true,
    });
    batcher.addBox(ctx.mats.ironGrate, {
      cx: 0,
      cy: grateBot - frameT * 0.5,
      cz: frameCz,
      sx: grateW + frameT * 2,
      sy: frameT,
      sz: frameD,
      omitBack: true,
    });
    for (const sx of [-1, 1]) {
      batcher.addBox(ctx.mats.ironGrate, {
        cx: sx * (grateHw + frameT * 0.5),
        cy: grateMidY,
        cz: frameCz,
        sx: frameT,
        sy: grateH,
        sz: frameD,
        omitBack: true,
      });
    }
    const barCount = Math.max(3, Math.floor(grateW / 0.058));
    const broken = 1 + Math.floor(deterministicRand(ctx.faceSeed, 42) * barCount);
    for (let i = 1; i <= barCount; i++) {
      const bx = -grateHw + (grateW * i) / (barCount + 1);
      batcher.addBox(ctx.mats.ironGrate, {
        cx: bx,
        cy: grateMidY + (broken === i ? 0.047 : 0),
        cz: zFace - 0.004,
        sx: 0.022,
        sy: grateH - (broken === i ? 0.094 : 0),
        rotZ: broken === i ? 0.075 : 0,
        sz: 0.025,
      });
    }

    // Stone drainage sill & glossy wet spillway nested inside the lower grate opening (Ref: passage.png C)
    if (!ctx.slot || ctx.slot.kind === "none") {
      const spoutW = grateW * 0.48;
      const spoutHw = spoutW * 0.5;
      // Carved stone runoff trough beneath the grate frame
      for (const sx of [-1, 1]) {
        batcher.addBox(ctx.mats.trimStone, {
          cx: sx * (spoutHw + 0.011),
          cy: grateBot * 0.5,
          cz: zFace + 0.013,
          sx: 0.02,
          sy: grateBot - 0.008,
          sz: 0.026,
          tone: [0.68, 0.67, 0.64],
          omitBack: true,
        });
      }
      // Glossy animated water runoff film seated inside the carved trough & pooling slightly at the floor
      batcher.addQuad(
        ctx.mats.flowingWater,
        [-spoutHw, 0.004, zFace + 0.02],
        [spoutHw, 0.004, zFace + 0.02],
        [spoutHw, grateBot - 0.012, zFace + 0.014],
        [-spoutHw, grateBot - 0.012, zFace + 0.014],
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
        [0.86, 0.94, 0.98],
        [0.86, 0.94, 0.98],
        [0.74, 0.85, 0.92],
        [0.74, 0.85, 0.92]
      );
      batcher.addHorizontalRect(
        ctx.mats.flowingWater,
        -spoutHw * 1.15,
        spoutHw * 1.15,
        zFace + 0.018,
        zFace + 0.068,
        0.0035,
        true,
        0,
        0,
        1.0,
        0.92
      );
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
    for (let i = 0; i < 3; i++) {
      batcher.addBox(ctx.mats.ironGrate, {
        cx: 0, cy: ventBot + 0.019 + 0.024 * i, cz: zFace - 0.014,
        sx: ventW, sy: 0.019, sz: 0.033,
      });
    }
  },
};

export const timberBracedKit: WallKitSpec = {
  id: "timber_braced",
  artStatus: "polished",
  label: "Timber-Braced Masonry",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.07,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);
    const { width, centerX } = clearSpan(ctx);

    const beamT = Math.min(0.03, s * 0.058);
    const stileW = 0.108;
    const needStileL = ctx.insetL === 0;
    const needStileR = ctx.insetR === 0;
    const innerW = Math.max(0.1, width - (needStileL ? stileW : 0) - (needStileR ? stileW : 0));
    const innerCenterX = centerX + ((needStileL ? stileW : 0) - (needStileR ? stileW : 0)) * 0.5;
    const frameBot = PLINTH_HEIGHT;
    const frameTop = h - CORNICE_HEIGHT;
    const stileH = frameTop - frameBot;

    const deep = emitWallMasonryShell(batcher, ctx, {
      style: "cracked_bond",
      worldU0,
      insetL: ctx.insetL + (needStileL ? stileW : 0),
      insetR: ctx.insetR + (needStileR ? stileW : 0),
    });
    emitSocketTrimBands(batcher, ctx, worldU0, true);

    for (const [needed, edge] of [[needStileL, centerX - width/2], [needStileR, centerX + width/2 - stileW]] as const) {
      if (needed) ctx.contacts?.boxes.push({ x0: edge, x1: edge + stileW, y0: frameBot, y1: frameTop,
        z0: 0, z1: beamT, material: "wood" });
    }
    if (needStileL) {
      hewnOak(batcher, ctx.mats.timberWood, {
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
      hewnOak(batcher, ctx.mats.timberWood, {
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

    const yMid = 1.01 + deterministicRand(ctx.faceSeed, 97) * 0.34;
    const yTopRail = frameTop - 0.16;
    const railD = Math.min(beamT * 0.92, s * 0.065 - 0.008);
    const railMaxX = Math.max(Math.abs(innerCenterX - innerW * 0.5), Math.abs(innerCenterX + innerW * 0.5));
    const railBack = deep ? Math.max(0, Math.min(QUARRY_SETBACK, s * 0.5 - railMaxX - 0.02)) : 0;
    for (const yBar of [0.46, yMid, yTopRail]) {
      ctx.contacts?.boxes.push({ x0: innerCenterX-innerW/2, x1: innerCenterX+innerW/2, y0: yBar-.069,
        y1: yBar+.069, z0: 0, z1: railD, material: "wood" });
      hewnOak(batcher, ctx.mats.timberWood, {
        cx: innerCenterX,
        cy: yBar,
        cz: zFace + (railD - railBack) * 0.5,
        sx: innerW,
        sy: 0.138,
        sz: railD + railBack,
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
          sx: 0.028,
          sy: 0.028,
          sz: 0.008,
          omitBack: true,
        });
      }
    }

    for (const sign of [-1, 1]) {
      if (sign < 0 ? !needStileL : !needStileR) continue;
      const x = centerX + sign * (width - stileW) / 2;
      for (const y of [0.46, yMid, yTopRail]) {
        batcher.addBox(ctx.mats.ironGrate, {
          cx: x, cy: y, cz: zFace + beamT - 0.002, sx: stileW, sy: 0.073, sz: 0.01,
        });
        batcher.addBeveledStone(ctx.mats.ironGrate, {
          x0: x - 0.016, x1: x + 0.016, y0: y - 0.016, y1: y + 0.016,
          zBase: zFace + beamT + 0.003, depth: 0.003, bevel: 0.005, uvPhaseX: x, uvPhaseY: y,
        });
      }
    }

    const spanY = yTopRail - yMid - 0.052;
    const spanX = Math.max(0.08, innerW - 0.05);
    const diagLen = Math.hypot(spanX, spanY) + 0.012;
    const diagBack = zFace + 0.009;
    const diagD = railD - 0.006;
    const sign = deterministicRand(ctx.faceSeed, 99) < 0.5 ? 1 : -1;
    hewnOak(batcher, ctx.mats.timberWood, {
      cx: innerCenterX,
      cy: (yMid + yTopRail) * 0.5,
      cz: diagBack + diagD * 0.5,
      sx: 0.095,
      sy: diagLen,
      sz: diagD,
      metersPerRepeat: 0.7,
      alignVToLongest: true,
      rotZ: sign * Math.atan2(spanX, spanY),
      aoFront: 0.94,
      aoSide: 0.84,
      aoBack: 0.68,
    });
    const angle = sign * Math.atan2(spanX, spanY);
    const band = deterministicRand(ctx.faceSeed, 98) * 0.43 - 0.24;
    for (const t of [band, band + 0.047]) {
      batcher.addBox(ctx.mats.ironGrate, {
        cx: innerCenterX - sign * spanX * t, cy: (yMid + yTopRail) / 2 + spanY * t,
        cz: diagBack + diagD, sx: 0.101, sy: 0.034, sz: 0.009, rotZ: angle,
      });
    }
  },
};
