import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import type { GeometryBatcher } from "../core/geometryBatcher.js";
import type { CornerStyle } from "../core/types.js";

/** Frame open transitions into rooms or spurs with a sculpted, non-overlapping stone/timber arch lintel. */
export function emitDoorwayArchLintel(
  batcher: GeometryBatcher,
  s: number,
  corridorH: number,
  localH: number,
  style: CornerStyle,
  mats: MaterialLibrary
): void {
  const mat = style === "timber_post" ? mats.timberWood : mats.trimStone;
  const clearanceY = Math.max(2.04, corridorH - 0.24);
  const topSpan = Math.max(0.14, localH - clearanceY);

  const depth = 0.048;
  const zInset = -s / 2 + depth / 2 + 0.003;
  batcher.addBox(mat, {
    cx: 0,
    cy: clearanceY + topSpan * 0.5,
    cz: zInset,
    sx: s,
    sy: topSpan,
    sz: depth,
    metersPerRepeat: 1.0,
    uvPhaseY: clearanceY,
    alignVToLongest: style === "timber_post",
    aoFront: 0.98,
    aoSide: 0.9,
    aoBack: 0.72,
  });

  const keyW = Math.min(0.12, s * 0.22);
  const keyH = Math.min(0.12, topSpan * 0.65);
  batcher.addBox(mats.trimStone, {
    cx: 0,
    cy: clearanceY + keyH * 0.45,
    cz: zInset + depth * 0.5 + 0.007,
    sx: keyW,
    sy: keyH,
    sz: 0.014,
    omitBack: true,
    aoFront: 1.0,
    aoSide: 0.9,
    aoBack: 0.72,
  });

  const corbelH = 0.11;
  const corbelW = 0.052;
  const corbelD = 0.044;
  for (const sx of [-1, 1]) {
    batcher.addBox(mat, {
      cx: sx * (s * 0.5 - corbelW * 0.5),
      cy: clearanceY - corbelH * 0.5,
      cz: zInset,
      sx: corbelW,
      sy: corbelH,
      sz: corbelD,
      alignVToLongest: style === "timber_post",
      aoFront: 0.96,
      aoSide: 0.88,
      aoBack: 0.72,
    });
  }
}
