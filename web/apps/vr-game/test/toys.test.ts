import * as THREE from "three";
import { afterAll, expect, it } from "vitest";
import { KEY } from "../src/generators/props/dynamic/worksParts.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { bowAt, KEYHOLE } from "../src/mechanisms/keyhole.js";
import { place } from "./playHarness.js";

const mats = new MaterialLibrary(undefined, 64);
afterAll(() => mats.dispose());

const KEY_NODE = 10, CHEST_NODE = 12;

/** Player beside the chest with the key in the right hand, which points at the lock. */
async function withKey() {
  const w = await place(mats, "works", CHEST_NODE);
  const lock = w.parts().find(p => p.kind === "keyhole")!, key = lock.key, at = (z: number, x = 0, y = 0) => lock.root.localToWorld(new THREE.Vector3(x, y, z));
  const quat = lock.root.getWorldQuaternion(new THREE.Quaternion()), start = at(0.35);
  w.items.spawn("test_key", "iron_key", 0, CHEST_NODE, start, 1.1, w.director.getNodeState(CHEST_NODE));
  const item = w.items.byId.get("test_key")!;
  for (let i = 0; i < 40; i++) w.frame({ right: start }, { quat });
  return { w, lock, key, at, quat, item, progress: () => w.director.mechanismProgress.get(key) ?? 0 };
}
const turned = (quat: THREE.Quaternion, by: number) => quat.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -by));

it("points the key out of the fist, however it lay on the floor", async () => {
  const { w, quat, item } = await withKey();
  expect(item.held).toBe(true);
  const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(item.body.rotation());
  expect(axis.dot(new THREE.Vector3(0, 0, -1).applyQuaternion(quat))).toBeGreaterThan(0.99);
  w.dispose();
});

it("opens the chest in one movement: key in, turn the wrist, heave the lid", async () => {
  const { w, lock, key, at, quat, progress } = await withKey(), lid = w.parts().find(p => p.kind === "lid")!;
  const bowStart = 0.02 + KEY.tip - KEY.bow + 0.1;
  for (let i = 0; i < 60; i++) w.frame({ right: at(THREE.MathUtils.lerp(bowStart, bowAt(KEYHOLE.home) - 0.02, i / 59), 0.012, -0.01) }, { quat });
  // The same fist still has the key, and it is all the way in.
  expect(w.gripping()).toBe(true);
  expect(progress()).toBeCloseTo(KEYHOLE.home);
  expect(w.items.byId.has("test_key")).toBe(false);
  for (let i = 0; i < 40; i++) w.frame({ right: at(bowAt(1)) }, { quat: turned(quat, i / 39 * 1.35) });
  expect(progress()).toBe(1);
  w.frame();
  expect(w.director.mechanismProgress.get(lid.key) ?? 0).toBe(0);
  const grip = lid.grip!.getWorldPosition(new THREE.Vector3());
  for (let i = 0; i < 90; i++) w.frame({ right: grip.clone().add(new THREE.Vector3(0, i * 0.003, 0)) });
  expect(w.director.mechanismProgress.get(lid.key)).toBeGreaterThan(0.3);
  expect(lock.key).toBe(key);
  w.dispose();
});

it("springs back when the fist opens too early, and gives the key back", async () => {
  const { w, at, quat, progress } = await withKey();
  for (let i = 0; i < 60; i++) w.frame({ right: at(THREE.MathUtils.lerp(0.25, bowAt(KEYHOLE.home) - 0.02, i / 59)) }, { quat });
  for (let i = 0; i < 30; i++) w.frame({ right: at(bowAt(1)) }, { quat: turned(quat, i / 29 * 0.8) });
  expect(progress()).toBeGreaterThan(0.5);
  for (let i = 0; i < 60; i++) w.frame();
  expect(progress()).toBeCloseTo(KEYHOLE.home);
  // Pull it out again. It stays in the hand.
  for (let i = 0; i < 50; i++) w.frame({ right: at(bowAt(KEYHOLE.home) + i * 0.004) }, { quat });
  expect(progress()).toBe(0);
  const again = [...w.items.byId.values()].find(g => g.propId === "iron_key" && g.held);
  expect(again).toBeDefined();
  w.dispose();
});

it("does not take the key from the side or backwards", async () => {
  const { w, at, quat, progress } = await withKey();
  const away = quat.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 1.3));
  for (let i = 0; i < 60; i++) w.frame({ right: at(THREE.MathUtils.lerp(0.25, 0.06, i / 59)) }, { quat: away });
  expect(progress()).toBe(0);
  w.dispose();
});

it("hides the key within eight steps of its chest, with no gate between", async () => {
  const w = await place(mats, "works", KEY_NODE);
  expect([...w.items.byId.values()].some(g => g.propId === "iron_key")).toBe(true);
  expect(CHEST_NODE - KEY_NODE).toBeLessThanOrEqual(8);
  for (let n = KEY_NODE; n < CHEST_NODE; n++) expect(w.director.isEdgeBlocked(n, n + 1)).toBe(false);
  w.dispose();
});
