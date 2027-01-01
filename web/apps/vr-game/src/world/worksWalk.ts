import type { Tile, VirtualNode, WalkableMask } from "@vision-spaces/engine";
import type { NodeDecoration } from "../graphics/biomeGrammar.js";
import type { Cardinal, WallKitId } from "../generators/core/types.js";
import type { PlannedProp } from "./contentPlanner.js";
import type { AuthoredFixture } from "./interactionRoom.js";
import { fitFourByFour } from "./testCourse.js";

/**
 * Every machine stands on a wall that only its own tile can see, one step before its gate. Only such walls are
 * deep enough. In the end the walk comes back to the physical tiles of its beginning, which hold another place now.
 */
export const WORKS_LOCAL_WALK: readonly Tile[] = [
  [0, 0], // 0: start
  [0, 1], // 1: E chain hoist
  [0, 2], // 2: first gate
  [0, 3], // 3: loose gear
  [1, 3], // 4: empty
  [2, 3], // 5: E gear machine
  [2, 2], // 6: second gate
  [2, 1], // 7: first weight
  [1, 1], // 8: S weigh basket and second weight
  [0, 1], // 9: third gate
  [0, 2], // 10: empty
  [0, 3], // 11: W warden, who has the key in view
  [1, 3], // 12: fourth gate
  [2, 3], // 13: corner
  [3, 3], // 14: locked chest
  [3, 2], // 15: E lever of the great wheel
  [3, 1], // 16: S window to the great wheel
];

/**
 * Machines, and where the lantern hangs beside one that needs both hands. The hook is close, because light fades
 * within a hand's breadth or two. Everything else is done with the lantern in hand.
 */
const MACHINES: Record<number, { wall: Cardinal; kit: WallKitId; hook?: boolean }> = {
  1: { wall: "E", kit: "chain_hoist", hook: true },
  5: { wall: "E", kit: "gear_machine" },
  8: { wall: "S", kit: "weigh_basket" },
  11: { wall: "W", kit: "warden" },
  15: { wall: "E", kit: "wheel_lever" },
  16: { wall: "S", kit: "quarry_window" },
};

/** Rough versions of the v0.5.0 machines, one after the other, to judge how they feel in the headset (`mode: "works"`). */
export class WorksWalk implements AuthoredFixture {
  readonly mode = "works" as const;
  readonly width = 4;
  readonly height = 4;
  readonly gateNodes = [2, 6, 9, 12];
  readonly drivenGates = true;
  readonly walk: readonly Tile[];

  private constructor(readonly origin: Tile) {
    this.walk = WORKS_LOCAL_WALK.map(([x, y]) => [origin[0] + x, origin[1] + y] as const);
  }

  static fit(mask: WalkableMask): WorksWalk | undefined {
    const origin = fitFourByFour(mask);
    return origin && new WorksWalk(origin);
  }

  get start(): Tile { return this.walk[0]!; }

  fixtures({ id }: VirtualNode) {
    const machine = MACHINES[id];
    const wallKits: Record<Cardinal, WallKitId> = { N: "irregular_stones", E: "brick_plain", S: "irregular_stones", W: "brick_plain" };
    if (machine) wallKits[machine.wall] = machine.kit;
    const decoration: NodeDecoration = {
      floorKit: id % 3 ? "flagstone" : "cobble", ceilingKit: "slab", cornerStyle: "stone_quoin",
      romanLabel: null, roomCornerPillar: false, wallKits,
    };
    return { decoration, spans: {} };
  }

  props({ id }: VirtualNode, s: number): PlannedProp[] {
    const props: PlannedProp[] = [], machine = MACHINES[id];
    const item = (propId: string, x: number, z: number, n = 0) => props.push({
      id: `works_${id}_${propId}_${n}`, role: "grabbable", propId, variantSeed: n, localPos: [x * s, 0.004, z * s], localYaw: 0.3 + n });
    if (machine?.hook) props.push({ id: `works_hook_${id}`, role: "hook", localPos: [s / 2 - 0.05, 1.62, 0.19], localYaw: -Math.PI / 2 });
    if (id === 0) item("chalk_stub", 0.2, 0.22);
    if (id === 3) item("oak_gear", -0.18, -0.18);
    if (id === 7) {
      item("iron_weight", 0.26, 0.26);
      // Anything heavy counts, so there is something to try.
      item("rubble_stone", 0.26, -0.1);
      item("rubble_stone", -0.08, 0.28, 1);
    }
    if (id === 8) item("iron_weight", 0.24, -0.28, 1);
    // Low in a corner that the warden can see.
    if (id === 10) item("iron_key", -0.26, 0.24);
    if (id === 14) props.push({ id: "works_chest", role: "chest", locked: true, localPos: [0, 0, 0], localYaw: -Math.PI / 2 });
    return props;
  }
}
