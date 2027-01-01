import * as THREE from "three";
import { checkWalk } from "@vision-spaces/engine";
import { afterAll, expect, it, vi } from "vitest";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset } from "../src/core/playArea.js";
import { gridToWorld, type FrameInput, type HandSide, type HandState } from "../src/core/types.js";
import { gearTrain } from "../src/generators/walls/works.js";
import { gateKey, machineKey } from "../src/generators/walls/passageGate.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { CRANK, HOIST } from "../src/mechanisms/works.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import type { LiveItems } from "../src/world/liveItems.js";
import { ProgressionGuard } from "../src/world/progressionGuard.js";
import { TileReconciler } from "../src/world/tileReconciler.js";
import { WorldPropManager } from "../src/world/worldPropManager.js";
import { WORKS_LOCAL_WALK } from "../src/world/worksWalk.js";

const mats = new MaterialLibrary(undefined, 64);
afterAll(() => mats.dispose());

/** The machine walk with the player at `node`. Hands are given in world space, and only closed ones matter. */
async function works(node: number) {
  const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[2]!, 0.5), 42, "works");
  const physics = await PhysicsWorld.create(), tiles = new TileReconciler(physics, mats);
  const felt = vi.fn(), contact = vi.fn(), latch = vi.fn(), slam = vi.fn();
  const travel = vi.fn(() => ({ update: vi.fn(), stop: vi.fn() }));
  const cues = { playContact: contact, playLatch: latch, playSlam: slam, startGateTravel: travel };
  const sound = new Proxy(cues, { get: (_, key) => cues[key as keyof typeof cues] ?? vi.fn() }) as unknown as SoundEngine;
  const manager = new WorldPropManager(physics, mats, sound);
  let center = new THREE.Vector3(), held: Partial<Record<HandSide, THREE.Vector3>> = {};
  const lantern = new THREE.Vector3(0, -9, 0);
  const go = (to: number) => {
    node = to;
    tiles.sync(director, node);
    manager.sync(director, node, id => tiles.getTileMountAnchors(id), id => tiles.getSuspension(id), tiles.alcoves);
    center = gridToWorld(director.session.getNodes()[node]!.tile, director.transform, 0);
    mats.setLanternFogPosition(center);
    for (const part of tiles.mechanisms) part.root.updateMatrixWorld(true);
  };
  go(node);
  const frame = (hands: Partial<Record<HandSide, THREE.Vector3>> = {}, turn = new THREE.Quaternion(), owner?: HandSide, open: Partial<Record<HandSide, THREE.Vector3>> = {}) => {
    physics.step(1 / 72);
    // A hand that is no longer given opens for one frame where it was.
    const state = (side: HandSide): HandState | undefined => (hands[side] ?? open[side] ?? held[side]) && { pos: (hands[side] ?? open[side] ?? held[side]!).clone(), quat: turn, aimDir: new THREE.Vector3(0, 1, 0),
      linearVel: new THREE.Vector3(), gripDown: !!hands[side], gripPressed: !!hands[side] && !held[side], gripReleased: !hands[side], triggerDown: false, triggerPressed: false, triggerReleased: false };
    const leftHand = state("left"), rightHand = state("right");
    held = { ...hands };
    manager.update(1 / 72, { headPos: center.clone().setY(1.6), lanternTargetPos: center, leftHandPos: leftHand?.pos ?? null, rightHandPos: rightHand?.pos ?? null, leftHand, rightHand,
      uiRaycaster: new THREE.Raycaster(), uiTriggerDown: false, uiTriggerPressed: false, uiTriggerReleased: false, stickX: 0, stickY: 0,
    } as unknown as FrameInput, lantern, director, { pulseLeftHaptic: felt, pulseRightHaptic: felt }, false, node, tiles.mechanisms, undefined, owner);
  };
  const part = (kind: string) => tiles.mechanisms.find(m => m.kind === kind && m.nodeId === node)!;
  const progress = (key = machineKey(node)) => director.mechanismProgress.get(key) ?? 0;
  /** Height of the foot of the gate behind this machine. */
  const foot = () => tiles.mechanisms.find(m => m.key === gateKey(node))!.root.getObjectByName("socket_leaf")!.position.y;
  /** Let the counterweight raise the gate. */
  const rise = () => { for (let i = 0; i < 72 * 4; i++) frame(); };
  const items = (manager as unknown as { items: LiveItems }).items;
  const item = (id: string) => [...items.byId.values()].find(g => g.propId === id)!;
  return { director, tiles, manager, physics, go, frame, part, progress, item, items, lantern, contact, felt, latch, slam, travel, foot, rise, center: () => center, dispose: () => { manager.dispose(); tiles.clear(); } };
}

it("is a real walk with three gates that only machines open", async () => {
  expect(checkWalk(WORKS_LOCAL_WALK, 4, 4, "box").valid).toBe(true);
  const w = await works(1);
  expect(w.director.mode).toBe("works");
  for (const [node, kind] of [[1, "hoist"], [5, "gear_crank"], [8, "scale"]] as const) {
    w.go(node);
    expect(w.part(kind)?.key).toBe(machineKey(node));
    expect(w.part(kind)?.opens).toBe(gateKey(node));
    expect(w.tiles.mechanisms.some(m => m.kind === "push")).toBe(false);
    expect(w.tiles.mechanisms.find(m => m.kind === "rising_gate" && m.key === gateKey(node))).toBeDefined();
    expect(w.director.isEdgeBlocked(node, node + 1)).toBe(true);
  }
  w.dispose();
});

/** Hands on the chain of the first gate. Heights are in the frame of the hoist. */
async function onChain() {
  const w = await works(1), root = w.part("hoist").root;
  const at = (side: -1 | 1, y: number) => root.localToWorld(new THREE.Vector3(side * HOIST.strand, y, HOIST.depth));
  /** Move one hand along its strand while the other one may hold still. */
  const pull = (hand: HandSide, side: -1 | 1, from: number, to: number, hold?: [HandSide, -1 | 1, number], seconds = 0.9) => {
    for (let i = 0, n = Math.round(seconds * 72); i <= n; i++)
      w.frame({ [hand]: at(side, from + (to - from) * i / n), ...(hold && { [hold[0]]: at(hold[1], hold[2]) }) });
  };
  return { w, at, pull };
}

it("is one connected chain: down on the right and up on the left both raise the gate", async () => {
  const { w, pull } = await onChain();
  pull("right", 1, 0.3, -0.2);
  const right = w.progress();
  expect(right).toBeGreaterThan(0.15);
  expect(right).toBeLessThan(0.3);
  // The same hand lets it down again under control.
  pull("right", 1, -0.2, 0.3);
  expect(w.progress()).toBeLessThan(0.06);
  for (let i = 0; i < 72; i++) w.frame();
  pull("left", -1, -0.2, 0.3);
  expect(w.progress()).toBeCloseTo(right, 1);
  w.dispose();
});

it("runs back when nobody holds it, and stays where a hand holds it", async () => {
  const { w, at, pull } = await onChain();
  pull("right", 1, 0.3, -0.2);
  const up = w.progress();
  // The gate rises with every pull, but lets nobody through yet.
  expect(w.foot()).toBeGreaterThan(up * 1.7);
  expect(w.director.isEdgeBlocked(1, 2)).toBe(true);
  for (let i = 0; i < 72; i++) w.frame({ right: at(1, -0.2) });
  expect(w.progress()).toBeGreaterThanOrEqual(up);
  expect(w.progress()).toBeLessThan(up + 0.08);
  expect(w.slam).not.toHaveBeenCalled();
  expect(w.travel).toHaveBeenCalledTimes(1);
  const ascent = w.travel.mock.results[0]!.value;
  expect(ascent.update.mock.calls[0][0]).toBeGreaterThan(0);
  expect(ascent.stop).toHaveBeenCalledOnce();
  w.felt.mockClear();
  for (let i = 0; i < 36; i++) w.frame();
  expect(w.progress()).toBe(0);
  expect(w.slam).toHaveBeenCalledTimes(1);
  expect(w.felt).toHaveBeenCalled();
  expect(w.travel).toHaveBeenCalledTimes(2);
  const descent = w.travel.mock.results[1]!.value;
  expect(descent.update.mock.calls[0][0]).toBeLessThan(0);
  expect(descent.stop).toHaveBeenCalledOnce();
  for (let i = 0; i < 36; i++) w.frame();
  expect(w.slam).toHaveBeenCalledTimes(1);
  w.dispose();
});

it("stops the falling gate on whatever is under it, then lets it fall", async () => {
  const w = await works(1), gate = w.tiles.mechanisms.find(m => m.key === gateKey(1))!, under = gate.root.getWorldPosition(new THREE.Vector3());
  w.frame();
  const fall = (seconds: number, set: () => void = () => {}) => { for (let i = 0; i < seconds * 72; i++) { set(); w.frame(); } };
  for (const height of [1.1, 0.4]) {
    w.slam.mockClear();
    w.director.mechanismProgress.set(machineKey(1), 0.95);
    w.lantern.copy(under).setY(height);
    fall(2);
    expect(w.foot()).toBeGreaterThan(height);
    expect(w.foot()).toBeLessThan(height + 0.25);
    expect(w.director.isEdgeBlocked(1, 2)).toBe(true);
    w.lantern.set(0, -9, 0);
    fall(1);
    expect(w.foot()).toBe(0);
    expect(w.slam).toHaveBeenCalledTimes(1);
  }
  // Whoever walks on below the open gate is still in front of it for the dungeon, and finds the way back.
  const guard = new ProgressionGuard(), at = (node: number) => gridToWorld(w.director.session.getNodes()[node]!.tile, w.director.transform, 1.2);
  guard.reset(1, 0.5);
  w.director.mechanismProgress.set(machineKey(1), 0.95);
  for (let i = 0; i < 72; i++) expect(guard.update(w.director, at(2), at(2), 1 / 72).activeNodeId).toBe(1);
  for (let i = 0; i < 72; i++) expect(guard.update(w.director, at(1), at(1), 1 / 72).activeNodeId).toBe(1);
  w.dispose();
});

it("opens the gate hand over hand, one always holding, and then locks", async () => {
  const { w, at, pull } = await onChain();
  let turns = 0;
  for (let low = -0.2; w.progress() < 1 && turns < 9; turns++) {
    const [hand, rest] = turns % 2 ? ["left", "right"] as const : ["right", "left"] as const;
    if (turns) for (let i = 0; i < 12; i++) w.frame({ [rest]: at(1, low), [hand]: at(1, 0.3) });
    pull(hand, 1, 0.3, low);
  }
  expect(turns).toBeGreaterThan(3);
  expect(turns).toBeLessThan(8);
  expect(w.latch).toHaveBeenCalledTimes(1);
  expect(w.director.isEdgeBlocked(1, 2)).toBe(false);
  w.frame();
  pull("right", -1, 0.3, -0.2);
  for (let i = 0; i < 72; i++) w.frame();
  expect(w.progress()).toBe(1);
  w.dispose();
});

it("moves with both hands at once, one up and one down", async () => {
  const { w, at } = await onChain();
  for (let i = 0; i <= 50; i++) w.frame({ right: at(1, 0.3 - 0.01 * i), left: at(-1, -0.2 + 0.01 * i) });
  expect(w.progress()).toBeGreaterThan(0.2);
  w.dispose();
});

it("lets a hand push the basket down against its spring, but not open the gate", async () => {
  const w = await works(8), pan = w.part("scale").pan!.node, root = w.part("scale").root;
  const press = (down: number, seconds: number, x = 0.05) => {
    const n = Math.round(seconds * 72);
    for (let i = 0; i <= n; i++) w.frame({}, undefined, undefined, { right: root.localToWorld(new THREE.Vector3(x, 0.05 - down * Math.min(1, 2 * i / n), -0.1)) });
  };
  press(0.12, 1.5);
  const light = w.progress();
  expect(light).toBeGreaterThan(0.1);
  press(0.4, 2);
  expect(w.progress()).toBeGreaterThan(light + 0.2);
  expect(w.progress()).toBeLessThan(0.7);
  expect(w.director.isEdgeBlocked(8, 9)).toBe(true);
  for (let i = 0; i < 72 * 3; i++) w.frame();
  expect(w.progress()).toBeLessThan(0.02);
  // By the rim, with a closed hand.
  for (let i = 0; i < 72; i++) w.frame({ right: root.localToWorld(new THREE.Vector3(0, 0.04 - i * 0.003, 0)) });
  expect(w.progress()).toBeGreaterThan(0.3);
  expect(pan.position.y).toBeLessThan(-0.1);
  w.dispose();
});

it("answers every grip on something solid, even if it cannot be used", async () => {
  const w = await works(5), axle = w.part("axle"), crank = w.part("gear_crank");
  const grip = (at: THREE.Vector3) => {
    w.frame();
    w.felt.mockClear();
    w.frame({ right: at });
    return w.felt.mock.calls.length;
  };
  expect(grip(w.center().clone().setY(1.2))).toBe(0);
  const knob = new THREE.Vector3(0, -CRANK.radius, -0.02);
  expect(grip(crank.root.localToWorld(knob.clone()))).toBeGreaterThan(0);
  // A gear that turns with the machine, and the stone beside it.
  const gear = gearTrain()[2]!;
  expect(grip(crank.root.localToWorld(new THREE.Vector3(gear.x, gear.y, -0.11)))).toBeGreaterThan(0);
  expect(grip(axle.root.localToWorld(new THREE.Vector3(-0.19, 0, 0.12)))).toBeGreaterThan(0);
  w.dispose();
});

it("spins the crank freely without the gear, and settles tooth in gap once it is on", async () => {
  const w = await works(5), crank = w.part("gear_crank"), free = w.part("free_crank").key, seat = w.part("axle").key;
  const handle = (turned: number) => crank.root.localToWorld(new THREE.Vector3(
    CRANK.radius * Math.cos(CRANK.start - turned), CRANK.radius * Math.sin(CRANK.start - turned), -0.02));
  w.frame();
  const from = crank.grip!.getWorldPosition(new THREE.Vector3());
  for (let i = 0; i < 60; i++) w.frame({ right: handle(i * 0.07) });
  // It keeps up with the hand and moves nothing else.
  expect(crank.grip!.getWorldPosition(new THREE.Vector3()).distanceTo(handle(59 * 0.07))).toBeLessThan(0.005);
  expect(w.progress()).toBe(0);
  const released = w.progress(free);
  for (let i = 0; i < 20; i++) w.frame();
  expect(w.progress(free)).not.toBe(released);
  for (let i = 0; i < 72 * 3; i++) w.frame();
  const still = w.progress(free);
  w.frame();
  expect(w.progress(free)).toBe(still);
  // The crank can be taken wherever it stopped.
  w.director.mechanismProgress.set(free, 0.3);
  w.director.mechanismProgress.set(seat, 1);
  for (let i = 0; i < 40; i++) w.frame();
  expect(w.progress(free)).toBeCloseTo(0.25, 5);
  const at = crank.grip!.getWorldPosition(new THREE.Vector3()), local = crank.root.worldToLocal(at.clone());
  expect(at.distanceTo(from)).toBeGreaterThan(0.02);
  const start = Math.atan2(local.y, local.x);
  for (let i = 0; i < 72; i++) w.frame({ right: crank.root.localToWorld(new THREE.Vector3(CRANK.radius * Math.cos(start - i * 0.05), CRANK.radius * Math.sin(start - i * 0.05), -0.02)) });
  expect(w.progress()).toBeGreaterThan(0.1);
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
  // The gear is under load now and stays, while the other hand holds the crank.
  const last = handle((72 * 3 - 1) * 0.05);
  for (let i = 0; i < 30; i++) w.frame({ right: last, left: pulled(0.02 + i * 0.005) });
  expect(w.progress(axle.key)).toBe(1);
  expect(w.progress()).toBeGreaterThan(part - 0.01);
  // Without a hand the gate falls and whirls the crank back.
  for (let i = 0; i < 72; i++) w.frame();
  expect(w.progress()).toBe(0);
  expect(w.slam).toHaveBeenCalledTimes(1);
  for (let i = 0; i < 72 * 7; i++) w.frame({ right: handle(i * 0.05) });
  expect(w.progress()).toBe(1);
  expect(w.latch).toHaveBeenCalled();
  expect(w.director.isEdgeBlocked(5, 6)).toBe(false);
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
  expect(w.latch).toHaveBeenCalledTimes(1);
  w.rise();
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

it("gives back a gear that fell onto the sill below the crank, and the crank beside it", async () => {
  const w = await works(5), crank = w.part("free_crank"), { root } = crank;
  w.items.spawn("dropped", "oak_gear", 0, 5, root.localToWorld(new THREE.Vector3(0, -0.14, -0.06)), 0, w.director.getNodeState(5));
  const gear = w.items.byId.get("dropped")!;
  for (let i = 0; i < 72; i++) w.frame();
  const middle = new THREE.Vector3().copy(gear.body.worldCom()), local = root.worldToLocal(middle.clone());
  // Behind the face of the wall, on the sill, right under the handle.
  expect(local.z).toBeLessThan(0);
  expect(local.y).toBeLessThan(-0.15);
  w.frame({ right: root.localToWorld(local.clone().add(new THREE.Vector3(0.05, 0, 0.02))) });
  expect(gear.held).toBe(true);
  w.frame();
  for (let i = 0; i < 40; i++) w.frame();
  // The handle itself still belongs to the crank.
  w.frame({ right: crank.grip!.getWorldPosition(new THREE.Vector3()).addScaledVector(new THREE.Vector3(0, 0, 1).transformDirection(root.matrixWorld), 0.03) });
  expect(gear.held).toBe(false);
  w.dispose();
});

it("lets the second hand take the chain while the lantern stands on the floor far away", async () => {
  const { w, at } = await onChain();
  const both = { right: at(1, 0.2), left: at(-1, -0.2) };
  for (let i = 0; i < 5; i++) {
    mats.setLanternFogPosition(w.center().clone().add(new THREE.Vector3(-0.3, 0, 0.25)));
    w.frame(i ? both : { right: both.right });
  }
  const { controls } = w.manager as unknown as { controls: { gripping(side: HandSide): boolean } };
  expect(controls.gripping("right") && controls.gripping("left")).toBe(true);
  w.dispose();
});

it("stops the hand where the chain runs onto its wheel", async () => {
  const { w, at, pull } = await onChain();
  const end = HOIST.high - 0.01;
  pull("left", -1, 0, end);
  for (let i = 0; i < 40; i++) w.frame({ left: at(-1, end) });
  const there = w.progress();
  w.felt.mockClear();
  pull("left", -1, end, HOIST.high + 0.35);
  expect(w.progress()).toBeLessThan(there + 0.01);
  expect(w.felt).toHaveBeenCalled();
  const { controls } = w.manager as unknown as { controls: { gripPoint(side: HandSide): THREE.Vector3 } };
  expect(controls.gripPoint("left").y).toBeCloseTo(at(-1, HOIST.high).y, 2);
  // The same fist still works downward.
  pull("left", -1, HOIST.high + 0.35, HOIST.high - 0.3);
  expect(w.progress()).toBeLessThan(there - 0.1);
  w.dispose();
});

it("jumps once when it slams, and slams only once", async () => {
  const { w, pull } = await onChain();
  for (let n = 0; n < 2; n++) pull("right", 1, 0.3, -0.3, undefined, 1.2);
  let lowest = 9, jump = 0;
  for (let i = 0; i < 80; i++) {
    w.frame();
    lowest = Math.min(lowest, w.foot());
    if (w.slam.mock.calls.length) jump = Math.max(jump, w.foot() - lowest);
  }
  expect(jump).toBeGreaterThan(0.005);
  expect(jump).toBeLessThan(0.06);
  expect(w.slam).toHaveBeenCalledTimes(1);
  expect(w.foot()).toBeCloseTo(lowest, 4);
  w.dispose();
});

interface Hands { controls: { gripping(side: HandSide): boolean; gripPoint(side: HandSide): THREE.Vector3 | undefined } }
const handsOf = (w: { manager: unknown }) => (w.manager as Hands).controls;

it("keeps the crank in the fist to the last tooth, with a hand that runs ahead, drifts and sinks into the wall", async () => {
  const w = await works(5), crank = w.part("gear_crank"), { root } = crank;
  w.director.mechanismProgress.set("gear_seat:5", 1);
  w.frame();
  for (const pace of [4, 9]) {
    w.director.mechanismProgress.delete(crank.key);
    for (let i = 0; i < 3; i++) w.frame();
    for (let i = 0, turned = 0; i < 72 * 12 && w.progress() < 1; i++) {
      if (i) {
        // Nobody draws a perfect circle around an axle they cannot feel.
        turned += pace / 72 * (1 + 0.4 * Math.sin(i / 9));
        expect(handsOf(w).gripping("right"), `after ${turned.toFixed(1)} rad at ${w.progress().toFixed(2)}`).toBe(true);
      }
      const angle = CRANK.start - turned, r = CRANK.radius * (1.25 + 0.35 * Math.sin(i / 31));
      w.frame({ right: root.localToWorld(new THREE.Vector3(r * Math.cos(angle) + 0.02, r * Math.sin(angle) - 0.02, i ? -0.03 - 0.09 * Math.sin(i / 50) : -0.02)) });
    }
    expect(w.progress()).toBe(1);
    w.frame();
  }
  w.dispose();
});

it("shows the second hand on the chain where it closes, from the first frame on", async () => {
  const { w, at } = await onChain();
  for (let i = 0; i < 5; i++) w.frame({ right: at(1, 0.2) });
  const left = at(-1, -0.25);
  for (let i = 0; i < 12; i++) {
    w.frame({ right: at(1, 0.2), left });
    expect(handsOf(w).gripPoint("left")!.distanceTo(left)).toBeLessThan(0.03);
  }
  w.dispose();
});

it("bends both chains around the lantern, and the gate still opens", async () => {
  const { w, at, pull } = await onChain(), chain = w.part("hoist").chains![1]!;

  expect([...chain.offset(0)]).toEqual([0, 0]);
  const clear = () => {
    const [x, z] = chain.offset(0), p = w.part("hoist").root.worldToLocal(w.lantern.clone());
    return Math.hypot(HOIST.strand + x - p.x, HOIST.depth + z - p.z);
  };
  w.lantern.copy(at(1, 0)).addScaledVector(new THREE.Vector3(0, 0, 1).transformDirection(w.part("hoist").root.matrixWorld), 0.05);
  for (let i = 0; i < 30; i++) w.frame();
  expect(clear()).toBeGreaterThan(0.1);
  // Nothing that is in the way can stop the machine.
  for (let n = 0; n < 9 && w.progress() < 1; n++) {
    const [hand, rest] = n % 2 ? ["left", "right"] as const : ["right", "left"] as const;
    if (n) for (let i = 0; i < 12; i++) w.frame({ [rest]: at(1, -0.2), [hand]: at(1, 0.3) });
    pull(hand, 1, 0.3, -0.2);
  }
  expect(w.progress()).toBe(1);
  w.lantern.set(0, -9, 0);
  for (let i = 0; i < 72 * 6; i++) w.frame();
  expect([...chain.offset(0)]).toEqual([0, 0]);
  w.dispose();
});
