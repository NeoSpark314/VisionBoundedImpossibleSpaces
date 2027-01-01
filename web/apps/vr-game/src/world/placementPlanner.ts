import type { SpaceSession } from "@vision-spaces/engine";
import type { PlayAreaFit } from "../core/types.js";
import type { Cardinal } from "../generators/core/types.js";
import { hashInt } from "../generators/core/uvTools.js";
import { rollsBalcony } from "../graphics/biomeGrammar.js";
import { hasInteriorBacking } from "../graphics/wallSpanPlanner.js";
import { GateOpeners } from "./gateOpener.js";
import type { AuthoredFixture } from "./interactionRoom.js";

export interface PassageGate {
  /** Tile before the gate. Its push stone opens the gate. */
  readonly stoneNode: number;
  /** Tile behind the gate. The bars stand on its `side`. */
  readonly gateNode: number;
  readonly side: Cardinal;
  /** A machine on the tile before the gate moves it, instead of a push stone. */
  readonly driven?: boolean;
}

/** The one big thing that a tile belongs to. Small loot and wall art go around it. */
export type Placement =
  | { readonly kind: "gate_stone" | "gate"; readonly gate: PassageGate }
  | { readonly kind: "balcony" }
  /** Fills a dead end. `open` is the side the player comes from. */
  | { readonly kind: "barrel" | "chest"; readonly open: Cardinal }
  | { readonly kind: "curtain"; readonly alongX: boolean };

export interface PlacementSite {
  readonly session: SpaceSession;
  readonly worldSeed: number;
  readonly fit: PlayAreaFit;
  /** Authored rooms place their own content, except for the gates before these steps of the path. */
  readonly fixture?: AuthoredFixture;
  /** Lift tiles stay clear. */
  isLift(nodeId: number): boolean;
}

const CARDINALS = ["N", "E", "S", "W"] as const;

/**
 * Decides which tile gets which big object. Everything that builds, fills or blocks a tile asks here, so
 * two of them never claim the same one. A new kind of object is a new case in `choose`.
 */
export class PlacementPlanner {
  private gates: ReadonlyMap<number, PassageGate> = new Map();
  private version = -1;

  constructor(private readonly site: PlacementSite) {}

  /**
   * The barred gate that `nodeId` belongs to, as its stone tile or as its gate tile.
   * Gates stand about every 10 to 16 steps on straight passages of the main path. The choice depends only
   * on tiles up to one step ahead, so it never changes near the player. No gate stands without what opens it: `GateOpeners`
   * has to find that first, and otherwise the passage stays open.
   */
  gateAt(nodeId: number): PassageGate | undefined {
    const version = this.site.session.getGraphVersion();
    if (version !== this.version) {
      this.version = version;
      this.gates = this.planGates();
    }
    return this.gates.get(nodeId);
  }

  at(nodeId: number): Placement | undefined {
    const gate = this.gateAt(nodeId);
    if (gate) return { kind: gate.gateNode === nodeId ? "gate" : "gate_stone", gate };
    return this.site.fixture || this.site.isLift(nodeId) ? undefined : this.choose(nodeId);
  }

  private choose(nodeId: number): Placement | undefined {
    const { session, worldSeed, fit } = this.site;
    const { kind, tile } = session.getNodes()[nodeId]!;
    const open = CARDINALS.filter(side => session.getNeighbors(nodeId).some(id => this.side(nodeId, id) === side));
    const variety = hashInt(worldSeed, nodeId, 304);
    if (kind === "spur") {
      if (rollsBalcony(worldSeed, nodeId) &&
        CARDINALS.some(side => !open.includes(side) && !hasInteriorBacking(fit.mask, tile, side))) return { kind: "balcony" };
      // Only the closed end, never a tile the player still has to walk through.
      if (open.length !== 1 || variety < 0.35) return;
      return { kind: hashInt(worldSeed, nodeId, 409) < 0.5 ? "chest" : "barrel", open: open[0]! };
    }
    if (kind === "corridor" && open.length === 2 && hashInt(worldSeed, nodeId, 301) < 0.22 && variety >= 0.45) {
      const sides = open.join("");
      if (sides === "EW" || sides === "NS") return { kind: "curtain", alongX: sides === "EW" };
    }
    return;
  }

  /** Side of `from` on which the connected tile `to` lies. */
  private side(from: number, to: number): Cardinal {
    const nodes = this.site.session.getNodes();
    const [ax, ay] = nodes[from]!.tile, [bx, by] = nodes[to]!.tile;
    return by > ay ? "N" : by < ay ? "S" : bx > ax ? "E" : "W";
  }

  private planGates() {
    const { session, worldSeed, fixture } = this.site;
    const gates = new Map<number, PassageGate>();
    const nodes = session.getNodes(), path = session.getTimeline();
    const openers = fixture?.drivenGates ? new GateOpeners(this.site, fixture) : undefined;
    const add = (stoneNode: number, gateNode: number) => {
      // A push stone fits on every wall, but it needs one.
      const closed = CARDINALS.filter(side => !session.getNeighbors(stoneNode).some(id => this.side(stoneNode, id) === side));
      if (openers ? !openers.find(stoneNode, gateNode, closed) : !closed.length) return false;
      const gate = { stoneNode, gateNode, side: this.side(gateNode, stoneNode), driven: fixture?.drivenGates };
      gates.set(stoneNode, gate);
      gates.set(gateNode, gate);
      return true;
    };
    if (fixture) {
      for (const at of fixture.gateNodes ?? []) add(path[at - 1]!, path[at]!);
      return gates;
    }
    let last = -2;
    for (let i = 4; i + 1 < path.length; i++) {
      const [before, at, after] = [nodes[path[i - 1]!]!, nodes[path[i]!]!, nodes[path[i + 1]!]!];
      const straight = after.tile[0] - at.tile[0] === at.tile[0] - before.tile[0]
        && after.tile[1] - at.tile[1] === at.tile[1] - before.tile[1];
      if (i - last < 10 || !straight || before.kind !== "corridor" || at.kind !== "corridor" || after.kind !== "corridor"
        || this.site.isLift(before.id) || session.getNeighbors(at.id).length !== 2
        || session.getNeighbors(before.id).length > 3) continue;
      if (hashInt(worldSeed, at.id, 407) > 0.25 && i - last < 16) continue;
      if (add(before.id, at.id)) last = i;
    }
    return gates;
  }
}
