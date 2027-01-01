import * as THREE from "three";
import { afterAll, expect, it } from "vitest";
import { KEY } from "../src/generators/props/dynamic/worksParts.js";
import { buildGreatWheel, GreatWheel, WheelDrive } from "../src/graphics/vista/greatWheel.js";
import { buildSunkenCisternGeometries } from "../src/graphics/vista/sunkenCisternDiorama.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { bowAt, KEYHOLE } from "../src/mechanisms/keyhole.js";
import { MAW } from "../src/mechanisms/maw.js";
import { MAX_TILE_CHALK } from "../src/world/chalk.js";
import { place } from "./playHarness.js";

const mats = new MaterialLibrary(undefined, 64);
afterAll(() => mats.dispose());

const KEY_NODE = 10, WARDEN_NODE = 11, CHEST_NODE = 14;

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

it("hides the key within eight steps before its chest, where the warden can see it", async () => {
  const w = await place(mats, "works", KEY_NODE);
  expect([...w.items.byId.values()].some(g => g.propId === "iron_key")).toBe(true);
  expect(CHEST_NODE - KEY_NODE).toBeLessThanOrEqual(8);
  expect(w.director.isEdgeBlocked(KEY_NODE, WARDEN_NODE)).toBe(false);
  w.dispose();
});

/** Where a stone eye looks, as a unit vector in the world. */
const gazeOf = (eye: THREE.Object3D) => new THREE.Vector3(0, 0, 1).transformDirection(eye.matrixWorld);
const towards = (eye: THREE.Object3D, p: THREE.Vector3) => p.clone().sub(eye.getWorldPosition(new THREE.Vector3())).normalize().dot(gazeOf(eye));

it("turns the eyes of a warden after the lantern, a moment late, and to a hand in its mouth", async () => {
  const w = await place(mats, "works", WARDEN_NODE), face = w.parts().find(p => p.kind === "maw")!, eye = face.eyes![0]!;
  const at = (x: number, y: number, z: number) => face.root.localToWorld(new THREE.Vector3(x, y, z));
  const look = (frames: number) => { for (let i = 0; i < frames; i++) w.frame(); w.tiles.root.updateMatrixWorld(true); };
  w.lantern.copy(at(0, 0.3, 0.8));
  look(90);
  expect(towards(eye, w.lantern)).toBeGreaterThan(0.97);
  w.lantern.copy(at(0.4, 0.3, 0.7));
  const before = gazeOf(eye);
  look(12);
  expect(gazeOf(eye).distanceTo(before)).toBe(0);
  look(60);
  expect(towards(eye, w.lantern)).toBeGreaterThan(0.97);
  const hand = at(0, 0, -0.05);
  for (let i = 0; i < 90; i++) w.frame({}, { open: { right: hand } });
  w.tiles.root.updateMatrixWorld(true);
  expect(gazeOf(eye).y).toBeLessThan(-0.35);
  w.dispose();
});

it("lets a warden look at the key once nothing has happened for a minute", async () => {
  const w = await place(mats, "works", WARDEN_NODE), face = w.parts().find(p => p.kind === "maw")!, eye = face.eyes![0]!;
  const key = [...w.items.byId.values()].find(g => g.propId === "iron_key")!, there = new THREE.Vector3().copy(key.body.worldCom());
  const side = (p: THREE.Vector3) => Math.sign(face.root.worldToLocal(p.clone()).x);
  w.lantern.copy(face.root.localToWorld(new THREE.Vector3(-0.3 * side(there), 0.3, 0.7)));
  const yaw = () => Math.sign(Math.round(eye.rotation.y * 5));
  for (let i = 0; i < 72 * 30; i++) w.frame();
  expect(yaw()).toBe(side(w.lantern));
  for (let i = 0; i < 72 * 33; i++) w.frame();
  expect(yaw()).toBe(side(there));
  w.dispose();
});

it("opens the gate by the bar in its mouth, and only once that locks", async () => {
  const w = await place(mats, "works", WARDEN_NODE), face = w.parts().find(p => p.kind === "maw")!, { mechanismProgress: progress } = w.director;
  const pull = (from: number, to: number, frames: number) => {
    for (let i = 0; i < frames; i++) w.frame({ right: face.root.localToWorld(new THREE.Vector3(0.01, 0, THREE.MathUtils.lerp(from, to, i / (frames - 1)))) });
  };
  pull(MAW.back, MAW.back + 0.08, 50);
  expect(progress.get(face.key)).toBeGreaterThan(0.4);
  expect(w.director.isEdgeBlocked(WARDEN_NODE, WARDEN_NODE + 1)).toBe(true);
  for (let i = 0; i < 90; i++) w.frame();
  expect(progress.get(face.key)).toBe(0);
  pull(MAW.back, MAW.back + MAW.way + 0.03, 90);
  expect(progress.get(face.key)).toBe(1);
  expect(w.director.isEdgeBlocked(WARDEN_NODE, WARDEN_NODE + 1)).toBe(false);
  w.dispose();
});

/** Takes the key at the warden, hangs it under the lantern if `hang`, and pulls the bar. */
it.each([["under the lantern", true], ["on the floor", false]])("opens the gate after the key, which waits %s", async (_, hang) => {
  const w = await place(mats, "works", WARDEN_NODE), face = w.parts().find(p => p.kind === "maw")!, { mechanismProgress: progress } = w.director;
  const near = face.root.localToWorld(new THREE.Vector3(0.1, 0.1, 0.35));
  w.items.spawn("test_key", "iron_key", 0, WARDEN_NODE, near, 0, w.director.getNodeState(WARDEN_NODE));
  const item = w.items.byId.get("test_key")!, hand = new THREE.Vector3().copy(item.body.worldCom());
  for (let i = 0; i < 40; i++) w.frame({ right: hand });
  expect(item.held).toBe(true);
  if (hang) w.lantern.copy(item.body.worldCom()).add(new THREE.Vector3(0, 0.25, 0));
  for (let i = 0; i < 60; i++) w.frame();
  expect(new THREE.Vector3().copy(item.body.worldCom()).y > 0.7).toBe(hang);
  for (let i = 0; i < 90; i++) w.frame({ right: face.root.localToWorld(new THREE.Vector3(0.01, 0, MAW.back + (MAW.way + 0.03) * i / 89)) });
  expect(progress.get(face.key)).toBe(1);
  expect(w.director.isEdgeBlocked(WARDEN_NODE, WARDEN_NODE + 1)).toBe(false);
  w.dispose();
});

it("jerks the bar and looks down at it when nobody has found it, and stops once it is pulled", async () => {
  const w = await place(mats, "works", WARDEN_NODE), face = w.parts().find(p => p.kind === "maw")!, eye = face.eyes![0]!;
  const bar = face.root.getObjectByName("warden_bar")!, rest = bar.position.z;
  w.lantern.copy(face.root.localToWorld(new THREE.Vector3(0, 0.35, 0.5)));
  let far = 0, down = 0;
  const wait = (seconds: number) => {
    far = down = 0;
    for (let i = 0; i < 72 * seconds; i++) {
      w.frame();
      far = Math.max(far, bar.position.z - rest);
      down = Math.max(down, eye.rotation.x);
    }
  };
  wait(9);
  expect(far).toBe(0);
  const quiet = down;
  wait(5);
  expect(far).toBeGreaterThan(0.015);
  expect(down).toBeGreaterThan(quiet + 0.3);
  expect(w.director.mechanismProgress.get(face.key) ?? 0).toBe(0);
  w.director.mechanismProgress.set(face.key, 1);
  wait(1);
  const open = bar.position.z - rest;
  wait(20);
  expect(far).toBe(open);
  w.dispose();
});

/** Player with a piece of chalk in the right hand, in front of the plain west wall of node 1. */
async function withChalk() {
  const w = await place(mats, "works", 1), { tileSize } = w.director.transform, yaw = w.director.transform.rotationYaw ?? 0;
  // The fist looks at the wall. `depth` is how far the fist is from it.
  const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + Math.PI / 2), out = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
  const along = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
  const at = (depth: number, side: number, y: number) => w.center().clone().setY(y).addScaledVector(out, depth - tileSize / 2).addScaledVector(along, side);
  w.items.spawn("test_chalk", "chalk_stub", 0, 1, at(0.25, 0, 1.3), 0.7, w.director.getNodeState(1));
  for (let i = 0; i < 40; i++) w.frame({ right: at(0.25, 0, 1.3) }, { quat });
  const draw = (depth: number, from: readonly [number, number], to: readonly [number, number], frames = 50) => {
    for (let i = 0; i < 15; i++) w.frame({ right: at(depth, ...from) }, { quat });
    for (let i = 0; i <= frames; i++) w.frame({ right: at(depth, THREE.MathUtils.lerp(from[0], to[0], i / frames), THREE.MathUtils.lerp(from[1], to[1], i / frames)) }, { quat });
    for (let i = 0; i < 15; i++) w.frame({ right: at(0.25, ...to) }, { quat });
  };
  return { w, at, out, draw, marks: (node = 1) => w.director.getNodeState(node).chalk };
}

it("draws on the stone where the chalk touches it, even with the fist inside the wall", async () => {
  const { w, at, out, draw, marks } = await withChalk();
  draw(0.16, [-0.12, 1.3], [0.12, 1.3]);
  expect(marks()).toHaveLength(0);
  const { pulses } = w.sensed;
  draw(0.03, [-0.12, 1.3], [0.12, 1.45]);
  expect(marks().length).toBeGreaterThan(10);
  expect(w.sensed.pulses).toBeGreaterThan(pulses + 3);
  const box = new THREE.Box3();
  for (const { position } of marks()) for (let i = 0; i < position.length; i += 3) {
    const p = new THREE.Vector3().fromArray(position, i);
    box.expandByPoint(p);
    expect(Math.abs(p.sub(at(0, 0, 0)).dot(out))).toBeLessThan(0.045);
  }
  // One line from end to end, as high as the movement.
  expect(box.max.y - box.min.y).toBeGreaterThan(0.12);
  w.dispose();
});

it("keeps the lines for this visit only, and wears off the oldest when a tile is full", async () => {
  const { w, draw, marks } = await withChalk();
  draw(0.03, [-0.12, 1.3], [0.12, 1.3]);
  const first = marks()[0]!, count = marks().length;
  const drawn = () => (w.manager as unknown as { chalk: { vertexCount: number } }).chalk.vertexCount;
  const shown = drawn();
  expect(shown).toBeGreaterThan(0);
  w.go(5);
  expect(drawn()).toBe(0);
  w.go(1);
  expect(marks()).toHaveLength(count);
  expect(drawn()).toBe(shown);
  for (let i = 0; i < 90 && marks()[0] === first; i++) draw(0.03, [-0.12, 1.2 + i * 0.005], [0.12, 1.2 + i * 0.005], 20);
  expect(marks()[0]).not.toBe(first);
  expect(drawn()).toBeLessThanOrEqual(MAX_TILE_CHALK);
  w.dispose();
});

it("turns the great wheel only once its lever is down, slowly at first, in free air in front of every window", () => {
  const drive = new WheelDrive(), { angle } = drive;
  drive.update(1);
  expect(drive.angle).toBe(angle);
  drive.release();
  drive.update(0.05);
  expect(Math.abs(drive.angle - angle)).toBeLessThan(0.001);
  for (let i = 0; i < 400; i++) drive.update(0.05);
  expect(Math.abs(drive.angle - angle)).toBeGreaterThan(1);

  const geos = buildGreatWheel(), cistern = buildSunkenCisternGeometries(), ray = new THREE.Raycaster();
  const stone = new THREE.Mesh(cistern.masonry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), wheel = new GreatWheel(geos, stone.material, 0);
  expect((geos.wheel.getAttribute("position").count + geos.frame.getAttribute("position").count) / 3).toBeLessThan(6000);
  for (const view of ["aqueduct", "cistern_shaft", "stair_chasm"] as const) {
    wheel.show(view, drive);
    wheel.root.updateMatrixWorld(true);
    // Nothing stands in the way of a rim, a spoke or a bucket.
    for (const radius of [2, 4, 6.5]) for (const z of [-1, 0, 1]) for (let i = 0; i < 24; i++) {
      const at = (k: number) => wheel.root.localToWorld(new THREE.Vector3(radius * Math.cos(k * Math.PI / 12), radius * Math.sin(k * Math.PI / 12), z));
      const from = at(i), way = at(i + 1).sub(from);
      ray.set(from, way.clone().normalize());
      ray.far = way.length();
      expect(ray.intersectObject(stone), `${view} at ${i}, ${radius} m`).toHaveLength(0);
    }
  }
  for (const geo of Object.values(geos)) geo.dispose();
  cistern.dispose();
});

it("has the lever one step before the window, and only that part wakes the wheel", async () => {
  const w = await place(mats, "works", 15);
  const waking = w.parts().filter(p => p.wakesWheel);
  expect(waking.map(p => p.kind)).toEqual(["brake"]);
  w.go(16);
  expect(w.tiles.vistaPortals.length).toBeGreaterThan(0);
  w.dispose();
});
