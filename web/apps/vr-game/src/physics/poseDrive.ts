import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";

export interface DriveLimits {
  /** Natural frequency in radians/s, force in N and torque in N m. */
  frequency: number;
  force: number;
  torque: number;
  speed: number;
}

export const gripLimits: DriveLimits = { frequency: 46, force: 49, torque: 2.8, speed: 5 };
export const pullLimits: DriveLimits = { frequency: 55, force: 62, torque: 2, speed: 6 };

/** Finite-strength, critically damped tracking at the body's center of mass.
 * The controller supplies a goal only. Rapier owns every pose and velocity. */
export class PoseDrive {
  readonly position = new THREE.Vector3();
  readonly rotation = new THREE.Quaternion();
  private readonly delta = new THREE.Vector3();
  private readonly error = new THREE.Quaternion();
  private readonly axes = new THREE.Quaternion();
  private readonly inertia = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private readonly arm = new THREE.Vector3();
  private readonly lever = new THREE.Vector3();
  /** Pull at this body point, relative to the center of mass, and let the body turn freely under it. */
  point?: THREE.Vector3;

  constructor(readonly body: RAPIER.RigidBody, public limits: DriveLimits) {
    this.position.copy(body.worldCom());
    this.rotation.copy(body.rotation());
  }

  /** One hand on something big: it drags and tips by the spot that was grabbed, at its full weight. */
  private stepPoint(dt: number, point: THREE.Vector3) {
    const b = this.body, { frequency: w, force, speed } = this.limits;
    const gain = dt / (1 + w * dt) ** 2, damping = (2 * w + dt * w * w) * gain;
    this.arm.copy(point).applyQuaternion(this.axes.copy(b.rotation()));
    const impulse = this.delta.copy(this.position).sub(b.worldCom()).sub(this.arm);
    const distance = impulse.length();
    this.velocity.copy(b.angvel()).cross(this.arm).add(b.linvel());
    impulse.multiplyScalar(w * w * gain).clampLength(0, speed * damping).addScaledVector(this.velocity, -damping);
    // The point moves more easily than the whole body, because pulling on it also turns the body.
    const { x, y, z } = b.principalInertia();
    this.lever.crossVectors(this.arm, impulse).divideScalar(impulse.length() || 1);
    impulse.divideScalar(1 / b.mass() + this.lever.lengthSq() / Math.min(x, y, z)).clampLength(0, force * dt);
    b.applyImpulseAtPoint(impulse, this.arm.add(b.worldCom()), true);
    return distance;
  }

  step(dt: number) {
    if (this.point) return this.stepPoint(dt, this.point);
    const b = this.body;
    const { frequency: w, force, torque, speed } = this.limits;
    // Implicit PD: solve a = w² (e - dt v') - 2w v', v' = v + dt a.
    const gain = dt / (1 + w * dt) ** 2;
    const damping = (2 * w + dt * w * w) * gain;
    const mass = b.mass();
    const impulse = this.delta.copy(this.position).sub(b.worldCom());
    const distance = impulse.length();
    impulse.multiplyScalar(w * w * gain).clampLength(0, speed * damping)
      .addScaledVector(this.velocity.copy(b.linvel()), -damping);
    impulse.y += 9.81 * dt * b.gravityScale();
    b.applyImpulse(impulse.multiplyScalar(mass).clampLength(0, force * dt), true);

    if (torque > 0) {
      const current = this.axes.copy(b.rotation());
      const q = this.error.copy(current).invert().premultiply(this.rotation).normalize();
      const axis = this.delta.set(q.x, q.y, q.z);
      const angle = 2 * Math.atan2(axis.length(), Math.abs(q.w)) * (q.w < 0 ? -1 : 1);
      axis.normalize().multiplyScalar(angle * w * w * gain).clampLength(0, 12 * damping)
        .addScaledVector(this.velocity.copy(b.angvel()), -damping);
      // Convert desired angular velocity change to impulse in principal axes.
      current.multiply(this.error.copy(b.principalInertiaLocalFrame())).normalize();
      axis.applyQuaternion(current.invert()).multiply(this.inertia.copy(b.principalInertia()))
        .applyQuaternion(current.invert()).clampLength(0, torque * dt);
      b.applyTorqueImpulse(axis, true);
    }
    return distance;
  }
}
