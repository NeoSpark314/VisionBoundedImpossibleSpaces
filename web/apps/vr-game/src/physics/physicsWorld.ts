import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import type { PropColliderHint } from "../generators/core/types.js";

import type { ContactMaterial } from "../generators/core/contactGeometry.js";

const scenery = 1, prop = 2, lamp = 4, palm = 8, loot = 16, hook = 32;
export const groups = {
  scenery: (scenery << 16) | 0xffff,
  seal: (scenery << 16) | lamp,
  lantern: (lamp << 16) | 0xffff,
  // The bail is a solid proxy for an open ring. The saddle owns its contact.
  bail: (lamp << 16) | (0xffff ^ hook),
  hook: (hook << 16) | (palm | prop | loot | lamp),
  prop: (prop << 16) | 0xffff,
  /** Pieces of one object start inside each other. Their contacts would cost more than the whole room. */
  debris: (prop << 16) | (scenery | lamp | palm),
  palm: (palm << 16) | (scenery | prop | lamp | loot | hook),
  // Coins share the vessel center at fracture. Siblings must not eject one another.
  loot: (loot << 16) | (scenery | prop | lamp | palm | hook),
  occupied: (palm << 16) | scenery,
};

export interface BoxColliderSpec {
  readonly lanternOnly?: boolean;
  readonly material?: ContactMaterial;
  readonly center: THREE.Vector3;
  readonly halfExtents: THREE.Vector3;
  /** Optional counter-clockwise Y-axis rotation (radians) matching the play-space yaw. */
  readonly rotationYaw?: number;
}

export interface DynamicPropBodyOptions {
  /** Real SI mass in kg (e.g. 0.65 kg clay vase, 0.30 kg glass vial). Defaults to 0.5 kg. */
  readonly mass?: number;
  readonly restitution?: number;
  readonly friction?: number;
  readonly linearDamping?: number;
  readonly angularDamping?: number;
  readonly ccd?: boolean;
  readonly collisionGroups?: number;
}

export interface DynamicPropBodyHandle {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  /** Weightless parts of the same body that touch things on their own. */
  readonly extras: readonly RAPIER.Collider[];
}

export interface KinematicBoxHandle {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
}

export type ContactCallback = (handleA: number, handleB: number, forceMagnitude: number) => void;

/**
 * Thin Rapier3D physics wrapper managing static dungeon tile colliders
 * (added/removed dynamically as tiles reconfigure), dynamic bodies (lantern & future
 * throwable props), and contact-impulse callbacks for realistic foley audio.
 */
export class PhysicsWorld {
  readonly rapier: typeof RAPIER;
  readonly world: RAPIER.World;
  readonly surfaces = new Map<number, ContactMaterial>();
  /** Non-scenery physical actors (gloved palms, brass lantern, forged iron hooks) for two-body impact foley. */
  readonly actorMaterials = new Map<number, "glove" | "brass" | "iron">();
  private readonly drives = new Set<(dt: number) => void>();
  private remainder = 0;
  private readonly eventQueue: RAPIER.EventQueue;
  private readonly tileColliders = new Map<string, RAPIER.Collider[]>();
  private readonly contactListeners: ContactCallback[] = [];

  private constructor(rapier: typeof RAPIER) {
    this.rapier = rapier;
    this.world = new rapier.World({ x: 0, y: -9.81, z: 0 });
    this.eventQueue = new rapier.EventQueue(true);
  }

  static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    return new PhysicsWorld(RAPIER);
  }

  onContactForce(cb: ContactCallback): () => void {
    this.contactListeners.push(cb);
    return () => {
      const idx = this.contactListeners.indexOf(cb);
      if (idx >= 0) this.contactListeners.splice(idx, 1);
    };
  }

  /** Check whether a Rapier RigidBody handle is still live in the WASM world (guards against use-after-free). */
  isBodyAlive(body: RAPIER.RigidBody | null | undefined): boolean {
    if (!body) return false;
    try {
      return this.world.getRigidBody(body.handle) === body;
    } catch {
      return false;
    }
  }

  /**
   * Create a dynamic Rapier rigidbody + collider from a pure procedural `PropColliderHint`.
   * The rigidbody origin matches `root.position` directly (the collider carries `hint.center` offset),
   * so visual meshes sync 1-to-1 with `body.translation()` / `body.rotation()`.
   */
  createDynamicPropBody(
    hint: PropColliderHint,
    pos: THREE.Vector3,
    quat: THREE.Quaternion,
    opts?: DynamicPropBodyOptions
  ): DynamicPropBodyHandle {
    const safeNum = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);
    const safeDim = (v: number, min: number): number => Math.max(min, safeNum(v, min));
    const q = quat.clone();
    if (!Number.isFinite(q.x) || !Number.isFinite(q.y) || !Number.isFinite(q.z) || !Number.isFinite(q.w) || q.lengthSq() < 1e-6) {
      q.identity();
    } else {
      q.normalize();
    }

    const rbDesc = this.rapier.RigidBodyDesc.dynamic()
      .setTranslation(safeNum(pos.x, 0), safeNum(pos.y, 0), safeNum(pos.z, 0))
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinearDamping(opts?.linearDamping ?? 0.35)
      .setAngularDamping(opts?.angularDamping ?? 0.65)
      .setCcdEnabled(opts?.ccd ?? true);
    const body = this.world.createRigidBody(rbDesc);

    let colDesc: RAPIER.ColliderDesc;
    if (hint.kind === "sphere") {
      colDesc = this.rapier.ColliderDesc.ball(safeDim(hint.radius, 0.012));
    } else if (hint.kind === "cylinder") {
      colDesc = this.rapier.ColliderDesc.cylinder(
        safeDim(hint.halfHeight, opts?.collisionGroups === groups.loot ? .004 : .008),
        safeDim(hint.radius, 0.012)
      );
    } else {
      colDesc = this.rapier.ColliderDesc.cuboid(
        safeDim(hint.halfExtents[0], 0.008),
        safeDim(hint.halfExtents[1], 0.008),
        safeDim(hint.halfExtents[2], 0.008)
      );
    }

    colDesc
      .setCollisionGroups(opts?.collisionGroups ?? groups.prop)
      .setTranslation(
        safeNum(hint.center[0], 0),
        safeNum(hint.center[1], 0),
        safeNum(hint.center[2], 0)
      )
      .setMass(safeDim(opts?.mass ?? 0.5, 0.02))
      .setRestitution(opts?.restitution ?? 0.25)
      .setFriction(opts?.friction ?? 0.65)
      .setActiveEvents(this.rapier.ActiveEvents.CONTACT_FORCE_EVENTS);

    const collider = this.world.createCollider(colDesc, body);
    const extras: RAPIER.Collider[] = [];
    if (hint.kind === "cylinder" && hint.rim) {
      const { height, thickness } = hint.rim, sides = 10, r = hint.radius - thickness / 2;
      const [cx, cy, cz] = hint.center;
      for (let i = 0; i < sides; i++) {
        const a = i / sides * 2 * Math.PI;
        extras.push(this.world.createCollider(this.rapier.ColliderDesc
          .cuboid(hint.radius * Math.tan(Math.PI / sides), height / 2, thickness / 2)
          .setTranslation(cx + Math.sin(a) * r, cy + hint.halfHeight + height / 2, cz + Math.cos(a) * r)
          .setRotation({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) })
          .setMass(0).setRestitution(opts?.restitution ?? 0.25).setFriction(opts?.friction ?? 0.65)
          .setCollisionGroups(opts?.collisionGroups ?? groups.prop)
          .setActiveEvents(this.rapier.ActiveEvents.CONTACT_FORCE_EVENTS), body));
      }
    }
    return { body, collider, extras };
  }

  /** Safely remove a dynamic rigidbody and all of its attached colliders. */
  removeDynamicBody(body: RAPIER.RigidBody): void {
    if (this.isBodyAlive(body)) {
      this.world.removeRigidBody(body);
    }
  }

  /** Create a kinematic scenery box for animated wall closures (gates, bolts, stone plugs). */
  createKinematicBox(
    halfExtents: THREE.Vector3,
    pos: THREE.Vector3,
    quat: THREE.Quaternion,
    material: ContactMaterial = "stone"
  ): KinematicBoxHandle {
    const rbDesc = this.rapier.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(pos.x, pos.y, pos.z)
      .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });
    const body = this.world.createRigidBody(rbDesc);
    const colDesc = this.rapier.ColliderDesc.cuboid(
      Math.max(0.004, halfExtents.x),
      Math.max(0.004, halfExtents.y),
      Math.max(0.004, halfExtents.z)
    )
      .setCollisionGroups(groups.scenery)
      .setRestitution(0.2)
      .setFriction(0.65)
      .setActiveEvents(this.rapier.ActiveEvents.CONTACT_FORCE_EVENTS);
    const collider = this.world.createCollider(colDesc, body);
    this.surfaces.set(collider.handle, material);
    return { body, collider };
  }

  /** Sync an animated closure box's world pose and enabled state. */
  syncKinematicBox(
    handle: KinematicBoxHandle,
    pos: THREE.Vector3,
    quat: THREE.Quaternion,
    enabled: boolean
  ): void {
    if (!this.isBodyAlive(handle.body)) return;
    handle.body.setTranslation({ x: pos.x, y: pos.y, z: pos.z }, true);
    handle.body.setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w }, true);
    if (handle.collider.isEnabled() !== enabled) {
      handle.collider.setEnabled(enabled);
    }
  }

  removeKinematicBox(handle: KinematicBoxHandle): void {
    this.surfaces.delete(handle.collider.handle);
    this.removeDynamicBody(handle.body);
  }

  /** Register static colliders associated with a physical tile key (replacing any previous set). */
  setTileColliders(key: string, boxes: readonly BoxColliderSpec[]): void {
    this.removeTileColliders(key);
    const created: RAPIER.Collider[] = [];
    for (const b of boxes) {
      const desc = this.rapier.ColliderDesc.cuboid(
        b.halfExtents.x,
        b.halfExtents.y,
        b.halfExtents.z
      )
        .setCollisionGroups(b.lanternOnly ? groups.seal : groups.scenery)
        .setTranslation(b.center.x, b.center.y, b.center.z)
        .setRestitution(0.25)
        .setFriction(0.6)
        .setActiveEvents(this.rapier.ActiveEvents.CONTACT_FORCE_EVENTS);
      if (b.rotationYaw) {
        const half = b.rotationYaw * 0.5;
        desc.setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) });
      }
      const collider = this.world.createCollider(desc);
      this.surfaces.set(collider.handle, b.material ?? "stone");
      created.push(collider);
    }
    this.tileColliders.set(key, created);
  }

  removeTileColliders(key: string): void {
    const existing = this.tileColliders.get(key);
    if (!existing) return;
    for (const col of existing) {
      this.surfaces.delete(col.handle);
      if (this.world.getCollider(col.handle)) {
        this.world.removeCollider(col, true);
      }
    }
    this.tileColliders.delete(key);
  }

  /** Forces and drives are evaluated once per solver step, independent of display rate. */
  beforeStep(drive: (dt: number) => void) {
    this.drives.add(drive);
    return () => this.drives.delete(drive);
  }

  /** Step Rapier simulation and dispatch frame-rate-independent contact impulses (N·s = kg·m/s). */
  step(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    // At most six substeps on a stalled frame. Never integrate a whole tracking dropout.
    this.remainder += Math.min(.05, dt);
    const stepDt = 1 / 120;
    while (this.remainder + 1e-10 >= stepDt) {
      this.remainder -= stepDt;
      this.integrate(stepDt);
    }
  }

  private integrate(stepDt: number) {
    for (const drive of this.drives) drive(stepDt);
    this.world.timestep = stepDt;
    this.world.step(this.eventQueue);

    this.eventQueue.drainContactForceEvents((event) => {
      const impulse = event.totalForceMagnitude() * stepDt;
      if (impulse > 0.04) {
        const h1 = event.collider1();
        const h2 = event.collider2();
        for (const cb of this.contactListeners) {
          cb(h1, h2, impulse);
        }
      }
    });
  }
}
