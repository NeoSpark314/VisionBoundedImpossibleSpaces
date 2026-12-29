import type { VisibleTileCell } from "@vision-spaces/engine";
import type { Cardinal } from "../generators/core/types.js";
import type { NodeDecoration } from "../graphics/biomeGrammar.js";


export function makeCell(
  gx: number,
  gy: number,
  nodeId: number,
  kind: "corridor" | "room" | "spur",
  walls: { N: boolean; E: boolean; S: boolean; W: boolean },
  roomId: number | null = null
): VisibleTileCell {
  return {
    tile: [gx, gy],
    isFloor: true,
    isBlocked: false,
    virtualNodeId: nodeId,
    kind,
    roomId,
    walls,
  };
}

export function makeDeco(
  partial: Partial<Omit<NodeDecoration, "wallKits">> & {
    wallKits?: Partial<Record<Cardinal, NodeDecoration["wallKits"][Cardinal]>>;
  }
): NodeDecoration {
  const defaultKit = "brick_plain";
  return {
    cornerStyle: partial.cornerStyle ?? "stone_quoin",
    wallKits: {
      N: partial.wallKits?.N ?? defaultKit,
      E: partial.wallKits?.E ?? defaultKit,
      S: partial.wallKits?.S ?? defaultKit,
      W: partial.wallKits?.W ?? defaultKit,
    },
    romanLabel: partial.romanLabel ?? null,
    floorKit: partial.floorKit ?? "flagstone",
    ceilingKit: partial.ceilingKit ?? "slab",
    roomCornerPillar: partial.roomCornerPillar ?? false,
  };
}
