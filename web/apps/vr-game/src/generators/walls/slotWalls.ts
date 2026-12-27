import {
  emitMasonryRelief,
  emitWallBaseShell,
} from "../core/masonryRelief.js";
import type { WallKitSpec } from "../core/registry.js";
import {
  CORNICE_HEIGHT,
  PLINTH_HEIGHT,
  slotKeepOutRect,
  type WallSlot,
} from "../core/types.js";
import { deterministicRand, wallWorldUOrigin } from "../core/uvTools.js";
import {
  collectWallKeepOuts,
  defaultReliefForTier,
  emitSocketTrimBands,
  wallLineSeed,
} from "./shared.js";

export { concaveNicheKit } from "./vaultBays.js";

export const romanPlaqueKit: WallKitSpec = {
  id: "roman_plaque",
  artStatus: "polished",
  label: "Carved Roman Milestone",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.06,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);
    const plaqueW = Math.min(0.3, s * 0.56, s - 2 * Math.max(ctx.insetL, ctx.insetR) - 0.046);
    const plaqueY = 1.31 + deterministicRand(ctx.faceSeed, 8) * 0.21;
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
      keepOuts: collectWallKeepOuts(ctx, [slotKeepOutRect(slot, 0.022)!]),
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

    const half = plaqueW / 2;
    batcher.addBeveledStone(ctx.mats.trimStone, {
      x0: -half - 0.019, x1: half + 0.019, y0: plaqueY - half - 0.021, y1: plaqueY + half + 0.021,
      zBase: zFace, depth: 0.017, bevel: 0.008, uvPhaseX: 0, uvPhaseY: 0,
    });
    const missing = Math.floor(deterministicRand(ctx.faceSeed, 9) * 5);
    for (let i = 0; i < 4; i++) {
      if (i === missing) continue;
      batcher.addBox(ctx.mats.collectibleMetal, {
        cx: (i % 2 ? 1 : -1) * (half - 0.012), cy: plaqueY + (i < 2 ? 1 : -1) * (half - 0.012),
        cz: zFace + 0.022, sx: 0.012, sy: 0.012, sz: 0.01, rotZ: Math.PI / 4,
        omitBack: true, tone: [0.83, 0.43, 0.13],
      });
    }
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
