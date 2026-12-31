import * as THREE from "three";
import { expect, it, vi } from "vitest";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import type { HandState } from "../src/core/types.js";
import type { ContactMaterial } from "../src/generators/core/contactGeometry.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { ContactFeedback } from "../src/world/contactFeedback.js";
import type { DungeonDirector } from "../src/world/dungeonDirector.js";

it("knocks on what the hand points at, with the sound of its material", async () => {
  const physics = await PhysicsWorld.create(), mats = new MaterialLibrary(undefined, 128);
  const playImpact = vi.fn(), pulse = vi.fn();
  const director = { transform: { tileSize: 0.5 }, mechanismProgress: new Map() } as unknown as DungeonDirector;
  mats.setLanternFogPosition(new THREE.Vector3());
  const box = (material: ContactMaterial, z: number) => physics.setTileColliders(material, [{
    center: new THREE.Vector3(0, 1, z), halfExtents: new THREE.Vector3(1, 1, 0.05), material }]);
  box("wood", -0.3);
  box("iron", 0.3);
  physics.step(1 / 60);
  const knock = (aim: number, x = 0) => {
    playImpact.mockClear();
    const hand: HandState = { pos: new THREE.Vector3(x, 1, 0), aimDir: new THREE.Vector3(0, 0, aim), quat: new THREE.Quaternion(),
      linearVel: new THREE.Vector3(), gripDown: false, gripPressed: false, gripReleased: false, triggerDown: true, triggerPressed: true, triggerReleased: false };
    new ContactFeedback(mats, { playImpact } as unknown as SoundEngine, physics).gesture(hand, undefined, [], director, pulse);
    return playImpact.mock.calls[0];
  };
  expect(knock(-1)?.[1]).toBe("wood");
  expect(knock(-1)?.[3].pos.z).toBeCloseTo(-0.25);
  expect(knock(1)?.[1]).toBe("iron");
  // Nothing within reach
  expect(knock(-1, 5)).toBeUndefined();
  mats.dispose();
});
