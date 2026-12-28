import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { gripLimits, PoseDrive, pullLimits } from "./poseDrive.js";
import type { PhysicsWorld } from "./physicsWorld.js";

/** One constraint per gripping hand. Releasing removes the drive and leaves momentum intact. */
export class PhysicalGrab {
  private drive?: PoseDrive;
  private detach?: () => void;
  private offset = new THREE.Quaternion();
  private strain = 0;
  private limits = { ...gripLimits };

  tune(scale: number) {
    this.limits.frequency = gripLimits.frequency * Math.sqrt(scale);
    this.limits.force = gripLimits.force * scale;
    this.limits.torque = gripLimits.torque * scale;
  }

  constructor(private physics: PhysicsWorld) {}

  private attach(drive: PoseDrive) {
    this.release();
    this.drive = drive;
    this.detach = this.physics.beforeStep(dt => {
      if (!this.physics.isBodyAlive(drive.body)) return this.release();
      const error = drive.step(dt);
      this.strain = error > .30 ? this.strain + dt : 0;
    });
  }

  pull(body: RAPIER.RigidBody) {
    const drive = new PoseDrive(body, pullLimits);
    this.attach(drive);
    return drive.position;
  }

  hold(body: RAPIER.RigidBody, rotation: THREE.Quaternion | null | undefined) {
    this.attach(new PoseDrive(body, this.limits));
    this.offset.identity();
    if (rotation) this.offset.copy(rotation).invert();
    this.offset.multiply(new THREE.Quaternion().copy(body.rotation()));
  }

  follow(position: THREE.Vector3, rotation?: THREE.Quaternion | null) {
    if (!this.drive || this.strain >= .12) return false;
    this.drive.position.copy(position);
    if (rotation) this.drive.rotation.copy(rotation).multiply(this.offset);
    return true;
  }

  release(aim?: THREE.Vector3) {
    const body = this.drive?.body;
    if (aim && body && this.physics.isBodyAlive(body)) {
      const impulse = aim.clone().normalize().multiplyScalar(5);
      impulse.y += 1.15;
      impulse.sub(body.linvel()).multiplyScalar(body.mass()).clampLength(0, 4);
      body.applyImpulse(impulse, true);
    }
    this.detach?.();
    this.detach = this.drive = undefined;
    this.strain = 0;
  }
}
