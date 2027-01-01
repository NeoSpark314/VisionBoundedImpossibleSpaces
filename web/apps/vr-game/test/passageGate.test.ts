import * as THREE from "three";
import { afterAll, expect, it, vi } from "vitest";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset } from "../src/core/playArea.js";
import { gridToWorld, type FrameInput, type HandState } from "../src/core/types.js";
import { gateKey, machineKey } from "../src/generators/walls/passageGate.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import { ProgressionGuard } from "../src/world/progressionGuard.js";
import { TileReconciler } from "../src/world/tileReconciler.js";
import { WorldPropManager } from "../src/world/worldPropManager.js";

const mats = new MaterialLibrary(undefined, 64);
afterAll(() => mats.dispose());
const area = (preset: number) => fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[preset]!, 0.5);

async function atGate(director: DungeonDirector) {
  const gate = director.session.getTimeline().map(id => director.placements.gateAt(id)).find(g => g && !g.driven)!;
  const physics = await PhysicsWorld.create();
  const tiles = new TileReconciler(physics, mats);
  const sound = new Proxy({}, { get: () => vi.fn() }) as SoundEngine;
  const manager = new WorldPropManager(physics, mats, sound);
  tiles.sync(director, gate.stoneNode);
  manager.sync(director, gate.stoneNode, id => tiles.getTileMountAnchors(id), id => tiles.getSuspension(id));
  const center = gridToWorld(director.session.getNodes()[gate.stoneNode]!.tile, director.transform, 0);
  mats.setLanternFogPosition(center);
  const stone = tiles.mechanisms.find(m => m.kind === "push")!, leaf = tiles.mechanisms.find(m => m.kind === "rising_gate")!;
  /** Palm at `z` in front of the wall that holds the stone, or no hand. */
  const frame = (z?: number, dt = 1 / 72) => {
    physics.step(dt);
    stone.root.updateMatrixWorld(true);
    const pos = z === undefined ? null : stone.root.localToWorld(new THREE.Vector3(0.02, -0.01, z));
    const hand: HandState | undefined = pos ? { pos, quat: new THREE.Quaternion(), aimDir: new THREE.Vector3(0, -1, 0), linearVel: new THREE.Vector3(),
      gripDown: false, gripPressed: false, gripReleased: false, triggerDown: false, triggerPressed: false, triggerReleased: false } : undefined;
    manager.update(dt, { headPos: center.clone().setY(1.6), lanternTargetPos: center, leftHandPos: null, rightHandPos: pos, rightHand: hand,
      uiRaycaster: new THREE.Raycaster(), uiTriggerDown: false, uiTriggerPressed: false, uiTriggerReleased: false, stickX: 0, stickY: 0,
    } as unknown as FrameInput, new THREE.Vector3(0, -9, 0), director, { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() }, false, gate.stoneNode, tiles.mechanisms);
  };
  const progress = (key: string) => director.mechanismProgress.get(key) ?? 0;
  const dispose = () => { manager.dispose(); tiles.clear(); };
  return { gate, stone, leaf, frame, progress, center, dispose };
}

it.each(["course", "dungeon"] as const)("raises the gate for good once the stone is pushed all the way (%s)", async mode => {
  const director = new DungeonDirector(area(2), 3, mode);
  const { gate, stone, leaf, frame, progress, center, dispose } = await atGate(director);
  const guard = new ProgressionGuard();
  guard.reset(gate.stoneNode, 0.5);
  const beyond = gridToWorld(director.session.getNodes()[gate.gateNode]!.tile, director.transform, 1.2);
  const step = () => guard.update(director, center.clone().setY(1.6), beyond, 1 / 72).activeNodeId;

  // A palm near the wall does nothing, and half a push slides back.
  for (let i = 0; i < 30; i++) frame(0.12);
  expect(progress(stone.key)).toBe(0);
  for (let i = 0; i < 30; i++) frame(0.075);
  expect(progress(stone.key)).toBeGreaterThan(0.25);
  expect(progress(stone.key)).toBeLessThan(0.6);
  for (let i = 0; i < 72; i++) frame();
  expect(progress(stone.key)).toBe(0);
  expect(progress(leaf.key)).toBe(0);
  expect(step()).toBe(gate.stoneNode);

  // A real hand meets no wall and runs ahead of the heavy stone.
  let pushed = 0;
  while (progress(stone.key) < 1 && pushed < 72) frame(Math.max(-0.12, 0.09 - pushed++ * 0.02));
  expect(pushed / 72).toBeGreaterThan(0.3);
  expect(pushed / 72).toBeLessThan(0.9);
  const seconds = [0, 0];
  for (let i = 1; i <= 72 * 6; i++) {
    frame();
    if (progress(leaf.key) >= 0.72) seconds[0] ||= i / 72;
    if (progress(leaf.key) === 1) seconds[1] ||= i / 72;
  }
  expect(progress(stone.key)).toBe(1);
  expect(seconds[0]).toBeGreaterThan(1.5);
  expect(seconds[1]).toBeGreaterThan(seconds[0]!);
  expect(seconds[1]).toBeLessThan(4.5);
  leaf.root.updateMatrixWorld(true);
  expect(new THREE.Box3().setFromObject(leaf.root.getObjectByName("socket_leaf")!).min.y).toBeGreaterThan(1.85);
  expect(step()).toBe(gate.gateNode);
  dispose();
});

it("always shows what opens the gate on the tile before the gate, and never moves a gate that is near", async () => {
  const counts: number[] = [];
  for (const preset of [1, 2]) for (let seed = 1; seed <= 3; seed++) {
    const director = new DungeonDirector(area(preset), seed);
    const tiles = new TileReconciler(await PhysicsWorld.create(), mats);
    const seen = new Map<number, string>(), gates = new Set<number>();
    const path = director.session.getTimeline();
    for (let i = 0; i < path.length; i++) {
      const id = path[i]!;
      director.markVisited(id);
      director.ensureFrontierAhead(id);
      for (const near of path.slice(Math.max(0, i - 3), i + 4)) {
        const tag = JSON.stringify(director.placements.gateAt(near) ?? null);
        expect(seen.get(near) ?? tag).toBe(tag);
        seen.set(near, tag);
      }
      const gate = director.placements.gateAt(id);
      if (gate?.stoneNode !== id) continue;
      gates.add(id);
      tiles.sync(director, id);
      const keys = tiles.mechanisms.filter(m => m.nodeId === id || m.nodeId === gate.gateNode).map(m => m.key);
      expect(keys).toContain(gate.driven ? machineKey(id) : `push_stone:${id}`);
      expect(keys).toContain(gateKey(id));
      expect(director.isEdgeBlocked(id, gate.gateNode)).toBe(true);
    }
    tiles.clear();
    counts.push(gates.size);
  }
  expect(Math.min(...counts)).toBeGreaterThan(0);
  expect(Math.max(...counts)).toBeLessThan(5);
});

it("opens a gate for a player who arrives behind it without its stone", () => {
  const director = new DungeonDirector(area(2), 3);
  const gate = director.session.getTimeline().map(id => director.placements.gateAt(id)).find(g => g)!;
  expect(director.isEdgeBlocked(gate.stoneNode, gate.gateNode)).toBe(true);
  director.markVisited(gate.gateNode);
  expect(director.isEdgeBlocked(gate.stoneNode, gate.gateNode)).toBe(false);
});
