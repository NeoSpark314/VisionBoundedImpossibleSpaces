import * as THREE from "three";
import { hewnOak } from "../core/hewnOak.js";
import type { WallKitSpec } from "../core/registry.js";
import { type WallKeepOutRect } from "../core/types.js";
import { wallWorldUOrigin } from "../core/uvTools.js";
import {
  collectWallKeepOuts,
  cornerLegs,
  emitWallMasonryShell,
  wallRelief,
  emitSocketTrimBands,
} from "./shared.js";

/**
 * 2- or 3-Tile Grounded Quarry Structural Span (`1.0–1.5 m` wide at `50 cm` tiles).
 *
 * Flush architectural centerpiece (zero outward recess, zero bright decorative brass, zero
 * extra draw calls — 100% batched into quarry stone, hewn oak, and forged iron).
 * Deterministically picks one of three seeded flooded-quarry engineering styles per span:
 * - Variant 0: Heavy Timber Mine-Shoring Span (continuous oak beams, iron-collared posts, braces)
 * - Variant 1: Blind Masonry Arcade & Iron Tie-Rods (carved stone arches + bolted iron tie-rods)
 * - Variant 2: Flood-Gauge Ashlar & Iron Mooring Wall (carved water-level notches + iron ring)
 */
export const guildReliefWallKit: WallKitSpec = {
  id: "guild_relief_wall",
  label: "2–3-Tile Quarry Structural Span",
  artStatus: "polished",
  supportedSpanLengths: [2, 3],
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.068,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);

    const spanIdx = ctx.span?.index ?? 0;
    const spanLen = ctx.span?.length ?? 1;
    const isLeft = spanIdx === 0;
    const isRight = spanIdx === spanLen - 1;
    const seed = Math.abs(ctx.span?.spanSeed ?? ctx.faceSeed);
    const variant = seed % 3;

    const bandBot = variant === 0 ? 0.84 : 0.96;
    const bandTop = variant === 0 ? 1.72 : 1.66;
    const [legL, legR] = cornerLegs(ctx);
    const bandKeepOut: WallKeepOutRect = {
      minX: -s * 0.5 + legL,
      maxX: s * 0.5 - legR,
      minY: bandBot - 0.04,
      maxY: bandTop + 0.04,
    };

    emitWallMasonryShell(batcher, ctx, {
      style: wallRelief(ctx),
      worldU0,
      keepOuts: collectWallKeepOuts(ctx, variant === 0 ? [] : [bandKeepOut]),
    });
    emitSocketTrimBands(batcher, ctx, worldU0, variant === 0);

    const left = -s / 2 + (isLeft ? ctx.insetL + legL + 0.004 : 0);
    const right = s / 2 - (isRight ? ctx.insetR + legR + 0.004 : 0);
    const mid = (bandBot + bandTop) * 0.5;
    const slot = collectWallKeepOuts(ctx)[0];
    const intersects = (x0: number, x1: number, y0: number, y1: number) =>
      Boolean(slot && x0 < slot.maxX && x1 > slot.minX && y0 < slot.maxY && y1 > slot.minY);

    function stone(x0: number, x1: number, y0: number, y1: number, depth: number, dark = false): void {
      if (x1 <= x0 || y1 <= y0) return;
      if (slot && intersects(x0, x1, y0, y1)) {
        stone(x0, x1, y0, slot.minY, depth, dark);
        stone(x0, x1, slot.maxY, y1, depth, dark);
        stone(x0, slot.minX, Math.max(y0, slot.minY), Math.min(y1, slot.maxY), depth, dark);
        stone(slot.maxX, x1, Math.max(y0, slot.minY), Math.min(y1, slot.maxY), depth, dark);
        return;
      }
      batcher.addBeveledStone(dark ? ctx.mats.stoneBlock : ctx.mats.trimStone, {
        x0, x1, y0, y1, zBase: zFace, depth, bevel: 0.006,
        flushLeft: x0 === -s / 2, flushRight: x1 === s / 2,
        uvPhaseX: worldU0 + s / 2, uvPhaseY: 0, aoBase: 0.42, aoFace: dark ? 0.56 : 0.9,
        tone: dark ? [0.58, 0.6, 0.62] : [0.88, 0.85, 0.78],
      });
    }

    const spanW = right - left;
    const cx = (left + right) * 0.5;
    const beamD = Math.min(0.028, s * 0.056);

    if (variant === 0) {
      // Variant 0: Heavy Timber Mine-Shoring Span — continuous oak beams, iron collars & knee braces
      for (const yBar of [bandBot, bandTop]) {
        if (!intersects(left, right, yBar - 0.055, yBar + 0.055)) {
          hewnOak(batcher, ctx.mats.timberWood, {
            cx, cy: yBar, cz: zFace + beamD * 0.5, sx: spanW, sy: 0.105, sz: beamD,
            metersPerRepeat: 0.72, uvPhaseX: worldU0, alignVToLongest: true, omitBack: true,
          });
          // Forged iron splice plates at slice joints
          if (!isLeft && !intersects(left, left + 0.04, yBar - 0.055, yBar + 0.055)) {
            batcher.addBox(ctx.mats.ironGrate, {
              cx: left + 0.018, cy: yBar, cz: zFace + beamD + 0.003,
              sx: 0.036, sy: 0.095, sz: 0.006, omitBack: true,
            });
          }
          if (!isRight && !intersects(right - 0.04, right, yBar - 0.055, yBar + 0.055)) {
            batcher.addBox(ctx.mats.ironGrate, {
              cx: right - 0.018, cy: yBar, cz: zFace + beamD + 0.003,
              sx: 0.036, sy: 0.095, sz: 0.006, omitBack: true,
            });
          }
        }
      }

      // Outer vertical shoring posts on caps
      for (const [enabled, px] of [[isLeft, left + 0.046], [isRight, right - 0.046]] as const) {
        if (!enabled || intersects(px - 0.044, px + 0.044, bandBot, bandTop)) continue;
        hewnOak(batcher, ctx.mats.timberWood, {
          cx: px, cy: mid, cz: zFace + beamD * 0.52,
          sx: 0.084, sy: bandTop - bandBot, sz: beamD,
          metersPerRepeat: 0.72, alignVToLongest: true, omitBack: true,
        });
        for (const cy of [bandBot + 0.09, bandTop - 0.09]) {
          batcher.addBox(ctx.mats.ironGrate, {
            cx: px, cy, cz: zFace + beamD + 0.002,
            sx: 0.09, sy: 0.044, sz: 0.008, omitBack: true,
          });
        }
      }

      // Forged iron masonry X-anchor plate bolted into the quarry stone between beams
      if (!intersects(cx - 0.09, cx + 0.09, mid - 0.09, mid + 0.09)) {
        for (const rot of [Math.PI / 4, -Math.PI / 4]) {
          batcher.addBox(ctx.mats.ironGrate, {
            cx, cy: mid, cz: zFace + 0.022,
            sx: 0.16, sy: 0.022, sz: 0.01, rotZ: rot, omitBack: true,
          });
        }
        batcher.addBox(ctx.mats.ironGrate, {
          cx, cy: mid, cz: zFace + 0.028,
          sx: 0.032, sy: 0.032, sz: 0.01, omitBack: true, tone: [1.18, 1.05, 0.9],
        });
      }
      return;
    }

    if (variant === 1) {
      // Variant 1: Blind Masonry Arcade & Continuous Forged Iron Tie-Rod
      stone(left, right, bandBot, bandTop, 0.007, true);
      for (const railY of [bandBot - 0.02, bandTop + 0.02]) {
        stone(left, right, railY - 0.022, railY + 0.022, 0.027);
      }
      // Stone pilasters at slice edges forming a continuous blind arcade
      for (const [edge, px] of [[true, left + 0.026], [true, right - 0.026]] as const) {
        if (!edge) continue;
        stone(px - 0.024, px + 0.024, bandBot, bandTop, 0.024);
      }
      // Corbelled stone blind arch lintel spanning between pilasters
      const innerL = left + 0.052;
      const innerR = right - 0.052;
      if (innerR > innerL + 0.08) {
        stone(innerL, innerR, bandTop - 0.075, bandTop - 0.01, 0.02);
        const stepW = (innerR - innerL) * 0.24;
        stone(innerL, innerL + stepW, bandTop - 0.145, bandTop - 0.072, 0.018);
        stone(innerR - stepW, innerR, bandTop - 0.145, bandTop - 0.072, 0.018);
      }
      // Continuous horizontal forged iron tie-rod + bolted anchor turnbuckle across the span
      if (!intersects(left, right, mid - 0.03, mid + 0.03)) {
        batcher.addBox(ctx.mats.ironGrate, {
          cx, cy: mid, cz: zFace + 0.018,
          sx: spanW, sy: 0.015, sz: 0.014, omitBack: true,
        });
        // Turnbuckle / forged collar at center of each bay
        batcher.addBox(ctx.mats.ironGrate, {
          cx, cy: mid, cz: zFace + 0.02,
          sx: 0.068, sy: 0.032, sz: 0.02, omitBack: true, tone: [1.14, 1.02, 0.88],
        });
        for (const [cap, ax] of [[isLeft, left + 0.032], [isRight, right - 0.032]] as const) {
          if (!cap) continue;
          batcher.addBox(ctx.mats.ironGrate, {
            cx: ax, cy: mid, cz: zFace + 0.025,
            sx: 0.028, sy: 0.14, sz: 0.014, omitBack: true,
          });
        }
      }
      return;
    }

    // Variant 2: Flood-Gauge Ashlar & Forged Iron Mooring Wall
    stone(left, right, bandBot, bandTop, 0.01, true);
    stone(left, right, bandBot - 0.032, bandBot + 0.008, 0.026);
    stone(left, right, bandTop - 0.008, bandTop + 0.032, 0.024);

    // Dressed limestone courses with carved high-water flood gauge notches
    const courses = 3;
    const courseH = (bandTop - bandBot) / courses;
    for (let i = 0; i < courses; i++) {
      const y0 = bandBot + i * courseH + 0.004;
      const y1 = bandBot + (i + 1) * courseH - 0.004;
      stone(left, right, y0, y1, 0.016 + (i % 2) * 0.004);
    }

    // Deeply recessed carved flood-level survey ticks (pure geometry, zero text)
    const focalBay = spanLen === 2 ? seed % 2 : Math.floor(spanLen / 2);
    if (!intersects(cx - 0.1, cx + 0.1, bandBot + 0.06, bandTop - 0.06)) {
      if (spanIdx === focalBay) {
        // Heavy forged iron mooring ring & bolted iron anchor boss
        batcher.addBox(ctx.mats.ironGrate, {
          cx, cy: mid + 0.02, cz: zFace + 0.02,
          sx: 0.092, sy: 0.092, sz: 0.01, omitBack: true,
        });
        for (const sx of [-1, 1]) {
          for (const sy of [-1, 1]) {
            batcher.addBox(ctx.mats.ironGrate, {
              cx: cx + sx * 0.032, cy: mid + 0.02 + sy * 0.032, cz: zFace + 0.026,
              sx: 0.012, sy: 0.012, sz: 0.007, omitBack: true, tone: [1.2, 1.06, 0.9],
            });
          }
        }
        const ring = new THREE.TorusGeometry(0.05, 0.01, 7, 16);
        batcher.addBufferGeometry(
          ctx.mats.ironGrate,
          ring.translate(cx, mid - 0.032, zFace + 0.021),
          { tone: [0.92, 0.88, 0.84], ao: 0.94 }
        );
      } else {
        // Carved stone flood-gauge scale (5 recessed horizontal water-level notches + vertical spine)
        batcher.addBox(ctx.mats.pitDarkStone, {
          cx, cy: mid, cz: zFace + 0.018,
          sx: 0.012, sy: 0.42, sz: 0.007, omitBack: true,
        });
        for (let k = -2; k <= 2; k++) {
          const major = k === 0 || Math.abs(k) === 2;
          batcher.addBox(ctx.mats.pitDarkStone, {
            cx: cx + (major ? 0.032 : 0.02),
            cy: mid + k * 0.088,
            cz: zFace + 0.018,
            sx: major ? 0.068 : 0.044,
            sy: 0.012,
            sz: 0.007,
            omitBack: true,
          });
        }
      }
    }
  },
};
