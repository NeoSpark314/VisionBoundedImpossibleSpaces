import * as THREE from "three";
import { expect, it, vi } from "vitest";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset } from "../src/core/playArea.js";
import { gridToWorld, type FrameInput, type HandState } from "../src/core/types.js";
import { CURTAIN_CHAINS } from "../src/generators/props/interactive/chainCurtain.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { LanternRig } from "../src/physics/lanternRig.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { DungeonContentPlanner } from "../src/world/contentPlanner.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import type { LiveItems } from "../src/world/liveItems.js";
import { TileReconciler } from "../src/world/tileReconciler.js";
import { WorldPropManager } from "../src/world/worldPropManager.js";

const END = 15, CURTAIN = 12;

async function course(node: number) {
  const physics = await PhysicsWorld.create();
  const mats = new MaterialLibrary(undefined, 128);
  const clanks: number[] = [];
  const sound = new Proxy({}, { get: (_, key) => key === "playChainClank" ? (i: number) => clanks.push(i) : vi.fn() }) as SoundEngine;
  const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[2]!, 0.5), 42, "course");
  const tiles = new TileReconciler(physics, mats);
  const manager = new WorldPropManager(physics, mats, sound);
  tiles.sync(director, node);
  manager.sync(director, node, id => tiles.getTileMountAnchors(id), id => tiles.getSuspension(id));
  const center = gridToWorld(director.session.getNodes()[node]!.tile, director.transform, 0);
  mats.setLanternFogPosition(center);
  const haptics = { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() };
  const frame = (head: THREE.Vector3, hands: Partial<Record<"leftHand" | "rightHand", HandState>> = {}) => {
    physics.step(1 / 60);
    manager.update(1 / 60, {
      headPos: head, lanternTargetPos: head, leftHandPos: hands.leftHand?.pos ?? null, rightHandPos: hands.rightHand?.pos ?? null,
      ...hands, uiRaycaster: new THREE.Raycaster(), uiTriggerDown: false, uiTriggerPressed: false, uiTriggerReleased: false,
      stickX: 0, stickY: 0,
    } as FrameInput, new THREE.Vector3(0, -9, 0), director, haptics, false, node);
  };
  const barrel = () => [...(manager as unknown as { items: LiveItems }).items.byId.values()].find(g => g.propId === "oak_barrel")!;
  const dispose = () => { manager.dispose(); tiles.clear(); mats.dispose(); };
  const { walls } = director.getVisibleWorld(node).cells.find(c => c.virtualNodeId === node)!;
  const open = new THREE.Vector3(+!walls.E - +!walls.W, 0, +!walls.S - +!walls.N);
  return { physics, mats, sound, manager, open, center, frame, barrel, clanks, dispose };
}

const grab = (pos: THREE.Vector3, first: boolean): HandState => ({
  pos, quat: new THREE.Quaternion(), aimDir: new THREE.Vector3(0, -1, 0), linearVel: new THREE.Vector3(),
  gripDown: true, gripPressed: first, gripReleased: false, triggerDown: false, triggerPressed: false, triggerReleased: false,
});
const lean = (q: { x: number; y: number; z: number; w: number }) =>
  new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion().copy(q)).angleTo(new THREE.Vector3(0, 1, 0));

it("stands the lantern on the barrel, inside its rim", async () => {
  const { physics, mats, sound, center, frame, barrel, dispose } = await course(END);
  const head = center.clone().setY(1.6);
  for (let i = 0; i < 60; i++) frame(head);
  const { body } = barrel();
  expect(lean(body.rotation())).toBeLessThan(0.02);
  expect(Math.hypot(body.translation().x - center.x, body.translation().z - center.z)).toBeLessThan(0.02);

  const lamp = new LanternRig(physics, sound, mats.brass, mats.lanternGlass, 0.5);
  lamp.teleport(center.clone().add(new THREE.Vector3(0.03, 0.88, 0)));
  lamp.free(0);
  for (let i = 0; i < 120; i++) { frame(head); lamp.free(1 / 60); lamp.syncVisual(); }
  const rest = lamp.getWorldPosition().clone();
  expect(rest.y).toBeGreaterThan(0.72);
  // Nudged sideways, it meets the rim instead of sliding off.
  const lampBody = (lamp as unknown as { body: { setLinvel(v: object, wake: boolean): void } }).body;
  lampBody.setLinvel({ x: 0.5, y: 0, z: 0 }, true);
  for (let i = 0; i < 120; i++) { frame(head); lamp.free(1 / 60); lamp.syncVisual(); }
  expect(lamp.getWorldPosition().y).toBeGreaterThan(0.7);
  dispose();
});

it("is too heavy to lift with one hand but tips, and comes up with two", async () => {
  const { center, open, frame, barrel, manager, dispose } = await course(END);
  // The player stands at the open side and pulls the far rim over.
  const head = center.clone().addScaledVector(open, 0.5).setY(1.6);
  for (let i = 0; i < 20; i++) frame(head);
  const { body } = barrel();
  const rim = center.clone().addScaledVector(open, -0.19).setY(0.7);
  for (let i = 0; i < 60; i++) {
    const hand = rim.clone().addScaledVector(open, 0.003 * i);
    frame(head, { rightHand: grab(hand, i === 0) });
  }
  expect(manager.getHeldPropId("right")).toBe("course_end_barrel");
  expect(lean(body.rotation())).toBeGreaterThan(0.08);
  expect(body.translation().y).toBeLessThan(0.15);
  dispose();

  const two = await course(END);
  for (let i = 0; i < 20; i++) two.frame(head);
  const left = center.clone().add(new THREE.Vector3(-0.19, 0.5, 0)), right = center.clone().add(new THREE.Vector3(0.19, 0.5, 0));
  for (let i = 0; i < 90; i++) {
    const up = new THREE.Vector3(0, Math.max(0, Math.min(0.3, (i - 5) * 0.006)), 0);
    two.frame(head, { leftHand: grab(left.clone().add(up), i === 0), rightHand: i ? grab(right.clone().add(up), i === 1) : undefined });
  }
  expect(two.barrel().body.translation().y).toBeGreaterThan(0.12);
  two.dispose();
});

it("parts the curtain around a walking player and lets it settle quietly", async () => {
  const { center, frame, manager, clanks, dispose } = await course(CURTAIN);
  const beam = manager.root.children.find(o => o.name === "prop_curtain_beam")!;
  const chains = manager.root.children.filter(o => o.name === "prop_hanging_chain" && o.position.distanceTo(beam.position) < 0.25);
  expect(chains).toHaveLength(CURTAIN_CHAINS.length);
  // The beam crosses the passage and clears a tall head.
  const passage = new THREE.Vector3(0, 0, 1).applyQuaternion(beam.quaternion);
  expect(beam.position.y - 0.09).toBeGreaterThan(1.98);
  const tip = (c: THREE.Object3D) => {
    c.updateMatrixWorld(true);
    return c.getObjectByName("socket_tipSocket")!.getWorldPosition(new THREE.Vector3());
  };
  const away = center.clone().addScaledVector(passage, -0.5).setY(1.65);
  for (let i = 0; i < 60; i++) frame(away);
  const rest = chains.map(tip);
  let swing = 0;
  for (let i = 0; i <= 70; i++) {
    frame(center.clone().addScaledVector(passage, -0.5 + i / 70).setY(1.65));
    chains.forEach((c, k) => { swing = Math.max(swing, tip(c).distanceTo(rest[k]!)); });
  }
  expect(swing).toBeGreaterThan(0.1);
  expect(clanks.length).toBeGreaterThan(0);
  const past = center.clone().addScaledVector(passage, 0.5).setY(1.65);
  for (let i = 0; i < 480; i++) frame(past);
  chains.forEach((c, k) => expect(tip(c).distanceTo(rest[k]!)).toBeLessThan(0.02));
  clanks.length = 0;
  // Standing still in the middle must not keep the chains rattling.
  const inside = center.clone().setY(1.65);
  for (let i = 0; i < 240; i++) frame(inside);
  clanks.length = 0;
  for (let i = 0; i < 240; i++) frame(inside);
  expect(clanks).toHaveLength(0);
  dispose();
});

it("puts barrels only at dead ends and curtains only across straight passages", async () => {
  const mats = new MaterialLibrary(undefined, 64);
  const tiles = new TileReconciler(await PhysicsWorld.create(), mats);
  let barrels = 0, curtains = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[2]!, 0.5), seed);
    const planner = new DungeonContentPlanner();
    for (const { id } of director.session.getNodes()) {
      const cell = director.getVisibleWorld(id).cells.find(c => c.virtualNodeId === id)!;
      for (const p of planner.getTilePlan(director, id, cell.kind!, cell.walls).props) {
        if (p.role === "grabbable" && p.propId === "oak_barrel") {
          // Never in a tile the player still has to walk through.
          expect(Object.values(cell.walls).filter(Boolean)).toHaveLength(3);
          // Nor on a balcony, where they step out to the view.
          tiles.sync(director, id);
          expect(tiles.root.getObjectByName(`balcony_door_root_${id}`)).toBeUndefined();
          barrels++;
        } else if (p.role === "curtain") {
          const { N, E, S, W } = cell.walls;
          expect(p.localYaw ? N && S && !E && !W : E && W && !N && !S).toBe(true);
          curtains++;
        }
      }
    }
  }
  // Common enough to meet on most floors, rare enough to stay a surprise.
  for (const count of [barrels, curtains]) {
    expect(count).toBeGreaterThan(12);
    expect(count).toBeLessThan(48);
  }
  tiles.clear();
  mats.dispose();
});
