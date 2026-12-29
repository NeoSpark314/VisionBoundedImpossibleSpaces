import type { PlacedRoom, VirtualNode } from "@vision-spaces/engine";
import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import type { GeometryBatcher } from "../core/geometryBatcher.js";
import type { CornerStyle } from "../core/types.js";

export type DoorwayMark = "forward" | "spur";

/** Room interiors have no reliable backbone index. The engine records room
 * doors in traversal order, with only an exit at the start and an entry at the end. */
export function doorwayMark(
  from: VirtualNode,
  to: VirtualNode,
  rooms: readonly PlacedRoom[]
): DoorwayMark | undefined {
  if (from.kind === "corridor" && to.kind === "spur") return "spur";
  if (from.kind === "spur" || to.kind === "spur" || from.kind === to.kind) return;
  const entering = to.kind === "room";
  const door = entering ? to : from;
  const room = door.roomId === null ? undefined : rooms[door.roomId];
  if (!room || (entering ? room.role === "start" : room.role === "final")) return;
  const doors = room.doorNodeIds;
  if (doors[entering ? 0 : doors.length - 1] === door.id) return "forward";
}

/** Frame open transitions into rooms or spurs with a sculpted, non-overlapping stone/timber arch lintel. */
export function emitDoorwayArchLintel(
  batcher: GeometryBatcher,
  s: number,
  corridorH: number,
  localH: number,
  style: CornerStyle,
  mats: MaterialLibrary,
  mark?: DoorwayMark
): void {
  const mat = style === "timber_post" ? mats.timberWood : mats.trimStone;
  const clearanceY = Math.min(corridorH - 0.14, Math.max(1.74, corridorH - 0.22));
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

  // Retired brass/bronze doorway chevrons for now; keep the `mark` topology hook for future wayfinding art.
  void mark;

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
