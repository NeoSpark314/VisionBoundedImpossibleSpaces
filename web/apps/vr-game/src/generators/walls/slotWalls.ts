import { emitLorePlate } from "../core/guildMarks.js";
import { QUARRY_SETBACK } from "../core/masonryRelief.js";
import type { WallKitSpec } from "../core/registry.js";
import {
  slotKeepOutRect,
  type WallSlot,
} from "../core/types.js";
import { deterministicRand, wallWorldUOrigin } from "../core/uvTools.js";
import {
  collectWallKeepOuts,
  emitWallMasonryShell,
  wallRelief,
  emitSocketTrimBands,
} from "./shared.js";

export { concaveNicheKit } from "./vaultBays.js";

/** Parse a milestone Roman numeral (`V`, `X`, `XV`, ...) back into its integer step count. */
function parseRomanValue(label: string | null): number {
  if (!label) return 5;
  const vals: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0;
  for (let i = 0; i < label.length; i++) {
    const cur = vals[label[i]!] ?? 0;
    const next = vals[label[i + 1] ?? ""] ?? 0;
    total += cur < next ? -cur : cur;
  }
  return Math.max(1, total);
}

/**
 * Pure 3D Carved Quarry Survey Milestone Stone:
 * - Upper carved stratum notches indicate floor depth (1, 2, or 3 bars).
 * - Lower carved 5-tally gates (`||||/`, up to 8 groups = 40 steps) track backbone distance.
 * - Zero canvas textures, zero decorative brass; pinned with forged iron cramps.
 */
export const romanPlaqueKit: WallKitSpec = {
  id: "roman_plaque",
  artStatus: "polished",
  label: "Carved Quarry Survey Milestone",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.06,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);
    const maxW = Math.max(0.18, s - 2 * Math.max(ctx.insetL, ctx.insetR) - 0.046);
    const slabW = Math.min(0.32, s * 0.6, maxW);
    const slabH = Math.min(0.26, slabW * 0.84);
    const slabY = 1.31 + deterministicRand(ctx.faceSeed, 8) * 0.14;

    const slot: WallSlot = {
      kind: "plaque",
      label: ctx.romanLabel ?? "V",
      width: slabW,
      height: slabH,
      centerY: slabY,
    };

    const deep = emitWallMasonryShell(batcher, ctx, {
      style: wallRelief(ctx),
      worldU0,
      keepOuts: collectWallKeepOuts(ctx, [slotKeepOutRect(slot, 0.02)!]),
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

    const hw = slabW * 0.5;
    const hh = slabH * 0.5;
    const backSeat = deep ? Math.max(0, Math.min(QUARRY_SETBACK, s * 0.5 - (hw + 0.016) - 0.02)) : 0;

    // Rough-hewn dressed limestone survey stone embedded into deep masonry (front at zFace + 0.014)
    batcher.addBeveledStone(ctx.mats.trimStone, {
      x0: -hw - 0.012, x1: hw + 0.012, y0: slabY - hh - 0.012, y1: slabY + hh + 0.012,
      zBase: zFace - backSeat, depth: 0.014 + backSeat, bevel: 0.008,
      uvPhaseX: worldU0 + s * 0.5, uvPhaseY: slabY,
      tone: [0.84, 0.81, 0.75], aoBase: 0.38, aoFace: 0.88,
    });

    // Raised chiseled tablet panel face strictly proud of outer stone (zFace + 0.014 .. + 0.021)
    const padX = 0.018;
    const padY = 0.018;
    batcher.addBeveledStone(ctx.mats.stoneBlock, {
      x0: -hw + padX, x1: hw - padX, y0: slabY - hh + padY, y1: slabY + hh - padY,
      zBase: zFace + 0.014, depth: 0.007, bevel: 0.004,
      uvPhaseX: worldU0 + s * 0.5, uvPhaseY: slabY,
      tone: [0.66, 0.65, 0.62], aoBase: 0.42, aoFace: 0.72,
    });

    // Dark forged iron stone cramps pinning the outer survey stone rim
    for (const sx of [-1, 1]) {
      const cy = slabY + (sx < 0 ? 0.025 : -0.025);
      batcher.addBox(ctx.mats.ironGrate, {
        cx: sx * (hw + 0.004), cy, cz: zFace + 0.0185,
        sx: 0.026, sy: 0.014, sz: 0.007, omitBack: true,
        tone: [0.86, 0.82, 0.78],
      });
    }

    // Upper stratum depth header (1, 2, or 3 carved vertical bars + horizontal rule)
    const depthBars = Math.max(1, Math.min(3, ctx.floorDepth ?? 1));
    const headerY = slabY + hh - padY - 0.024;
    const ruleY = headerY - 0.018;
    batcher.addBox(ctx.mats.pitDarkStone, {
      cx: 0, cy: ruleY, cz: zFace + 0.023,
      sx: Math.max(0.08, slabW - padX * 2 - 0.036), sy: 0.004, sz: 0.003, omitBack: true,
    });
    for (let d = 0; d < depthBars; d++) {
      const dx = (d - (depthBars - 1) * 0.5) * 0.020;
      batcher.addBox(ctx.mats.ironGrate, {
        cx: dx, cy: headerY, cz: zFace + 0.0235,
        sx: 0.007, sy: 0.024, sz: 0.004, omitBack: true,
        tone: [0.92, 0.88, 0.82],
      });
    }

    // Lower carved quarry tally gates (`||||/` per 5 steps, up to 8 gates across 1-2 rows)
    const steps = parseRomanValue(ctx.romanLabel);
    const groups = Math.max(1, Math.min(8, Math.round(steps / 5)));
    const rows = groups > 4 ? 2 : 1;
    const perRow = Math.ceil(groups / rows);
    const innerW = Math.max(0.08, slabW - padX * 2 - 0.026);
    const tallyTop = ruleY - 0.012;
    const tallyBot = slabY - hh + padY + 0.014;
    const innerH = Math.max(0.05, tallyTop - tallyBot);
    const tallyMidY = (tallyTop + tallyBot) * 0.5;
    const cellW = innerW / perRow;
    const cellH = innerH / rows;
    const markH = Math.min(0.056, cellH * 0.72);
    const groupW = Math.min(0.050, cellW * 0.74);

    for (let g = 0; g < groups; g++) {
      const row = Math.floor(g / perRow);
      const col = g % perRow;
      const colsInThisRow = row === rows - 1 ? groups - row * perRow : perRow;
      const gcx = (col - (colsInThisRow - 1) * 0.5) * cellW;
      const gcy = tallyMidY + ((rows - 1) * 0.5 - row) * cellH;

      for (let k = 0; k < 4; k++) {
        const kx = gcx + ((k - 1.5) / 3) * groupW;
        const tilt = (deterministicRand(ctx.faceSeed, 30 + g * 8 + k) - 0.5) * 0.08;
        const hVar = markH * (0.9 + deterministicRand(ctx.faceSeed, 90 + g * 8 + k) * 0.14);
        batcher.addBox(ctx.mats.pitDarkStone, {
          cx: kx, cy: gcy, cz: zFace + 0.0235,
          sx: 0.0052, sy: hVar, sz: 0.004, rotZ: tilt, omitBack: true,
        });
      }
      const diagLen = Math.hypot(groupW * 1.18, markH * 0.78);
      const diagAng = -Math.atan2(groupW * 1.18, markH * 0.78);
      batcher.addBox(ctx.mats.pitDarkStone, {
        cx: gcx, cy: gcy, cz: zFace + 0.0278,
        sx: 0.0054, sy: diagLen, sz: 0.003, rotZ: diagAng, omitBack: true,
      });
    }
  },
};

/**
 * Quarry-native wall-mounted chalked slate tablet (`delver_slate`):
 * Iron-pinned dark wet slate bearing contextual clues & multi-concept delver humor.
 */
export const delverSlateKit: WallKitSpec = {
  id: "delver_slate",
  artStatus: "polished",
  label: "Chalked Quarry Delver Slate",
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.07,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);
    const maxW = Math.max(0.20, s - 2 * Math.max(ctx.insetL, ctx.insetR) - 0.030);
    const scale = Math.min(0.96, maxW / 0.312);
    const slabW = 0.312 * scale;
    const slabH = 0.208 * scale;
    const slabY = 1.34 + (deterministicRand(ctx.faceSeed, 17) - 0.5) * 0.08;

    const slot: WallSlot = {
      kind: "plaque",
      label: "slate",
      width: slabW,
      height: slabH,
      centerY: slabY,
    };

    emitWallMasonryShell(batcher, ctx, {
      style: wallRelief(ctx),
      worldU0,
      keepOuts: collectWallKeepOuts(ctx, [slotKeepOutRect(slot, 0.018)!]),
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

    batcher.withTransform(0, 0, slabY, zFace, () => {
      emitLorePlate(batcher, ctx.mats, ctx.loreIndex ?? ctx.faceSeed, scale, 0.92);
    });
    ctx.contacts?.boxes.push({
      x0: -slabW * 0.5,
      x1: slabW * 0.5,
      y0: slabY - slabH * 0.5,
      y1: slabY + slabH * 0.5,
      z0: 0,
      z1: 0.024,
      material: "stone",
    });
  },
};
