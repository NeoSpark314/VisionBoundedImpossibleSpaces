import * as THREE from "three";
import { GeometryBatcher } from "../generators/core/geometryBatcher.js";
import { buildLiftDeck } from "../generators/props/hero/liftDeck.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import {
  CABLEWAY_DURATION_SEC,
  CABLEWAY_LOWER_FLOOR,
  CABLEWAY_T_ENTER_LOWER,
  CABLEWAY_T_EXIT_UPPER,
  CABLEWAY_T_HOLD_WARMUP,
  CABLEWAY_UPPER_FLOOR,
  sampleCablewayPosition,
} from "../graphics/vista/liftCableway.js";
import { smootherstep } from "./elevatorRig.js";

export interface OpenAirLiftUpdate {
  readonly progress: number;
  /** Current 3D lift position in diorama-local space (`liftCableway.ts` spline). */
  readonly dioramaPos: THREE.Vector3;
  /** Vertical delta of Floor d's departing chamber (`0 -> +3.6 m` during Act 1 vertical drop). */
  readonly upperOffsetY: number;
  /** Vertical delta of Floor d+1's arriving chamber (`-3.6 m -> 0` during Act 3 vertical landing). */
  readonly lowerOffsetY: number;
  /** Remaining vertical distance (m) to Floor d+1 lock-in (`0` at finish). */
  readonly remainingM: number;
  /** True once Floor d has risen safely out of view behind the upper shaft collar. */
  readonly upperCleared: boolean;
  /** 0..1 visibility of the 360° Sunken Quarry Cistern (0 inside stone collars, 1 in open chasm). */
  readonly vistaAlpha: number;
  /** True once the lift enters Act 3's pure vertical receiving throat into Floor d+1. */
  readonly showLowerFloor: boolean;
  /** True once arrival deceleration finishes and the deck locks solidly at y = 0.000. */
  readonly finished: boolean;
  /** Mechanical rumble / winch + cable-trolley haptic intensity (0..0.38). */
  readonly rumbleStrength: number;
  /** True on the single frame the lower hydraulic brakes engage cleanly. */
  readonly arrivalCue: boolean;
}

/**
 * Physical 3-act Mid-Dungeon Quarry Cableway Vista Lift rig (zero artificial rotation, zero blackout).
 *
 * Rigidly synchronizes every visual piece in ONE unified 3D coordinate frame (defined in `liftCableway.ts`):
 * - `cageGroup` (stationary at `y = 0` under the player's physical feet): exact bolted oak
 *   `emitDeckFloor` deck, 4 corner oak guide stanchions, taut forged-iron suspension chains,
 *   and an overhead forged-iron cableway trolley yoke for rock-solid peripheral VR comfort.
 * - `upperCollarGroup` (tracks `CABLEWAY_UPPER_FLOOR - dioramaPos`): flush 4-sided upper stone
 *   under-floor throat + mouth cornice locked millimeter-for-millimeter to the diorama's Upper Bastion.
 * - `lowerCollarGroup` (tracks `CABLEWAY_LOWER_FLOOR - dioramaPos`): flush 4-sided lower stone
 *   receiving throat + mouth cornice locked millimeter-for-millimeter to the diorama's Lower Gatehouse
 *   and seating directly atop Floor d+1's open-ceiling `liftLanding` walls (`y = wallHeight + 1.5 m`).
 */
export class OpenAirLiftRig {
  readonly root = new THREE.Group();

  private readonly cageGroup = new THREE.Group();
  private readonly upperCollarGroup = new THREE.Group();
  private readonly lowerCollarGroup = new THREE.Group();
  private readonly posScratch = new THREE.Vector3();
  private readonly prevPosScratch = new THREE.Vector3();

  private active = false;
  private elapsed = 0;
  private arrivalFired = false;

  constructor() {
    this.root.name = "open_air_lift_rig_root";
    this.root.visible = false;
    this.root.add(this.cageGroup);
    this.root.add(this.upperCollarGroup);
    this.root.add(this.lowerCollarGroup);
  }

  get duration(): number {
    return CABLEWAY_DURATION_SEC;
  }

  get isActive(): boolean {
    return this.active;
  }

  /**
   * Build the exact-span lift cage + overhead trolley yoke + upper/lower stone shaft collars
   * aligned along `cablewayYaw` (so local +Z matches the diorama's forward cableway glide!).
   */
  start(
    worldCenter: THREE.Vector3,
    cablewayYaw: number,
    span: number,
    wallHeight: number,
    mats: MaterialLibrary
  ): void {
    this.clearAll();
    this.root.position.set(worldCenter.x, 0, worldCenter.z);
    this.root.rotation.y = cablewayYaw;
    this.cageGroup.position.set(0, 0, 0);

    // 1. Stationary Lift Cage (`y = 0`): bolted oak deck + chains + corner stanchions + overhead trolley yoke
    const deck = buildLiftDeck(mats, span, wallHeight + 0.35);
    this.cageGroup.add(deck);

    const cageBatch = new GeometryBatcher();
    const postInset = span * 0.5 - 0.036;
    const postH = 0.86;
    const shoeBase = 0.002;
    const shoeH = 0.034;
    const postShaftH = postH - shoeBase - shoeH;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        // Forged-iron base shoe seated cleanly at y = 0.002..0.036 (zero coplanar face with oak deck!)
        cageBatch.addBox(mats.ironGrate, {
          cx: sx * postInset,
          cy: shoeBase + shoeH * 0.5,
          cz: sz * postInset,
          sx: 0.068,
          sy: shoeH,
          sz: 0.068,
        });
        // Low corner oak guide stanchions rising cleanly atop the iron shoe (never obstructs any doorway!)
        cageBatch.addBox(mats.timberWood, {
          cx: sx * postInset,
          cy: shoeBase + shoeH + postShaftH * 0.5,
          cz: sz * postInset,
          sx: 0.056,
          sy: postShaftH,
          sz: 0.056,
          alignVToLongest: true,
        });
        // Forged-iron collar cap seated cleanly atop the oak post
        cageBatch.addBox(mats.ironGrate, {
          cx: sx * postInset,
          cy: postH + 0.012,
          cz: sz * postInset,
          sx: 0.068,
          sy: 0.024,
          sz: 0.068,
        });
      }
    }

    // Overhead forged-iron cableway trolley yoke & twin sheave blocks riding along the overhead cables
    // (`y = wallHeight + 0.24 m`, giving peripheral vision a grounded stationary cockpit frame in VR!)
    const yokeY = Math.max(2.26, wallHeight + 0.16);
    const yokeHalfX = Math.max(0.42, span * 0.5 - 0.04);
    cageBatch.addBox(mats.ironGrate, {
      cx: 0,
      cy: yokeY,
      cz: 0,
      sx: yokeHalfX * 2 + 0.06,
      sy: 0.055,
      sz: 0.072,
    });
    for (const sx of [-1, 1]) {
      // Twin fore-and-aft cable trolley carriages clamping onto the overhead haulage cables at x = ±0.42
      cageBatch.addBox(mats.ironGrate, {
        cx: sx * 0.42,
        cy: yokeY + 0.13,
        cz: 0,
        sx: 0.072,
        sy: 0.20,
        sz: 0.44,
      });
    }
    cageBatch.flushToGroup(this.cageGroup);

    // Helper: butt-jointed 4-sided masonry shaft collar (zero coplanar corner faces!)
    const innerHalf = span * 0.5 + 0.006;
    const wallThick = 0.065;
    const emitCollar = (
      target: GeometryBatcher,
      yBottom: number,
      yTop: number,
      mat: THREE.Material,
      extraThick = 0
    ) => {
      const h = yTop - yBottom;
      const cy = (yBottom + yTop) * 0.5;
      const t = wallThick + extraThick;
      for (let side = 0; side < 4; side++) {
        const capCorners = side % 2 === 0;
        target.withTransform((side * Math.PI) / 2, 0, 0, 0, () => {
          target.addBox(mat, {
            cx: 0,
            cy,
            cz: -innerHalf - t * 0.5,
            sx: capCorners ? 2 * (innerHalf + t) : 2 * innerHalf,
            sy: h,
            sz: t,
            uvPhaseX: side * 0.37,
          });
        });
      }
    };

    // 2. Upper Departure Under-Floor Collar (`y = -3.4 .. 0.0 m`) + carved mouth cornice (`-3.64 .. -3.40 m`)
    const upperBatch = new GeometryBatcher();
    emitCollar(upperBatch, -3.4, 0.0, mats.wallDamp);
    emitCollar(upperBatch, -3.64, -3.4, mats.trimStone, 0.055);
    upperBatch.flushToGroup(this.upperCollarGroup);
    this.upperCollarGroup.position.set(0, 0, 0);

    // 3. Lower Arrival Receiving Well (`y = 0.0 .. 3.40 m`) + carved mouth lip (`3.40 .. 3.64 m`)
    //    seated flush with the Lower Gatehouse floor (`CABLEWAY_LOWER_MOUTH.y = LOWER_FLOOR.y + 3.6 m`),
    //    so it stays strictly BELOW the incoming Act 2 glide path and never blocks the archway approach!
    const lowerBatch = new GeometryBatcher();
    emitCollar(lowerBatch, 0.0, 3.4, mats.wallDamp);
    emitCollar(lowerBatch, 3.4, 3.64, mats.trimStone, 0.055);
    lowerBatch.flushToGroup(this.lowerCollarGroup);
    this.lowerCollarGroup.position.subVectors(CABLEWAY_LOWER_FLOOR, CABLEWAY_UPPER_FLOOR);
    this.lowerCollarGroup.visible = true;

    this.elapsed = 0;
    this.arrivalFired = false;
    this.active = true;
    this.root.visible = true;
  }

  /** Advance the 3-act vertical -> diagonal cableway -> vertical ride cleanly with zero rotation. */
  update(dt: number, readyToLand: boolean): OpenAirLiftUpdate {
    if (!this.active) {
      return {
        progress: 1,
        dioramaPos: CABLEWAY_LOWER_FLOOR.clone(),
        upperOffsetY: CABLEWAY_UPPER_FLOOR.y - CABLEWAY_LOWER_FLOOR.y,
        lowerOffsetY: 0,
        remainingM: 0,
        upperCleared: true,
        vistaAlpha: 0,
        showLowerFloor: true,
        finished: true,
        rumbleStrength: 0,
        arrivalCue: false,
      };
    }

    this.elapsed += dt;
    // If Floor d+1 warmup is still draining on a slower headset, gently hold right inside
    // the open chasm before entering the Lower Gatehouse throat (`CABLEWAY_T_HOLD_WARMUP = 0.72`).
    if (!readyToLand) {
      this.elapsed = Math.min(this.elapsed, CABLEWAY_T_HOLD_WARMUP * CABLEWAY_DURATION_SEC);
    }

    const progress = Math.min(1, this.elapsed / CABLEWAY_DURATION_SEC);
    sampleCablewayPosition(progress, this.posScratch);
    sampleCablewayPosition(Math.max(0, progress - 0.01), this.prevPosScratch);

    // Rigidly position both stone shaft collars in exact lockstep with the diorama stations!
    const ux = CABLEWAY_UPPER_FLOOR.x - this.posScratch.x;
    const uy = CABLEWAY_UPPER_FLOOR.y - this.posScratch.y;
    const uz = CABLEWAY_UPPER_FLOOR.z - this.posScratch.z;
    this.upperCollarGroup.position.set(ux, uy, uz);

    const lx = CABLEWAY_LOWER_FLOOR.x - this.posScratch.x;
    const ly = CABLEWAY_LOWER_FLOOR.y - this.posScratch.y;
    const lz = CABLEWAY_LOWER_FLOOR.z - this.posScratch.z;
    this.lowerCollarGroup.position.set(lx, ly, lz);

    // Smoothly reveal the 360° Sunken Quarry Cistern as the lift drops below the Upper Bastion mouth,
    // and smoothly seal it strictly inside the Lower Gatehouse throat before Floor d+1 walls appear!
    const openIn = smootherstep((progress - 0.16) / 0.06);
    const closeOut = 1 - smootherstep((progress - 0.74) / 0.05);
    const vistaAlpha = Math.max(0, Math.min(1, openIn * closeOut));

    const upperCleared = progress >= CABLEWAY_T_EXIT_UPPER + 0.015;
    const showLowerFloor = readyToLand && progress >= CABLEWAY_T_ENTER_LOWER;
    // Once Floor d+1's real `liftLanding` stone chamber mounts at the lower mouth, hide the
    // receiving well sleeve so Floor d+1's open exit doorway stays 100% unobstructed.
    this.lowerCollarGroup.visible = !showLowerFloor;
    const remainingM = Math.max(0, this.posScratch.y - CABLEWAY_LOWER_FLOOR.y);

    // Tactile winch + overhead cableway trolley vibration & breakaway/docking haptics
    const speedM = this.posScratch.distanceTo(this.prevPosScratch) / Math.max(0.01 * CABLEWAY_DURATION_SEC, 1e-4);
    const speedNorm = Math.min(1, speedM / 3.2);
    const startClunk = progress >= 0.04 && progress <= 0.09 ? 0.34 : 0;
    const dockClunk = progress >= 0.77 && progress <= 0.82 ? 0.22 : 0;
    const endBrake = progress >= 0.94 && progress < 1.0 ? 0.26 : 0;
    const vib = speedNorm * 0.0012 + startClunk * 0.0022 + dockClunk * 0.0015 + endBrake * 0.0016;
    this.cageGroup.position.x = Math.sin(this.elapsed * 41) * vib;
    this.cageGroup.position.z = Math.cos(this.elapsed * 35) * vib;
    const rumbleStrength = Math.min(0.36, startClunk + dockClunk + endBrake + speedNorm * 0.10);

    let arrivalCue = false;
    if (!this.arrivalFired && progress >= 0.96) {
      this.arrivalFired = true;
      arrivalCue = true;
    }

    const finished = progress >= 1;
    if (finished) {
      this.cageGroup.position.set(0, 0, 0);
      this.active = false;
      this.root.visible = false;
    }

    return {
      progress,
      dioramaPos: this.posScratch.clone(),
      upperOffsetY: uy,
      lowerOffsetY: ly,
      remainingM,
      upperCleared,
      vistaAlpha,
      showLowerFloor,
      finished,
      rumbleStrength,
      arrivalCue,
    };
  }

  stop(): void {
    this.active = false;
    this.root.visible = false;
    this.clearAll();
  }

  private clearAll(): void {
    for (const grp of [this.cageGroup, this.upperCollarGroup, this.lowerCollarGroup]) {
      for (const child of [...grp.children]) {
        grp.remove(child);
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh) obj.geometry.dispose();
        });
      }
    }
  }
}
