import * as THREE from "three";

export interface ChainBrushDisturber {
  readonly worldPos: THREE.Vector3;
  readonly worldVel?: THREE.Vector3;
  readonly radius: number;
  readonly handSide?: "left" | "right";
}

export interface ChainUpdateResult {
  readonly impactLink: number;
  readonly brushLink: number;
  readonly rattleLink: number;
  readonly impact: number;
  readonly rattle: number;
  readonly tension: number;
  readonly maxContactSpeed: number;
  readonly touchedHand: "left" | "right" | null;
}

const GRAVITY = -9.81;
const DOWN = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);
const MAX_CHAIN_TWIST = Math.PI * 2.5;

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
  private readonly twist: number[];
  private readonly twistVel: number[];
  private readonly anchorLocal: THREE.Vector3;
  private readonly segLengths: readonly number[];
  private grabbedIndex: number | null = null;
  private readonly grabbedLocalTarget = new THREE.Vector3();
  private grabbedTwistTarget = 0;
  private prevHandQuat: THREE.Quaternion | null = null;

  private readonly hookNormal = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private readonly tmpLocal = new THREE.Vector3();
  private readonly tmpPrevLocal = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpTwistQuat = new THREE.Quaternion();
  private readonly tmpDeltaQuat = new THREE.Quaternion();
  private readonly tmpWorldQuat = new THREE.Quaternion();
  private readonly invMatrix = new THREE.Matrix4();

  constructor(root: THREE.Object3D, links: readonly THREE.Group[], anchorTop?: THREE.Object3D,
              private readonly hook: readonly THREE.Vector3[] = []) {
    this.root = root;
    this.links = links;
    this.pos = links.map((l) => l.position.clone());
    this.prev = links.map((l) => l.position.clone());
    this.twist = links.map(() => 0);
    this.twistVel = links.map(() => 0);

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

  private planes: { center: THREE.Vector3; normal: THREE.Vector3; half: number; faced: boolean }[] = [];
  private floor = -Infinity;
  private tension = 0;

  setRoom(walls: readonly { center: THREE.Vector3; normal: THREE.Vector3; half: number }[]) {
    this.root.updateWorldMatrix(true, false);
    const inverse = this.root.matrixWorld.clone().invert();
    this.floor = new THREE.Vector3().applyMatrix4(inverse).y + .073;
    const reach = this.segLengths.reduce((a,b) => a+b, .12);
    this.planes = walls.map(w => ({ half: w.half, center: w.center.clone().applyMatrix4(inverse),
      normal: w.normal.clone().transformDirection(inverse), faced: false }))
      .filter(w => Math.hypot(w.center.x, w.center.z) < reach + w.half);
    for (const w of this.planes) {
      const x = this.anchorLocal.x - w.center.x, z = this.anchorLocal.z - w.center.z;
      w.faced = x * w.normal.x + z * w.normal.z > 0 && Math.abs(x * w.normal.z - z * w.normal.x) <= w.half;
    }
  }

  // Swept link centers against finite wall segments. Use the previous side to
  // handle opposite-facing copies of a closed wall and high-speed throws.
  // A wall right beside the hanging point holds past its ends too. A chain
  // pushed around a corner would otherwise stay hooked behind the wall.
  private contain(i: number, dt: number) {
    const p = this.pos[i]!, prev = this.prev[i]!;
    let hit = 0;
    // Bound the rotated hook as well as the link. A round bound around
    // the whole hook would push a vertical chain away from nearby walls.
    let radius = .072, bottom = this.floor, top = -.073;
    if (this.hook.length && i === this.pos.length-1) {
      this.tmpDir.subVectors(p,this.pos[i-1]!).normalize();
      this.tmpQuat.setFromUnitVectors(DOWN,this.tmpDir)
        .multiply(this.tmpTwistQuat.setFromAxisAngle(UP, this.twist[i] ?? 0));
      for (const point of this.hook) {
        const v = this.offset.copy(point).applyQuaternion(this.tmpQuat);
        radius = Math.max(radius,Math.hypot(v.x,v.z)+.014);
        bottom = Math.max(bottom,this.floor-.073-v.y+.014);
        top = Math.min(top,-v.y-.014);
      }
    }
    if (p.y > top) {
      hit = Math.max(0,p.y-prev.y)/dt;
      prev.y = p.y = top;
    }
    if (p.y < bottom) {
      hit = Math.max(0, prev.y - p.y) / dt;
      prev.y = p.y = bottom;
    }
    for (const { center: c, normal: n, half, faced } of this.planes) {
      const d0 = (prev.x - c.x) * n.x + (prev.z - c.z) * n.z;
      const d1 = (p.x - c.x) * n.x + (p.z - c.z) * n.z;
      const side = faced || d0 >= 0 ? 1 : -1;
      if (d1 * side >= radius) continue;
      const t = Math.abs(d1 - d0) < 1e-6 ? 1 : THREE.MathUtils.clamp((radius * side - d0) / (d1 - d0), 0, 1);
      const along = (p.x - c.x) * n.z - (p.z - c.z) * n.x;
      const before = (prev.x - c.x) * n.z - (prev.z - c.z) * n.x;
      if (!faced && Math.abs(along) > half + radius && Math.abs(before + (along - before) * t) > half + radius) continue;
      hit = Math.max(hit, (Math.abs(d0) - radius) / dt);
      p.addScaledVector(n, side * radius - d1);
      prev.addScaledVector(n, side * radius - d0).lerp(p, .16);
    }
    return hit;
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

  /** Pin link `index` smoothly toward `worldTarget` (and optional wrist twist `handQuat`) while grabbed. */
  setGrab(
    index: number | null,
    worldTarget?: THREE.Vector3,
    releaseWorldVel?: THREE.Vector3,
    handQuat?: THREE.Quaternion | null
  ): void {
    const prevIdx = this.grabbedIndex;
    if (index === null && prevIdx !== null && releaseWorldVel) {
      // Impart hand whip velocity to the released link in local space
      const localVel = releaseWorldVel.clone();
      const invQuat = this.root.getWorldQuaternion(new THREE.Quaternion()).invert();
      localVel.applyQuaternion(invQuat);
      if (localVel.length() > 6.5) localVel.setLength(6.5);
      this.prev[prevIdx]!.copy(this.pos[prevIdx]!).addScaledVector(localVel, -1 / 72);
    }

    this.tension = 0;
    this.grabbedIndex = index;
    if (index === null) {
      this.prevHandQuat = null;
      return;
    }

    if (index !== prevIdx) {
      this.grabbedTwistTarget = this.twist[index] ?? 0;
      this.prevHandQuat = handQuat ? handQuat.clone() : null;
    } else if (handQuat) {
      if (this.prevHandQuat) {
        // Project incremental world wrist rotation onto this link's world +Y axis (zero Verlet coupling).
        this.tmpDeltaQuat.copy(this.prevHandQuat).invert().premultiply(handQuat);
        if (this.tmpDeltaQuat.w < 0) {
          this.tmpDeltaQuat.set(-this.tmpDeltaQuat.x, -this.tmpDeltaQuat.y, -this.tmpDeltaQuat.z, -this.tmpDeltaQuat.w);
        }
        const sinHalf = Math.hypot(this.tmpDeltaQuat.x, this.tmpDeltaQuat.y, this.tmpDeltaQuat.z);
        if (sinHalf > 1e-6) {
          const angle = 2 * Math.atan2(sinHalf, this.tmpDeltaQuat.w);
          const link = this.links[index];
          if (link) {
            link.getWorldQuaternion(this.tmpWorldQuat);
            this.tmpDir.set(0, 1, 0).applyQuaternion(this.tmpWorldQuat);
            const axisDot =
              (this.tmpDeltaQuat.x * this.tmpDir.x +
                this.tmpDeltaQuat.y * this.tmpDir.y +
                this.tmpDeltaQuat.z * this.tmpDir.z) / sinHalf;
            this.grabbedTwistTarget = THREE.MathUtils.clamp(
              this.grabbedTwistTarget + angle * axisDot,
              -MAX_CHAIN_TWIST,
              MAX_CHAIN_TWIST
            );
          }
        }
        this.prevHandQuat.copy(handQuat);
      } else {
        this.prevHandQuat = handQuat.clone();
      }
    }

    if (worldTarget) {
      this.root.updateMatrixWorld(true);
      this.grabbedLocalTarget.copy(worldTarget);
      this.root.worldToLocal(this.grabbedLocalTarget);
      let reach = 0;
      for (let i = 0; i <= index; i++) reach += this.segLengths[i]!;
      const delta = this.grabbedLocalTarget.sub(this.anchorLocal);
      this.tension = Math.max(0, delta.length() - reach);
      delta.clampLength(0, reach).add(this.anchorLocal);
    }
  }

  update(dt: number, disturbers: readonly ChainBrushDisturber[]): ChainUpdateResult {
    const stepDt = Math.min(0.033, Math.max(0.004, dt));
    const dt2 = stepDt * stepDt;
    const n = this.pos.length;
    let impactLink = 0, brushLink = 0, rattleLink = 0;
    if (n === 0) return { maxContactSpeed: 0, touchedHand: null, tension: 0, impact: 0, rattle: 0,
      impactLink, brushLink, rattleLink };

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
        // Brush the same forged curve used by the Rapier capsules. Transfer
        // the deepest contact once, even at a junction of two segments.
        if (this.hook.length && this.grabbedIndex !== n-1) {
          const tip = this.pos[n-1]!;
          const q = this.links[n-1]!.quaternion;
          this.tmpDir.subVectors(this.tmpLocal,tip).applyQuaternion(this.tmpQuat.copy(q).invert());
          let nearest = Infinity;
          for (let j=1;j<this.hook.length;j++) {
            const a = this.hook[j-1]!, b = this.hook[j]!;
            const v = this.offset.subVectors(b,a);
            const t = THREE.MathUtils.clamp(this.tmpPrevLocal.subVectors(this.tmpDir,a).dot(v)/v.lengthSq(),0,1);
            const distance = this.tmpPrevLocal.lerpVectors(a,b,t).distanceTo(this.tmpDir);
            if (distance < nearest) {
              nearest = distance;
              this.hookNormal.subVectors(this.tmpPrevLocal,this.tmpDir);
            }
          }
          const depth = d.radius+.012-nearest;
          if (depth > 0) {
            if (nearest < 1e-6) this.hookNormal.set(1,0,0);
            tip.addScaledVector(this.hookNormal.normalize().applyQuaternion(q),depth*.65);
            const speed = (d.worldVel?.length() ?? 0)+depth*.35/stepDt;
            if (speed > maxContactSpeed) {
              maxContactSpeed = speed;
              brushLink = n - 1;
              touchedHand = d.handSide ?? null;
            }
          }
        }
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
              brushLink = i;
              touchedHand = d.handSide ?? null;
            }
          }
        }
      }
    }

    let impact = 0, rattle = 0;
    for (let i = 0; i < n; i++) {
      const hit = this.contain(i, stepDt);
      if (hit > impact) { impact = hit; impactLink = i; }
      const velocity = this.tmpDir.subVectors(this.pos[i]!, this.prev[i]!);
      if (i) velocity.sub(this.pos[i-1]!).add(this.prev[i-1]!);
      const speed = velocity.length() / stepDt;
      if (speed > rattle) { rattle = speed; rattleLink = i; }
    }
    // Alternate length and contact constraints so the last solve cannot push links through masonry.
    for (let iter = 0; iter < (this.grabbedIndex === null ? 5 : 12); iter++) {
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
      for (let i = 0; i < n; i++) {
        const hit = this.contain(i, stepDt);
        if (hit > impact) { impact = hit; impactLink = i; }
      }
    }

    // 3b. Decoupled 1D damped torsional twist propagation (4 scalar substeps -> unconditionally stable).
    //     Top staple is fixed at 0; grabbed link follows wrist twist; lower links & hook follow crisply.
    const subDt = stepDt * 0.25;
    for (let sub = 0; sub < 4; sub++) {
      for (let i = 0; i < n; i++) {
        const cur = this.twist[i]!;
        let vel = this.twistVel[i]!;
        if (i === this.grabbedIndex) {
          const acc = (this.grabbedTwistTarget - cur) * 260 - vel * 26;
          vel += acc * subDt;
        } else {
          const upper = i === 0 ? 0 : this.twist[i - 1]!;
          const upperVel = i === 0 ? 0 : this.twistVel[i - 1]!;
          const lower = i === n - 1 ? cur : this.twist[i + 1]!;
          const lowerVel = i === n - 1 ? vel : this.twistVel[i + 1]!;
          const spring = ((upper - cur) + (lower - cur)) * 220;
          const relDamp = ((upperVel - vel) + (lowerVel - vel)) * 8.0;
          const acc = spring + relDamp - vel * 2.4;
          vel += acc * subDt;
        }
        this.twistVel[i] = vel;
      }
      for (let i = 0; i < n; i++) {
        this.twist[i] = THREE.MathUtils.clamp(
          this.twist[i]! + this.twistVel[i]! * subDt,
          -MAX_CHAIN_TWIST,
          MAX_CHAIN_TWIST
        );
        const spin = Math.abs(this.twistVel[i]!) * 0.04;
        if (spin > rattle) { rattle = spin; rattleLink = i; }
      }
    }

    // 4. Write local transforms back into `sockets.links[i]` (ChainRoot updates InstancedMesh)
    for (let i = 0; i < n; i++) {
      const p = this.pos[i]!;
      const parentPos = i === 0 ? this.tmpPrevLocal.copy(this.anchorLocal) : this.pos[i - 1]!;
      this.tmpDir.subVectors(p, parentPos);
      if (this.tmpDir.lengthSq() > 1e-6) {
        this.tmpDir.normalize();
        this.tmpQuat.setFromUnitVectors(DOWN, this.tmpDir)
          .multiply(this.tmpTwistQuat.setFromAxisAngle(UP, this.twist[i]!));
        this.links[i]!.quaternion.copy(this.tmpQuat);
      }
      this.links[i]!.position.copy(p);
    }

    return { maxContactSpeed, touchedHand, rattle, impact, tension: this.tension, impactLink, brushLink, rattleLink };
  }
}
