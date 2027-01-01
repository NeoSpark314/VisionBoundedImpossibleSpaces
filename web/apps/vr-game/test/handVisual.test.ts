import * as THREE from "three";
import { afterAll, expect, it } from "vitest";
import type { HandState } from "../src/core/types.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { HandVisual, type GripStyle } from "../src/hands/handVisual.js";
import { PropHand } from "../src/world/propHand.js";
import { SoundEngine } from "../src/audio/soundEngine.js";
import type { PhysicalPalm } from "../src/physics/physicalPalm.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";

const mats = new MaterialLibrary(undefined, 64);
afterAll(() => mats.dispose());

it("glides back to the real hand after a grip, without lagging behind it later", async () => {
  const root = new THREE.Group(), visual = new HandVisual("right", root, mats, await PhysicsWorld.create());
  const glove = root.children.find(c => c.name.endsWith("gauntlet"))!, real = new THREE.Vector3(0, 1, 0), turn = new THREE.Quaternion();
  const frame = (handle?: THREE.Vector3) => {
    const before = glove.position.clone();
    visual.update(1 / 72, { pos: real, quat: turn, gripDown: !!handle } as unknown as HandState, { position: real, rotation: turn } as unknown as PhysicalPalm,
      handle && { kind: "handle", center: handle, radius: 0.015 });
    return before.distanceTo(glove.position);
  };
  frame();
  const handle = new THREE.Vector3(0.2, 1, 0);
  for (let i = 0; i < 20; i++) frame(handle);
  const far = glove.position.distanceTo(real);
  expect(far).toBeGreaterThan(0.15);
  let longest = 0;
  for (let i = 0; i < 11; i++) longest = Math.max(longest, frame());
  expect(longest).toBeLessThan(far / 4);
  expect(glove.position.distanceTo(real)).toBeLessThan(1e-3);
  real.x += 0.3;
  frame();
  expect(glove.position.distanceTo(real)).toBeLessThan(1e-3);
  visual.dispose();
});

it.each(["left", "right"] as const)("poses the %s controller after contact without changing tracked input", async side => {
  const root = new THREE.Group(), physics = await PhysicsWorld.create();
  const visual = new HandVisual(side, root, mats, physics);
  const glove = root.children.find(c => c.name.endsWith("gauntlet")) as THREE.SkinnedMesh;
  const pos = new THREE.Vector3(0, 1, 0), quat = new THREE.Quaternion();
  const palm = { position: pos, rotation: quat } as PhysicalPalm;
  const curls = [.48, 0, .94, .94, .94] as const;
  const hand = { pos, quat, gripDown: true, triggerDown: false, curls, indexTip: pos.clone() };
  const bend = (style?: GripStyle, radius = .015, optical = false, trigger = false) => {
    const input = { ...hand, triggerDown: trigger, source: optical ? "joints" : "controller" } as HandState;
    const grip = style && { kind: "handle" as const, center: pos, radius };
    for (let frame = 0; frame < 32; frame++) visual.update(1 / 72, input, palm, grip, style);
    // Wrist, two thumb joints, then three joints for each finger.
    return glove.skeleton.bones.slice(3, 6).reduce((sum, bone) => sum + Math.abs(bone.rotation.y), 0);
  };
  try {
    const point = bend();
    const chain = bend("chain"), crank = bend("crank"), bottle = bend("wrap", .044);
    expect(chain).toBeGreaterThan(crank);
    expect(crank).toBeGreaterThan(bottle);
    expect(bottle).toBeGreaterThan(point + .5);
    expect(bend("wrap", .022)).toBeGreaterThan(bottle);
    expect(bend("rim")).toBeGreaterThan(bend("support"));
    expect(bend("lantern")).toBeGreaterThan(chain);
    expect(bend("press")).toBeLessThan(point + .1);
    expect(bend(undefined, .015, false, true)).toBeGreaterThan(chain);
    expect(bend("chain", .015, true)).toBeCloseTo(point, 4);
    expect(bend()).toBeCloseTo(point, 4);
    expect(hand.curls).toEqual([.48, 0, .94, .94, .94]);
    expect(pos.toArray()).toEqual([0, 1, 0]);
    expect(quat.toArray()).toEqual([0, 0, 0, 1]);
  } finally {
    visual.dispose();
  }
});

it("rebuilds the free palm and discards a pending glide when the tracking source changes", async () => {
  const root = new THREE.Group(), physics = await PhysicsWorld.create();
  const slot = new PropHand("right", root, physics, mats, new SoundEngine());
  const glove = root.children.find(c => c.name.endsWith("gauntlet"))!;
  const eye = new THREE.Vector3(0, 1.6, 0), dt = 1 / 72;
  const frame = (source: "controller" | "joints", pos: THREE.Vector3, handle?: THREE.Vector3) => {
    const hand = { source, pos, quat: new THREE.Quaternion(), gripDown: true } as HandState;
    slot.syncTracking(hand);
    slot.palm.update(eye, pos, false, dt, hand.quat);
    slot.present(dt, hand, undefined, handle);
  };
  const old = new THREE.Vector3(.5, 1, -.4), wrist = new THREE.Vector3(-.2, 1.3, -.24);
  try {
    frame("controller", old);
    frame("controller", old, new THREE.Vector3(.2, 1, -.4));
    slot.gripCommitted = true;
    frame("joints", wrist);
    expect(glove.position.distanceTo(wrist)).toBeLessThan(.001);
    expect(slot.gripCommitted).toBe(true);
    // Without a physics step, another sample of the same hand must not teleport its proxy.
    frame("joints", old);
    expect(glove.position.distanceTo(wrist)).toBeLessThan(.001);
    frame("controller", old);
    expect(glove.position.distanceTo(old)).toBeLessThan(.001);
  } finally {
    slot.clear();
    slot.visual.dispose();
    slot.guide.dispose();
  }
});
