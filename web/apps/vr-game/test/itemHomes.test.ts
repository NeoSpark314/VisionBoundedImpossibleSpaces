import * as THREE from "three";
import { expect, it, vi } from "vitest";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset } from "../src/core/playArea.js";
import { gridToWorld } from "../src/core/types.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import type { LiveItems } from "../src/world/liveItems.js";
import { TileReconciler } from "../src/world/tileReconciler.js";
import { WorldPropManager } from "../src/world/worldPropManager.js";

const sound = new Proxy({}, { get: () => vi.fn() }) as SoundEngine;
const fit = () => fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[2]!, 0.5);

async function walkedCourse() {
  const physics = await PhysicsWorld.create();
  const mats = new MaterialLibrary(undefined, 128);
  const director = new DungeonDirector(fit(), 42, "course");
  const tiles = new TileReconciler(physics, mats);
  const manager = new WorldPropManager(physics, mats, sound);
  const items = (manager as unknown as { items: LiveItems }).items.byId;
  const center = (node: number, y = 0.02) => gridToWorld(director.session.getNodes()[node]!.tile, director.transform, y);
  const go = (node: number) => {
    tiles.sync(director, node);
    manager.sync(director, node, id => tiles.getTileMountAnchors(id), undefined, tiles.alcoves);
    for (let i = 0; i < 60; i++) physics.step(1 / 60);
  };
  go(0);
  const id = [...items.values()].find(g => g.originNode === 0 && !g.shelfNormal)!.id;
  /** Walk forward with the item and set it down on the last tile. */
  const carry = (to: number) => {
    for (let node = 0; node <= to; node++) {
      go(node);
      items.get(id)!.body.setTranslation(center(node), true);
    }
    go(to);
  };
  const dispose = () => { manager.dispose(); tiles.clear(); mats.dispose(); };
  return { items, id, go, carry, center, director, dispose };
}

it("keeps a dropped item for as long as the floor under it, and finds it again there once", async () => {
  const { items, id, go, carry, center, director, dispose } = await walkedCourse();
  carry(6);
  const left = new THREE.Vector3().copy(items.get(id)!.body.translation());
  expect(items.get(id)!.ownerNodeId).toBe(6);
  go(5);
  go(6);
  go(7);
  expect(items.get(id)!.body.translation().y).toBeGreaterThan(-0.02);
  go(8);
  expect(items.has(id)).toBe(false);

  go(7);
  expect(left.distanceTo(items.get(id)!.body.translation())).toBeLessThan(0.03);
  expect(director.getNodeState(6).leftItems).toHaveLength(0);

  // Its planned place stays empty, however often either tile is left.
  for (const node of [8, 9, 10, 11, 0]) go(node);
  expect(items.has(id)).toBe(false);
  go(6);
  expect(items.get(id)!.body.translation().x).toBeCloseTo(center(6).x, 1);
  dispose();
});

it("returns an item that fell out of the world to its planned place", async () => {
  const { items, id, go, carry, center, dispose } = await walkedCourse();
  carry(3);
  items.get(id)!.body.setTranslation(center(3, -5), true);
  go(6);
  expect(items.has(id)).toBe(false);
  go(0);
  expect(items.get(id)!.ownerNodeId).toBe(0);
  dispose();
});

it("never mounts a visit behind a wall, where an item in a niche would be handed over to it", () => {
  for (const mode of [false, "course"] as const) {
    const director = new DungeonDirector(fit(), 42, mode);
    for (const { id } of director.session.getNodes()) {
      const cells = director.getVisibleWorld(id).cells.filter(c => c.virtualNodeId !== null);
      for (const a of cells) for (const b of cells)
        if (Math.abs(a.tile[0] - b.tile[0]) + Math.abs(a.tile[1] - b.tile[1]) === 1)
          expect(director.session.getNeighbors(a.virtualNodeId!)).toContain(b.virtualNodeId);
    }
  }
});
