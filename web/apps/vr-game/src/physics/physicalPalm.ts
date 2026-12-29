import type { HandSide } from "../core/types.js";
import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { PoseDrive } from "./poseDrive.js";
import { groups, type PhysicsWorld } from "./physicsWorld.js";

const radius = .075;

/** Free-hand contact proxy. Tracking is a target, never a body transform. */
export class PhysicalPalm {
  private drive?: PoseDrive;
  private colliders: RAPIER.Collider[] = [];
  private offset = new THREE.Vector3();
  private detach?: () => void;
  private pushing = false;
  private quiet = 0;
  private impulse = 0;
  private other = 0;
  readonly position = new THREE.Vector3();
  readonly rotation = new THREE.Quaternion();
  readonly velocity = new THREE.Vector3();

  constructor(private physics: PhysicsWorld, private side: HandSide = 'right') {}

  private spawn(eye: THREE.Vector3, target: THREE.Vector3, rotation: THREE.Quaternion) {
    const { rapier, world } = this.physics;
    world.updateSceneQueries();
    const delta = target.clone().sub(eye);
    const hit = world.castShape(eye, new THREE.Quaternion(), delta, new rapier.Ball(radius),
      .002, 1, true, rapier.QueryFilterFlags.ONLY_FIXED, groups.occupied);
    const p = eye.clone().addScaledVector(delta, hit?.time_of_impact ?? 1);
    const body = world.createRigidBody(rapier.RigidBodyDesc.dynamic().setTranslation(p.x,p.y,p.z)
      .setRotation(rotation).setGravityScale(0).setCcdEnabled(true).setSoftCcdPrediction(.035));
    const sign = this.side === "left" ? 1 : -1;
    this.colliders = [
      rapier.ColliderDesc.roundCuboid(.012,.029,.03,.014).setMass(.21),
      rapier.ColliderDesc.capsule(.029,.017).setTranslation(-sign*.006,0,-.045).setMass(.045),
      rapier.ColliderDesc.ball(.018).setTranslation(sign*.024,.032,0).setMass(.025),
    ].map(desc => {
      const col = world.createCollider(desc.setCollisionGroups(groups.occupied).setFriction(.45)
        .setActiveEvents(rapier.ActiveEvents.CONTACT_FORCE_EVENTS), body);
      this.physics.actorMaterials.set(col.handle, "glove");
      return col;
    });
    const drive = this.drive = new PoseDrive(body, { frequency: 68, speed: 4, force: 29, torque: .9 });
    const stop = this.physics.beforeStep(dt => drive.step(dt));
    const off = this.physics.onContactForce((a,b,impulse) => {
      const collider = this.colliders.find(c => a === c.handle || b === c.handle);
      if (collider && impulse > this.impulse) {
        this.other = a === collider.handle ? b : a;
        this.impulse = impulse;
      }
    });
    this.detach = () => {
      off();
      stop();
      for (const c of this.colliders) this.physics.actorMaterials.delete(c.handle);
      this.physics.removeDynamicBody(body);
    };
  }

  update(eye: THREE.Vector3, target: THREE.Vector3, occupied: boolean, dt: number, rotation?: THREE.Quaternion | null) {
    if (!this.drive) this.spawn(eye, target, rotation ?? this.rotation);
    const drive = this.drive!;
    drive.position.copy(target).add(this.offset.copy(drive.body.localCom()).applyQuaternion(rotation ?? this.rotation));
    if (rotation) drive.rotation.copy(rotation);
    this.rotation.copy(drive.body.rotation());
    this.position.copy(drive.body.translation());
    this.velocity.copy(drive.body.linvel());
    // Avoid creating overlapping solver pairs as a catch or release changes ownership.
    if (occupied && this.pushing) {
      this.pushing = false;
      for (const c of this.colliders) c.setCollisionGroups(groups.occupied);
    } else if (!occupied && !this.pushing && !this.colliders.some(c => this.physics.world.intersectionWithShape(
      c.translation(), c.rotation(), c.shape,
      this.physics.rapier.QueryFilterFlags.ONLY_DYNAMIC, groups.palm, c))) {
      this.pushing = true;
      for (const c of this.colliders) c.setCollisionGroups(groups.palm);
    }
    this.quiet -= dt;
    const onset = this.impulse > .055 && this.quiet <= 0 && !occupied;
    const event = onset ? { other: this.other, impulse: this.impulse } : undefined;
    if (this.impulse > .055) this.quiet = .12;
    this.impulse = 0;
    return event;
  }

  clear() {
    this.detach?.();
    this.detach = this.drive = undefined;
    this.colliders = [];
    this.pushing = false;
    this.quiet = this.impulse = 0;
  }
}
