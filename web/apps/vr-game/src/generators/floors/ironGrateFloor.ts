import type { FloorKitSpec } from "../core/registry.js";

/** Depth of the flowing subterranean water surface beneath iron grate floors (meters). */
export const IRON_GRATE_WATER_Y = -0.22;

export const ironGrateFloorKit: FloorKitSpec = {
  id: "iron_grate",
  label: "Recessed Iron Grate & Culvert",
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const mats = ctx.mats;
    const halfS = s * 0.5;
    // The stone frame owns the first section of the opening on all four sides.
    const frameHeight = 0.05;
    const pitDepth = 0.36;
    const border = Math.max(0.045, s * 0.11);
    const inner = s - 2 * border;
    const hIn = inner * 0.5;
    const wetRim: readonly [number, number, number] = [0.68, 0.67, 0.64];

    batcher.addBox(mats.trimStone, {
      cx: 0,
      cy: -frameHeight / 2,
      cz: -halfS + border * 0.5,
      sx: s,
      sy: frameHeight,
      sz: border,
      tone: wetRim,
    });
    batcher.addBox(mats.trimStone, {
      cx: 0,
      cy: -frameHeight / 2,
      cz: halfS - border * 0.5,
      sx: s,
      sy: frameHeight,
      sz: border,
      tone: wetRim,
    });
    batcher.addBox(mats.trimStone, {
      cx: -halfS + border * 0.5,
      cy: -frameHeight / 2,
      cz: 0,
      sx: border,
      sy: frameHeight,
      sz: inner,
      tone: wetRim,
    });
    batcher.addBox(mats.trimStone, {
      cx: halfS - border * 0.5,
      cy: -frameHeight / 2,
      cz: 0,
      sx: border,
      sy: frameHeight,
      sz: inner,
      tone: wetRim,
    });

    // Dark culvert bed & wet stone pit walls
    batcher.addHorizontalRect(mats.pitDarkStone, -hIn, hIn, -hIn, hIn, -pitDepth, true, 0, 0, 1.0, 0.48);
    batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -pitDepth, -frameHeight, -hIn, 0, 0, 1.0, 0.38, 0.78);
    batcher.withTransform(Math.PI, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -pitDepth, -frameHeight, -hIn, 0, 0, 1.0, 0.38, 0.78);
    });
    batcher.withTransform(Math.PI / 2, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -pitDepth, -frameHeight, -hIn, 0, 0, 1.0, 0.38, 0.78);
    });
    batcher.withTransform(-Math.PI / 2, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -pitDepth, -frameHeight, -hIn, 0, 0, 1.0, 0.38, 0.78);
    });

    // Shared GPU-animated flowing subterranean water surface catching lantern speculars
    batcher.addHorizontalRect(
      mats.flowingWater,
      -hIn + 0.001,
      hIn - 0.001,
      -hIn + 0.001,
      hIn - 0.001,
      IRON_GRATE_WATER_Y,
      true,
      ctx.virtualCoord[0] * s,
      -ctx.virtualCoord[1] * s,
      1.0,
      0.92
    );

    // Chunky riveted forged-iron grate collar sitting flush at floor height (Ref: passage.png C)
    const rimW = 0.024;
    const rimH = 0.018;
    const rimY = -rimH * 0.5 + 0.001;
    batcher.addBox(mats.ironGrate, { cx: 0, cy: rimY, cz: -hIn + rimW * 0.5, sx: inner, sy: rimH, sz: rimW });
    batcher.addBox(mats.ironGrate, { cx: 0, cy: rimY, cz: hIn - rimW * 0.5, sx: inner, sy: rimH, sz: rimW });
    batcher.addBox(mats.ironGrate, { cx: -hIn + rimW * 0.5, cy: rimY, cz: 0, sx: rimW, sy: rimH, sz: inner - rimW * 2 });
    batcher.addBox(mats.ironGrate, { cx: hIn - rimW * 0.5, cy: rimY, cz: 0, sx: rimW, sy: rimH, sz: inner - rimW * 2 });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        batcher.addBox(mats.ironGrate, {
          cx: sx * (hIn - rimW * 0.5),
          cy: 0.002,
          cz: sz * (hIn - rimW * 0.5),
          sx: 0.015,
          sy: 0.007,
          sz: 0.015,
          tone: [1.24, 1.08, 0.90],
        });
      }
    }

    // Heavy parallel forged iron bars + central structural cross-tie (wide gaps reveal flowing water below)
    const bars = Math.max(4, Math.round(inner / 0.088));
    const span = inner - rimW * 2;
    for (let i = 1; i <= bars; i++) {
      const off = -span * 0.5 + (span * i) / (bars + 1);
      batcher.addBox(mats.ironGrate, {
        cx: off,
        cy: -0.01,
        cz: 0,
        sx: 0.022,
        sy: 0.018,
        sz: span,
        tone: [0.92, 0.88, 0.84],
      });
    }
    batcher.addBox(mats.ironGrate, {
      cx: 0,
      cy: -0.014,
      cz: 0,
      sx: span,
      sy: 0.016,
      sz: 0.024,
      tone: [0.85, 0.82, 0.78],
    });
  },
};

/**
 * Abyssal forged-iron floor grate opening straight down into the Sunken Quarry Cistern (-32 m)
 * via a horizontal downward stencil portal (`VistaPortalAnchor` with `kind: "abyss"`).
 * Uses the exact same riveted iron frame and heavy bar spacing as `iron_grate`, replacing the
 * shallow culvert floor with a deep receding damp-stone collar and open vertical drop.
 */
export const abyssGrateFloorKit: FloorKitSpec = {
  id: "abyss_grate",
  label: "Abyssal Iron Grate (Vertical Drop)",
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const mats = ctx.mats;
    const halfS = s * 0.5;
    const frameHeight = 0.055;
    const collarDepth = 0.28;
    const border = Math.max(0.045, s * 0.11);
    const inner = s - 2 * border;
    const hIn = inner * 0.5;
    const wetRim: readonly [number, number, number] = [0.68, 0.67, 0.64];

    // Heavy stone floor collar surrounding the abyss opening
    batcher.addBox(mats.trimStone, {
      cx: 0, cy: -frameHeight / 2, cz: -halfS + border * 0.5,
      sx: s, sy: frameHeight, sz: border, tone: wetRim,
    });
    batcher.addBox(mats.trimStone, {
      cx: 0, cy: -frameHeight / 2, cz: halfS - border * 0.5,
      sx: s, sy: frameHeight, sz: border, tone: wetRim,
    });
    batcher.addBox(mats.trimStone, {
      cx: -halfS + border * 0.5, cy: -frameHeight / 2, cz: 0,
      sx: border, sy: frameHeight, sz: inner, tone: wetRim,
    });
    batcher.addBox(mats.trimStone, {
      cx: halfS - border * 0.5, cy: -frameHeight / 2, cz: 0,
      sx: border, sy: frameHeight, sz: inner, tone: wetRim,
    });

    // Deep damp shaft throat walls descending 72 cm before opening into the stencil abyss
    batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -collarDepth, -frameHeight, -hIn, 0, 0, 1.0, 0.28, 0.74);
    batcher.withTransform(Math.PI, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -collarDepth, -frameHeight, -hIn, 0, 0, 1.0, 0.28, 0.74);
    });
    batcher.withTransform(Math.PI / 2, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -collarDepth, -frameHeight, -hIn, 0, 0, 1.0, 0.28, 0.74);
    });
    batcher.withTransform(-Math.PI / 2, 0, 0, 0, () => {
      batcher.addFrontRect(mats.pitDarkStone, -hIn, hIn, -collarDepth, -frameHeight, -hIn, 0, 0, 1.0, 0.28, 0.74);
    });

    // Riveted forged-iron grate collar & heavy bars (wide spacing maximizes downward stereo vertigo)
    const rimW = 0.024;
    const rimH = 0.018;
    const rimY = -rimH * 0.5 + 0.001;
    batcher.addBox(mats.ironGrate, { cx: 0, cy: rimY, cz: -hIn + rimW * 0.5, sx: inner, sy: rimH, sz: rimW });
    batcher.addBox(mats.ironGrate, { cx: 0, cy: rimY, cz: hIn - rimW * 0.5, sx: inner, sy: rimH, sz: rimW });
    batcher.addBox(mats.ironGrate, { cx: -hIn + rimW * 0.5, cy: rimY, cz: 0, sx: rimW, sy: rimH, sz: inner - rimW * 2 });
    batcher.addBox(mats.ironGrate, { cx: hIn - rimW * 0.5, cy: rimY, cz: 0, sx: rimW, sy: rimH, sz: inner - rimW * 2 });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        batcher.addBox(mats.ironGrate, {
          cx: sx * (hIn - rimW * 0.5), cy: 0.002, cz: sz * (hIn - rimW * 0.5),
          sx: 0.015, sy: 0.007, sz: 0.015, tone: [1.24, 1.08, 0.90],
        });
      }
    }

    const bars = Math.max(3, Math.round(inner / 0.105));
    const span = inner - rimW * 2;
    for (let i = 1; i <= bars; i++) {
      const off = -span * 0.5 + (span * i) / (bars + 1);
      batcher.addBox(mats.ironGrate, {
        cx: off, cy: -0.01, cz: 0,
        sx: 0.020, sy: 0.018, sz: span, tone: [0.92, 0.88, 0.84],
      });
    }
    batcher.addBox(mats.ironGrate, {
      cx: 0, cy: -0.014, cz: 0,
      sx: span, sy: 0.016, sz: 0.022, tone: [0.85, 0.82, 0.78],
    });

    // Horizontal downward stencil aperture tucked cleanly at the bottom of the 72 cm shaft throat
    ctx.addVistaPortal?.({
      kind: "abyss",
      localPos: [0, -collarDepth + 0.004, 0],
      localRot: [-Math.PI / 2, 0, 0],
      width: inner + 0.008,
      height: inner + 0.008,
      isOuterPerimeter: true,
      motifSeed: ctx.worldSeed * 37 + ctx.virtualCoord[0] * 13 + ctx.virtualCoord[1] * 29,
    });
  },
};
