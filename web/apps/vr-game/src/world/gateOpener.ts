import type { SpaceSession } from "@vision-spaces/engine";
import { DEFAULT_CEILING_HEIGHT, type PlayAreaFit } from "../core/types.js";
import { getWallKit, type WallKitSpec } from "../generators/core/registry.js";
import type { Cardinal, WallKitId } from "../generators/core/types.js";
import { ensureGeneratorsRegistered } from "../generators/index.js";
import { computeWallBackingClearance, kitThatFits } from "../graphics/wallSpanPlanner.js";
import type { AuthoredFixture } from "./interactionRoom.js";

export interface GateSite {
  readonly session: SpaceSession;
  readonly fit: PlayAreaFit;
}

/** Whether `kit` is really built on this wall and can do its work there. */
export function stands({ session, fit }: GateSite, kit: WallKitSpec, nodeId: number, side: Cardinal) {
  return kitThatFits(kit, fit.mask, session.getNodes()[nodeId]!.tile, side) === kit &&
    (!kit.needsDepth || computeWallBackingClearance(session, nodeId, side).clearance === "exclusive");
}

/** Every tile that the player can walk to while the gate between `before` and `behind` is closed. */
function inFrontOf(session: SpaceSession, before: number, behind: number) {
  const seen = new Set([before]);
  for (const id of seen) for (const next of session.getNeighbors(id)) if (!(id === before && next === behind)) seen.add(next);
  return seen;
}

/**
 * Keeps an account of the loose things that gates need. A gate may only stand where this finds what opens it: a wall
 * part that is really built on the tile before it, and everything that part needs in front of the gate. Things that an
 * earlier gate keeps do not count again. Ask for the gates in the order the player meets them.
 */
export class GateOpeners {
  private readonly spent = new Map<string, number>();

  constructor(private readonly site: GateSite, private readonly fixture: Pick<AuthoredFixture, "fixtures" | "props">) {
    ensureGeneratorsRegistered();
  }

  find(before: number, behind: number, closed: readonly Cardinal[]): { kit: WallKitId; side: Cardinal } | undefined {
    const { session, fit } = this.site, nodes = session.getNodes(), { wallKits } = this.fixture.fixtures(nodes[before]!).decoration;
    for (const side of closed) {
      const kit = getWallKit(wallKits[side]);
      if (!kit.opensGate || !stands(this.site, kit, before, side)) continue;
      const needs = Object.entries(kit.opensGate);
      if (needs.length) {
        const found = new Map<string, number>();
        for (const id of inFrontOf(session, before, behind))
          for (const prop of this.fixture.props(nodes[id]!, fit.tileSize, fit.ceilingHeight ?? DEFAULT_CEILING_HEIGHT))
            if (prop.role === "grabbable") found.set(prop.propId, (found.get(prop.propId) ?? 0) + 1);
        if (needs.some(([item, count]) => (found.get(item) ?? 0) - (this.spent.get(item) ?? 0) < count)) continue;
        for (const [item, count] of needs) this.spent.set(item, (this.spent.get(item) ?? 0) + count);
      }
      return { kit: kit.id, side };
    }
    return;
  }
}
