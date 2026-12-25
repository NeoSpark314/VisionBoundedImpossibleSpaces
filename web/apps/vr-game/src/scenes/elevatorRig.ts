import * as THREE from "three";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";

/**
 * Physical elevator cage descent sequence transitioning from the Passthrough Lobby
 * into the dark subterranean Start Chamber.
 *
 * Keeps the player's floor stationary (preventing VR motion sickness) while scrolling
 * masonry shaft rings upward past the iron lift cage and fading passthrough to darkness.
 */
export class ElevatorRig {
  readonly root = new THREE.Group();

  private readonly shaftRingsGroup = new THREE.Group();
  private readonly gateGroup = new THREE.Group();
  private readonly cageGroup = new THREE.Group();
  private active = false;
  private elapsed = 0;
  private readonly duration = 3.0;
  private builtTileSize = 0.5;

  constructor() {
    this.root.name = "elevator_rig_root";
    this.root.visible = false;
    this.root.add(this.cageGroup);
    this.root.add(this.shaftRingsGroup);
    this.root.add(this.gateGroup);
  }

  start(worldCenter: THREE.Vector3, tileSize: number, ceilingHeight: number, mats: MaterialLibrary): void {
    this.clearAll();
    this.builtTileSize = tileSize;
    this.root.position.set(worldCenter.x, 0, worldCenter.z);
    this.elapsed = 0;
    this.active = true;
    this.root.visible = true;

    const s = tileSize;
    const h = ceilingHeight;

    // Brass-and-iron lift floor + corner cage rails
    const floor = new THREE.Mesh(new THREE.BoxGeometry(s * 0.96, 0.04, s * 0.96), mats.ironGrate);
    floor.position.y = -0.02;
    this.cageGroup.add(floor);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(s * 0.98, 0.05, s * 0.98), mats.ironGrate);
    canopy.position.y = h - 0.04;
    this.cageGroup.add(canopy);

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, h, 8), mats.brass);
        rail.position.set(sx * s * 0.45, h / 2, sz * s * 0.45);
        this.cageGroup.add(rail);
      }
    }

    // Animated iron sliding gate bars around the lift perimeter
    for (const side of [0, 1, 2, 3]) {
      const sideG = new THREE.Group();
      sideG.rotation.y = (side * Math.PI) / 2;
      for (let i = -1; i <= 1; i++) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, h * 0.86, 6), mats.ironGrate);
        bar.position.set(i * s * 0.22, h * 0.45, -s * 0.46);
        sideG.add(bar);
      }
      this.gateGroup.add(sideG);
    }

    // Stacked dark stone shaft rings that scroll upward during descent
    const ringCount = 7;
    const ringH = 0.72;
    const shaftW = s * 1.38;
    for (let i = 0; i < ringCount; i++) {
      const y = (i - 1) * ringH;
      const ring = new THREE.Group();
      ring.position.y = y;

      for (const side of [0, 1, 2, 3]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(shaftW, ringH - 0.04, 0.08), mats.wallDamp);
        const holder = new THREE.Group();
        holder.rotation.y = (side * Math.PI) / 2;
        wall.position.set(0, 0, -shaftW / 2);
        holder.add(wall);
        ring.add(holder);
      }
      this.shaftRingsGroup.add(ring);
    }
  }

  /** Advance descent animation. Returns `{ progress: 0..1, finished }`. */
  update(dt: number): { progress: number; finished: boolean } {
    if (!this.active) return { progress: 1, finished: true };
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);

    // Smooth ease-in-out vertical shaft scroll (speed peaks mid-descent, stops cleanly at bottom)
    const speed = Math.sin(t * Math.PI) * 3.4;
    const ringH = 0.72;
    const totalSpan = ringH * this.shaftRingsGroup.children.length;

    for (const ring of this.shaftRingsGroup.children) {
      ring.position.y += speed * dt;
      if (ring.position.y > totalSpan - ringH) {
        ring.position.y -= totalSpan;
      }
    }

    // Subtle cage micro-vibration during motion
    const vib = Math.sin(t * Math.PI) * 0.0025;
    this.cageGroup.position.x = Math.sin(this.elapsed * 43) * vib;
    this.cageGroup.position.z = Math.cos(this.elapsed * 37) * vib;

    // Gate retracts smoothly upward in the final 20% of the descent
    if (t > 0.8) {
      const openK = (t - 0.8) / 0.2;
      this.gateGroup.position.y = openK * 2.1;
    } else {
      this.gateGroup.position.y = 0;
    }

    if (t >= 1) {
      this.active = false;
      this.root.visible = false;
      return { progress: 1, finished: true };
    }
    void this.builtTileSize;
    return { progress: t, finished: false };
  }

  stop(): void {
    this.active = false;
    this.root.visible = false;
  }

  private clearAll(): void {
    for (const g of [this.cageGroup, this.shaftRingsGroup, this.gateGroup]) {
      while (g.children.length > 0) {
        const c = g.children.pop()!;
        c.traverse((obj) => {
          if (obj instanceof THREE.Mesh) obj.geometry.dispose();
        });
      }
    }
  }
}
