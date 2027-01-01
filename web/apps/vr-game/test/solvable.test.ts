import { afterAll, afterEach, expect, it, vi } from "vitest";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset, fitPlayAreaManualGrid } from "../src/core/playArea.js";
import type { PlayAreaFit } from "../src/core/types.js";
import { listItemBehaviors } from "../src/generators/props/items.js";
import { getWallKit, listWallKits } from "../src/generators/core/registry.js";
import { gateKey, machineKey } from "../src/generators/walls/passageGate.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { DungeonContentPlanner } from "../src/world/contentPlanner.js";
import { DungeonDirector, EXPEDITION_FLOORS } from "../src/world/dungeonDirector.js";
import type { AuthoredFixture } from "../src/world/interactionRoom.js";
import type { PassageGate } from "../src/world/placementPlanner.js";
import { TileReconciler } from "../src/world/tileReconciler.js";
import { WorksWalk } from "../src/world/worksWalk.js";

const mats = new MaterialLibrary(undefined, 64);
afterAll(() => mats.dispose());
afterEach(() => vi.restoreAllMocks());

const kinds = new Set<string>();

const ROOMS: readonly (readonly [string, PlayAreaFit])[] = [
  ...([[3, 4], [4, 4], [4, 5], [5, 5], [6, 4], [7, 6], [10, 10]] as const).map(([w, h]) => [`${w} x ${h}`, fitPlayAreaManualGrid(w, h, 0.5)] as const),
  ...DESKTOP_ROOM_PRESETS.map(p => [p.id, fitPlayAreaFromPreset(p, 0.5)] as const),
];

/** What lies around in front of the closed gate behind `before`, as the game really lays it out. */
function around(director: DungeonDirector, planner: DungeonContentPlanner, from: number, gate?: PassageGate) {
  const nodes = director.session.getNodes(), found = new Map<string, number>(), seen = new Set([from]);
  for (const id of seen) {
    const cell = director.getVisibleWorld(id).cells.find(c => c.virtualNodeId === id)!;
    for (const prop of planner.getTilePlan(director, id, nodes[id]!.kind, cell.walls).props)
      if (prop.role === "grabbable") found.set(prop.propId, (found.get(prop.propId) ?? 0) + 1);
    for (const next of director.session.getNeighbors(id)) {
      const closed = director.placements.gateAt(id);
      // Earlier gates are open by now, and later ones are not.
      if (closed && closed === director.placements.gateAt(next) && director.isEdgeBlocked(id, next)) continue;
      if (gate && id === gate.stoneNode && next === gate.gateNode) continue;
      seen.add(next);
    }
  }
  return { found, seen };
}

/** Walks the main path of one floor to its lift and works each gate on the way. */
function* walkFloor(director: DungeonDirector, trouble: string[], name: string) {
  let at = director.startNodeId;
  const been = [at], planner = new DungeonContentPlanner(), spent = new Map<string, number>();
  for (let step = 0; step < 160; step++) {
    director.ensureFrontierAhead(at);
    for (let i = Math.max(1, been.length - 30); i < been.length; i++)
      if (director.isEdgeBlocked(been[i - 1]!, been[i]!)) trouble.push(`${name}: the way back closed at ${been[i]}`);
    if (director.isDepthLift(at)) {
      for (const { id } of director.session.getNodes()) {
        const chest = director.placements.at(id);
        if (chest?.kind !== "chest" || !chest.locked) continue;
        kinds.add("locked chest");
        if (!around(director, planner, id).found.get("iron_key")) trouble.push(`${name}: no key for the chest at ${id}`);
      }
      return;
    }
    const path = director.session.getTimeline(), next = path[path.indexOf(at) + 1];
    if (next === undefined) break;
    if (director.isEdgeBlocked(at, next)) {
      const gate = director.placements.gateAt(next);
      if (gate?.stoneNode !== at || gate.gateNode !== next) trouble.push(`${name}: ${at} to ${next} is closed without a gate`);
      const needs = Object.entries((gate?.machine && getWallKit(gate.machine.kit).opensGate) ?? {});
      if (needs.length) {
        const { found } = around(director, planner, at, gate);
        for (const [item, count] of needs) {
          spent.set(item, (spent.get(item) ?? 0) + count);
          if ((found.get(item) ?? 0) < spent.get(item)!) trouble.push(`${name}: ${item} missing for the gate behind ${at}`);
        }
      }
      kinds.add(gate?.machine?.kit ?? "push_stone");
      yield at;
      director.mechanismProgress.set(gateKey(at), 1);
      if (director.isEdgeBlocked(at, next)) trouble.push(`${name}: the gate behind ${at} does not open`);
    }
    director.markVisited(next);
    been.push(at = next);
  }
  trouble.push(`${name}: no lift after ${been.length} steps`);
}

it("lets the player reach the last lift in every room and with every seed", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const trouble: string[] = [];
  let gates = 0, built = 0;
  for (const [room, fit] of ROOMS) {
    const physics = await PhysicsWorld.create(), tiles = new TileReconciler(physics, mats);
    for (let seed = 1; seed <= 24; seed++) {
      let director = new DungeonDirector(fit, seed * 7919);
      for (let floor = 1; floor <= EXPEDITION_FLOORS; floor++) {
        const name = `${room}, seed ${seed * 7919}, floor ${floor}`;
        for (const node of walkFloor(director, trouble, name)) {
          gates++;
          if (seed > 4) continue;
          // The real tile, with everything a hand can work there.
          tiles.sync(director, node);
          built++;
          const machine = director.placements.gateAt(node)!.machine;
          if (!!machine !== tiles.mechanisms.some(part => part.nodeId === node && part.key === machineKey(node))) trouble.push(`${name}: ${machine?.kit} is not built at ${node}`);
          if (!tiles.mechanisms.some(part => part.nodeId === node && part.opens === gateKey(node))) trouble.push(`${name}: nothing opens the gate behind ${node}`);
        }
        const last = director.session.getTimeline().at(-1)!;
        if (floor < EXPEDITION_FLOORS) director = director.createNextFloor(director.depthLiftRoom?.nodeIds[0] ?? last);
      }
    }
    tiles.clear();
  }
  expect(trouble).toEqual([]);
  expect([...kinds].sort()).toEqual(["chain_hoist", "gate_lever", "gear_machine", "locked chest", "push_stone", "warden", "weigh_basket"]);
  expect(errors).not.toHaveBeenCalled();
  expect(gates).toBeGreaterThan(600);
  expect(built).toBeGreaterThan(100);
}, 120_000);

/** Gates that remain in the machine walk after `change`. */
function gatesWith(fit: PlayAreaFit, change: (walk: AuthoredFixture) => void = () => {}) {
  const walk = WorksWalk.fit(fit.mask)!;
  change(walk);
  const director = new DungeonDirector(fit, 42, "works", { fixed: Object.assign(walk, { load: (session: DungeonDirector["session"]) => { session.loadFixedWalk(walk.walk); } }) });
  return walk.gateNodes.filter(node => director.isEdgeBlocked(node - 1, node));
}
const SMALL = fitPlayAreaManualGrid(4, 4, 0.5);

/** Moves the kit on the wall of one tile to another side. */
const turn = (node: number, kit: string, side: "N" | "E" | "S" | "W") => (walk: AuthoredFixture) => {
  const planned = walk.fixtures.bind(walk);
  walk.fixtures = n => {
    const plan = planned(n), { wallKits } = plan.decoration;
    if (n.id !== node) return plan;
    const rest = Object.fromEntries(Object.entries(wallKits).map(([at, id]) => [at, id === kit ? "brick_plain" : id])) as typeof wallKits;
    return { ...plan, decoration: { ...plan.decoration, wallKits: { ...rest, [side]: kit } } };
  };
};
/** Takes the things called `item` from one tile, and lays them on another if `to` is given. */
const move = (item: string, from: number, to?: number) => (walk: AuthoredFixture) => {
  const planned = walk.props.bind(walk), is = (p: ReturnType<typeof planned>[number]) => p.role === "grabbable" && p.propId === item;
  walk.props = (n, s, h) => [...planned(n, s, h).filter(p => n.id !== from || !is(p)),
    ...n.id === to ? planned({ ...n, id: from }, s, h).filter(is) : []];
};

it("leaves a gate out when its machine has no room or lacks something", () => {
  for (const [, fit] of ROOMS) if (WorksWalk.fit(fit.mask)) expect(gatesWith(fit)).toEqual([2, 6, 9, 14]);
  // On the edge of the play area, and on a wall that somebody can see from behind.
  expect(gatesWith(SMALL, turn(13, "warden", "N"))).toEqual([2, 6, 9]);
  expect(gatesWith(SMALL, turn(1, "chain_hoist", "W"))).toEqual([6, 9, 14]);
  expect(gatesWith(SMALL, turn(3, "gear_machine", "E"))).toEqual([2, 6, 9, 14]);
  expect(gatesWith(SMALL, move("oak_gear", 3))).toEqual([2, 9, 14]);
  expect(gatesWith(SMALL, move("iron_weight", 7))).toEqual([2, 6, 14]);
  // Earlier is fine, behind its own gate is not.
  expect(gatesWith(SMALL, move("oak_gear", 3, 0))).toEqual([2, 6, 9, 14]);
  expect(gatesWith(SMALL, move("oak_gear", 3, 7))).toEqual([2, 9, 14]);
});

it("needs only things that cannot break", () => {
  const needed = new Set(listWallKits().flatMap(kit => Object.keys(kit.opensGate ?? {})));
  expect(needed.size).toBeGreaterThan(0);
  const items = listItemBehaviors();
  for (const id of needed) expect(items.find(b => b.model.id === id)?.breakEffect, id).toBe("none");
});
