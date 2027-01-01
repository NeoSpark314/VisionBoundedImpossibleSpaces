import type { SpaceSession } from "@vision-spaces/engine";
import type { PlayAreaFit } from "../core/types.js";
import type { Cardinal, WallKitId } from "../generators/core/types.js";
import { hashInt } from "../generators/core/uvTools.js";
import { rollsBalcony } from "../graphics/biomeGrammar.js";
import { hasInteriorBacking } from "../graphics/wallSpanPlanner.js";
import { GateOpeners } from "./gateOpener.js";
import type { AuthoredFixture } from "./interactionRoom.js";
import { PuzzlePlanner } from "./puzzlePlanner.js";

export interface PassageGate {
  /** Tile before the gate. Its push stone opens the gate. */
  readonly stoneNode: number;
  /** Tile behind the gate. The bars stand on its `side`. */
  readonly gateNode: number;
  readonly side: Cardinal;
  /** A machine on the tile before the gate moves it, instead of a push stone. */
  readonly driven?: boolean;
  /** Which machine that is, and on which wall, unless an authored room builds it. */
  readonly machine?: { readonly kit: WallKitId; readonly side: Cardinal };
}

/** The one big thing that a tile belongs to. Small loot and wall art go around it. */
export type Placement =
  | { readonly kind: "gate_stone" | "gate"; readonly gate: PassageGate }
  | { readonly kind: "balcony" }
  /** Fills a dead end. `open` is the side the player comes from. */
  | { readonly kind: "barrel"; readonly open: Cardinal }
  | { readonly kind: "chest"; readonly open: Cardinal; readonly locked?: boolean }
  /** Here lies what a machine or a lock nearby needs. */
  | { readonly kind: "part"; readonly items: readonly string[] }
  | { readonly kind: "curtain"; readonly alongX: boolean };

export interface PlacementSite {
  readonly session: SpaceSession;
  readonly worldSeed: number;
  readonly depth: number;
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
  private puzzles?: PuzzlePlanner;

  constructor(private readonly site: PlacementSite) {}

  /** The barred gate that `nodeId` belongs to, as its stone tile or as its gate tile. `PuzzlePlanner` decides where they stand. */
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
    if (this.site.fixture || this.site.isLift(nodeId)) return;
    const role = this.puzzles?.role(nodeId);
    if (role?.parts) return { kind: "part", items: role.parts };
    if (this.hasChalk(nodeId)) return;
    const chosen = this.choose(nodeId);
    return role?.locked && chosen?.kind === "chest" ? { ...chosen, locked: true } : chosen;
  }

  /** What the puzzles build on a wall of this tile, in place of its usual stones. */
  wallAt(nodeId: number): { readonly kit: WallKitId; readonly side: Cardinal } | undefined {
    const gate = this.gateAt(nodeId), warden = this.puzzles?.role(nodeId)?.warden;
    return gate?.stoneNode === nodeId ? gate.machine : warden && { kit: "warden", side: warden };
  }

  /** The tile behind the first lift where a piece of chalk lies. */
  hasChalk(nodeId: number) {
    const { session, depth, fixture } = this.site;
    return !fixture && depth === 1 && nodeId === session.getTimeline().find(id => !this.site.isLift(id));
  }

  private isBalcony(nodeId: number) {
    const { session, worldSeed, fit } = this.site, { kind, tile } = session.getNodes()[nodeId]!;
    return kind === "spur" && rollsBalcony(worldSeed, nodeId) && CARDINALS.some(side =>
      !session.getNeighbors(nodeId).some(id => this.side(nodeId, id) === side) && !hasInteriorBacking(fit.mask, tile, side));
  }

  private choose(nodeId: number): Placement | undefined {
    const { session, worldSeed } = this.site;
    const { kind } = session.getNodes()[nodeId]!;
    const open = CARDINALS.filter(side => session.getNeighbors(nodeId).some(id => this.side(nodeId, id) === side));
    const variety = hashInt(worldSeed, nodeId, 304);
    if (kind === "spur") {
      if (this.isBalcony(nodeId)) return { kind: "balcony" };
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
    const { session, fixture } = this.site, gates = new Map<number, PassageGate>();
    const add = (stoneNode: number, gateNode: number, machine?: PassageGate["machine"]) => {
      const gate = { stoneNode, gateNode, side: this.side(gateNode, stoneNode), driven: fixture ? fixture.drivenGates : !!machine, ...machine && { machine } };
      gates.set(stoneNode, gate);
      gates.set(gateNode, gate);
    };
    if (!fixture) {
      this.puzzles ??= new PuzzlePlanner(this.site, (from, to) => this.side(from, to), id => this.choose(id)?.kind === "chest", id => this.isBalcony(id));
      this.puzzles.advance();
      for (const { stoneNode, gateNode, machine } of new Set(this.puzzles.gates.values())) add(stoneNode, gateNode, machine);
      return gates;
    }
    const path = session.getTimeline(), openers = fixture.drivenGates ? new GateOpeners(this.site, fixture) : undefined;
    for (const at of fixture.gateNodes ?? []) {
      const before = path[at - 1]!, behind = path[at]!;
      // A push stone fits on every wall, but it needs one.
      const closed = CARDINALS.filter(side => !session.getNeighbors(before).some(id => this.side(before, id) === side));
      if (openers ? openers.find(before, behind, closed) : closed.length) add(before, behind);
    }
    return gates;
  }
}
