import * as THREE from "three";
import { checkWalk } from "@vision-spaces/engine";
import { afterAll, expect, it, vi } from "vitest";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset } from "../src/core/playArea.js";
import { gridToWorld, type FrameInput, type HandSide, type HandState } from "../src/core/types.js";
import { gearTrain } from "../src/generators/walls/works.js";
import { gateKey } from "../src/generators/walls/passageGate.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { CRANK, HOIST } from "../src/mechanisms/works.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import type { LiveItems } from "../src/world/liveItems.js";
import { TileReconciler } from "../src/world/tileReconciler.js";
import { WorldPropManager } from "../src/world/worldPropManager.js";
import { WORKS_LOCAL_WALK } from "../src/world/worksWalk.js";

const mats = new MaterialLibrary(undefined, 64);
afterAll(() => mats.dispose());

/** The machine walk with the player at `node`. Hands are given in world space, and only closed ones matter. */
async function works(node: number) {
  const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[2]!, 0.5), 42, "works");
  const physics = await PhysicsWorld.create(), tiles = new TileReconciler(physics, mats);
  const contact = vi.fn(), sound = new Proxy({}, { get: (_, key) => key === "playContact" ? contact : vi.fn() }) as SoundEngine;
  const manager = new WorldPropManager(physics, mats, sound);
  let center = new THREE.Vector3(), held: Partial<Record<HandSide, THREE.Vector3>> = {};
  const lantern = new THREE.Vector3(0, -9, 0);
  const go = (to: number) => {
    node = to;
    tiles.sync(director, node);
    manager.sync(director, node, id => tiles.getTileMountAnchors(id), id => tiles.getSuspension(id));
    center = gridToWorld(director.session.getNodes()[node]!.tile, director.transform, 0);
    mats.setLanternFogPosition(center);
    for (const part of tiles.mechanisms) part.root.updateMatrixWorld(true);
  };
  go(node);
  const frame = (hands: Partial<Record<HandSide, THREE.Vector3>> = {}, turn = new THREE.Quaternion(), owner?: HandSide) => {
    physics.step(1 / 72);
    // A hand that is no longer given opens for one frame where it was.
    const state = (side: HandSide): HandState | undefined => (hands[side] ?? held[side]) && { pos: (hands[side] ?? held[side]!).clone(), quat: turn, aimDir: new THREE.Vector3(0, 1, 0),
      linearVel: new THREE.Vector3(), gripDown: !!hands[side], gripPressed: !!hands[side] && !held[side], gripReleased: !hands[side], triggerDown: false, triggerPressed: false, triggerReleased: false };
    const leftHand = state("left"), rightHand = state("right");
    held = { ...hands };
    manager.update(1 / 72, { headPos: center.clone().setY(1.6), lanternTargetPos: center, leftHandPos: leftHand?.pos ?? null, rightHandPos: rightHand?.pos ?? null, leftHand, rightHand,
      uiRaycaster: new THREE.Raycaster(), uiTriggerDown: false, uiTriggerPressed: false, uiTriggerReleased: false, stickX: 0, stickY: 0,
    } as unknown as FrameInput, lantern, director, { pulseLeftHaptic: vi.fn(), pulseRightHaptic: vi.fn() }, false, node, tiles.mechanisms, undefined, owner);
  };
  const part = (kind: string) => tiles.mechanisms.find(m => m.kind === kind && m.nodeId === node)!;
  const progress = (key = gateKey(node)) => director.mechanismProgress.get(key) ?? 0;
  const items = (manager as unknown as { items: LiveItems }).items;
  const item = (id: string) => [...items.byId.values()].find(g => g.propId === id)!;
  return { director, tiles, manager, physics, go, frame, part, progress, item, items, lantern, contact, center: () => center, dispose: () => { manager.dispose(); tiles.clear(); } };
}

it("is a real walk with three gates that only machines open", async () => {
  expect(checkWalk(WORKS_LOCAL_WALK, 4, 4, "box").valid).toBe(true);
  const w = await works(1);
  expect(w.director.mode).toBe("works");
  for (const [node, kind] of [[1, "hoist"], [5, "gear_crank"], [8, "scale"]] as const) {
    w.go(node);
    expect(w.part(kind)?.key).toBe(gateKey(node));
    expect(w.tiles.mechanisms.some(m => m.kind === "push")).toBe(false);
    expect(w.tiles.mechanisms.find(m => m.kind === "driven_gate" && m.key === gateKey(node))).toBeDefined();
    expect(w.director.isEdgeBlocked(node, node + 1)).toBe(true);
  }
  w.dispose();
});

it("raises the first gate hand over hand, holds it in between, and lowers it with the other strand", async () => {
  const w = await works(1), root = w.part("hoist").root;
  const at = (side: -1 | 1, y: number) => root.localToWorld(new THREE.Vector3(side * HOIST.strand, y, HOIST.depth));
  const pull = (hand: HandSide, side: -1 | 1, seconds = 0.9) => {
    for (let i = 0; i <= seconds * 72; i++) w.frame({ [hand]: at(side, 0.35 - 0.5 * i / (seconds * 72)) });
  };
  pull("right", 1);
  const once = w.progress();
  expect(once).toBeGreaterThan(0.15);
  expect(once).toBeLessThan(0.3);
  for (let i = 0; i < 72; i++) w.frame();
  expect(w.progress()).toBe(once);
  pull("left", -1);
  expect(w.progress()).toBeLessThan(once);

  let pulls = 0;
  while (w.progress() < 1 && pulls < 9) pull(pulls++ % 2 ? "left" : "right", 1);
  expect(pulls).toBeGreaterThan(3);
  expect(pulls).toBeLessThan(7);
  expect(w.director.isEdgeBlocked(1, 2)).toBe(false);
  // Finished means finished.
  w.frame();
  pull("right", -1);
  expect(w.progress()).toBe(1);
  w.dispose();
});

it("hands the chain from one fist to the other without losing it", async () => {
  const w = await works(1), root = w.part("hoist").root;
  const at = (y: number) => root.localToWorld(new THREE.Vector3(HOIST.strand, y, HOIST.depth));
  let y = 0.3;
  for (; y > -0.1; y -= 0.007) w.frame({ right: at(y) });
  for (let i = 0; i < 10; i++) w.frame({ right: at(y -= 0.005), left: at(0.35) });
  const before = w.progress();
  for (let to = 0.35; to > -0.1; to -= 0.007) w.frame({ left: at(to) });
  expect(w.progress()).toBeGreaterThan(before + 0.15);
  w.dispose();
});

it("meshes every gear of the train, tooth in gap, at any angle", () => {
  const gears = gearTrain();
  for (const turned of [0, 0.3, 4.1]) for (let i = 1; i < gears.length; i++) {
    const [a, b] = [gears[i - 1]!, gears[i]!], at = Math.atan2(b.y - a.y, b.x - a.x);
    const phase = (g: typeof a, way: number) => {
      const teeth = (way - (g.phase - g.ratio * turned)) * g.teeth / (2 * Math.PI);
      return teeth - Math.floor(teeth);
    };
    const gap = phase(a, at) + phase(b, at + Math.PI);
    expect(Math.abs(gap - Math.round(gap - 0.5) - 0.5)).toBeLessThan(1e-6);
  }
});

it("needs the gear on its axle before the crank turns, and gives it back until then", async () => {
  const w = await works(3);
  for (let i = 0; i < 40; i++) w.frame();
  const gear = w.item("oak_gear"), from = new THREE.Vector3().copy(gear.body.worldCom());
  // Take it, turn it upright and carry it to the machine.
  for (let i = 0; i < 10; i++) w.frame({ right: from });
  const upright = new THREE.Quaternion();
  const carry = (to: THREE.Vector3, turn: THREE.Quaternion, seconds: number) => {
    const start = new THREE.Vector3().copy(w.item("oak_gear")?.body.worldCom() ?? to);
    for (let i = 1; i <= seconds * 72; i++) w.frame({ right: start.clone().lerp(to, i / (seconds * 72)) }, turn);
  };
  carry(w.center().clone().setY(1.25), upright, 0.6);
  for (const node of [4, 5]) {
    w.go(node);
    carry(w.center().clone().setY(1.25), upright, 0.8);
  }
  const axle = w.part("axle"), crank = w.part("gear_crank");
  const handle = (turned: number) => crank.root.localToWorld(new THREE.Vector3(
    CRANK.radius * Math.cos(CRANK.start - turned), CRANK.radius * Math.sin(CRANK.start - turned), -0.02));
  for (let i = 0; i < 40; i++) w.frame({ right: w.center().clone().setY(1.25), left: handle(i * 0.05) });
  expect(w.progress()).toBe(0);
  // Its flat side has to face the wall.
  const facing = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1).transformDirection(axle.root.matrixWorld));
  carry(axle.root.localToWorld(new THREE.Vector3(0, 0, 0.3)), facing, 0.6);
  expect(w.progress(axle.key)).toBe(0);
  carry(axle.root.localToWorld(new THREE.Vector3(0, 0, 0.02)), facing, 0.6);
  for (let i = 0; i < 20; i++) w.frame();
  expect(w.progress(axle.key)).toBe(1);
  expect(w.item("oak_gear")).toBeUndefined();

  // Off again, and back on.
  const pulled = (z: number) => axle.root.localToWorld(new THREE.Vector3(0.02, 0.02, z));
  for (let i = 0; i < 50; i++) w.frame({ right: pulled(0.02 + i * 0.005) });
  expect(w.progress(axle.key)).toBe(0);
  expect(w.item("oak_gear")?.held).toBe(true);
  carry(axle.root.localToWorld(new THREE.Vector3(0, 0, 0.02)), new THREE.Quaternion(), 0.8);
  for (let i = 0; i < 20; i++) w.frame();
  expect(w.progress(axle.key)).toBe(1);

  for (let i = 0; i < 72 * 3; i++) w.frame({ right: handle(i * 0.05) });
  const part = w.progress();
  expect(part).toBeGreaterThan(0.4);
  for (let i = 0; i < 20; i++) w.frame();
  expect(w.progress()).toBe(part);
  // Now the gear is under load and stays.
  for (let i = 0; i < 30; i++) w.frame({ right: pulled(0.02 + i * 0.005) });
  expect(w.progress(axle.key)).toBe(1);
  w.frame();
  const turned = part * 2 * Math.PI * CRANK.turns;
  for (let i = 0; i < 72 * 5; i++) w.frame({ right: handle(turned + i * 0.05) });
  expect(w.progress()).toBe(1);
  w.dispose();
});

it("sinks the basket by the weight in it, and opens for good with both weights", async () => {
  const w = await works(8);
  const pan = w.part("scale").pan!.node, root = w.part("scale").root;
  const put = (id: string, x: number, seconds = 2.5) => {
    const item = [...w.items.byId.values()].find(g => g.id === id)!;
    item.body.setTranslation(pan.localToWorld(new THREE.Vector3(x, 0.03, -0.1)), true);
    item.body.setRotation(root.getWorldQuaternion(new THREE.Quaternion()), true);
    item.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    for (let i = 0; i < seconds * 72; i++) w.frame();
    return item;
  };
  for (let i = 0; i < 30; i++) w.frame();
  expect(w.progress()).toBe(0);
  const first = put("works_8_iron_weight_1", -0.055);
  expect(w.progress()).toBeCloseTo(3.5 / 6.6, 1);
  expect(w.director.isEdgeBlocked(8, 9)).toBe(true);
  // It went down together with its basket, and a hand can take it out again.
  expect(pan.worldToLocal(new THREE.Vector3().copy(first.body.worldCom())).y).toBeGreaterThan(0.02);
  const top = new THREE.Vector3().copy(first.body.worldCom());
  for (let i = 0; i < 90; i++) w.frame({ right: top.clone().add(new THREE.Vector3(0, Math.min(0.2, i * 0.005), 0)).lerp(w.center().clone().setY(top.y + 0.2), Math.max(0, (i - 45) / 45)) });
  expect(first.held).toBe(true);
  for (let i = 0; i < 72 * 3; i++) w.frame({ right: w.center().clone().setY(1.2) });
  expect(w.progress()).toBeLessThan(0.02);

  // The lantern alone makes it twitch.
  w.lantern.copy(pan.localToWorld(new THREE.Vector3(0, 0.12, -0.1)));
  for (let i = 0; i < 72; i++) w.frame({ right: w.center().clone().setY(1.2) });
  expect(w.progress()).toBeGreaterThan(0.1);
  w.lantern.set(0, -9, 0);
  w.frame();
  put(first.id, -0.055);
  put("works_7_iron_weight_0", 0.055, 4);
  expect(w.progress()).toBe(1);
  expect(w.director.isEdgeBlocked(8, 9)).toBe(false);
  w.dispose();
});

it("carries one part under the lantern from tile to tile", async () => {
  const w = await works(3);
  for (let i = 0; i < 40; i++) w.frame();
  const gear = w.item("oak_gear"), from = new THREE.Vector3().copy(gear.body.worldCom());
  w.lantern.copy(w.center()).setY(1.15);
  for (let i = 0; i < 10; i++) w.frame({ right: from });
  const goal = w.lantern.clone().setY(0.9);
  for (let i = 1; i <= 50; i++) w.frame({ right: from.clone().lerp(goal, i / 50) });
  const hanging = () => w.lantern.y - gear.body.worldCom().y;
  for (let i = 0; i < 72; i++) w.frame();
  expect(hanging()).toBeCloseTo(0.264, 1);
  const next = gridToWorld(w.director.session.getNodes()[4]!.tile, w.director.transform, 1.15);
  const start = w.lantern.clone();
  for (let i = 1; i <= 72; i++) {
    w.lantern.lerpVectors(start, next, i / 72);
    if (i === 40) w.go(4);
    w.frame();
  }
  for (let i = 0; i < 30; i++) w.frame();
  w.go(5);
  w.go(4);
  expect(gear.disposed).toBe(false);
  expect(Math.hypot(gear.body.worldCom().x - next.x, gear.body.worldCom().z - next.z)).toBeLessThan(0.05);
  // And back into the hand.
  const there = new THREE.Vector3().copy(gear.body.worldCom());
  for (let i = 0; i < 20; i++) w.frame({ right: there });
  expect(gear.held).toBe(true);
  w.dispose();
});
