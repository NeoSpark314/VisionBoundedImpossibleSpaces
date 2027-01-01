import type { Tile, VirtualNode, WalkableMask } from "@vision-spaces/engine";
import type { NodeDecoration } from "../graphics/biomeGrammar.js";
import type { WallSpanAssignment } from "../graphics/wallSpanPlanner.js";
import type { Cardinal } from "../generators/core/types.js";
import type { PlannedProp } from "./contentPlanner.js";

/** Common contract for authored deterministic debug/QA spaces (`Lab`, `TestCourse` and `WorksWalk`). */
export interface AuthoredFixture {
  readonly mode: "lab" | "course" | "works";
  readonly origin: Tile;
  readonly width: number;
  readonly height: number;
  readonly start: Tile;
  /** Nodes behind a barred gate. The node before each on the walk holds what opens it. */
  readonly gateNodes?: readonly number[];
  /** Machines on the walls open the gates, instead of push stones. */
  readonly drivenGates?: boolean;
  fixtures(node: VirtualNode): {
    decoration: NodeDecoration;
    spans: Partial<Record<Cardinal, WallSpanAssignment>>;
  };
  props(node: VirtualNode, tileSize: number, ceilingHeight: number): PlannedProp[];
}

/**
 * Single consolidated Interaction Lab (`mode: "lab"`).
 * Fits inside any 4x4+ play area (`2x2` interior + 1-tile backing border on every side,
 * expanding to `3x2` on 5x4+ rooms) and hosts every wall mechanism, shelf kit, chain,
 * wall lantern hook, and grabbable prop without reaching outside the fitted boundary.
 */
export class InteractionRoom implements AuthoredFixture {
  readonly mode = "lab" as const;

  private constructor(
    readonly origin: Tile,
    readonly width: number,
    readonly height: number
  ) {}

  static fit(mask: WalkableMask): InteractionRoom | undefined {
    const blocked = new Set(mask.blocked.map((t) => t.join(",")));
    for (const [w, h] of [[3, 2], [2, 2], [3, 1]] as const) {
      let best: InteractionRoom | undefined;
      let distance = Infinity;
      for (let x = 1; x + w < mask.width; x++) {
        for (let y = 1; y + h < mask.height; y++) {
          let clear = true;
          for (let u = -1; u <= w; u++) {
            for (let v = -1; v <= h; v++) {
              if ((u < 0 || u === w) && (v < 0 || v === h)) continue;
              if (blocked.has(`${x + u},${y + v}`)) clear = false;
            }
          }
          const d = Math.hypot(x + w / 2 - mask.width / 2, y + h / 2 - mask.height / 2);
          if (clear && d < distance) {
            best = new InteractionRoom([x, y], w, h);
            distance = d;
          }
        }
      }
      if (best) return best;
    }
    return undefined;
  }

  get start(): Tile {
    return [this.origin[0] + Math.min(1, this.width - 1), this.origin[1] + this.height - 1];
  }

  fixtures(node: VirtualNode) {
    const [x, y] = node.virtualCoord;
    const spans: Partial<Record<Cardinal, WallSpanAssignment>> = {};
    if (y === this.height - 1) {
      spans.N = { kitId: "winch_gate", index: x, length: this.width, spanSeed: 2, isRoomWall: true };
    }
    if (x === 0 && this.height === 2) {
      spans.W = { kitId: "urn_gallery", index: y, length: 2, spanSeed: 11, isRoomWall: true };
    }
    const decoration: NodeDecoration = {
      floorKit: "flagstone",
      ceilingKit: "slab",
      cornerStyle: "stone_quoin",
      romanLabel: null,
      roomCornerPillar: false,
      wallKits: {
        N: "irregular_stones",
        W: y ? "timber_braced" : "concave_niche",
        E: y || this.height === 1 ? "trace_gauge" : this.width === 2 ? "sliding_bolt" : "quarry_window",
        S: x === 0 ? "loose_stone" : x === 1 ? "fractured_cache" : "sliding_bolt",
      },
    };
    return { decoration, spans };
  }

  props(node: VirtualNode, s: number, ceiling: number): PlannedProp[] {
    const [x, y] = node.virtualCoord;
    const props: PlannedProp[] = [];
    // Wall lantern hook tucked cleanly near the NE corner, clear of trace_gauge
    if (x === this.width - 1 && y === this.height - 1) {
      props.push({
        id: "lab_hook",
        role: "hook",
        localPos: [s / 2 - 0.14, 1.62, -s * 0.24],
        localYaw: -Math.PI / 2,
      });
      props.push({
        id: "lab_chain",
        role: "chain",
        localPos: [s * 0.21, ceiling, -0.14 * s],
        localYaw: 0,
        linkCount: 10,
        hooked: true,
      });
      // Heavy two-handed quarry stone parked beneath the wall hook (hang lantern to free both hands and lift!).
      props.push({
        id: "lab_heavy_stone",
        role: "grabbable",
        propId: "heavy_stone",
        variantSeed: 0,
        localPos: [-s * 0.06, 0.002, s * 0.14],
        localYaw: 0.22,
      });
    }
    if (x === 0 && y === this.height - 1) {
      // Stack weight blocks along the clear strip; leave the compact room vial in front.
      const centers = [-0.164, -0.028, 0.146];
      for (const [i, size] of ["light", "medium", "heavy"].entries()) {
        const propId = "block_" + size;
        props.push({
          id: "lab_" + propId,
          role: "grabbable",
          propId,
          variantSeed: 0,
          localPos: [centers[i]!, 0.003, y ? 0 : -0.095],
          localYaw: 0,
        });
      }
    }
    if (y === 0 && x < 3) {
      const propId = x === 0 ? "potion_vial" : x === 1 ? "clay_vase" : "secret_brick";
      props.push({
        id: "lab_" + propId,
        role: "grabbable",
        propId,
        variantSeed: x,
        localPos: [-s * 0.22, 0.004, 0.14 * s],
        localYaw: 0,
      });
      if (x === 1) {
        for (let i = 0; i < 3; i++) {
          props.push({ id: "lab_coin_" + i, role: "coin", localPos: [0.22 * s, 0.004, (i - 1) * 0.065] });
        }
      }
    }
    return props;
  }
}
