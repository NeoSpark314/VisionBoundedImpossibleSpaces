import type { VisibleTileCell } from "@vision-spaces/engine";
import type { Cardinal, CornerStyle, DepthTier } from "../generators/core/types.js";
import type { NodeDecoration } from "../graphics/biomeGrammar.js";

function cornerStyleForTier(_tier: DepthTier): CornerStyle {
  return "stone_quoin";
}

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
  depthTier: DepthTier,
  partial: Partial<Omit<NodeDecoration, "wallKits">> & {
    wallKits?: Partial<Record<Cardinal, NodeDecoration["wallKits"][Cardinal]>>;
  }
): NodeDecoration {
  const defaultKit = depthTier === "damp" ? "irregular_stones" : "brick_plain";
  return {
    depthTier,
    cornerStyle: partial.cornerStyle ?? cornerStyleForTier(depthTier),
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
