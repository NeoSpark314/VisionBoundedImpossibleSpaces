import type { Tile, VirtualNode, WalkableMask } from "@vision-spaces/engine";
import type { NodeDecoration } from "../graphics/biomeGrammar.js";
import type { WallSpanAssignment } from "../graphics/wallSpanPlanner.js";
import type { Cardinal, WallKitId } from "../generators/core/types.js";
import type { PlannedProp } from "./contentPlanner.js";
import type { AuthoredFixture } from "./interactionRoom.js";

/**
 * Deterministic 16-node corridor loop inside any 4x4 play area (2m x 2m at 50cm tiles).
 *
 * Verified under exact r=1 V_box realizability (`checkWalk`):
 * - Nodes 0..11 trace the 4x4 perimeter counter-clockwise with every interactive wall kit
 *   placed on an interior-facing wall (always backed by an interior tile, never outer walls).
 * - Nodes 12..13 revisit `(1,0)` and `(2,0)` after they leave V_box: tile `(2,0)` performs
 *   a genuine impossible-space wall flip (its North niche opens into the interior corridor,
 *   while its East passage seals shut!).
 * - Nodes 14..15 enter the center of the 4x4 grid with a 2-tile urn gallery and final niche.
 */
export const TEST_COURSE_LOCAL_WALK: readonly Tile[] = [
  [1, 0], // 0: start (wall hook, starter coins + vase + skull)
  [2, 0], // 1: N concave_niche (flips open to North on revisit at node 13!)
  [3, 0], // 2: SE corner turn N + hooked chain
  [3, 1], // 3: W loose_stone
  [3, 2], // 4: W fractured_cache
  [3, 3], // 5: NE corner turn W + clay vase
  [2, 3], // 6: S winch_gate (span 0/2)
  [1, 3], // 7: S winch_gate (span 1/2)
  [0, 3], // 8: NW corner turn S + chain
  [0, 2], // 9: E sliding_bolt
  [0, 1], // 10: E trace_gauge
  [0, 0], // 11: SW corner turn E + potion vial
  [1, 0], // 12: revisit start (W now open)
  [2, 0], // 13: revisit tile 1 (impossible-space wall flip: N open, E closed) + push stone of the gate
  [2, 1], // 14: barred gate, then interior corridor — W urn_gallery (0/2) + chain
  [2, 2], // 15: final center alcove — W urn_gallery (1/2) + N concave_niche + loot
];

/**
 * Reproducible 4x4 authored walkway (`mode: "course"`) for Quest 3 recording,
 * regression replay, performance profiling, and visual contact-sheet inspection.
 */
export class TestCourse implements AuthoredFixture {
  readonly mode = "course" as const;
  readonly width = 4;
  readonly height = 4;
  readonly gateNode = 14;
  readonly walk: readonly Tile[];

  private constructor(readonly origin: Tile) {
    this.walk = TEST_COURSE_LOCAL_WALK.map(
      ([x, y]) => [origin[0] + x, origin[1] + y] as const
    );
  }

  /** Center a clear 4x4 subgrid inside `mask`, or return undefined if the play area is too small. */
  static fit(mask: WalkableMask): TestCourse | undefined {
    if (mask.width < 4 || mask.height < 4) return undefined;
    const blocked = new Set(mask.blocked.map((t) => t.join(",")));
    let best: TestCourse | undefined;
    let bestDist = Infinity;
    for (let ox = 0; ox + 4 <= mask.width; ox++) {
      for (let oy = 0; oy + 4 <= mask.height; oy++) {
        let clear = true;
        for (let dx = 0; dx < 4 && clear; dx++) {
          for (let dy = 0; dy < 4 && clear; dy++) {
            if (blocked.has(`${ox + dx},${oy + dy}`)) clear = false;
          }
        }
        if (!clear) continue;
        const d = Math.hypot(ox + 2 - mask.width / 2, oy + 2 - mask.height / 2);
        if (d < bestDist) {
          bestDist = d;
          best = new TestCourse([ox, oy]);
        }
      }
    }
    return best;
  }

  get start(): Tile {
    return this.walk[0]!;
  }

  fixtures(node: VirtualNode) {
    const id = node.id;
    const spans: Partial<Record<Cardinal, WallSpanAssignment>> = {};
    const wallKits: Record<Cardinal, WallKitId> = {
      N: "irregular_stones",
      E: "timber_braced",
      S: "brick_cracked",
      W: "irregular_stones",
    };

    if (id === 1) {
      wallKits.N = "concave_niche";
      wallKits.S = "quarry_window";
    }
    if (id === 3) wallKits.W = "loose_stone";
    if (id === 4) {
      wallKits.W = "fractured_cache";
      wallKits.E = "quarry_window";
    }
    if (id === 6) {
      wallKits.N = "quarry_window";
      spans.S = { kitId: "winch_gate", index: 0, length: 2, spanSeed: 106, isRoomWall: false };
    }
    if (id === 7) {
      spans.S = { kitId: "winch_gate", index: 1, length: 2, spanSeed: 106, isRoomWall: false };
    }
    if (id === 9) wallKits.E = "sliding_bolt";
    if (id === 10) wallKits.E = "trace_gauge";
    if (id === 14) {
      spans.W = { kitId: "urn_gallery", index: 0, length: 2, spanSeed: 114, isRoomWall: false };
    }
    if (id === 15) {
      spans.W = { kitId: "urn_gallery", index: 1, length: 2, spanSeed: 114, isRoomWall: false };
      wallKits.N = "concave_niche";
    }

    const decoration: NodeDecoration = {
      floorKit: id >= 14 ? "cobble" : id === 6 ? "iron_grate" : "flagstone",
      ceilingKit: id % 4 === 2 ? "timber_rafters" : "slab",
      cornerStyle: "stone_quoin",
      romanLabel: id === 0 ? "I" : id === 13 ? "II" : id === 15 ? "III" : null,
      roomCornerPillar: false,
      wallKits,
    };
    return { decoration, spans };
  }

  props(node: VirtualNode, s: number, ceiling: number): PlannedProp[] {
    const id = node.id;
    const props: PlannedProp[] = [];

    if (id === 0) {
      // Wall hook on interior North wall + starter coins, vase & skull
      props.push({
        id: "course_start_hook",
        role: "hook",
        localPos: [0, 1.54, -s / 2 + 0.14],
        localYaw: 0,
      });
      for (let i = 0; i < 3; i++) {
        props.push({
          id: `course_start_coin_${i}`,
          role: "coin",
          localPos: [s * 0.18, 0.004, (i - 1) * 0.065],
        });
      }
      props.push(
        {
          id: "course_start_vase",
          role: "grabbable",
          propId: "clay_vase",
          variantSeed: 1,
          localPos: [-s * 0.24, 0.004, -s * 0.22],
          localYaw: 0.3,
        },
        {
          id: "course_start_skull",
          role: "grabbable",
          propId: "crypt_skull",
          variantSeed: 0,
          localPos: [-s * 0.22, 0.004, s * 0.22],
          localYaw: -0.4,
        }
      );
    } else if (id === 2) {
      props.push({
        id: "course_chain_se",
        role: "chain",
        localPos: [s * 0.16, ceiling, -s * 0.16],
        localYaw: 0,
        linkCount: 9,
        hooked: true,
      });
    } else if (id === 5) {
      props.push({
        id: "course_ne_vase",
        role: "grabbable",
        propId: "clay_vase",
        variantSeed: 5,
        localPos: [s * 0.24, 0.004, -s * 0.22],
        localYaw: 1.1,
      });
    } else if (id === 8) {
      props.push({
        id: "course_chain_nw",
        role: "chain",
        localPos: [-s * 0.16, ceiling, -s * 0.16],
        localYaw: 0,
        linkCount: 8,
      });
    } else if (id === 11) {
      props.push({
        id: "course_sw_vial",
        role: "grabbable",
        propId: "potion_vial",
        variantSeed: 11,
        localPos: [-s * 0.2, 0.004, s * 0.2],
        localYaw: 0,
      });
    } else if (id === 12) {
      props.push({ id: "course_curtain", role: "curtain", localPos: [0, ceiling, 0], localYaw: Math.PI / 2 });
    } else if (id === 14) {
      props.push({
        id: "course_chain_center",
        role: "chain",
        localPos: [s * 0.2, ceiling, 0],
        localYaw: 0,
        linkCount: 9,
        hooked: true,
      });
    } else if (id === 15) {
      for (let i = 0; i < 4; i++) {
        const a = (i + 0.5) / 4 * Math.PI * 2;
        props.push({
          id: `course_end_coin_${i}`,
          role: "coin",
          localPos: [Math.cos(a) * s * 0.42, 0.004, Math.sin(a) * s * 0.42],
        });
      }
      props.push({ id: "course_end_barrel", role: "grabbable", propId: "oak_barrel", variantSeed: 0,
        localPos: [0, 0.002, 0], localYaw: 0.7 });
    }

    return props;
  }
}
