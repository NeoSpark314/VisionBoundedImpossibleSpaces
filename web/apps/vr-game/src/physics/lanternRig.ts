import type RAPIER from "@dimforge/rapier3d-compat";
import { groups } from "./physicsWorld.js";
import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import { buildLanternProp, LANTERN_PIVOT_Y } from "../generators/props/hero/lantern.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import type { PhysicsWorld } from "./physicsWorld.js";

export { LANTERN_PIVOT_Y };

/**
 * Physically-jointed pendulum lantern rig carried by either hand (VR controller or desktop rig).
 *
 * Architecture:
 * - `gripBody`: zero-gravity dynamic bail hook driven toward the hand via PD velocity spring
 *   with CCD so the hand anchor itself stops cleanly at solid stone walls (no snap-through exploit).
 * - `body`: full-gravity dynamic brass lantern (0.8 kg capsule with CCD, unlocked rotations)
 *   suspended from `gripBody` by a native Rapier `SphericalImpulseJoint` at the top handle ring.
 *
 * Result: the lantern swings naturally with inertia as you walk and turn, kicks and tilts
 * realistically when bumping a stone wall or timber beam, rests naturally when lowered onto the
 * floor, emits velocity-scaled brass clank foley + haptics, and keeps its inner flame upright.
 */
export class LanternRig {
  readonly group = new THREE.Group();
  readonly handLagGroup = new THREE.Group();
  readonly light: THREE.PointLight;
  readonly colliderHandle: number;

  private held = true;
  private impactCooldown = 0;
  private readonly gripCollider: RAPIER.Collider;
  private readonly gripBody: RAPIER.RigidBody;
  private readonly body: RAPIER.RigidBody;
  private readonly flameMesh: THREE.Mesh;
  private readonly bailPivot: THREE.Object3D;
  private readonly handGhostRing: THREE.Mesh;
  private readonly handLagLine: THREE.Line;
  private readonly handLagMat: THREE.LineBasicMaterial;
  private readonly handRingMat: THREE.MeshBasicMaterial;
  private readonly targetPos = new THREE.Vector3(0, 1.15 + LANTERN_PIVOT_Y, 0);
  private readonly gripPos = new THREE.Vector3(0, 1.15 + LANTERN_PIVOT_Y, 0);
  private readonly currentPos = new THREE.Vector3(0, 1.15, 0);
  private readonly tempQuat = new THREE.Quaternion();
  private readonly tempUp = new THREE.Vector3();
  private readonly tempFwd = new THREE.Vector3();
  private readonly tempAxis = new THREE.Vector3();
  private readonly prevHandQuat = new THREE.Quaternion();
  private readonly deltaQuat = new THREE.Quaternion();
  private readonly handUpWorld = new THREE.Vector3(0, 1, 0);
  private readonly bailTargetQuat = new THREE.Quaternion();
  private readonly identityQuat = new THREE.Quaternion();
  private readonly desiredUp = new THREE.Vector3(0, 1, 0);
  private readonly worldUp = new THREE.Vector3(0, 1, 0);
  private readonly prevLinVel = new THREE.Vector3();
  private readonly flameTilt = new THREE.Vector3();
  private readonly flameQuat = new THREE.Quaternion();
  private baseIntensity: number;
  private hasWristPose = false;
  private wristActive = false;
  private wristPastStop = false;
  private wristOwnerTag = "";
  private targetYaw = 0;
  private lastStepDt = 1 / 72;
  private readonly sound: SoundEngine;
  private onImpactHaptic: ((strength: number) => void) | null = null;
  private timeAcc = 0;

  constructor(
    physics: PhysicsWorld,
    sound: SoundEngine,
    brassMat: THREE.Material,
    glassMat: THREE.Material,
    initialTileSize: number
  ) {
    this.sound = sound;

    // Delegate 3D lantern mesh construction purely to `src/generators/props/hero/lantern.ts`
    // and bind physics/lighting strictly to its named sockets (`flameOrigin`, `flameMesh`).
    const prop = buildLanternProp({} as MaterialLibrary, { brassMat, glassMat });
    this.group.add(prop.root);
    this.flameMesh = prop.sockets.flameMesh;
    this.bailPivot = prop.sockets.bailPivot;

    // Warm point light attached cleanly at `sockets.flameOrigin`
    this.baseIntensity = 2.3 + initialTileSize * 1.1;
    this.light = new THREE.PointLight(0xffce93, this.baseIntensity, Math.max(2.8, initialTileSize * 4.0), 1.75);
    this.light.castShadow = false;
    prop.sockets.flameOrigin.add(this.light);

    // Translucent brass ghost-hand ring + tether shown when the lantern grip is physically blocked by a wall
    const ghostGeo = new THREE.RingGeometry(0.022, 0.034, 16);
    ghostGeo.rotateX(-Math.PI / 2);
    this.handRingMat = new THREE.MeshBasicMaterial({
      color: 0xf4c266,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      fog: false,
      depthTest: false,
      depthWrite: false,
    });
    this.handGhostRing = new THREE.Mesh(ghostGeo, this.handRingMat);
    this.handGhostRing.renderOrder = 995;
    this.handLagGroup.add(this.handGhostRing);

    const lagLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    this.handLagMat = new THREE.LineBasicMaterial({
      color: 0xf4c266,
      transparent: true,
      opacity: 0.65,
      fog: false,
      depthTest: false,
      depthWrite: false,
    });
    this.handLagLine = new THREE.Line(lagLineGeo, this.handLagMat);
    this.handLagLine.renderOrder = 995;
    this.handLagGroup.add(this.handLagLine);
    this.handLagGroup.visible = false;

    // 1. Dynamic hand-grip bail anchor (zero gravity, locked rotations, CCD-solid against stone walls)
    const gripDesc = physics.rapier.RigidBodyDesc.dynamic()
      .setTranslation(0, 1.15 + LANTERN_PIVOT_Y, 0)
      .setGravityScale(0.0)
      .setLinearDamping(10.0)
      .setCcdEnabled(true)
      .lockRotations();
    this.gripBody = physics.world.createRigidBody(gripDesc);

    const gripColDesc = physics.rapier.ColliderDesc.ball(.028).setCollisionGroups(groups.bail)
      .setActiveEvents(physics.rapier.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setMass(0.6)
      .setRestitution(0.1)
      .setFriction(0.15);
    this.gripCollider = physics.world.createCollider(gripColDesc, this.gripBody);

    // 2. Dynamic hanging brass lantern (real gravity + unlocked 3D rotations + smooth capsule collider)
    const bodyDesc = physics.rapier.RigidBodyDesc.dynamic()
      .setTranslation(0, 1.15, 0)
      .setGravityScale(1.0)
      .setLinearDamping(1.6)
      .setAngularDamping(3.2)
      .setCcdEnabled(true);
    this.body = physics.world.createRigidBody(bodyDesc);

    // Smooth capsule collider glides around 90-degree corners & tilts realistically on wall/floor contact
    const colDesc = physics.rapier.ColliderDesc.capsule(.042, .058).setCollisionGroups(groups.lantern)
      .setMass(.49)
      .setRestitution(0.32)
      .setFriction(0.18)
      .setActiveEvents(physics.rapier.ActiveEvents.CONTACT_FORCE_EVENTS);
    const collider = physics.world.createCollider(colDesc, this.body);
    this.colliderHandle = collider.handle;

    // A broad weighted foot provides a stable support polygon when the handle is released.
    const foot = physics.world.createCollider(physics.rapier.ColliderDesc.cylinder(.014,.064)
      .setTranslation(0,-.093,0).setMass(.31).setRestitution(.04).setFriction(.82)
      .setCollisionGroups(groups.lantern).setActiveEvents(physics.rapier.ActiveEvents.CONTACT_FORCE_EVENTS), this.body);
    physics.actorMaterials.set(this.gripCollider.handle, "brass");
    physics.actorMaterials.set(this.colliderHandle, "brass");
    physics.actorMaterials.set(foot.handle, "brass");
    // 3. Spherical pendulum joint attaching top handle ring of lantern to hand grip anchor
    const jointData = physics.rapier.JointData.spherical(
      { x: 0, y: 0, z: 0 },
      { x: 0, y: LANTERN_PIVOT_Y, z: 0 }
    );
    const joint = physics.world.createImpulseJoint(jointData, this.gripBody, this.body, true);
    joint.setContactsEnabled(false);

    // 4. Frame-rate-independent compliant wrist rotation drive (yaw tracks wrist 1-to-1;
    //    tilt applies a gentle bounded torque so pendulum swing & wall bumps stay physical).
    physics.beforeStep((stepDt) => this.stepWristRotation(stepDt));

    physics.onContactForce((h1, h2, impulse) => {
      const own1 = h1 === this.gripCollider.handle || h1 === this.colliderHandle || h1 === foot.handle;
      const own2 = h2 === this.gripCollider.handle || h2 === this.colliderHandle || h2 === foot.handle;
      if (own1 || own2) {
        // Frame-rate-independent impulse (kg·m/s): gentle tap ~0.12, firm clank ~1.2
        const norm = Math.min(1.0, impulse / 1.2);
        if (norm > .105) {
          if (this.impactCooldown <= 0) {
            const otherHandle = own1 ? h2 : h1;
            const surface = physics.surfaces.get(otherHandle) ?? "stone";
            this.sound.playLanternClank(norm, surface, this.currentPos);
            if (this.held) this.onImpactHaptic?.(norm);
          }
          this.impactCooldown = .11;
        }
      }
    });
  }

  setHapticCallback(cb: (strength: number) => void): void {
    this.onImpactHaptic = cb;
  }

  /** Scale lantern illumination so floors & vaulted ceilings are warm while XZ fog caps r = 1. */
  setTileSize(tileSize: number): void {
    this.light.distance = Math.max(2.8, tileSize * 4.0);
    this.baseIntensity = 2.3 + tileSize * 1.1;
    this.light.intensity = this.baseIntensity;
  }

  /** Immediately snap grip & lantern body upright (used on scene transitions / elevator arrival). */
  teleport(lanternCenterPos: THREE.Vector3): void {
    this.setHeld(true);
    const gx = lanternCenterPos.x;
    const gy = lanternCenterPos.y + LANTERN_PIVOT_Y;
    const gz = lanternCenterPos.z;
    this.targetPos.set(gx, gy, gz);
    this.gripPos.set(gx, gy, gz);
    this.currentPos.copy(lanternCenterPos);

    this.gripBody.setTranslation({ x: gx, y: gy, z: gz }, true);
    this.gripBody.setLinvel({ x: 0, y: 0, z: 0 }, true);

    this.body.setTranslation({ x: lanternCenterPos.x, y: lanternCenterPos.y, z: lanternCenterPos.z }, true);
    this.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);

    this.group.position.copy(lanternCenterPos);
    this.group.quaternion.identity();
    this.flameMesh.quaternion.identity();
    this.bailPivot.quaternion.identity();
    this.handLagGroup.visible = false;
    this.hasWristPose = false;
    this.wristActive = false;
    this.wristPastStop = false;
    this.wristOwnerTag = "";
    this.targetYaw = 0;
    this.handUpWorld.set(0, 1, 0);
    this.desiredUp.set(0, 1, 0);
    this.prevLinVel.set(0, 0, 0);
    this.flameTilt.set(0, 0, 0);
    this.light.intensity = this.baseIntensity;
  }

  /**
   * Drive spring-coupled hand grip anchor toward desired hand world position;
   * the hanging lantern follows organically via its spherical pendulum joint.
   * When `handQuat` is supplied (held by a VR hand), twisting/tilting the wrist
   * applies bounded compliant torque so the lantern rotates naturally without losing pendulum inertia.
   * `allowSnap` stays false inside the dungeon so players can never teleport through walls.
   */
  updateTarget(
    desiredLanternPos: THREE.Vector3,
    dt: number,
    allowSnap = false,
    handQuat?: THREE.Quaternion | null,
    ownerTag = ""
  ): void {
    this.setHeld(true);
    this.updateWristTarget(handQuat ?? null, ownerTag);
    // Shift grip anchor to the top handle ring above desired lantern center
    this.targetPos.set(desiredLanternPos.x, desiredLanternPos.y + LANTERN_PIVOT_Y, desiredLanternPos.z);
    const gt = this.gripBody.translation();
    this.gripPos.set(gt.x, gt.y, gt.z);

    const dx = this.targetPos.x - this.gripPos.x;
    const dy = this.targetPos.y - this.gripPos.y;
    const dz = this.targetPos.z - this.gripPos.z;
    const dist = Math.hypot(dx, dy, dz);

    // Snap only when explicitly permitted (lobby / non-solid transitions)
    if (allowSnap && dist > 0.9) {
      this.teleport(desiredLanternPos);
    } else {
      const stiffness = 20.0;
      const maxSpeed = 5.0;
      let vx = dx * stiffness;
      let vy = dy * stiffness;
      let vz = dz * stiffness;
      const spd = Math.hypot(vx, vy, vz);
      if (spd > maxSpeed) {
        const s = maxSpeed / spd;
        vx *= s;
        vy *= s;
        vz *= s;
      }
      this.gripBody.setLinvel({ x: vx, y: vy, z: vz }, true);
    }

    this.flicker(dt);
  }

  private setHeld(held: boolean) {
    if (this.held === held) return;
    this.held = held;
    if (!held) {
      this.hasWristPose = false;
      this.wristActive = false;
      this.wristPastStop = false;
      this.wristOwnerTag = "";
      this.handUpWorld.set(0, 1, 0);
    }
    this.gripCollider.setMass(held ? .6 : .045);
    this.gripBody.setGravityScale(held ? 0 : 1, true);
    this.gripBody.setLinearDamping(held ? 10 : 2);
    this.body.setLinearDamping(held ? 1.6 : 3.5);
    this.body.setAngularDamping(held ? 3.2 : 5);
  }

  private currentBodyYaw(): number {
    const r = this.body.rotation();
    this.tempQuat.set(r.x, r.y, r.z, r.w);
    this.tempFwd.set(0, 0, -1).applyQuaternion(this.tempQuat);
    return Math.atan2(-this.tempFwd.x, -this.tempFwd.z);
  }

  private updateWristTarget(handQuat: THREE.Quaternion | null, ownerTag: string): void {
    if (!handQuat) {
      this.hasWristPose = false;
      this.wristActive = false;
      this.wristPastStop = false;
      this.wristOwnerTag = "";
      this.handUpWorld.set(0, 1, 0);
      return;
    }
    this.wristActive = true;
    if (!this.hasWristPose || this.wristOwnerTag !== ownerTag) {
      // Anchor target yaw to the lantern's current heading so grabbing never snaps.
      this.targetYaw = this.currentBodyYaw();
      this.prevHandQuat.copy(handQuat);
      this.hasWristPose = true;
      this.wristOwnerTag = ownerTag;
    } else {
      // Extract gimbal-lock-free incremental yaw around world +Y from the hand's delta rotation.
      this.deltaQuat.copy(this.prevHandQuat).invert().premultiply(handQuat);
      if (this.deltaQuat.w < 0) {
        this.deltaQuat.set(-this.deltaQuat.x, -this.deltaQuat.y, -this.deltaQuat.z, -this.deltaQuat.w);
      }
      const sinHalf = Math.hypot(this.deltaQuat.x, this.deltaQuat.y, this.deltaQuat.z);
      if (sinHalf > 1e-6) {
        const angle = 2 * Math.atan2(sinHalf, this.deltaQuat.w);
        const dYaw = angle * (this.deltaQuat.y / sinHalf);
        this.targetYaw += dYaw;
      }
      this.prevHandQuat.copy(handQuat);
    }

    // Separate hinged bail behavior:
    // - For normal carrying tilts (0..55 deg), the bail pivots freely in the eyelet and ZERO tilt
    //   torque is applied to the lantern body so it hangs straight vertical and dangles freely.
    // - Only if the player deliberately cranks their wrist past the ~55 deg hinge stop does the
    //   bail contact the cap and gently tip the lantern body.
    this.handUpWorld.set(0, 1, 0).applyQuaternion(handQuat).normalize();
    const tiltAngle = Math.acos(Math.max(-1, Math.min(1, this.handUpWorld.y)));
    const HINGE_STOP_RAD = 0.96; // ~55 deg free bail play before contacting cap
    if (tiltAngle > HINGE_STOP_RAD) {
      this.wristPastStop = true;
      const excessTilt = Math.min(0.62, (tiltAngle - HINGE_STOP_RAD) * 0.9);
      this.tempAxis.crossVectors(this.worldUp, this.handUpWorld);
      if (this.tempAxis.lengthSq() > 1e-6) {
        this.tempAxis.normalize();
        this.desiredUp.copy(this.worldUp).applyAxisAngle(this.tempAxis, excessTilt);
      } else {
        this.desiredUp.copy(this.worldUp);
      }
    } else {
      this.wristPastStop = false;
      this.desiredUp.copy(this.worldUp);
    }
  }

  private stepWristRotation(stepDt: number): void {
    if (!this.held || !this.wristActive) return;
    const r = this.body.rotation();
    this.tempQuat.set(r.x, r.y, r.z, r.w);
    const av = this.body.angvel();

    // 1. Yaw PD drive around world +Y (critically damped for I_y ~ 0.0015 kg·m^2 at 120 Hz).
    //    Acts purely around vertical +Y so pendulum pitch/roll swing remains completely unencumbered.
    const curYaw = this.currentBodyYaw();
    const yawErr = Math.atan2(Math.sin(this.targetYaw - curYaw), Math.cos(this.targetYaw - curYaw));
    const maxYawTorque = 0.35;
    const tauY = Math.max(-maxYawTorque, Math.min(maxYawTorque, yawErr * 0.46 - av.y * 0.044));

    // 2. Mechanical eyelet hinge stop: zero tilt torque in the normal 0..55 deg carry zone!
    let tauX = 0;
    let tauZ = 0;
    if (this.wristPastStop) {
      this.tempUp.set(0, 1, 0).applyQuaternion(this.tempQuat);
      this.tempAxis.crossVectors(this.tempUp, this.desiredUp);
      const sinTilt = this.tempAxis.length();
      if (sinTilt > 1e-5) {
        const tiltErr = Math.asin(Math.min(1, sinTilt));
        const scale = (tiltErr * 1.15) / sinTilt;
        tauX = this.tempAxis.x * scale - av.x * 0.06;
        tauZ = this.tempAxis.z * scale - av.z * 0.06;
        const horizMag = Math.hypot(tauX, tauZ);
        const maxTiltTorque = 0.65;
        if (horizMag > maxTiltTorque) {
          const s = maxTiltTorque / horizMag;
          tauX *= s;
          tauZ *= s;
        }
      }
    }

    this.body.applyTorqueImpulse(
      { x: tauX * stepDt, y: tauY * stepDt, z: tauZ * stepDt },
      true
    );
  }

  free(dt: number) {
    this.setHeld(false);
    this.flicker(dt);
  }

  private flicker(dt: number) {
    this.lastStepDt = Math.max(0.004, Math.min(0.05, dt));
    this.impactCooldown -= dt;
    // Organic multi-harmonic candlelight flicker (subtle when calm, livelier when swinging)
    this.timeAcc += dt;
    const tilt = this.getTiltRadians();
    const wave =
      0.55 * Math.sin(this.timeAcc * 10.7) +
      0.30 * Math.cos(this.timeAcc * 18.3 + 0.7) +
      0.15 * Math.sin(this.timeAcc * 29.1 + 1.9);
    const swingBoost = Math.min(0.14, tilt * 0.16);
    const flicker = 1.0 + (0.055 + swingBoost) * wave;
    this.flameMesh.scale.set(0.85 * flicker, 1.45 * flicker, 0.85 * flicker);

    // Subtle candle intensity breath (kept gentle so VR stone walls feel alive without eyestrain)
    const lightAmp = 0.042 + Math.min(0.055, tilt * 0.065);
    this.light.intensity = this.baseIntensity * (1.0 + lightAmp * wave);

    // Lean the flame opposite horizontal acceleration so it trails naturally in the draft
    const safeDt = Math.max(0.004, Math.min(0.05, dt));
    const lv = this.body.linvel();
    const ax = (lv.x - this.prevLinVel.x) / safeDt;
    const az = (lv.z - this.prevLinVel.z) / safeDt;
    this.prevLinVel.set(lv.x, lv.y, lv.z);
    const blend = 1 - Math.exp(-12 * safeDt);
    // Acceleration along +X leans flame top toward -X (rotation around +Z)
    const targetTiltX = THREE.MathUtils.clamp(-ax * 0.032, -0.28, 0.28);
    const targetTiltZ = THREE.MathUtils.clamp(-az * 0.032, -0.28, 0.28);
    this.flameTilt.x += (targetTiltX - this.flameTilt.x) * blend;
    this.flameTilt.z += (targetTiltZ - this.flameTilt.z) * blend;
  }

  /** Sync Three.js position + pendulum rotation + upright flame + wall-lag tether after Rapier step. */
  syncVisual(showHandLag = false): void {
    const gt = this.gripBody.translation();
    this.gripPos.set(gt.x, gt.y, gt.z);

    const t = this.body.translation();
    const r = this.body.rotation();
    this.currentPos.set(t.x, t.y, t.z);
    this.group.position.copy(this.currentPos);
    this.group.quaternion.set(r.x, r.y, r.z, r.w);

    // Keep inner candle flame pointing world-up plus subtle acceleration draft lean
    this.tempQuat.copy(this.group.quaternion).invert();
    const leanMag = Math.hypot(this.flameTilt.x, this.flameTilt.z);
    if (leanMag > 1e-4) {
      // Axis perpendicular to horizontal lean vector (tiltX, 0, tiltZ): (-tiltZ, 0, tiltX)
      this.tempAxis.set(-this.flameTilt.z / leanMag, 0, this.flameTilt.x / leanMag);
      this.flameQuat.setFromAxisAngle(this.tempAxis, leanMag);
      this.flameMesh.quaternion.copy(this.tempQuat).multiply(this.flameQuat);
    } else {
      this.flameMesh.quaternion.copy(this.tempQuat);
    }

    // Pivot the hinged brass bail ring in the eyelet to follow the player's tilted fist
    // (clamped cleanly at ~52 deg so it clears the brass cap) while the lantern body hangs vertical.
    const bailBlend = 1 - Math.exp(-20 * this.lastStepDt);
    if (this.held && this.wristActive) {
      this.tempUp.copy(this.handUpWorld).applyQuaternion(this.tempQuat).normalize();
      const angle = Math.acos(Math.max(-1, Math.min(1, this.tempUp.y)));
      if (angle > 1e-4) {
        const clamped = Math.min(0.92, angle);
        this.tempAxis.crossVectors(this.worldUp, this.tempUp);
        if (this.tempAxis.lengthSq() > 1e-6) {
          this.tempAxis.normalize();
          this.bailTargetQuat.setFromAxisAngle(this.tempAxis, clamped);
        } else {
          this.bailTargetQuat.identity();
        }
      } else {
        this.bailTargetQuat.identity();
      }
      this.bailPivot.quaternion.slerp(this.bailTargetQuat, bailBlend);
    } else {
      this.bailPivot.quaternion.slerp(this.identityQuat, bailBlend);
    }

    const lag = this.getHandLagDistance();
    const visible = this.held && showHandLag && lag > 0.08;
    this.handLagGroup.visible = visible;
    if (visible) {
      const fade = Math.min(1, (lag - 0.08) / 0.14);
      this.handRingMat.opacity = 0.72 * fade;
      this.handLagMat.opacity = 0.65 * fade;
      this.handGhostRing.position.copy(this.targetPos);
      const posAttr = this.handLagLine.geometry.getAttribute("position") as THREE.BufferAttribute;
      posAttr.setXYZ(0, this.gripPos.x, this.gripPos.y, this.gripPos.z);
      posAttr.setXYZ(1, this.targetPos.x, this.targetPos.y, this.targetPos.z);
      posAttr.needsUpdate = true;
    }
  }

  getGripPosition() {
    return new THREE.Vector3().copy(this.gripBody.translation());
  }

  getWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.currentPos);
  }

  /** Angle in radians between the lantern's local +Y axis and world +Y (0 = hanging straight down). */
  getTiltRadians(): number {
    this.tempUp.set(0, 1, 0).applyQuaternion(this.group.quaternion);
    return Math.acos(Math.max(-1, Math.min(1, this.tempUp.y)));
  }

  /** Distance between desired hand grip pose and physically blocked grip anchor (> 0.08 m = blocked by wall). */
  getHandLagDistance(): number {
    return this.gripPos.distanceTo(this.targetPos);
  }
}
