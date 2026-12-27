import * as THREE from "three";
import { liveLoreIndices } from "../core/delverLore.js";
import { emitLorePlate } from "../core/guildMarks.js";
import {
  emitMasonryRelief,
  emitWallBaseShell,
  stoneMaterialForTier,
} from "../core/masonryRelief.js";
import type { WallKitSpec } from "../core/registry.js";
import {
  CORNICE_HEIGHT,
  PLINTH_HEIGHT,
  type WallKeepOutRect,
} from "../core/types.js";
import { wallWorldUOrigin } from "../core/uvTools.js";
import {
  collectWallKeepOuts,
  defaultReliefForTier,
  emitSocketTrimBands,
  wallLineSeed,
} from "./shared.js";

/**
 * 2-Tile Grand Vaulted Alcove / Crypt Sarcophagus Bay (`1.0 m` wide at `50 cm` tiles).
 *
 * Sliced strictly along tile boundaries (`[-s/2, +s/2]`):
 * - `span.index === 0` (Left Cap): outer left pilaster + left arch springer, continuous wide
 *   recessed bay and corbeled stone ledge running flush to `+s/2`.
 * - `span.index === 1` (Right Cap): continuous wide recessed bay running flush from `-s/2`
 *   to outer right pilaster + right arch springer.
 *
 * Vision-bounded & corner-safe guarantees:
 * - Zero self-illumination (`emissive = 0`, 100% horizontal lantern fog).
 * - Outer corner half keeps `recessHalfWidthRatio + recessDepthRatio <= 0.46` (`0.28 + 0.16 = 0.44`).
 */
export const grandArchAlcoveKit: WallKitSpec = {
  id: "grand_arch_alcove",
  label: "2-Tile Grand Sarcophagus Alcove",
  artStatus: "placeholder",
  artBrief:
    "Sculpt continuous 2-tile wide arched tomb bay with carved side pilasters, spanning voussoir arch, recessed slab shelf & iron grate rail (zero self-illumination).",
  supportedSpanLengths: [2],
  recessHalfWidthRatio: 0.28,
  recessDepthRatio: 0.16,
  maxChestProtrusionRatio: 0.06,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);

    const spanIdx = ctx.span?.index ?? 0;
    const spanLen = ctx.span?.length ?? 1;
    const isLeft = spanIdx === 0;
    const isRight = spanIdx === spanLen - 1;

    const nicheBot = 0.86;
    const nicheTop = 1.62;
    const depth = s * grandArchAlcoveKit.recessDepthRatio;
    const outerMargin = s * (0.5 - grandArchAlcoveKit.recessHalfWidthRatio);
    const xMin = isLeft ? -s * 0.5 + outerMargin : -s * 0.5;
    const xMax = isRight ? s * 0.5 - outerMargin : s * 0.5;
    const bayW = xMax - xMin;
    const bayCx = (xMin + xMax) * 0.5;
    const jambW = 0.032;

    const opening: WallKeepOutRect = { minX: xMin, maxX: xMax, minY: nicheBot, maxY: nicheTop };
    const frameKeepOut: WallKeepOutRect = {
      minX: isLeft ? xMin - jambW - 0.004 : -s * 0.5,
      maxX: isRight ? xMax + jambW + 0.004 : s * 0.5,
      minY: nicheBot - 0.04,
      maxY: nicheTop + 0.095,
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

    // Emit strictly inward-facing cavity planes (skip inner seam wall where tiles join!)
    const stoneMat = stoneMaterialForTier(ctx.depthTier, ctx.mats);
    const zBack = zFace - depth;
    batcher.addFrontRect(stoneMat, xMin, xMax, nicheBot, nicheTop, zBack, 0, 0, 1.0, 0.44, 0.56);

    if (isLeft) {
      batcher.addQuad(
        stoneMat,
        [xMin, nicheBot, zFace],
        [xMin, nicheBot, zBack],
        [xMin, nicheTop, zBack],
        [xMin, nicheTop, zFace],
        [0, nicheBot],
        [depth, nicheBot],
        [depth, nicheTop],
        [0, nicheTop],
        [0.88, 0.88, 0.88],
        [0.46, 0.46, 0.46],
        [0.46, 0.46, 0.46],
        [0.88, 0.88, 0.88]
      );
      batcher.addBox(ctx.mats.trimStone, {
        cx: xMin - jambW * 0.5,
        cy: (nicheBot + nicheTop) * 0.5,
        cz: zFace + 0.011,
        sx: jambW,
        sy: nicheTop - nicheBot + 0.04,
        sz: 0.022,
        omitBack: true,
        aoFront: 0.94,
        aoSide: 0.82,
      });
    }

    if (isRight) {
      batcher.addQuad(
        stoneMat,
        [xMax, nicheBot, zBack],
        [xMax, nicheBot, zFace],
        [xMax, nicheTop, zFace],
        [xMax, nicheTop, zBack],
        [0, nicheBot],
        [depth, nicheBot],
        [depth, nicheTop],
        [0, nicheTop],
        [0.46, 0.46, 0.46],
        [0.88, 0.88, 0.88],
        [0.88, 0.88, 0.88],
        [0.46, 0.46, 0.46]
      );
      batcher.addBox(ctx.mats.trimStone, {
        cx: xMax + jambW * 0.5,
        cy: (nicheBot + nicheTop) * 0.5,
        cz: zFace + 0.011,
        sx: jambW,
        sy: nicheTop - nicheBot + 0.04,
        sz: 0.022,
        omitBack: true,
        aoFront: 0.94,
        aoSide: 0.82,
      });
    }

    // Continuous recessed ceiling & floor shelf running flush across the interior tile seam
    batcher.addQuad(
      ctx.mats.trimStone,
      [xMin, nicheTop, zBack],
      [xMax, nicheTop, zBack],
      [xMax, nicheTop, zFace],
      [xMin, nicheTop, zFace],
      [0, 0],
      [bayW, 0],
      [bayW, depth],
      [0, depth],
      [0.42, 0.42, 0.42],
      [0.42, 0.42, 0.42],
      [0.84, 0.84, 0.84],
      [0.84, 0.84, 0.84]
    );
    batcher.addQuad(
      ctx.mats.trimStone,
      [xMin, nicheBot, zFace],
      [xMax, nicheBot, zFace],
      [xMax, nicheBot, zBack],
      [xMin, nicheBot, zBack],
      [0, 0],
      [bayW, 0],
      [bayW, depth],
      [0, depth],
      [0.9, 0.9, 0.9],
      [0.9, 0.9, 0.9],
      [0.48, 0.48, 0.48],
      [0.48, 0.48, 0.48]
    );

    // Spanning carved stone sill + overhead lintel cornice
    batcher.addBox(ctx.mats.trimStone, {
      cx: bayCx,
      cy: nicheBot - 0.018,
      cz: zFace + 0.014,
      sx: bayW + (isLeft ? jambW : 0) + (isRight ? jambW : 0),
      sy: 0.036,
      sz: 0.028,
      omitBack: true,
      aoFront: 0.95,
    });
    batcher.addBox(ctx.mats.trimStone, {
      cx: bayCx,
      cy: nicheTop + 0.036,
      cz: zFace + 0.014,
      sx: bayW + (isLeft ? jambW : 0) + (isRight ? jambW : 0),
      sy: 0.072,
      sz: 0.028,
      omitBack: true,
      aoFront: 0.96,
    });
  },
};

/**
 * 2- or 3-Tile Mason's Guild Carved Relief Frieze Wall (`1.0–1.5 m` wide at `50 cm` tiles).
 *
 * Flush architectural centerpiece (zero outward recess, zero self-illumination):
 * - Outer caps (`index === 0`, `index === length - 1`) anchor heavy beveled stone pilasters.
 * - Continuous horizontal carved stone dado & frieze rails weld seamlessly across every slice.
 * - Interior bays carry recessed dark-stone & antique-brass mason relief panels.
 */
export const guildReliefWallKit: WallKitSpec = {
  id: "guild_relief_wall",
  label: "2–3-Tile Mason's Relief Frieze",
  artStatus: "polished",
  supportedSpanLengths: [2, 3],
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.068,
  emit: (ctx, batcher) => {
    const s = ctx.tileSize;
    const h = ctx.wallHeight;
    const zFace = -s / 2;
    const worldU0 = wallWorldUOrigin(ctx.virtualCoord, ctx.cardinal, s);

    const spanIdx = ctx.span?.index ?? 0;
    const spanLen = ctx.span?.length ?? 1;
    const isLeft = spanIdx === 0;
    const isRight = spanIdx === spanLen - 1;

    const friezeBot = 1.02;
    const friezeTop = 1.66;
    const friezeKeepOut: WallKeepOutRect = {
      minX: -s * 0.5,
      maxX: s * 0.5,
      minY: friezeBot - 0.05,
      maxY: friezeTop + 0.05,
    };

    emitWallBaseShell(batcher, ctx.mats.stoneMortarBed, s, h, worldU0, []);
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
      keepOuts: collectWallKeepOuts(ctx, [friezeKeepOut]),
    });
    emitSocketTrimBands(batcher, ctx, worldU0, false);

    // Mouldings reach the exact seam. All carving that rises above them
    // stays in its own bay, even at the minimum 45 cm tile size.
    const left = -s / 2 + (isLeft ? ctx.insetL + 0.004 : 0);
    const right = s / 2 - (isRight ? ctx.insetR + 0.004 : 0);
    const mid = (friezeBot + friezeTop) / 2;
    const slot = collectWallKeepOuts(ctx)[0];
    const intersects = (x0: number, x1: number, y0: number, y1: number) =>
      slot && x0 < slot.maxX && x1 > slot.minX && y0 < slot.maxY && y1 > slot.minY;
    function stone(x0: number, x1: number, y0: number, y1: number, depth: number, dark = false): void {
      if (x1 <= x0 || y1 <= y0) return;
      if (slot && intersects(x0, x1, y0, y1)) {
        // Leave the entire padded mount available, including through the rails.
        stone(x0, x1, y0, slot.minY, depth, dark);
        stone(x0, x1, slot.maxY, y1, depth, dark);
        stone(x0, slot.minX, Math.max(y0, slot.minY), Math.min(y1, slot.maxY), depth, dark);
        stone(slot.maxX, x1, Math.max(y0, slot.minY), Math.min(y1, slot.maxY), depth, dark);
        return;
      }
      batcher.addBeveledStone(dark ? ctx.mats.stoneBlock : ctx.mats.trimStone, {
        x0, x1, y0, y1, zBase: zFace, depth, bevel: 0.006,
        flushLeft: x0 === -s / 2, flushRight: x1 === s / 2,
        uvPhaseX: worldU0 + s / 2, uvPhaseY: 0, aoBase: 0.49, aoFace: dark ? 0.65 : 0.96,
        tone: dark ? [0.63, 0.68, 0.71] : [1, 0.97, 0.88],
      });
    }
    stone(left, right, friezeBot, friezeTop, 0.008, true);
    for (const sign of [-1, 1]) {
      const railY = mid + sign * 0.34;
      stone(left, right, railY - 0.02, railY + 0.02, 0.029);
      stone(left, right, railY - 0.036, railY + 0.036, 0.018);
      const y = mid + sign * 0.26;
      if (!intersects(left, right, y - 0.01, y + 0.01)) {
        batcher.addBox(ctx.mats.collectibleMetal, {
          cx: (left + right) / 2, cy: y, cz: zFace + 0.01,
          sx: right - left, sy: 0.009, sz: 0.006, omitBack: true, tone: [0.7, 0.39, 0.13],
        });
      }
      if (sign < 0 ? !isLeft : !isRight) continue;
      const x = sign < 0 ? left + 0.028 : right - 0.028;
      stone(x - 0.022, x + 0.022, mid - 0.305, mid + 0.305, 0.025);
      for (const end of [-1, 1]) {
        const cy = mid + end * 0.28;
        stone(x - 0.028, x + 0.028, cy - 0.026, cy + 0.026, 0.029);
      }
    }

    const a = left + (isLeft ? 0.06 : 0.008);
    const b = right - (isRight ? 0.06 : 0.008);
    const cx = (a + b) / 2;
    if (intersects(a, b, mid - 0.24, mid + 0.24)) return;
    const seed = Math.abs(ctx.span?.spanSeed ?? ctx.faceSeed);
    const plateBay = spanLen === 2 ? seed % 2 : Math.floor(spanLen / 2);
    if (spanIdx === plateBay) {
      const entry = liveLoreIndices[Math.floor(seed / 2) % liveLoreIndices.length]!;
      batcher.withTransform(0, cx, mid, zFace + 0.007, () => {
        emitLorePlate(batcher, ctx.mats, entry, Math.min(1, (b - a) / 0.32), 0.63);
      });
    } else {
      // Nested mason's squares are deliberately symmetric. Arrows are reserved
      // for real forward transitions, never arbitrary closed wall faces.
      const r = Math.min(0.18, (b - a) * 0.46);
      const diamond = (radius: number) => new THREE.Shape([
        new THREE.Vector2(radius, 0), new THREE.Vector2(0, radius),
        new THREE.Vector2(-radius, 0), new THREE.Vector2(0, -radius),
      ]);
      for (const [radius, width, bevel, mat, tone] of [
        [r, 0.024, 0.004, ctx.mats.trimStone, [1, 0.96, 0.86]],
        [r * 0.69, 0.012, 0.002, ctx.mats.collectibleMetal, [0.8, 0.43, 0.12]],
      ] as const) {
        const frame = diamond(radius);
        frame.holes.push(diamond(radius - width));
        const geo = new THREE.ExtrudeGeometry(frame, {
          depth: 0.008, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1,
        });
        batcher.addBufferGeometry(mat, geo.translate(cx, mid, zFace + 0.008), { tone });
      }
      for (let i = 0; i < 8; i++) {
        const length = r * (i % 2 ? 0.15 : 0.25);
        const ray = new THREE.OctahedronGeometry(1).scale(length, r * 0.088, 0.009);
        ray.translate(length, 0, 0).rotateZ(i * Math.PI / 4).translate(cx, mid, zFace + 0.011);
        batcher.addBufferGeometry(ctx.mats.collectibleMetal, ray, { tone: [0.82, 0.47, 0.14] });
      }
    }
  },
};
