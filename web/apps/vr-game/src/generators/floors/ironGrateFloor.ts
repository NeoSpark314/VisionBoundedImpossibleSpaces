import type { FloorKitSpec } from "../core/registry.js";

export const ironGrateFloorKit: FloorKitSpec = {
  id: "iron_grate",
  label: "Recessed Iron Grate Pit",
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const mats = ctx.mats;
    const halfS = s * 0.5;
    // The stone frame owns the first section of the opening on all four sides.
    const frameHeight = 0.05;
    const pitDepth = 0.38;
    const border = Math.max(0.045, s * 0.11);
    const inner = s - 2 * border;
    const hIn = inner * 0.5;

    batcher.addBox(mats.trimStone, {
      cx: 0,
      cy: -frameHeight / 2,
      cz: -halfS + border * 0.5,
      sx: s,
      sy: frameHeight,
      sz: border,
    });
    batcher.addBox(mats.trimStone, {
      cx: 0,
      cy: -frameHeight / 2,
      cz: halfS - border * 0.5,
      sx: s,
      sy: frameHeight,
      sz: border,
    });
    batcher.addBox(mats.trimStone, {
      cx: -halfS + border * 0.5,
      cy: -frameHeight / 2,
      cz: 0,
      sx: border,
      sy: frameHeight,
      sz: inner,
    });
    batcher.addBox(mats.trimStone, {
      cx: halfS - border * 0.5,
      cy: -frameHeight / 2,
      cz: 0,
      sx: border,
      sy: frameHeight,
      sz: inner,
    });

    batcher.addHorizontalRect(mats.pitDarkStone, -hIn, hIn, -hIn, hIn, -pitDepth, true, 0, 0, 1.0, 0.65);
    batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -pitDepth, -frameHeight, -hIn, 0, 0, 1.0, 0.55, 0.85);
    batcher.withTransform(Math.PI, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -pitDepth, -frameHeight, -hIn, 0, 0, 1.0, 0.55, 0.85);
    });
    batcher.withTransform(Math.PI / 2, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -pitDepth, -frameHeight, -hIn, 0, 0, 1.0, 0.55, 0.85);
    });
    batcher.withTransform(-Math.PI / 2, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -pitDepth, -frameHeight, -hIn, 0, 0, 1.0, 0.55, 0.85);
    });

    const bars = 4;
    for (let i = 1; i <= bars; i++) {
      const off = -hIn + (inner * i) / (bars + 1);
      batcher.addBox(mats.ironGrate, { cx: 0, cy: -0.008, cz: off, sx: inner, sy: 0.014, sz: 0.014 });
      batcher.addBox(mats.ironGrate, { cx: off, cy: -0.012, cz: 0, sx: 0.014, sy: 0.014, sz: inner });
    }
  },
};
