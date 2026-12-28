import type { Tile, WalkableMask } from "@vision-spaces/engine";
import type { NodeDecoration } from "../graphics/biomeGrammar.js";
import type { WallSpanAssignment } from "../graphics/wallSpanPlanner.js";
import type { Cardinal } from "../generators/core/types.js";
import type { PlannedProp } from "./contentPlanner.js";

/** A repeatable fixture using the fitted grid. Reserve a backing cell on every
 * side of every recessed face, including both ends of a multi-tile run. */
export class InteractionRoom {
  private constructor(readonly origin: Tile, readonly width: number, readonly height: number) {}

  static fit(mask: WalkableMask) {
    const blocked = new Set(mask.blocked.map(t => t.join(",")));
    for (const [w,h] of [[3,2],[3,1],[2,2]] as const) {
      let best: InteractionRoom | undefined, distance = Infinity;
      for (let x = 1; x + w < mask.width; x++) for (let y = 1; y + h < mask.height; y++) {
        let clear = true;
        for (let u = -1; u <= w; u++) for (let v = -1; v <= h; v++) {
          if ((u < 0 || u === w) && (v < 0 || v === h)) continue;
          if (blocked.has([x+u,y+v].join(","))) clear = false;
        }
        const d = Math.hypot(x + w/2 - mask.width/2, y + h/2 - mask.height/2);
        if (clear && d < distance) {
          best = new InteractionRoom([x,y], w,h);
          distance = d;
        }
      }
      if (best) return best;
    }
  }

  get start(): Tile { return [this.origin[0] + 1, this.origin[1] + this.height - 1]; }

  fixtures([x,y]: Tile) {
    const spans: Partial<Record<Cardinal, WallSpanAssignment>> = {};
    if (y === this.height - 1) spans.N = { kitId: "winch_gate", index: x,
      length: this.width, spanSeed: 2, isRoomWall: true };
    if (!x && this.height === 2) spans.W = { kitId: "urn_gallery", index: y, length: 2,
      spanSeed: 11, isRoomWall: true };
    const decoration: NodeDecoration = {
      depthTier: "upper", floorKit: "flagstone", ceilingKit: "slab",
      cornerStyle: "stone_quoin", romanLabel: null, roomCornerPillar: false,
      wallKits: {
        N: "irregular_stones", W: y ? "timber_braced" : "concave_niche",
        E: y || this.height === 1 ? "clearance_slot" : this.width === 2 ? "sliding_bolt" : "concave_niche",
        S: x === 0 ? "loose_stone" : x === 1 ? "fractured_cache" : "sliding_bolt",
      },
    };
    return { decoration, spans };
  }

  props([x,y]: Tile, s: number, ceiling: number): PlannedProp[] {
    const props: PlannedProp[] = [];
    if (x === this.width - 1 && y === this.height - 1) {
      props.push({ id: "lab_chain", role: "chain", localPos: [s*.21, ceiling, -.14*s],
        localYaw: 0, linkCount: 10 });
    }
    if (!x && y === this.height - 1) {
      // Stack on the clear strip alongside the row. Leave the compact room vial in front.
      const centers = [-.164, -.028, .146];
      for (const [i, size] of ["light", "medium", "heavy"].entries()) {
        const propId = "block_" + size;
        props.push({ id: "lab_" + propId, role: "grabbable", propId, variantSeed: 0,
          localPos: [centers[i]!, .003, y ? 0 : -.095], localYaw: 0 });
      }
    }
    if (!y) {
      const propId = x === 0 ? "potion_vial" : x === 1 ? "clay_vase" : "secret_brick";
      props.push({ id: "lab_" + propId, role: "grabbable", propId, variantSeed: x,
        localPos: [-s*.22, .004, .14*s], localYaw: 0 });
      if (x === 1) for (let i = 0; i < 3; i++)
        props.push({ id: "lab_coin_" + i, role: "coin", localPos: [.22*s, .004, (i-1)*.065] });
    }
    return props;
  }
}
