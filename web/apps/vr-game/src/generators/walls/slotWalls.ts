import {
  emitMasonryRelief,
  emitWallBaseShell,
  stoneMaterialForTier,
} from "../core/masonryRelief.js";
import type { WallKitSpec } from "../core/registry.js";
import {
  CORNICE_HEIGHT,
  PLINTH_HEIGHT,
  slotKeepOutRect,
  type WallKeepOutRect,
  type WallSlot,
} from "../core/types.js";
import { wallWorldUOrigin } from "../core/uvTools.js";
import {
  collectWallKeepOuts,
  defaultReliefForTier,
  emitRecessedCavity,
  emitSocketTrimBands,
  wallLineSeed,
} from "./shared.js";

/**
 * Arched Stone Alcove with Pilasters, Voussoir Arch, Keystone, and Corbeled Shelf.
 * Obeys r = 1 corner-safe bound: recessHalfWidthRatio (0.22) + recessDepthRatio (0.22) = 0.44 <= 0.46.
 */
export const concaveNicheKit: WallKitSpec = {
  id: "concave_niche",
  label: "Arched Stone Alcove",
  recessHalfWidthRatio: 0.22,
  recessDepthRatio: 0.22,
  maxChestProtrusionRatio: 0.06,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);

    const nicheBot = 0.96;
    const nicheTop = 1.56;
    const nicheH = nicheTop - nicheBot;
    const midY = nicheBot + nicheH * 0.5;
    const nicheW = s * (concaveNicheKit.recessHalfWidthRatio * 2);
    const hw = nicheW * 0.5;
    const recessDepth = s * concaveNicheKit.recessDepthRatio;

    const opening: WallKeepOutRect = { minX: -hw, maxX: hw, minY: nicheBot, maxY: nicheTop };
    const jambW = 0.026;
    const archRise = 0.075;
    const frameKeepOut: WallKeepOutRect = {
      minX: -hw - jambW - 0.004,
      maxX: hw + jambW + 0.004,
      minY: nicheBot - 0.03,
      maxY: nicheTop + archRise + 0.015,
    };

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, h, worldU0, [opening]);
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
      keepOuts: collectWallKeepOuts(ctx, [frameKeepOut]),
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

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

    const archR = hw + jambW * 0.45;
    const archCenterY = nicheTop - 0.025;
    const voussoirs = 5;
    for (let i = 0; i < voussoirs; i++) {
      const t = (i + 0.5) / voussoirs;
      const angle = Math.PI * (0.14 + t * 0.72);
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
  },
};

export const romanPlaqueKit: WallKitSpec = {
  id: "roman_plaque",
  label: "Carved Roman Milestone",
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
      keepOuts: collectWallKeepOuts(ctx, [slotKeepOutRect(slot, 0.012)!]),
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
