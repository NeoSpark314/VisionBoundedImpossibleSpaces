import { PhysicalPalm } from "../src/physics/physicalPalm.js";
import { PhysicalGrab } from "../src/physics/physicalGrab.js";
import { buildTileColliders } from "../src/physics/tileColliders.js";
import { groups } from "../src/physics/physicsWorld.js";
import type { VisibleTileCell } from "@vision-spaces/engine";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { PoseDrive, gripLimits } from "../src/physics/poseDrive.js";

const origin = new THREE.Vector3(0, 1, 0);
const box = { kind: "box", center: [0, .04, 0], halfExtents: [.045, .04, .06] } as const;

describe("physical handling", () => {
  it.each([30, 72, 90, 144])("converges and remains on the near side of a wall at %i Hz", async hz => {
    const physics = await PhysicsWorld.create();
    physics.setTileColliders("wall", [{ center: new THREE.Vector3(.26, 1, 0), halfExtents: new THREE.Vector3(.01, 1, 1) }]);
    const { body } = physics.createDynamicPropBody(box, origin, new THREE.Quaternion(), { mass: .75 });
    const grip = new PoseDrive(body, gripLimits);
    grip.position.set(.1, 1.15, -.1);
    grip.rotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    let steps = 0;
    const detach = physics.beforeStep(dt => { steps++; grip.step(dt); });
    for (let i = 0; i < hz; i++) physics.step(1 / hz);
    expect(steps).toBe(120);
    expect(grip.position.distanceTo(body.worldCom())).toBeLessThan(.003);
    expect(grip.rotation.angleTo(new THREE.Quaternion().copy(body.rotation()).normalize())).toBeLessThan(.02);
    grip.position.x = .55;
    for (let i = 0; i < hz; i++) {
      physics.step(1 / hz);
      expect(body.worldCom().x).toBeLessThan(.21);
    }
    detach();
    physics.step(.05);
    expect(body.worldCom().y).toBeLessThan(1.15);
  });

  it("limits force and conserves momentum on detach", async () => {
    const physics = await PhysicsWorld.create();
    const { body } = physics.createDynamicPropBody(box, origin, new THREE.Quaternion(), { mass: 1 });
    const drive = new PoseDrive(body, gripLimits);
    drive.position.x = 10;
    const detach = physics.beforeStep(dt => drive.step(dt));
    physics.step(1/120);
    expect(body.linvel().x).toBeGreaterThan(.3);
    expect(body.linvel().x).toBeLessThanOrEqual(gripLimits.force/120);
    detach();
    const vx = body.linvel().x;
    physics.step(1/120);
    expect(body.linvel().x).toBeCloseTo(vx, 2);
  });
});

it.each([false, true])("allows both props and the lantern into a rotated alcove and stops at its physical back (lamp=%s)", async lamp => {
  const physics = await PhysicsWorld.create();
  const cell = { tile: [0,0], isFloor: true, virtualNodeId: 1, kind: "room", isBlocked: false, roomId: null, walls: { E: true, W: false, N: false, S: false } } satisfies VisibleTileCell;
  const boxes = buildTileColliders(cell, { width: 1, height: 1, tileSize: .5, ceilingHeight: 2, rotationYaw: Math.PI/2 },
    { height: 2, postSize: 0, postMaterial: "wood", faces: { E: { boxes: [],
      opening: { left: -.15, right: .15, bottom: .8, top: 1.2, depth: .18 } } } });
  physics.setTileColliders("bay", boxes);
  const { body, collider } = physics.createDynamicPropBody(box, origin, new THREE.Quaternion());
  if (lamp) collider.setCollisionGroups(groups.lantern);
  const drive = new PoseDrive(body, gripLimits);
  drive.position.z = -.55;
  physics.beforeStep(dt => drive.step(dt));
  for (let i=0; i<60; i++) physics.step(1/60);
  expect(body.worldCom().z).toBeCloseTo(-.37, 2);
});

it("loses grip under sustained strain and releases without changing simulated velocity", async () => {
  const physics = await PhysicsWorld.create();
  const grip = new PhysicalGrab(physics);
  const { body } = physics.createDynamicPropBody(box, origin, new THREE.Quaternion());
  physics.setTileColliders("wall", [{ center: new THREE.Vector3(.13,1,0), halfExtents: new THREE.Vector3(.02,1,1) }]);
  const goal = new THREE.Vector3(.65,1,0);
  grip.hold(body, new THREE.Quaternion());
  expect(grip.follow(goal)).toBe(true);
  for (let i=0;i<10;i++) physics.step(1/60);
  expect(grip.follow(goal)).toBe(false);
  const velocity = body.linvel();
  grip.release();
  expect(body.linvel()).toEqual(velocity);
  expect(body.worldCom().x).toBeLessThan(.08);
  physics.step(.05);
  expect(body.linvel().y).toBeLessThan(0);
});

it("pushes a loose body, respects a wall on reacquisition and waits for separation after release", async () => {
  const physics = await PhysicsWorld.create();
  const palm = new PhysicalPalm(physics);
  const target = origin.clone();
  const { body } = physics.createDynamicPropBody(box, origin, new THREE.Quaternion());
  body.setGravityScale(0, true);
  const tick = (occupied = false) => {
    const event = palm.update(origin,target,occupied,1/60);
    physics.step(1/60);
    return event;
  };
  tick(true);
  for (let i=0;i<8;i++) tick();
  expect(body.linvel().x).toBeCloseTo(0);
  target.x = -.2;
  for (let i=0;i<15;i++) tick();
  target.x = .18;
  let hits = 0;
  for (let i=0;i<15;i++) if (tick()) hits++;
  expect(body.translation().x).toBeGreaterThan(.1);
  expect(hits).toBe(1);
  palm.clear();
  physics.setTileColliders("wall", [{ center: new THREE.Vector3(.13,1,0), halfExtents: new THREE.Vector3(.02,1,1) }]);
  target.x = .35;
  for (let i=0;i<15;i++) {
    tick();
    // The palm has a 26 mm half-width against the wall at x = .11.
    expect(palm.position.x).toBeLessThan(.087);
  }
  palm.clear();
  physics.step(.05);
});

it("drags a 7.4 kg counterweight under single-hand force and lifts + steers it cleanly under dual-hand grip", async () => {
  const physics = await PhysicsWorld.create();
  physics.setTileColliders("floor", [{ center: new THREE.Vector3(0, -0.05, 0), halfExtents: new THREE.Vector3(3, 0.05, 3) }]);
  const heavyBox = { kind: "box", center: [0, 0.084, 0], halfExtents: [0.159, 0.084, 0.093] } as const;
  const { body } = physics.createDynamicPropBody(heavyBox, new THREE.Vector3(0, 0.002, 0), new THREE.Quaternion(), {
    mass: 7.4,
    friction: 0.55,
    restitution: 0.05,
  });
  for (let i = 0; i < 15; i++) physics.step(1 / 60);
  const restY = body.worldCom().y;

  // Single-hand grip (49 N < 72.6 N weight): stays grounded while sliding horizontally along the floor.
  const grip = new PhysicalGrab(physics);
  const qId = new THREE.Quaternion();
  grip.hold(body, qId);
  for (let i = 0; i < 30; i++) {
    grip.follow(new THREE.Vector3(0.22, restY + 0.14, 0), qId);
    physics.step(1 / 60);
  }
  expect(body.worldCom().y).toBeLessThan(restY + 0.03);
  expect(body.worldCom().x).toBeGreaterThan(0.04);
  grip.release();

  // Dual-hand grip (98 N > 72.6 N weight): lifts cleanly off the floor and rotates with the two-hand span.
  const com = new THREE.Vector3().copy(body.worldCom());
  const posA = com.clone().add(new THREE.Vector3(-0.15, 0, 0));
  const posB = com.clone().add(new THREE.Vector3(0.15, 0, 0));
  grip.holdDual(body, posA, qId, posB, qId);
  for (let i = 0; i < 45; i++) {
    const liftY = com.y + 0.42;
    const status = grip.followDual(
      new THREE.Vector3(com.x, liftY, com.z + 0.15),
      qId,
      new THREE.Vector3(com.x, liftY, com.z - 0.15),
      qId
    );
    expect(status).toBe("ok");
    physics.step(1 / 60);
  }
  expect(body.worldCom().y).toBeGreaterThan(restY + 0.35);
  // Two-hand span rotated 90 deg around Y -> body's local +X axis now aligns near -Z.
  const localX = new THREE.Vector3(1, 0, 0).applyQuaternion(new THREE.Quaternion().copy(body.rotation()));
  expect(Math.abs(localX.z)).toBeGreaterThan(0.85);
  grip.release();
});
