import * as THREE from "three";
import { turn } from "../core/propProfiles.js";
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
  artStatus: "polished",
  label: "Unlit Candle Sconce",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.068,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);

    const sy = 1.49 + deterministicRand(ctx.faceSeed, 3) * 0.145;
    const sx = (deterministicRand(ctx.faceSeed, 4) - 0.5) * 0.14;
    const burn = 0.54 + deterministicRand(ctx.faceSeed, 5) * 0.56;
    const mount = { minX: sx - 0.035, maxX: sx + 0.035, minY: sy - 0.086, maxY: sy + 0.125 };
    const slots = collectWallKeepOuts(ctx);
    const blocked = slots.some(r => r.minX < mount.maxX && r.maxX > mount.minX &&
      r.minY < mount.maxY && r.maxY > mount.minY);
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
      keepOuts: slots,
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

    if (blocked) return;

    // Low-profile relief for a narrow passage. Even on 45 cm tiles the
    // foremost edge is only 30 mm from the wall. Reuse tile materials.
    batcher.withTransform(0, sx, sy, zFace, () => {
      batcher.addBox(ctx.mats.ironGrate, {
        cx: 0, cy: 0, cz: 0.009, sx: 0.05, sy: 0.16, sz: 0.016, omitBack: true,
      });
      for (const y of [-0.06, 0.06]) {
        for (const x of [-0.017, 0.017]) {
          batcher.addBox(ctx.mats.ironGrate, {
            cx: x, cy: y, cz: 0.017, sx: 0.007, sy: 0.007, sz: 0.005, omitBack: true,
          });
        }
      }
      const pan = turn([[0, -39, 0.5], [12, -32, 0.75], [30, -10, 1],
        [30, -4, 1], [24, -4, 0.8], [0, -12, 0.5]], 8, true);
      batcher.addBufferGeometry(ctx.mats.ironGrate, pan.scale(0.001, 0.001, 0.0003).translate(0, 0, 0.021));
      const wax = turn([[15, -9, 0.56], [16, 5, 0.94], [14, 83, 1],
        [11, 87, 1], [6, 82, 0.76], [0, 82, 0.65]], 8);
      batcher.addBufferGeometry(ctx.mats.trimStone, wax.scale(0.001, 0.001 * burn, 0.0004).translate(0, 0, 0.023),
        { tone: [1.32, 1.04, 0.59] });
      for (let i = 0; i < 3; i++) {
        const height = burn * (0.008 + deterministicRand(ctx.faceSeed, 7 + i) * 0.021);
        const drip = new THREE.OctahedronGeometry(1).scale(0.004, height, 0.0018);
        batcher.addBufferGeometry(ctx.mats.trimStone, drip.translate((i - 1) * 0.008, 0.079 * burn - height, 0.028),
          { tone: [1.32, 1.04, 0.59] });
      }
      batcher.addBox(ctx.mats.ironGrate, {
        cx: 0, cy: 0.082 * burn + 0.007, cz: 0.023, sx: 0.003, sy: 0.016, sz: 0.003,
      });
    });
  },
};

export const drainageVentKit: WallKitSpec = {
  id: "drainage_vent",
  artStatus: "polished",
  label: "Drainage Grate & Air Vent",
  recessHalfWidthRatio: 0.21,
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
    const barCount = Math.max(4, Math.floor(grateW / 0.041));
    const broken = 1 + Math.floor(deterministicRand(ctx.faceSeed, 42) * barCount);
    for (let i = 1; i <= barCount; i++) {
      const bx = -grateHw + (grateW * i) / (barCount + 1);
      batcher.addBox(ctx.mats.ironGrate, {
        cx: bx,
        cy: grateMidY + (broken === i ? 0.047 : 0),
        cz: zFace - 0.004,
        sx: 0.011,
        sy: grateH - (broken === i ? 0.094 : 0),
        rotZ: broken === i ? 0.075 : 0,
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
    for (let i = 0; i < 3; i++) {
      batcher.addBox(ctx.mats.ironGrate, {
        cx: 0, cy: ventBot + 0.019 + 0.024 * i, cz: zFace - 0.014,
        sx: ventW, sy: 0.009, sz: 0.021,
      });
    }
    // A chain hangs from a forged keeper on one side of the upper vent.
    const x = (broken % 2 ? -1 : 1) * ventHw * 0.82;
    batcher.addBox(ctx.mats.ironGrate, {
      cx: x, cy: ventBot - 0.026, cz: zFace + 0.01, sx: 0.035, sy: 0.057, sz: 0.019, omitBack: true,
    });
    const links = 7 + Math.floor(deterministicRand(ctx.faceSeed, 43) * 8);
    const slot = collectWallKeepOuts(ctx)[0];
    for (let i = 0; i < links; i++) {
      const cy = ventBot - 0.055 - i * 0.036;
      if (slot && cy - 0.027 < slot.maxY && cy + 0.027 > slot.minY) break;
      const link = new THREE.TorusGeometry(0.012, 0.003, 4, 10).scale(1, 1.76, 0.74);
      link.rotateY(i % 2 ? 1.05 : -0.52).scale(1, 1, 0.48);
      batcher.addBufferGeometry(ctx.mats.ironGrate, link.translate(x, cy, zFace + 0.021));
    }
  },
};

export const timberBracedKit: WallKitSpec = {
  id: "timber_braced",
  artStatus: "polished",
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

    const yMid = 1.01 + deterministicRand(ctx.faceSeed, 97) * 0.34;
    const yTopRail = frameTop - 0.16;
    const railD = Math.min(beamT * 0.92, s * 0.065 - 0.008);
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
    const diagLen = Math.hypot(spanX, spanY) + 0.012;
    const diagBack = zFace + 0.009;
    const diagD = railD - 0.006;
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
    const angle = sign * Math.atan2(spanX, spanY);
    const band = deterministicRand(ctx.faceSeed, 98) * 0.43 - 0.24;
    for (const t of [band, band + 0.047]) {
      batcher.addBox(ctx.mats.ironGrate, {
        cx: innerCenterX - sign * spanX * t, cy: (yMid + yTopRail) / 2 + spanY * t,
        cz: diagBack + diagD, sx: 0.044, sy: 0.016, sz: 0.009, rotZ: angle,
      });
    }
  },
};
