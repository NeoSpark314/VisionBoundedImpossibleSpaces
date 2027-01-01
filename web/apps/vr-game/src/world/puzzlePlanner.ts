import type { Cardinal, WallKitId } from "../generators/core/types.js";
import { getWallKit } from "../generators/core/registry.js";
import { hashInt } from "../generators/core/uvTools.js";
import { ensureGeneratorsRegistered } from "../generators/index.js";
import { computeWallBackingClearance, hasInteriorBacking } from "../graphics/wallSpanPlanner.js";
import { stands, type GateSite } from "./gateOpener.js";

export interface GateSpot {
  readonly stoneNode: number;
  readonly gateNode: number;
  /** Side of the tile before the gate where the gate is. */
  readonly ahead: Cardinal;
  /** The machine or lever that opens it, or nothing for a push stone. */
  readonly machine?: { readonly kit: WallKitId; readonly side: Cardinal };
}

/** What the puzzles put on a tile besides gates and their openers. */
export interface PuzzleRole {
  /** Things that a machine or a lock nearby is waiting for. */
  readonly parts?: readonly string[];
  /** A stone face that watches, and looks at the part beside it after a while. */
  readonly warden?: Cardinal;
  /** The chest of this dead end needs the key. */
  readonly locked?: boolean;
}

interface Site extends GateSite {
  readonly worldSeed: number;
  readonly depth: number;
  isLift(nodeId: number): boolean;
}

const CARDINALS = ["N", "E", "S", "W"] as const;
const OPPOSITE = { N: "S", S: "N", E: "W", W: "E" } as const;
/** Steps between two gates. Good walls for a machine are rare in small rooms, so it may come sooner and look longer. */
const SOON = 10, LATE = 16, MACHINE_SOON = 8, LAST_CALL = 18;
/** After the two main gates of a floor the player gets a longer rest. */
const REST = 13;
/** How far from its machine a part may hide, in steps. The weights lie closer, because there are two and they are heavy. */
const HIDE = 8, HIDE_WEIGHTS = 4;
/** The newest tiles can still get a branch. Everything before them stays as it is. */
const UNSETTLED = 4;

/** What opens the first and the second gate of each floor. Every machine is met in its easiest form first. Later ones are drawn by lot. */
const LESSONS: Readonly<Record<number, readonly (WallKitId | "push_stone")[]>> = {
  1: ["push_stone", "chain_hoist"],
  2: ["weigh_basket", "gear_machine"],
};
const MACHINES: readonly WallKitId[] = ["chain_hoist", "gear_machine", "weigh_basket", "warden"];

/**
 * Decides where gates stand, what opens them, and where the missing parts lie. It goes along the main path once and never
 * changes a decision. It decides only about tiles whose branches are final, and the path reaches far enough ahead that
 * the player is never near them (`DungeonDirector.ensureFrontierAhead`).
 */
export class PuzzlePlanner {
  readonly gates = new Map<number, GateSpot>();
  private readonly roles = new Map<number, PuzzleRole>();
  private next = 4;
  private last = -2;
  private count = 0;
  private keyed = false;

  constructor(private readonly site: Site, private readonly side: (from: number, to: number) => Cardinal,
    /** Whether the dead end `nodeId` has a chest. */
    private readonly hasChest: (nodeId: number) => boolean,
    /** Dead ends that become something else, such as a balcony. */
    private readonly taken: (nodeId: number) => boolean) {
    ensureGeneratorsRegistered();
  }

  role(nodeId: number) { return this.roles.get(nodeId); }

  advance() {
    const path = this.site.session.getTimeline();
    for (; this.next + 1 < path.length - UNSETTLED; this.next++) {
      this.planGate(path, this.next);
      this.planChest(path[this.next]!);
    }
  }

  private closed(nodeId: number) {
    const open = this.site.session.getNeighbors(nodeId).map(id => this.side(nodeId, id));
    return CARDINALS.filter(side => !open.includes(side));
  }

  private planGate(path: readonly number[], i: number) {
    const { session, worldSeed, depth } = this.site, nodes = session.getNodes();
    const [before, at, after] = [nodes[path[i - 1]!]!, nodes[path[i]!]!, nodes[path[i + 1]!]!], since = i - this.last;
    const straight = after.tile[0] - at.tile[0] === at.tile[0] - before.tile[0] && after.tile[1] - at.tile[1] === at.tile[1] - before.tile[1];
    if (since < (this.count < 2 ? MACHINE_SOON : REST) || !straight || before.kind !== "corridor" || at.kind !== "corridor" || after.kind !== "corridor"
      || this.site.isLift(before.id) || this.roles.has(before.id) || this.roles.has(at.id)
      || session.getNeighbors(at.id).length !== 2 || session.getNeighbors(before.id).length > 3) return;
    const ahead = this.side(before.id, at.id);
    const wanted = LESSONS[depth]?.[this.count] ?? MACHINES[Math.floor(hashInt(worldSeed, this.count * 31 + depth, 419) * MACHINES.length)]!;
    if (wanted !== "push_stone") {
      // The planned machine first. Late on, any machine is better than none.
      const others = since < LATE ? [] : MACHINES.filter(kit => kit !== wanted && (depth > 2 || kit !== "warden"));
      for (const kit of [wanted, ...others]) {
        // Nobody should have to turn their back on the gate.
        const side = this.closed(before.id).find(side => side !== OPPOSITE[ahead] && stands(this.site, getWallKit(kit), before.id, side));
        if (!side || !this.hideParts(before.id, at.id, getWallKit(kit).opensGate!)) continue;
        this.add(i, { stoneNode: before.id, gateNode: at.id, ahead, machine: { kit, side } });
        return;
      }
      if (since < LAST_CALL) return;
    } else if (since < SOON || (hashInt(worldSeed, at.id, 407) > 0.25 && since < LATE)) return;
    // These two fit on any wall, also on the edge of the play area.
    const walls = this.closed(before.id).filter(side => side !== OPPOSITE[ahead]);
    const side = walls[Math.floor(hashInt(worldSeed, before.id, 403) * walls.length)];
    if (!side) return;
    const kit = wanted === "push_stone" || hashInt(worldSeed, before.id, 423) < 0.4 ? "push_stone" : "gate_lever";
    this.add(i, { stoneNode: before.id, gateNode: at.id, ahead, ...kit === "gate_lever" && { machine: { kit, side } } });
  }

  private add(i: number, gate: GateSpot) {
    this.gates.set(gate.stoneNode, gate);
    this.gates.set(gate.gateNode, gate);
    this.last = i;
    this.count++;
  }

  /** Free tiles within `far` steps of `from`, nearest first. It looks through no gate, not even one that stands `behind` it. */
  private around(from: number, far: number, behind?: number) {
    const { session } = this.site, steps = new Map([[from, 0]]), settled = this.next;
    for (const [id, step] of steps) {
      if (step === far) continue;
      for (const next of session.getNeighbors(id)) {
        if (steps.has(next) || next === behind) continue;
        const gate = this.gates.get(id), index = session.getNodes()[next]!.backboneIndex;
        if ((gate && gate === this.gates.get(next)) || (index !== null && index > settled)) continue;
        steps.set(next, step + 1);
      }
    }
    return [...steps].filter(([id]) => id !== from && !this.site.isLift(id) && !this.gates.has(id) && !this.roles.has(id) && !this.taken(id));
  }

  /** Dead ends first and far away first, because a detour that pays off is the point of them. */
  private hide(spots: readonly (readonly [number, number])[]) {
    const { session, worldSeed } = this.site;
    const worth = ([id, step]: readonly [number, number]) => (session.getNeighbors(id).length === 1 ? 100 : 0) + step + hashInt(worldSeed, id, 421) * 2;
    return [...spots].sort((a, b) => worth(b) - worth(a))[0]?.[0];
  }

  private hideParts(before: number, behind: number, needs: Readonly<Record<string, number>>) {
    const found: [number, string][] = [];
    for (const [item, count] of Object.entries(needs)) for (let n = 0; n < count; n++) {
      const spots = this.around(before, count > 1 ? HIDE_WEIGHTS : HIDE, behind).filter(([id]) => !found.some(([other]) => other === id));
      const spot = this.hide(spots);
      if (spot === undefined) return false;
      found.push([spot, item]);
    }
    for (const [id, item] of found) this.put(id, item);
    return true;
  }

  private put(nodeId: number, item: string) {
    this.roles.set(nodeId, { parts: [item] });
    this.watch(nodeId);
  }

  /** Let a stone face watch a hidden part from the next tile, if a wall there has room for it. */
  private watch(part: number) {
    const { session, fit } = this.site, nodes = session.getNodes();
    for (const id of session.getNeighbors(part)) {
      if (this.roles.has(id) || this.gates.has(id) || this.site.isLift(id) || nodes[id]!.kind !== "corridor") continue;
      // On a deep wall it would have a bar in its mouth that opens nothing.
      const side = this.closed(id).find(side => hasInteriorBacking(fit.mask, nodes[id]!.tile, side) && computeWallBackingClearance(session, id, side).clearance !== "exclusive");
      if (!side) continue;
      this.roles.set(id, { warden: side });
      return;
    }
  }

  /** From the second floor on, the first chest that has a hiding place nearby is locked. */
  private planChest(from: number) {
    const { session, depth } = this.site;
    if (depth < 2 || this.keyed) return;
    let end = session.getNeighbors(from).find(id => session.getNodes()[id]!.kind === "spur"), before = from;
    while (end !== undefined) {
      const further: number | undefined = session.getNeighbors(end).find(id => id !== before);
      if (further === undefined) break;
      before = end;
      end = further;
    }
    if (end === undefined || this.roles.has(end) || this.taken(end) || !this.hasChest(end)) return;
    const spot = this.hide(this.around(end, HIDE).filter(([, step]) => step > 2));
    if (spot === undefined) return;
    this.roles.set(end, { locked: true });
    this.put(spot, "iron_key");
    this.keyed = true;
  }
}
