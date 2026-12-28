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
