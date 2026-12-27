import * as THREE from "three";
import { applyBoxWorldUvs } from "../generators/core/uvTools.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { THEME } from "../ui/theme.js";

export interface ElevatorUpdateResult {
  readonly progress: number;
  /** Current world height (m) of the top real-world pit rim rising around the player. */
  readonly shaftTopY: number;
  /** Normalized 0..1 passthrough/aperture darkening (strictly 0 while real room stays visible above rim). */
  readonly passthroughFade: number;
  /** True once solid stone shaft walls completely enclose eye level (safe to hide lobby floor/plaque). */
  readonly shaftEnclosed: boolean;
  /** True once deep in lantern-only shaft (safe to mount real dungeon chamber behind shaft). */
  readonly revealDungeon: boolean;
  /** Normalized remaining top skylight brightness (1 at start -> 0 deep in shaft). */
  readonly skylightFactor: number;
  /** Subtle mechanical winch haptic rumble strength (0..0.35). */
  readonly rumbleStrength: number;
  readonly finished: boolean;
}

const DESCENT_DURATION_SEC = 7.6;
const RING_COUNT = 13;
const RING_HEIGHT = 0.7;
const SHAFT_TOTAL_HEIGHT = RING_COUNT * RING_HEIGHT; // 9.1 m rich parallax shaft

function smootherstep(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Deliberate slow-breakaway vertical travel curve (`0..1 -> 0..1`):
 * Starts noticeably slower than symmetric smootherstep so the real-world floor pit collar
 * creeps past knees -> waist -> eye level over ~2.3 seconds before smoothly building into
 * exhilarating mid-shaft vection and a heavy mechanical brake stop.
 */
export function computeElevatorTravelFraction(moveU: number): number {
  const u = Math.max(0, Math.min(1, moveU));
  return smootherstep(Math.pow(u, 1.24));
}

/**
 * High-vection physical elevator descent transitioning from the live Passthrough room
 * down through a stone floor pit into the dark subterranean Start Chamber:
 *
 * 1. (0.00..0.13) Engage & Lock: Brass pedestal latches down, iron safety gates close cleanly.
 * 2. (0.13..0.40) Slow Breakaway from Real World: Heavy beveled stone pit collar creeps slowly
 *    up from floor level past knees, waist, and eyes while live AR passthrough stays 100% open
 *    above the rising stone rim — physically occluding your real room from the floor up!
 * 3. (0.40..0.72) Steady Deep Shaft Descent: Rhythmic timber cross-beams, riveted iron corner
 *    guide rails/rungs, counterweight rods, and upward-drifting lantern dust motes stream past
 *    your peripheral vision while the distant living-room pit opening shrinks & darkens overhead.
 * 4. (0.72..0.88) Heavy Brake & Vault Reveal: Bottom stone arch collar lifts smoothly past eye
 *    level into the vaulted Start Chamber ceiling, revealing the real dungeon walls all around.
 * 5. (0.87..1.00) Arrival: Brass bell chimes, iron gates retract, and pedestal sinks away cleanly.
 */
export class ElevatorRig {
  readonly root = new THREE.Group();

  private readonly cageGroup = new THREE.Group();
  private readonly gateGroup = new THREE.Group();
  private readonly shaftGroup = new THREE.Group();
  private readonly ridingPedestalGroup = new THREE.Group();
  private readonly skylightGlowMat: THREE.MeshBasicMaterial;
  private readonly skylightLight: THREE.PointLight;
  private readonly dustMat: THREE.PointsMaterial;
  private skylightCapMesh: THREE.Mesh | null = null;

  private active = false;
  private elapsed = 0;
  private ceilingHeight = 2.35;
  private totalTravel = SHAFT_TOTAL_HEIGHT + 2.85;

  constructor() {
    this.root.name = "elevator_rig_root";
    this.root.visible = false;
    this.root.add(this.cageGroup);
    this.root.add(this.gateGroup);
    this.root.add(this.shaftGroup);
    this.cageGroup.add(this.ridingPedestalGroup);

    // Receding cool room/daylight pouring down from the shrinking overhead pit opening
    this.skylightLight = new THREE.PointLight(0xdce8ff, 3.0, 9.5, 1.45);
    this.shaftGroup.add(this.skylightLight);

    this.skylightGlowMat = new THREE.MeshBasicMaterial({
      color: 0xdbe6f5,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      fog: false,
      depthWrite: false,
    });

    this.dustMat = new THREE.PointsMaterial({
      color: 0xf4dca8,
      size: 0.014,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      sizeAttenuation: true,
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
    rotationYaw = 0,
    openLocalYaw = 0
  ): void {
    this.clearAll();
    this.ceilingHeight = ceilingHeight;
    // Account for +0.30 m vaulted start room ceiling so shaft bottom clears cleanly above it
    const vaultHeight = ceilingHeight + 0.42;
    this.totalTravel = SHAFT_TOTAL_HEIGHT + vaultHeight + 0.18;

    this.root.position.set(worldCenter.x, 0, worldCenter.z);
    this.root.rotation.y = rotationYaw;
    this.elapsed = 0;
    this.active = true;
    this.root.visible = true;

    const s = tileSize;
    const h = ceilingHeight;

    // --- 1. Stationary Iron & Brass Lift Cage (floor stays rock-solid for VR comfort) ---
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(s * 0.45, s * 0.47, 0.03, 8),
      mats.ironGrate
    );
    floor.rotation.y = Math.PI / 8;
    floor.position.y = -0.015;
    this.cageGroup.add(floor);

    const floorRim = new THREE.Mesh(
      new THREE.CylinderGeometry(s * 0.485, s * 0.5, 0.018, 8),
      mats.brass
    );
    floorRim.rotation.y = Math.PI / 8;
    floorRim.position.y = -0.009;
    this.cageGroup.add(floorRim);

    // Open-frame canopy rim so player can look straight UP at their receding living room ceiling!
    const rimT = 0.044;
    const rimSpan = s * 0.9;
    for (const side of [0, 1, 2, 3]) {
      const holder = new THREE.Group();
      holder.rotation.y = (side * Math.PI) / 2;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(rimSpan, 0.042, rimT), mats.ironGrate);
      bar.position.set(0, h - 0.02, -rimSpan / 2 + rimT / 2);
      holder.add(bar);
      this.cageGroup.add(holder);
    }

    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, h, 8), mats.brass);
        rail.position.set(sx * s * 0.43, h / 2, sz * s * 0.43);
        this.cageGroup.add(rail);
      }
    }

    // Grounded riding pedestal silhouette (matches Lobby pedestal pose, retracts smoothly on arrival)
    this.buildRidingPedestal(s, openLocalYaw, mats);

    // --- 2. Sliding Iron Lattice Gates (close smoothly at start, retract upward on arrival) ---
    for (const side of [0, 1, 2, 3]) {
      const sideG = new THREE.Group();
      sideG.rotation.y = (side * Math.PI) / 2;
      for (let i = -1; i <= 1; i++) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, h * 0.88, 6), mats.ironGrate);
        bar.position.set(i * s * 0.21, h * 0.45, -s * 0.438);
        sideG.add(bar);
      }
      const crossMid = new THREE.Mesh(new THREE.BoxGeometry(s * 0.84, 0.022, 0.016), mats.brass);
      crossMid.position.set(0, h * 0.46, -s * 0.438);
      sideG.add(crossMid);
      const crossLow = new THREE.Mesh(new THREE.BoxGeometry(s * 0.84, 0.018, 0.014), mats.ironGrate);
      crossLow.position.set(0, h * 0.16, -s * 0.438);
      sideG.add(crossLow);
      this.gateGroup.add(sideG);
    }
    this.gateGroup.position.y = h * 0.94; // starts open before latching shut

    // --- 3. High-Vection 9.1 m Masonry Shaft with Timber Cross-Beams, Guide Rungs & Pit Collar ---
    const innerHalf = s * 0.472;
    const wallT = 0.026;
    const outerW = (innerHalf + wallT) * 2;

    // 3a. Heavy Real-World Floor Pit Collar right at top rim (y = 0)
    const collarH = 0.075;
    const collarThick = 0.075;
    const collarSpan = (innerHalf + collarThick) * 2;
    for (const side of [0, 1, 2, 3]) {
      const holder = new THREE.Group();
      holder.rotation.y = (side * Math.PI) / 2;
      const curbGeo = applyBoxWorldUvs(
        new THREE.BoxGeometry(collarSpan, collarH, collarThick),
        collarSpan,
        collarH,
        collarThick,
        1.0,
        side * 0.25,
        0
      );
      const curb = new THREE.Mesh(curbGeo, mats.trimStone);
      curb.position.set(0, -collarH * 0.42, -innerHalf - collarThick * 0.45);
      holder.add(curb);

      const ironLip = new THREE.Mesh(
        new THREE.BoxGeometry(innerHalf * 2.02, 0.018, 0.024),
        mats.brass
      );
      ironLip.position.set(0, 0.004, -innerHalf - 0.004);
      holder.add(ironLip);
      this.shaftGroup.add(holder);
    }

    // 3b. Stacked Masonry Shaft Rings + Rhythmic Horizontal Timber Cross-Beams
    for (let i = 0; i < RING_COUNT; i++) {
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
        wall.position.set(0, 0, -innerHalf - wallT * 0.5);
        holder.add(wall);

        // Strong horizontal timber cross-beam landmark every ring (0.70 m pitch)
        const beamH = 0.062;
        const beamD = 0.026;
        const beamGeo = applyBoxWorldUvs(
          new THREE.BoxGeometry(innerHalf * 1.98, beamH, beamD),
          innerHalf * 1.98,
          beamH,
          beamD,
          1.0,
          side * 0.2,
          i * 0.5
        );
        const beam = new THREE.Mesh(beamGeo, mats.timberWood);
        beam.position.set(0, RING_HEIGHT * 0.5 - beamH * 0.5, -innerHalf + beamD * 0.45);
        holder.add(beam);

        // Bolted wrought-iron strap plate at beam center on alternating rings
        if ((i + side) % 2 === 0) {
          const strap = new THREE.Mesh(new THREE.BoxGeometry(0.055, beamH + 0.012, beamD + 0.008), mats.ironGrate);
          strap.position.set(0, RING_HEIGHT * 0.5 - beamH * 0.5, -innerHalf + beamD * 0.48);
          holder.add(strap);
        }

        ring.add(holder);
      }
      this.shaftGroup.add(ring);
    }

    // 3c. High-Frequency Peripheral Optic Flow: 4 Riveted Iron Guide Rails + Ratchet Rungs (every 17.5 cm)
    const rungStep = 0.175;
    const rungCount = Math.floor(SHAFT_TOTAL_HEIGHT / rungStep);
    const rungGeo = new THREE.BoxGeometry(0.042, 0.012, 0.014);
    const railPos = innerHalf - 0.014;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const track = new THREE.Mesh(
          new THREE.BoxGeometry(0.018, SHAFT_TOTAL_HEIGHT, 0.018),
          mats.ironGrate
        );
        track.position.set(sx * railPos, -SHAFT_TOTAL_HEIGHT * 0.5, sz * railPos);
        this.shaftGroup.add(track);
      }
    }
    // Instanced ratchet rungs along all 4 corner tracks (1 draw call for all ~200 rungs!)
    const instRungs = new THREE.InstancedMesh(rungGeo, mats.brass, rungCount * 4);
    const dummy = new THREE.Object3D();
    let idx = 0;
    const cornerSigns: readonly [number, number, number][] = [
      [-1, -1, Math.PI / 4],
      [1, -1, -Math.PI / 4],
      [1, 1, Math.PI / 4],
      [-1, 1, -Math.PI / 4],
    ];
    for (let r = 0; r < rungCount; r++) {
      const y = -(r + 0.5) * rungStep;
      for (const [sx, sz, rotY] of cornerSigns) {
        dummy.position.set(sx * (railPos - 0.008), y, sz * (railPos - 0.008));
        dummy.rotation.set(0, rotY, 0);
        dummy.updateMatrix();
        instRungs.setMatrixAt(idx++, dummy.matrix);
      }
    }
    instRungs.instanceMatrix.needsUpdate = true;
    this.shaftGroup.add(instRungs);

    // 3d. Bottom Vault Transition Arch Collar at y = -SHAFT_TOTAL_HEIGHT
    for (const side of [0, 1, 2, 3]) {
      const holder = new THREE.Group();
      holder.rotation.y = (side * Math.PI) / 2;
      const archTrim = new THREE.Mesh(
        new THREE.BoxGeometry(innerHalf * 2.02, 0.08, 0.038),
        mats.trimStone
      );
      archTrim.position.set(0, -SHAFT_TOTAL_HEIGHT + 0.04, -innerHalf + 0.008);
      holder.add(archTrim);
      this.shaftGroup.add(holder);
    }

    // 3e. Upward-Drifting Dust Motes anchored inside the shaft (stationery in earth -> rise past eyes!)
    const dustCount = 260;
    const dustPos = new Float32Array(dustCount * 3);
    let seed = 1337;
    const rand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const dustSpan = innerHalf * 0.88;
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (rand() * 2 - 1) * dustSpan;
      dustPos[i * 3 + 1] = -rand() * SHAFT_TOTAL_HEIGHT;
      dustPos[i * 3 + 2] = (rand() * 2 - 1) * dustSpan;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
    const dustPoints = new THREE.Points(dustGeo, this.dustMat);
    this.shaftGroup.add(dustPoints);

    // Subtle soft sky-cap plane ONLY fading in high overhead once AR passthrough closes out
    this.skylightGlowMat.opacity = 0.0;
    this.skylightCapMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(innerHalf * 2.02, innerHalf * 2.02),
      this.skylightGlowMat
    );
    this.skylightCapMesh.rotation.x = Math.PI / 2;
    this.skylightCapMesh.position.y = 0.01;
    this.skylightCapMesh.visible = false;
    this.shaftGroup.add(this.skylightCapMesh);

    this.skylightLight.position.set(0, 0.35, 0);
    this.skylightLight.intensity = 3.0;
    this.shaftGroup.position.y = 0; // Top pit collar begins flush at your real living-room floor!
  }

  /** Advance seamless descent animation and return synchronized lighting/vection milestones. */
  update(dt: number): ElevatorUpdateResult {
    if (!this.active) {
      return {
        progress: 1,
        shaftTopY: this.totalTravel,
        passthroughFade: 1,
        shaftEnclosed: true,
        revealDungeon: true,
        skylightFactor: 0,
        rumbleStrength: 0,
        finished: true,
      };
    }

    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / DESCENT_DURATION_SEC);

    // 1. Iron Gate & Riding Pedestal Choreography
    const openHeight = this.ceilingHeight * 0.94;
    if (t < 0.13) {
      const closeK = smootherstep(t / 0.13);
      this.gateGroup.position.y = openHeight * (1 - closeK);
      this.ridingPedestalGroup.position.y = 0;
    } else if (t > 0.87) {
      const openK = smootherstep((t - 0.87) / 0.13);
      this.gateGroup.position.y = openHeight * openK;
      // Smoothly retract the pedestal down below floor level as gates open into the Start Chamber
      this.ridingPedestalGroup.position.y = -openK * 1.1;
    } else {
      this.gateGroup.position.y = 0;
      this.ridingPedestalGroup.position.y = 0;
    }

    // 2. Deliberate Slow-Breakaway Shaft Travel (t = 0.13 .. 0.88)
    const moveU = Math.max(0, Math.min(1, (t - 0.13) / 0.75));
    const easedU = computeElevatorTravelFraction(moveU);
    const shaftTopY = easedU * this.totalTravel;
    this.shaftGroup.position.y = shaftTopY;

    // 3. True Passthrough Floor-Pit Occlusion:
    // Keep AR passthrough 100% live (passthroughFade = 0) while the rising pit collar climbs
    // past knees, waist, and eyes up to 2.5 m so the player literally sees their real room rise
    // out through the shrinking square shaft above them! Only darken the distant top aperture
    // once shaftTopY climbs between 2.5 m and 5.2 m.
    const passthroughFade = smootherstep((shaftTopY - 2.5) / 2.7);
    const skylightFactor = 1.0 - smootherstep((shaftTopY - 2.2) / 3.8);
    this.skylightLight.intensity = 3.0 * skylightFactor * skylightFactor;
    if (this.skylightCapMesh) {
      const capOp = passthroughFade * skylightFactor * 0.75;
      this.skylightCapMesh.visible = shaftTopY > 2.35 && capOp > 0.015;
      this.skylightGlowMat.opacity = capOp;
    }

    // 4. Subtle mechanical cage vibration & haptic rumble scaled to winch engagement + velocity
    const prevU = Math.max(0, moveU - 0.01);
    const velProxy = Math.min(1, (easedU - computeElevatorTravelFraction(prevU)) * 45);
    const startClunk = t >= 0.11 && t <= 0.17 ? 0.32 : 0;
    const vib = (velProxy * 0.0019 + startClunk * 0.0025);
    this.cageGroup.position.x = Math.sin(this.elapsed * 43) * vib;
    this.cageGroup.position.z = Math.cos(this.elapsed * 37) * vib;
    const rumbleStrength = Math.min(0.35, startClunk + velProxy * 0.14);

    // Milestones:
    // - shaftEnclosed: top pit rim cleared above ceilingHeight (solid stone surrounds 360° -> hide Lobby)
    // - revealDungeon: deep in lantern-only darkness, well before shaft bottom lifts past floor
    const shaftEnclosed = shaftTopY >= this.ceilingHeight + 0.18;
    const revealDungeon = t >= 0.66;

    if (t >= 1) {
      this.active = false;
      this.root.visible = false;
      return {
        progress: 1,
        shaftTopY: this.totalTravel,
        passthroughFade: 1,
        shaftEnclosed: true,
        revealDungeon: true,
        skylightFactor: 0,
        rumbleStrength: 0,
        finished: true,
      };
    }

    return {
      progress: t,
      shaftTopY,
      passthroughFade,
      shaftEnclosed,
      revealDungeon,
      skylightFactor,
      rumbleStrength,
      finished: false,
    };
  }

  stop(): void {
    this.active = false;
    this.root.visible = false;
  }

  private buildRidingPedestal(tileSize: number, openYaw: number, mats: MaterialLibrary): void {
    const fwdDist = Math.min(0.28, tileSize * 0.42);
    const rightDist = Math.min(0.14, tileSize * 0.21);
    const px = Math.sin(openYaw) * fwdDist + Math.cos(openYaw) * rightDist;
    const pz = -Math.cos(openYaw) * fwdDist + Math.sin(openYaw) * rightDist;

    const ped = new THREE.Group();
    ped.position.set(px, 0, pz);
    ped.rotation.y = Math.atan2(-px, -pz);

    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.056, 0.82, 8), mats.ironGrate);
    col.position.y = 0.41;
    ped.add(col);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.052, 0.09, 8), mats.brass);
    cap.position.y = 0.86;
    ped.add(cap);

    const glowMat = new THREE.MeshBasicMaterial({ color: THEME.hex.amberGlow, fog: false });
    const latchedBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.052, 0.012, 14), glowMat);
    latchedBtn.position.set(0, 0.915, 0.005);
    latchedBtn.rotation.x = 0.34;
    ped.add(latchedBtn);

    this.ridingPedestalGroup.position.y = 0;
    this.ridingPedestalGroup.add(ped);
  }

  private clearAll(): void {
    for (const g of [this.gateGroup, this.ridingPedestalGroup]) {
      while (g.children.length > 0) {
        const c = g.children.pop()!;
        c.traverse((obj) => {
          if (obj instanceof THREE.Mesh) obj.geometry.dispose();
        });
      }
    }
    for (const child of [...this.cageGroup.children]) {
      if (child === this.ridingPedestalGroup) continue;
      this.cageGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
      });
    }
    for (const child of [...this.shaftGroup.children]) {
      if (child === this.skylightLight) continue;
      this.shaftGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) obj.geometry.dispose();
      });
    }
    this.skylightCapMesh = null;
  }
}
