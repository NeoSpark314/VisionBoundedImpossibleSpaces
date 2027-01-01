import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { gripLimits, PoseDrive, pullLimits, type DriveLimits } from "./poseDrive.js";
import type { PhysicsWorld } from "./physicsWorld.js";

const IDENTITY_Q = new THREE.Quaternion();
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const WORLD_FWD = new THREE.Vector3(0, 0, 1);

/** One constraint per held body (single-hand or combined dual-hand). Releasing leaves momentum intact. */
export class PhysicalGrab {
  private drive?: PoseDrive;
  private detach?: () => void;
  private offset = new THREE.Quaternion();
  private localAnchor = new THREE.Vector3();
  private restSpan = 0;
  private strain = 0;
  private limits: DriveLimits = { ...gripLimits };
  private dualLimits: DriveLimits = {
    ...gripLimits,
    force: gripLimits.force * 2.2,
    torque: gripLimits.torque * 2.5,
  };
  private isDual = false;

  private readonly axis = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly upB = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly mid = new THREE.Vector3();
  private readonly anchorScratch = new THREE.Vector3();
  private readonly frameQ = new THREE.Quaternion();
  private readonly basis = new THREE.Matrix4();

  tune(scale: number) {
    this.limits.frequency = gripLimits.frequency * Math.sqrt(scale);
    this.limits.force = gripLimits.force * scale;
    this.limits.torque = gripLimits.torque * scale;
    this.dualLimits.frequency = this.limits.frequency;
    this.dualLimits.force = this.limits.force * 2.2;
    this.dualLimits.torque = this.limits.torque * 2.5;
  }

  /** Maximum single-hand lifting force (N) at current tuning. */
  get singleHandForce(): number {
    return this.limits.force;
  }

  constructor(private physics: PhysicsWorld) {}

  private attach(drive: PoseDrive, dual = false) {
    this.release();
    this.drive = drive;
    this.isDual = dual;
    const errorLimit = dual ? 0.55 : 0.42;
    this.detach = this.physics.beforeStep(dt => {
      if (!this.physics.isBodyAlive(drive.body)) return this.release();
      const error = drive.step(dt);
      this.strain = error > errorLimit ? this.strain + dt : 0;
    });
  }

  private computeDualFrame(
    posA: THREE.Vector3,
    rotA: THREE.Quaternion | null | undefined,
    posB: THREE.Vector3,
    rotB: THREE.Quaternion | null | undefined,
    out: THREE.Quaternion
  ): THREE.Quaternion {
    this.axis.subVectors(posB, posA);
    const spanSq = this.axis.lengthSq();
    if (spanSq < 0.0016) {
      if (rotA && rotB) return out.copy(rotA).slerp(rotB, 0.5);
      return out.copy(rotA ?? rotB ?? IDENTITY_Q);
    }
    this.axis.divideScalar(Math.sqrt(spanSq));
    this.up.copy(WORLD_UP).applyQuaternion(rotA ?? IDENTITY_Q);
    this.upB.copy(WORLD_UP).applyQuaternion(rotB ?? IDENTITY_Q);
    this.up.add(this.upB);
    this.up.addScaledVector(this.axis, -this.up.dot(this.axis));
    if (this.up.lengthSq() < 1e-4) {
      this.up.copy(Math.abs(this.axis.y) > 0.9 ? WORLD_FWD : WORLD_UP);
      this.up.addScaledVector(this.axis, -this.up.dot(this.axis));
    }
    this.up.normalize();
    this.fwd.crossVectors(this.axis, this.up).normalize();
    this.basis.makeBasis(this.axis, this.up, this.fwd);
    return out.setFromRotationMatrix(this.basis);
  }

  pull(body: RAPIER.RigidBody) {
    const drive = new PoseDrive(body, pullLimits);
    this.localAnchor.set(0, 0, 0);
    this.restSpan = 0;
    this.attach(drive);
    return drive.position;
  }

  /** Drag a big body by one point on its surface, given relative to its center of mass. */
  holdPoint(body: RAPIER.RigidBody, point: THREE.Vector3) {
    const drive = new PoseDrive(body, this.limits);
    drive.point = point.clone();
    drive.position.copy(point).applyQuaternion(new THREE.Quaternion().copy(body.rotation())).add(body.worldCom());
    this.restSpan = 0;
    this.attach(drive);
  }

  hold(body: RAPIER.RigidBody, rotation: THREE.Quaternion | null | undefined, handPos?: THREE.Vector3) {
    this.attach(new PoseDrive(body, this.limits));
    this.restSpan = 0;
    const bodyRot = new THREE.Quaternion().copy(body.rotation()).normalize();
    this.offset.identity();
    if (rotation) this.offset.copy(rotation).invert();
    this.offset.multiply(bodyRot);
    if (handPos) {
      const invBody = bodyRot.clone().invert();
      this.localAnchor.copy(handPos).sub(body.worldCom()).applyQuaternion(invBody).clampLength(0, 0.14);
    } else {
      this.localAnchor.set(0, 0, 0);
    }
  }

  /** Turn a tool so that `axis` points along `aim`, and put its point `at` into the fist. The drive swings it there. */
  holdTool(body: RAPIER.RigidBody, rotation: THREE.Quaternion, aim: THREE.Vector3, at: THREE.Vector3, axis: THREE.Vector3) {
    this.hold(body, rotation);
    const bodyRot = new THREE.Quaternion().copy(body.rotation()).normalize();
    const swing = new THREE.Quaternion().setFromUnitVectors(axis.clone().applyQuaternion(bodyRot), aim);
    this.offset.copy(rotation).invert().multiply(swing.multiply(bodyRot));
    this.localAnchor.copy(at);
  }

  /**
   * Single unconditionally-stable PoseDrive steered by two hands (2x force, 2.5x torque).
   * Eliminates spring fighting while lifting heavy blocks and rotating large puzzle pieces cleanly.
   */
  holdDual(
    body: RAPIER.RigidBody,
    posA: THREE.Vector3,
    rotA: THREE.Quaternion | null | undefined,
    posB: THREE.Vector3,
    rotB: THREE.Quaternion | null | undefined
  ) {
    this.attach(new PoseDrive(body, this.dualLimits), true);
    const bodyRot = new THREE.Quaternion().copy(body.rotation()).normalize();
    this.computeDualFrame(posA, rotA, posB, rotB, this.frameQ);
    this.offset.copy(this.frameQ).invert().multiply(bodyRot);
    this.mid.addVectors(posA, posB).multiplyScalar(0.5);
    const invBody = bodyRot.clone().invert();
    this.localAnchor.copy(this.mid).sub(body.worldCom()).applyQuaternion(invBody).clampLength(0, 0.4);
    this.restSpan = posA.distanceTo(posB);
  }

  follow(position: THREE.Vector3, rotation?: THREE.Quaternion | null) {
    if (!this.drive || this.strain >= .15) return false;
    if (rotation) this.drive.rotation.copy(rotation).multiply(this.offset);
    if (this.localAnchor.lengthSq() > 1e-8) {
      this.anchorScratch.copy(this.localAnchor).applyQuaternion(this.drive.rotation);
      this.drive.position.copy(position).sub(this.anchorScratch);
    } else {
      this.drive.position.copy(position);
    }
    return true;
  }

  followDual(
    posA: THREE.Vector3,
    rotA: THREE.Quaternion | null | undefined,
    posB: THREE.Vector3,
    rotB: THREE.Quaternion | null | undefined
  ): "ok" | "stretch" | "strain" {
    if (!this.drive || !this.isDual || this.strain >= .35) return "strain";
    if (this.restSpan > 0.04 && posA.distanceTo(posB) > Math.max(this.restSpan + 0.24, 0.44)) {
      return "stretch";
    }
    this.computeDualFrame(posA, rotA, posB, rotB, this.frameQ);
    this.drive.rotation.copy(this.frameQ).multiply(this.offset);
    this.mid.addVectors(posA, posB).multiplyScalar(0.5);
    this.anchorScratch.copy(this.localAnchor).applyQuaternion(this.drive.rotation);
    this.drive.position.copy(this.mid).sub(this.anchorScratch);
    return "ok";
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
    this.isDual = false;
    this.localAnchor.set(0, 0, 0);
    this.restSpan = 0;
    this.strain = 0;
  }
}
