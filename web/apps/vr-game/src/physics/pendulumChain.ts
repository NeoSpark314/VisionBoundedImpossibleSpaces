import * as THREE from "three";

export interface ChainBrushDisturber {
  readonly worldPos: THREE.Vector3;
  readonly worldVel?: THREE.Vector3;
  readonly radius: number;
  readonly handSide?: "left" | "right";
}

export interface ChainUpdateResult {
  readonly maxContactSpeed: number;
  readonly touchedHand: "left" | "right" | null;
}

const GRAVITY = -9.81;
const DOWN = new THREE.Vector3(0, -1, 0);

/**
 * Lightweight, zero-jitter constrained Verlet pendulum solver driving the instanced
 * link pivots (`sockets.links[]`) of `hanging_chain` props.
 *
 * Auto-measures rest anchor & segment lengths directly from the generator's initial link
 * pivots so art iterations on link size/chunkiness automatically stay 1-to-1 with physics.
 */
export class PendulumChainController {
  private readonly root: THREE.Object3D;
  private readonly links: readonly THREE.Group[];
  private readonly pos: THREE.Vector3[];
  private readonly prev: THREE.Vector3[];
  private readonly anchorLocal: THREE.Vector3;
  private readonly segLengths: readonly number[];
  private grabbedIndex: number | null = null;
  private readonly grabbedLocalTarget = new THREE.Vector3();

  private readonly tmpLocal = new THREE.Vector3();
  private readonly tmpPrevLocal = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly invMatrix = new THREE.Matrix4();

  constructor(root: THREE.Object3D, links: readonly THREE.Group[], anchorTop?: THREE.Object3D) {
    this.root = root;
    this.links = links;
    this.pos = links.map((l) => l.position.clone());
    this.prev = links.map((l) => l.position.clone());

    // Measure rest segment spacing directly from the art generator's emitted link sockets
    const measuredStep =
      links.length >= 2
        ? Math.max(0.02, links[0]!.position.distanceTo(links[1]!.position))
        : 0.068;
    const baseAnchor = anchorTop ? anchorTop.position.clone() : new THREE.Vector3(0, 0, 0);
    if (links.length > 0 && baseAnchor.distanceTo(links[0]!.position) > measuredStep * 1.15) {
      // Derive staple pivot right above link 0 when anchorTop sits at ceiling plate y = 0
      baseAnchor.copy(links[0]!.position);
      baseAnchor.y += measuredStep;
    }
    this.anchorLocal = baseAnchor;
    this.segLengths = links.map((l, i) =>
      Math.max(
        0.02,
        i === 0 ? l.position.distanceTo(this.anchorLocal) : l.position.distanceTo(links[i - 1]!.position)
      )
    );
  }

  getLinkCount(): number {
    return this.links.length;
  }

  getGrabbedIndex(): number | null {
    return this.grabbedIndex;
  }

  /** Find closest link index to `worldPos` within `maxDistMeters` (or null). */
  findClosestLink(worldPos: THREE.Vector3, maxDistMeters: number): number | null {
    this.root.updateMatrixWorld(true);
    let bestIdx: number | null = null;
    let bestDistSq = maxDistMeters * maxDistMeters;
    const wp = new THREE.Vector3();
    for (let i = 0; i < this.links.length; i++) {
      this.links[i]!.getWorldPosition(wp);
      const dSq = wp.distanceToSquared(worldPos);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  /** Pin link `index` smoothly toward `worldTarget` while grabbed. */
  setGrab(index: number | null, worldTarget?: THREE.Vector3, releaseWorldVel?: THREE.Vector3): void {
    if (index === null && this.grabbedIndex !== null && releaseWorldVel) {
      // Impart hand whip velocity to the released link in local space
      const idx = this.grabbedIndex;
      const localVel = releaseWorldVel.clone();
      const invQuat = this.root.getWorldQuaternion(new THREE.Quaternion()).invert();
      localVel.applyQuaternion(invQuat);
      if (localVel.length() > 6.5) localVel.setLength(6.5);
      this.prev[idx]!.copy(this.pos[idx]!).addScaledVector(localVel, -1 / 72);
    }

    this.grabbedIndex = index;
    if (index !== null && worldTarget) {
      this.root.updateMatrixWorld(true);
      this.grabbedLocalTarget.copy(worldTarget);
      this.root.worldToLocal(this.grabbedLocalTarget);
    }
  }

  update(dt: number, disturbers: readonly ChainBrushDisturber[]): ChainUpdateResult {
    const stepDt = Math.min(0.033, Math.max(0.004, dt));
    const dt2 = stepDt * stepDt;
    const n = this.pos.length;
    if (n === 0) return { maxContactSpeed: 0, touchedHand: null };

    // 1. Verlet integration with smooth air/iron damping
    const damping = Math.pow(0.28, stepDt); // calm heavy iron settle
    for (let i = 0; i < n; i++) {
      if (i === this.grabbedIndex) {
        this.prev[i]!.copy(this.pos[i]!);
        this.pos[i]!.lerp(this.grabbedLocalTarget, Math.min(1, stepDt * 24));
        continue;
      }
      const p = this.pos[i]!;
      const pr = this.prev[i]!;
      const vx = (p.x - pr.x) * damping;
      const vy = (p.y - pr.y) * damping;
      const vz = (p.z - pr.z) * damping;
      pr.copy(p);
      p.x += vx;
      p.y += vy + GRAVITY * dt2;
      p.z += vz;
    }

    // 2. Brush collisions with hands, lantern, or head
    let maxContactSpeed = 0;
    let touchedHand: "left" | "right" | null = null;
    if (disturbers.length > 0) {
      this.root.updateMatrixWorld(true);
      this.invMatrix.copy(this.root.matrixWorld).invert();
      for (const d of disturbers) {
        this.tmpLocal.copy(d.worldPos).applyMatrix4(this.invMatrix);
        const minDist = d.radius + 0.039;
        const minDistSq = minDist * minDist;

        for (let i = 0; i < n; i++) {
          if (i === this.grabbedIndex) continue;
          const p = this.pos[i]!;
          const dx = p.x - this.tmpLocal.x;
          const dy = p.y - this.tmpLocal.y;
          const dz = p.z - this.tmpLocal.z;
          const distSq = dx * dx + dy * dy + dz * dz;
          if (distSq < minDistSq && distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const pen = minDist - dist;
            const nx = dx / dist;
            const ny = dy / dist;
            const nz = dz / dist;
            p.x += nx * pen * 0.85;
            p.y += ny * pen * 0.6;
            p.z += nz * pen * 0.85;

            const speed =
              (d.worldVel ? d.worldVel.length() : 0) + (pen / stepDt) * 0.35;
            if (speed > maxContactSpeed) {
              maxContactSpeed = speed;
              if (d.handSide) touchedHand = d.handSide;
            }
          }
        }
      }
    }

    // 3. Distance constraints (4 iterations keep chain inextensible and crisp)
    for (let iter = 0; iter < 4; iter++) {
      for (let i = 0; i < n; i++) {
        const p = this.pos[i]!;
        const targetLen = this.segLengths[i]!;
        if (i === 0) {
          this.tmpPrevLocal.copy(this.anchorLocal);
          const dx = p.x - this.tmpPrevLocal.x;
          const dy = p.y - this.tmpPrevLocal.y;
          const dz = p.z - this.tmpPrevLocal.z;
          const dist = Math.hypot(dx, dy, dz) || 1e-5;
          const scale = targetLen / dist;
          p.set(
            this.tmpPrevLocal.x + dx * scale,
            this.tmpPrevLocal.y + dy * scale,
            this.tmpPrevLocal.z + dz * scale
          );
        } else {
          const prevP = this.pos[i - 1]!;
          const dx = p.x - prevP.x;
          const dy = p.y - prevP.y;
          const dz = p.z - prevP.z;
          const dist = Math.hypot(dx, dy, dz) || 1e-5;
          const diff = (dist - targetLen) / dist;
          if (i === this.grabbedIndex) {
            prevP.x += dx * diff;
            prevP.y += dy * diff;
            prevP.z += dz * diff;
          } else if (i - 1 === this.grabbedIndex) {
            p.x -= dx * diff;
            p.y -= dy * diff;
            p.z -= dz * diff;
          } else {
            prevP.x += dx * diff * 0.42;
            prevP.y += dy * diff * 0.42;
            prevP.z += dz * diff * 0.42;
            p.x -= dx * diff * 0.58;
            p.y -= dy * diff * 0.58;
            p.z -= dz * diff * 0.58;
          }
        }
      }
    }

    // 4. Write local transforms back into `sockets.links[i]` (ChainRoot updates InstancedMesh)
    for (let i = 0; i < n; i++) {
      const p = this.pos[i]!;
      const parentPos = i === 0 ? this.tmpPrevLocal.copy(this.anchorLocal) : this.pos[i - 1]!;
      this.tmpDir.subVectors(p, parentPos);
      if (this.tmpDir.lengthSq() > 1e-6) {
        this.tmpDir.normalize();
        this.tmpQuat.setFromUnitVectors(DOWN, this.tmpDir);
        this.links[i]!.quaternion.copy(this.tmpQuat);
      }
      this.links[i]!.position.copy(p);
    }

    return { maxContactSpeed, touchedHand };
  }
}
