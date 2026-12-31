import * as THREE from "three";
import { QUARRY_SETBACK } from "../core/masonryRelief.js";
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
  emitWallMasonryShell,
  wallRelief,
  emitSocketTrimBands,
} from "./shared.js";

function quarry(id: string, label: string, style: MasonryReliefStyle): WallKitSpec {
  return {
    id, label, artStatus: "polished",
    recessHalfWidthRatio: 0, recessDepthRatio: 0, maxChestProtrusionRatio: 0.06,
    emit(ctx, batch) {
      const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, ctx.tileSize);
      emitWallMasonryShell(batch, ctx, { style, worldU0 });
      emitSocketTrimBands(batch, ctx, worldU0, false);

      // Seeded industrial quarry ironwork (forged masonry tie-anchor or mooring ring) on ~20% of faces
      if (!ctx.slot || ctx.slot.kind === "none") {
        const roll = deterministicRand(ctx.faceSeed, 71);
        const { width, centerX } = clearSpan(ctx);
        if (roll < 0.22 && width >= 0.28) {
          const zFace = -ctx.tileSize * 0.5;
          const cy = 1.24 + deterministicRand(ctx.faceSeed, 72) * 0.32;
          const cx = centerX + (deterministicRand(ctx.faceSeed, 73) - 0.5) * Math.min(0.08, width * 0.2);
          if (roll < 0.12) {
            // Forged masonry X-tie anchor bolted into the rock
            for (const rot of [Math.PI / 4, -Math.PI / 4]) {
              batch.addBox(ctx.mats.ironGrate, {
                cx, cy, cz: zFace + 0.014, sx: 0.14, sy: 0.018, sz: 0.008,
                rotZ: rot, omitBack: true,
              });
            }
            batch.addBox(ctx.mats.ironGrate, {
              cx, cy, cz: zFace + 0.018, sx: 0.024, sy: 0.024, sz: 0.007,
              omitBack: true, tone: [1.15, 1.04, 0.9],
            });
          } else {
            // Forged iron mooring ring & bolted iron plate
            batch.addBox(ctx.mats.ironGrate, {
              cx, cy, cz: zFace + 0.014, sx: 0.068, sy: 0.068, sz: 0.008, omitBack: true,
            });
            const ring = new THREE.TorusGeometry(0.036, 0.0075, 6, 14);
            batch.addBufferGeometry(
              ctx.mats.ironGrate,
              ring.translate(cx, cy - 0.036, zFace + 0.014),
              { tone: [0.92, 0.88, 0.84] }
            );
          }
        }
      }
    },
  };
}

export const brickPlainKit = quarry("brick_plain", "Split Quarry Boulders", "running_bond");
export const brickCrackedKit = quarry("brick_cracked", "Fractured Quarry Stone", "cracked_bond");
export const irregularStonesKit = quarry("irregular_stones", "Irregular Fieldstone", "irregular_fieldstone");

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

    const colW = Math.min(0.188, width * 0.46);
    const colD = Math.min(0.03, s * 0.06);
    const baseW = colW + 0.022;
    const baseH = 0.24;
    const capH = 0.12;
    const shaftBot = PLINTH_HEIGHT + baseH;
    const shaftTop = h - CORNICE_HEIGHT - capH;

    ctx.contacts?.boxes.push({ x0: centerX-colW/2, x1: centerX+colW/2, y0: PLINTH_HEIGHT,
      y1: shaftTop, z0: 0, z1: colD, material: "stone" });
    const buttressKeepOut: WallKeepOutRect = {
      minX: centerX - colW * 0.5 - 0.006,
      maxX: centerX + colW * 0.5 + 0.006,
      minY: PLINTH_HEIGHT,
      maxY: h - CORNICE_HEIGHT,
      filled: true,
    };

    const deep = emitWallMasonryShell(batcher, ctx, {
      style: wallRelief(ctx),
      worldU0,
      keepOuts: collectWallKeepOuts(ctx, [buttressKeepOut]),
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

    const pierMaxX = Math.max(Math.abs(centerX - baseW * 0.5), Math.abs(centerX + baseW * 0.5));
    const backSeat = deep ? Math.max(0, Math.min(QUARRY_SETBACK, s * 0.5 - pierMaxX - 0.02)) : 0;
    const stone = (y0: number, y1: number, w: number, d: number, shade = 1) =>
      batcher.addBeveledStone(ctx.mats.trimStone, {
        x0: centerX - w / 2, x1: centerX + w / 2, y0, y1, depth: d + backSeat,
        bevel: 0.008, zBase: zFace - backSeat, uvPhaseX: worldU0 + s / 2, uvPhaseY: 0,
        tone: [shade, shade * 0.96, shade * 0.87],
      });
    const rim = Math.min(0.033, 0.068 * s);
    stone(PLINTH_HEIGHT, shaftBot, baseW, rim);
    stone(shaftTop, shaftTop + capH, baseW, rim);
    const courses = 4 + Math.floor(rand(3) * 3);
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
