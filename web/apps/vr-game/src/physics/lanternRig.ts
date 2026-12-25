import type RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import type { PhysicsWorld } from "./physicsWorld.js";

/**
 * Spring-damped physical lantern rig coupled to the left hand (VR controller or desktop rig).
 *
 * Because the lantern body is a Rapier dynamic collider with CCD enabled and PD velocity
 * tracking, it follows the hand tightly in open air, collides solidly against stone walls
 * instead of clipping through them, triggers metallic clank foley + haptics, and exposes its
 * authoritative physical world position for r = 1 tile reconfiguration.
 */
export class LanternRig {
  readonly group = new THREE.Group();
  readonly light: THREE.PointLight;
  readonly colliderHandle: number;

  private readonly body: RAPIER.RigidBody;
  private readonly flameMesh: THREE.Mesh;
  private readonly targetPos = new THREE.Vector3(0, 1.15, 0);
  private readonly currentPos = new THREE.Vector3(0, 1.15, 0);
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

    // Build compact medieval brass lantern (~12 cm wide, ~22 cm tall)
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.062, 0.032, 8), brassMat);
    base.position.y = -0.09;
    this.group.add(base);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.055, 8), brassMat);
    cap.position.y = 0.09;
    this.group.add(cap);

    const handleRing = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.006, 6, 12), brassMat);
    handleRing.position.y = 0.135;
    this.group.add(handleRing);

    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.145, 8), glassMat);
    this.group.add(glass);

    // Four vertical brass cage struts
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.16, 6), brassMat);
      strut.position.set(Math.cos(ang) * 0.049, 0, Math.sin(ang) * 0.049);
      this.group.add(strut);
    }

    // Inner glowing warm flame core
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
    this.flameMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 1), flameMat);
    this.flameMesh.scale.set(0.85, 1.45, 0.85);
    this.group.add(this.flameMesh);

    // Warm point light whose cutoff radius is strictly coupled to tileSize (r = 1 darkness bound)
    this.light = new THREE.PointLight(0xffb454, 2.8, initialTileSize * 2.5, 2.0);
    this.light.castShadow = false;
    this.group.add(this.light);

    // Rapier dynamic collider (zero gravity, stiff PD velocity drive, CCD prevents wall tunneling)
    const bodyDesc = physics.rapier.RigidBodyDesc.dynamic()
      .setTranslation(0, 1.15, 0)
      .setGravityScale(0.0)
      .setLinearDamping(8.0)
      .setAngularDamping(10.0)
      .setCcdEnabled(true)
      .lockRotations();
    this.body = physics.world.createRigidBody(bodyDesc);

    const colDesc = physics.rapier.ColliderDesc.cylinder(0.095, 0.062)
      .setMass(0.8) // realistic ~800g brass lantern mass
      .setRestitution(0.35)
      .setFriction(0.2)
      .setActiveEvents(physics.rapier.ActiveEvents.CONTACT_FORCE_EVENTS);
    const collider = physics.world.createCollider(colDesc, this.body);
    this.colliderHandle = collider.handle;

    physics.onContactForce((h1, h2, impulse) => {
      if (h1 === this.colliderHandle || h2 === this.colliderHandle) {
        // Frame-rate-independent impulse (kg·m/s): gentle tap ~0.12, firm clank ~1.2
        const norm = Math.min(1.0, impulse / 1.2);
        if (norm > 0.08) {
          this.sound.playLanternClank(norm);
          this.onImpactHaptic?.(norm);
        }
      }
    });
  }

  setHapticCallback(cb: (strength: number) => void): void {
    this.onImpactHaptic = cb;
  }

  /** Scale lantern illumination radius tightly to tileSize so tiles beyond r = 1 stay dark. */
  setTileSize(tileSize: number): void {
    // At r = 1, nearest out-of-box tile wall is 1.0..1.5 * tileSize away.
    // Smooth distance cutoff keeps V_box warmly lit and fades to pure black beyond r = 1.
    this.light.distance = Math.max(0.95, tileSize * 2.45);
    this.light.intensity = 2.2 + tileSize * 1.6;
  }

  /** Immediately snap lantern body (used on scene transitions / elevator arrival). */
  teleport(pos: THREE.Vector3): void {
    this.targetPos.copy(pos);
    this.currentPos.copy(pos);
    this.body.setTranslation({ x: pos.x, y: pos.y, z: pos.z }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.group.position.copy(pos);
  }

  /** Drive spring-coupled lantern toward desired left-hand world position. */
  updateTarget(desiredWorldPos: THREE.Vector3, dt: number): void {
    this.targetPos.copy(desiredWorldPos);
    const t = this.body.translation();
    this.currentPos.set(t.x, t.y, t.z);

    const dx = this.targetPos.x - this.currentPos.x;
    const dy = this.targetPos.y - this.currentPos.y;
    const dz = this.targetPos.z - this.currentPos.z;
    const dist = Math.hypot(dx, dy, dz);

    // If hand pulled far away (e.g. teleported or walked rapidly across lobby), snap softly
    if (dist > 0.9) {
      this.teleport(this.targetPos);
    } else {
      const stiffness = 18.0;
      const maxSpeed = 4.5;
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
      this.body.setLinvel({ x: vx, y: vy, z: vz }, true);
    }

    // Gentle organic flame flicker
    this.timeAcc += dt;
    const flicker = 1.0 + 0.05 * Math.sin(this.timeAcc * 11.3) + 0.03 * Math.cos(this.timeAcc * 19.7);
    this.flameMesh.scale.set(0.85 * flicker, 1.45 * flicker, 0.85 * flicker);
  }

  /** Sync Three.js mesh transform after Rapier physics step. */
  syncVisual(): void {
    const t = this.body.translation();
    this.currentPos.set(t.x, t.y, t.z);
    this.group.position.copy(this.currentPos);
  }

  getWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.currentPos);
  }

  /** Distance between desired hand pose and physically blocked lantern (> 0.12 m = pressed against wall). */
  getHandLagDistance(): number {
    return this.currentPos.distanceTo(this.targetPos);
  }
}
