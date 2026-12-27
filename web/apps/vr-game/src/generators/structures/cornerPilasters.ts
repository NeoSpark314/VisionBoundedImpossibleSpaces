import type { TileWalls } from "@vision-spaces/engine";
import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import type { GeometryBatcher } from "../core/geometryBatcher.js";
import { emitCornerQuoinColumn } from "../core/masonryRelief.js";
import { CORNER_POST_SIZE, type CornerStyle } from "../core/types.js";

/** Emit sculpted stone quoins or timber corner posts ONLY at concave 90-degree corners. */
export function emitCornerPilasters(
  batcher: GeometryBatcher,
  s: number,
  h: number,
  walls: TileWalls,
  style: CornerStyle,
  mats: MaterialLibrary,
  emphasizeRoomPillar: boolean,
  seed: number
): void {
  const corners: readonly { sx: number; sz: number; bothWalls: boolean; idx: number }[] = [
    { sx: -1, sz: -1, bothWalls: walls.N && walls.W, idx: 0 },
    { sx: 1, sz: -1, bothWalls: walls.N && walls.E, idx: 1 },
    { sx: -1, sz: 1, bothWalls: walls.S && walls.W, idx: 2 },
    { sx: 1, sz: 1, bothWalls: walls.S && walls.E, idx: 3 },
  ];

  for (const c of corners) {
    if (!c.bothWalls) continue;

    const size = emphasizeRoomPillar ? CORNER_POST_SIZE * 1.45 : CORNER_POST_SIZE;
    const cx = c.sx * (s * 0.5 - size * 0.5);
    const cz = c.sz * (s * 0.5 - size * 0.5);

    if (style === "stone_quoin") {
      emitCornerQuoinColumn(batcher, mats.trimStone, cx, cz, size, h, seed + c.idx * 13);
    } else {
      batcher.addBox(mats.timberWood, {
        cx,
        cy: h * 0.5,
        cz,
        sx: size,
        sy: h,
        sz: size,
        metersPerRepeat: 0.8,
        alignVToLongest: true,
        aoFront: 0.96,
        aoSide: 0.9,
        aoBack: 0.72,
      });
    }
  }
}
