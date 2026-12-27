import * as THREE from "three";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { applyBoxWorldUvs } from "../graphics/wallKits.js";

export interface ElevatorUpdateResult {
  readonly progress: number;
  /** True once solid stone shaft walls completely enclose eye level (safe to hide lobby). */
  readonly shaftEnclosed: boolean;
  /** True once deep in lantern-only shaft (safe to mount real dungeon chamber behind shaft). */
  readonly revealDungeon: boolean;
  /** Normalized remaining top skylight brightness (1 at start -> 0 deep in shaft). */
  readonly skylightFactor: number;
  readonly finished: boolean;
}

const DESCENT_DURATION_SEC = 5.4;
const RING_COUNT = 12;
const RING_HEIGHT = 0.65;
const SHAFT_TOTAL_HEIGHT = RING_COUNT * RING_HEIGHT; // 7.8 m masonry shaft

function smootherstep(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Seamless physical elevator descent transitioning from the bright Passthrough Lobby
 * down into the dark subterranean Start Chamber with zero hard cuts:
 *
 * 1. (0.00..0.12) Iron lattice gates smoothly slide shut around the brass platform.
 * 2. (0.10..0.55) Heavy masonry shaft begins rising very slowly from floor level (quintic S-curve),
 *    physically carrying the bright skylight opening & cool overhead light upward out of sight.
 * 3. (0.55..0.72) Deep shaft — overhead skylight is 100% gone; ONLY the player's swinging
 *    brass lantern illuminates damp stone courses gliding upward outside the iron bars.
 * 4. (0.72..0.88) Bottom edge of the stone shaft lifts cleanly past eye level above the
 *    Start Chamber's vaulted ceiling, seamlessly revealing the real chamber walls behind it.
 * 5. (0.85..1.00) Arrival chime rings and iron gates slide smoothly up into the canopy.
 */
export class ElevatorRig {
  readonly root = new THREE.Group();

  private readonly cageGroup = new THREE.Group();
  private readonly gateGroup = new THREE.Group();
  private readonly shaftGroup = new THREE.Group();
  private readonly skylightGlowMat: THREE.MeshBasicMaterial;
  private readonly skylightLight: THREE.PointLight;
  private skylightCapMesh: THREE.Mesh | null = null;

  private active = false;
  private elapsed = 0;
  private ceilingHeight = 2.35;
  private totalTravel = SHAFT_TOTAL_HEIGHT + 2.8;

  constructor() {
    this.root.name = "elevator_rig_root";
    this.root.visible = false;
    this.root.add(this.cageGroup);
    this.root.add(this.gateGroup);
    this.root.add(this.shaftGroup);

    // Receding cool daylight/room-light pouring down from the shrinking top shaft opening
    this.skylightLight = new THREE.PointLight(0xdce8ff, 3.2, 8.0, 1.5);
    this.shaftGroup.add(this.skylightLight);

    this.skylightGlowMat = new THREE.MeshBasicMaterial({
      color: 0xdbe6f5,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      fog: false,
      depthWrite: false,
    });
  }

  get duration(): number {
    return DESCENT_DURATION_SEC;
  }

  start(
    worldCenter: THREE.Vector3,
    tileSize: number,
    ceilingHeight: number,
    mats: MaterialLibrary,
    rotationYaw = 0
  ): void {
    this.clearAll();
    this.ceilingHeight = ceilingHeight;
    // Account for +0.30 m vaulted start room ceiling so shaft bottom clears completely above it
    const vaultHeight = ceilingHeight + 0.35;
    this.totalTravel = SHAFT_TOTAL_HEIGHT + vaultHeight + 0.15;

    this.root.position.set(worldCenter.x, 0, worldCenter.z);
    this.root.rotation.y = rotationYaw;
    this.elapsed = 0;
    this.active = true;
    this.root.visible = true;

    const s = tileSize;
    const h = ceilingHeight;

    // --- 1. Stationary Iron & Brass Lift Cage (floor stays rock-solid for VR comfort) ---
    const floor = new THREE.Mesh(new THREE.BoxGeometry(s * 0.9, 0.032, s * 0.9), mats.ironGrate);
    floor.position.y = -0.016;
    this.cageGroup.add(floor);

    // Open-frame canopy rim so player can look UP through the cage at the receding shaft skylight!
    const rimT = 0.042;
    const rimSpan = s * 0.9;
    for (const side of [0, 1, 2, 3]) {
      const holder = new THREE.Group();
      holder.rotation.y = (side * Math.PI) / 2;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(rimSpan, 0.04, rimT), mats.ironGrate);
      bar.position.set(0, h - 0.02, -rimSpan / 2 + rimT / 2);
      holder.add(bar);
      this.cageGroup.add(holder);
    }

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, h, 8), mats.brass);
        rail.position.set(sx * s * 0.43, h / 2, sz * s * 0.43);
        this.cageGroup.add(rail);
      }
    }

    // --- 2. Sliding Iron Lattice Gates (close at start, retract cleanly upward at arrival) ---
    for (const side of [0, 1, 2, 3]) {
      const sideG = new THREE.Group();
      sideG.rotation.y = (side * Math.PI) / 2;
      for (let i = -1; i <= 1; i++) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, h * 0.88, 6), mats.ironGrate);
        bar.position.set(i * s * 0.21, h * 0.45, -s * 0.44);
        sideG.add(bar);
      }
      const cross = new THREE.Mesh(new THREE.BoxGeometry(s * 0.84, 0.022, 0.016), mats.brass);
      cross.position.set(0, h * 0.45, -s * 0.44);
      sideG.add(cross);
      this.gateGroup.add(sideG);
    }
    this.gateGroup.position.y = h * 0.92; // starts open before sliding shut

    // --- 3. Continuous 7.8 m Damp Masonry Shaft (sits at inner face +-0.465*s, zero z-fighting with +-0.5*s room walls!) ---
    const innerHalf = s * 0.468;
    const wallT = 0.024;
    const outerW = (innerHalf + wallT) * 2;
    for (let i = 0; i < RING_COUNT; i++) {
      // Built downward from local y = 0 (top rim of shaft) to y = -SHAFT_TOTAL_HEIGHT (bottom rim)
      const ringCenterY = -(i + 0.5) * RING_HEIGHT;
      const ring = new THREE.Group();
      ring.position.y = ringCenterY;

      for (const side of [0, 1, 2, 3]) {
        const wallGeo = applyBoxWorldUvs(
          new THREE.BoxGeometry(outerW, RING_HEIGHT, wallT),
          outerW,
          RING_HEIGHT,
          wallT,
          1.0,
          side * 0.37,
          i * RING_HEIGHT
        );
        const wall = new THREE.Mesh(wallGeo, mats.wallDamp);
        const holder = new THREE.Group();
        holder.rotation.y = (side * Math.PI) / 2;
        wall.position.set(0, 0, -innerHalf - wallT / 2);
        holder.add(wall);
        ring.add(holder);
      }
      this.shaftGroup.add(ring);
    }

    // Subtle glowing skylight opening plane right at the top rim (local y = 0.02) that fades as it recedes
    this.skylightGlowMat.opacity = 0.85;
    this.skylightCapMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(innerHalf * 2.02, innerHalf * 2.02),
      this.skylightGlowMat
    );
    this.skylightCapMesh.rotation.x = Math.PI / 2;
    this.skylightCapMesh.position.y = 0.02;
    this.shaftGroup.add(this.skylightCapMesh);

    this.skylightLight.position.set(0, 0.25, 0);
    this.skylightLight.intensity = 3.2;
    this.shaftGroup.position.y = 0; // Top rim starts right at floor level!
  }

  /** Advance seamless descent animation and return synchronized lighting/reveal milestones. */
  update(dt: number): ElevatorUpdateResult {
    if (!this.active) {
      return {
        progress: 1,
        shaftEnclosed: true,
        revealDungeon: true,
        skylightFactor: 0,
        finished: true,
      };
    }

    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / DESCENT_DURATION_SEC);

    // 1. Iron Gate Choreography: close smoothly (0..0.12), stay shut, retract up smoothly (0.85..1.0)
    const openHeight = this.ceilingHeight * 0.94;
    if (t < 0.12) {
      const closeK = smootherstep(t / 0.12);
      this.gateGroup.position.y = openHeight * (1 - closeK);
    } else if (t > 0.85) {
      const openK = smootherstep((t - 0.85) / 0.15);
      this.gateGroup.position.y = openHeight * openK;
    } else {
      this.gateGroup.position.y = 0;
    }

    // 2. Smooth Quintic Shaft Travel (starts VERY slowly at t = 0.10, peaks mid-shaft, eases to soft stop at t = 0.88)
    const moveU = Math.max(0, Math.min(1, (t - 0.1) / 0.78));
    const easedU = smootherstep(moveU);
    const shaftTopY = easedU * this.totalTravel;
    this.shaftGroup.position.y = shaftTopY;

    // 3. Receding Overhead Skylight Fade (bright near top opening, completely extinguished by t ~ 0.56)
    const skylightFactor = 1.0 - smootherstep((t - 0.18) / 0.38);
    this.skylightLight.intensity = 3.2 * skylightFactor * skylightFactor;
    if (this.skylightCapMesh) {
      // Only show the glowing sky cap once the shaft rim has risen above eye level so it never clips the room
      const capVisible = shaftTopY > 1.85 && skylightFactor > 0.02;
      this.skylightCapMesh.visible = capVisible;
      this.skylightGlowMat.opacity = 0.88 * skylightFactor;
    }

    // 4. Subtle mechanical cage vibration proportional to instantaneous shaft velocity
    const velProxy = Math.sin(moveU * Math.PI);
    const vib = velProxy * 0.0022;
    this.cageGroup.position.x = Math.sin(this.elapsed * 41) * vib;
    this.cageGroup.position.z = Math.cos(this.elapsed * 35) * vib;

    // Milestones:
    // - shaftEnclosed: top rim passed above ceilingHeight (solid stone encloses 360° view -> hide lobby cleanly)
    // - revealDungeon: deep in lantern-only darkness, well before shaft bottom reaches floor (mount real chamber!)
    const shaftEnclosed = shaftTopY >= this.ceilingHeight + 0.15;
    const revealDungeon = t >= 0.64;

    if (t >= 1) {
      this.active = false;
      this.root.visible = false;
      return {
        progress: 1,
        shaftEnclosed: true,
        revealDungeon: true,
        skylightFactor: 0,
        finished: true,
      };
    }

    return {
      progress: t,
      shaftEnclosed,
      revealDungeon,
      skylightFactor,
      finished: false,
    };
  }

  stop(): void {
    this.active = false;
    this.root.visible = false;
  }

  private clearAll(): void {
    for (const g of [this.cageGroup, this.gateGroup]) {
      while (g.children.length > 0) {
        const c = g.children.pop()!;
        c.traverse((obj) => {
          if (obj instanceof THREE.Mesh) obj.geometry.dispose();
        });
      }
    }
    // Keep skylightLight attached to shaftGroup while disposing old masonry rings & skylight cap
    for (const child of [...this.shaftGroup.children]) {
      if (child === this.skylightLight) continue;
      this.shaftGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
    }
    this.skylightCapMesh = null;
  }
}
