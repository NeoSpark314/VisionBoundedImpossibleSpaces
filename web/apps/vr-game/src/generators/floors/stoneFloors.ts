import { emitFlagstoneFloor } from "../core/masonryRelief.js";
import type { FloorKitSpec } from "../core/registry.js";

export const flagstoneFloorKit: FloorKitSpec = {
  id: "flagstone",
  label: "3D Beveled Flagstone",
  emit: (ctx, batcher) => {
    const variant = ctx.kind === "room" ? "room" : "flagstone";
    emitFlagstoneFloor(
      batcher,
      ctx.mats,
      ctx.tileSize,
      ctx.virtualCoord,
      ctx.depthTier,
      variant,
      ctx.worldSeed
    );
  },
};

export const cobbleFloorKit: FloorKitSpec = {
  id: "cobble",
  label: "Damp Cobblestone",
  emit: (ctx, batcher) => {
    const variant = ctx.kind === "room" ? "room" : "cobble";
    emitFlagstoneFloor(
      batcher,
      ctx.mats,
      ctx.tileSize,
      ctx.virtualCoord,
      ctx.depthTier,
      variant,
      ctx.worldSeed
    );
  },
};
