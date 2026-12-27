import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";

export interface BoxColliderSpec {
  readonly center: THREE.Vector3;
  readonly halfExtents: THREE.Vector3;
  /** Optional counter-clockwise Y-axis rotation (radians) matching the play-space yaw. */
  readonly rotationYaw?: number;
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

  onContactForce(cb: ContactCallback): void {
    this.contactListeners.push(cb);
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
        .setTranslation(b.center.x, b.center.y, b.center.z)
        .setRestitution(0.25)
        .setFriction(0.6)
        .setActiveEvents(this.rapier.ActiveEvents.CONTACT_FORCE_EVENTS);
      if (b.rotationYaw) {
        const half = b.rotationYaw * 0.5;
        desc.setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) });
      }
      created.push(this.world.createCollider(desc));
    }
    this.tileColliders.set(key, created);
  }

  removeTileColliders(key: string): void {
    const existing = this.tileColliders.get(key);
    if (!existing) return;
    for (const col of existing) {
      if (this.world.getCollider(col.handle)) {
        this.world.removeCollider(col, true);
      }
    }
    this.tileColliders.delete(key);
  }

  clearAllTileColliders(): void {
    for (const key of [...this.tileColliders.keys()]) {
      this.removeTileColliders(key);
    }
  }

  /** Step Rapier simulation and dispatch frame-rate-independent contact impulses (N·s = kg·m/s). */
  step(dt: number): void {
    const stepDt = Math.min(0.05, Math.max(0.002, dt));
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
