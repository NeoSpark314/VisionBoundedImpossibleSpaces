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
  artStatus: "placeholder",
  artBrief:
    "Sculpt sweeping 2-3 tile carved stone mason frieze with outer pilasters, beveled horizontal entablature & inlaid antique-brass geometric emblem (non-emissive).",
  supportedSpanLengths: [2, 3],
  recessHalfWidthRatio: 0,
  recessDepthRatio: 0,
  maxChestProtrusionRatio: 0.055,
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

    // Continuous carved upper & lower entablature rails running seamlessly across the span
    const railMinX = isLeft ? -s * 0.5 + ctx.insetL + 0.02 : -s * 0.5;
    const railMaxX = isRight ? s * 0.5 - ctx.insetR - 0.02 : s * 0.5;
    const railW = Math.max(0.08, railMaxX - railMinX);
    const railCx = (railMinX + railMaxX) * 0.5;

    for (const ry of [friezeBot - 0.022, friezeTop + 0.022]) {
      batcher.addBox(ctx.mats.trimStone, {
        cx: railCx,
        cy: ry,
        cz: zFace + 0.013,
        sx: railW,
        sy: 0.044,
        sz: 0.026,
        omitBack: true,
        aoFront: 0.95,
      });
    }

    // Carved dark stone relief bed + subtle burnished antique-brass mason bar inlay
    batcher.addBox(ctx.mats.stoneBlock, {
      cx: railCx,
      cy: (friezeBot + friezeTop) * 0.5,
      cz: zFace + 0.008,
      sx: railW,
      sy: friezeTop - friezeBot,
      sz: 0.016,
      omitBack: true,
      tone: [0.84, 0.82, 0.78],
      aoFront: 0.88,
    });
    batcher.addBox(ctx.mats.brass, {
      cx: railCx,
      cy: (friezeBot + friezeTop) * 0.5,
      cz: zFace + 0.018,
      sx: Math.max(0.04, railW - (isLeft ? 0.06 : 0) - (isRight ? 0.06 : 0)),
      sy: 0.024,
      sz: 0.008,
      omitBack: true,
      aoFront: 0.98,
    });

    // Heavy outer end pilasters framing the whole multi-tile frieze
    if (isLeft) {
      batcher.addBox(ctx.mats.trimStone, {
        cx: -s * 0.5 + ctx.insetL + 0.045,
        cy: (friezeBot + friezeTop) * 0.5,
        cz: zFace + 0.014,
        sx: 0.05,
        sy: friezeTop - friezeBot + 0.1,
        sz: 0.028,
        omitBack: true,
        aoFront: 0.96,
      });
    }
    if (isRight) {
      batcher.addBox(ctx.mats.trimStone, {
        cx: s * 0.5 - ctx.insetR - 0.045,
        cy: (friezeBot + friezeTop) * 0.5,
        cz: zFace + 0.014,
        sx: 0.05,
        sy: friezeTop - friezeBot + 0.1,
        sz: 0.028,
        omitBack: true,
        aoFront: 0.96,
      });
    }
  },
};
