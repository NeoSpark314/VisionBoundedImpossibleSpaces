import * as THREE from "three";
import { afterAll, expect, it } from "vitest";
import type { HandState } from "../src/core/types.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { HandVisual } from "../src/hands/handVisual.js";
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
