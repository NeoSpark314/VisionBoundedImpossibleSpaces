import * as THREE from "three";
import { GeometryBatcher } from "../generators/core/geometryBatcher.js";
import { buildLiftDeck } from "../generators/props/hero/liftDeck.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { smootherstep } from "./elevatorRig.js";

export const OPEN_AIR_LIFT_DURATION_SEC = 11.2;
export const OPEN_AIR_LIFT_TRAVEL_M = 22.0;

/**
 * Smooth, zero-rotation vertical travel curve for the Mid-Dungeon Open-Air Vista Lift:
 * - `0.00..0.07`: mechanical brake release clunk & winch engagement (travel = 0)
 * - `0.07..0.24`: smooth breakaway acceleration through the upper stone vault collar
 * - `0.24..0.76`: steady ~2.3 m/s cruise through the 360° Sunken Quarry Cistern
 * - `0.76..1.00`: long, grounded hydraulic deceleration into the real Floor d+1 chamber
 */
export function computeOpenAirTravelFraction(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  if (u <= 0.07) return 0;
  const s = (u - 0.07) / 0.93;
  // Blend gentle cubic-ease endpoints with a steady linear mid-cruise (0.38 linear + 0.62 smootherstep)
  return 0.34 * s + 0.66 * smootherstep(s);
}

export interface OpenAirLiftUpdate {
  readonly progress: number;
  readonly travelM: number;
  readonly remainingM: number;
  /** True once Floor d has risen safely out of view behind the upper shaft collar (`travel >= 4.2 m`). */
  readonly upperCleared: boolean;
  /** 0..1 visibility of the 360° Sunken Quarry Cistern (0 inside stone collars, 1 in open chasm). */
  readonly vistaAlpha: number;
  /** True once the lift is descending through the lower throat into Floor d+1 (`travel >= 18.4 m`). */
  readonly showLowerFloor: boolean;
  /** True once arrival deceleration finishes and the deck locks solidly at y = 0.000. */
  readonly finished: boolean;
  /** Mechanical rumble / winch haptic intensity (0..0.38). */
  readonly rumbleStrength: number;
  /** True on the single frame the lower hydraulic brakes engage cleanly. */
  readonly arrivalCue: boolean;
}

/**
 * Physical 3-act Mid-Dungeon Open-Air Vista Lift rig (zero artificial rotation, zero blackout).
 *
 * - `cageGroup` stays stationary at `y = 0` under the player's physical feet: exact bolted oak
 *   `emitDeckFloor` deck, corner timber guide stanchions, and taut forged-iron suspension chains
 *   lit live by the player's handheld lantern.
 * - `shaftGroup` climbs smoothly upward (`0 -> 22.0 m`):
 *   1. Upper under-floor stone collar (`-3.4..0 m`) + overhanging stone mouth arch.
 *   2. Continuous 22 m carved limestone corner guide-column + iron guide-rail scrolling right
 *      beside the lantern through the open 360° Sunken Quarry Cistern.
 *   3. Lower stone throat mouth + masonry shaft walls seating flush right atop Floor d+1's
 *      open-ceiling `liftLanding` walls (`y = wallHeight + 1.5 m`).
 */
export class OpenAirLiftRig {
  readonly root = new THREE.Group();

  private readonly cageGroup = new THREE.Group();
  private readonly shaftGroup = new THREE.Group();
  private active = false;
  private elapsed = 0;
  private arrivalFired = false;

  constructor() {
    this.root.name = "open_air_lift_rig_root";
    this.root.visible = false;
    this.root.add(this.cageGroup);
    this.root.add(this.shaftGroup);
  }

  get duration(): number {
    return OPEN_AIR_LIFT_DURATION_SEC;
  }

  get totalTravel(): number {
    return OPEN_AIR_LIFT_TRAVEL_M;
  }

  get isActive(): boolean {
    return this.active;
  }

  /**
   * Build the exact-span lift cage + 22 m open-air masonry shaft & guide-column and start descent.
   * All materials use `MaterialLibrary` (lantern-lit, zero lights, zero emissive, zero coplanar overlaps).
   */
  start(
    worldCenter: THREE.Vector3,
    rotationYaw: number,
    span: number,
    wallHeight: number,
    mats: MaterialLibrary
  ): void {
    this.clearAll();
    this.root.position.set(worldCenter.x, 0, worldCenter.z);
    this.root.rotation.y = rotationYaw;
    this.shaftGroup.position.set(0, 0, 0);
    this.cageGroup.position.set(0, 0, 0);

    // 1. Stationary Lift Cage (`y = 0`): exact bolted oak deck + suspension chains + corner stanchions
    const deck = buildLiftDeck(mats, span, wallHeight + 2.4);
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
    cageBatch.flushToGroup(this.cageGroup);

    // 2. Moving Shaft Architecture (`shaftGroup`, climbs y = 0 -> OPEN_AIR_LIFT_TRAVEL_M)
    const innerHalf = span * 0.5 + 0.006;
    const wallThick = 0.065;
    const shaftBatch = new GeometryBatcher();

    // Helper: butt-jointed 4-sided masonry shaft collar (zero coplanar corner faces!)
    const emitCollar = (yBottom: number, yTop: number, mat: THREE.Material, extraThick = 0) => {
      const h = yTop - yBottom;
      const cy = (yBottom + yTop) * 0.5;
      const t = wallThick + extraThick;
      for (let side = 0; side < 4; side++) {
        const capCorners = side % 2 === 0;
        shaftBatch.withTransform((side * Math.PI) / 2, 0, 0, 0, () => {
          shaftBatch.addBox(mat, {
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

    // 2a. Upper Departure Under-Floor Collar (`y = -3.4 .. 0.0 m`) + rugged stone mouth cornice (`-3.64 .. -3.40 m`)
    emitCollar(-3.4, 0.0, mats.wallDamp);
    emitCollar(-3.64, -3.4, mats.trimStone, 0.055);

    // 2b. Continuous Carved Limestone Guide-Column + Forged Iron Guide-Rail outside NW corner
    //     Sits strictly clear of both stone collars (`innerHalf + wallThick + 0.06`) for zero coplanar faces,
    //     providing crisp near-field stereo vection and grounded mechanical weight in the open chasm.
    const landingTopY = wallHeight + 1.5;
    const lowerBottom = -(OPEN_AIR_LIFT_TRAVEL_M - landingTopY);
    const lowerTop = lowerBottom + 3.4;
    const colDist = innerHalf + wallThick + 0.19;
    const colSize = 0.24;
    const colTop = -0.02;
    const colBot = lowerBottom + 0.02;
    const colH = colTop - colBot;
    shaftBatch.addBox(mats.stoneBlock, {
      cx: -colDist,
      cy: (colTop + colBot) * 0.5,
      cz: -colDist,
      sx: colSize,
      sy: colH,
      sz: colSize,
      uvPhaseX: 0.23,
    });
    // Vertical iron guide-rail spanning cleanly between upper & lower stone mouth cornices
    const railTop = -3.65;
    const railBot = lowerTop + 0.25;
    const railH = Math.max(1, railTop - railBot);
    const railPos = innerHalf + 0.04;
    shaftBatch.addBox(mats.ironGrate, {
      cx: -railPos,
      cy: (railTop + railBot) * 0.5,
      cz: -railPos,
      sx: 0.036,
      sy: railH,
      sz: 0.036,
    });
    for (let y = -1.2; y > colBot + 0.5; y -= 1.1) {
      shaftBatch.addBox(mats.ironGrate, {
        cx: -colDist,
        cy: y,
        cz: -colDist,
        sx: colSize + 0.032,
        sy: 0.065,
        sz: colSize + 0.032,
      });
    }

    // 2c. Lower Arrival Masonry Throat seating flush right atop Floor d+1's `liftLanding` walls (`y = wallHeight + 1.5`)
    emitCollar(lowerBottom, lowerTop, mats.wallDamp);
    emitCollar(lowerTop, lowerTop + 0.24, mats.trimStone, 0.055);

    shaftBatch.flushToGroup(this.shaftGroup);

    this.elapsed = 0;
    this.arrivalFired = false;
    this.active = true;
    this.root.visible = true;
  }

  /** Advance the 3-act vertical ride; if `readyToLand === false`, holds smoothly before entering the lower throat. */
  update(dt: number, readyToLand: boolean): OpenAirLiftUpdate {
    if (!this.active) {
      return {
        progress: 1,
        travelM: OPEN_AIR_LIFT_TRAVEL_M,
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
    // the open chasm before entering the lower masonry throat (`t = 0.65`, `travel ≈ 15.1 m`, `vistaAlpha = 1`).
    if (!readyToLand) {
      this.elapsed = Math.min(this.elapsed, 0.65 * OPEN_AIR_LIFT_DURATION_SEC);
    }

    const progress = Math.min(1, this.elapsed / OPEN_AIR_LIFT_DURATION_SEC);
    const frac = computeOpenAirTravelFraction(progress);
    const travelM = frac * OPEN_AIR_LIFT_TRAVEL_M;
    const remainingM = Math.max(0, OPEN_AIR_LIFT_TRAVEL_M - travelM);

    this.shaftGroup.position.y = travelM;

    // Smoothly reveal the 360° Sunken Quarry Cistern as the upper stone mouth passes eye level,
    // and smoothly seal it strictly behind the rising lower stone throat before Floor d+1 appears!
    const openIn = smootherstep((travelM - 3.1) / 1.4);
    const closeOut = 1 - smootherstep((travelM - 16.8) / 1.5);
    const vistaAlpha = Math.max(0, Math.min(1, openIn * closeOut));

    const upperCleared = travelM >= 4.2;
    const showLowerFloor = readyToLand && travelM >= 18.2;

    // Tactile winch vibration & breakaway/braking haptics
    const prevFrac = computeOpenAirTravelFraction(Math.max(0, progress - 0.01));
    const speedNorm = Math.min(1, (frac - prevFrac) * 65);
    const startClunk = progress >= 0.05 && progress <= 0.11 ? 0.34 : 0;
    const endBrake = progress >= 0.92 && progress < 1.0 ? 0.24 : 0;
    const vib = speedNorm * 0.0014 + startClunk * 0.0022 + endBrake * 0.0016;
    this.cageGroup.position.x = Math.sin(this.elapsed * 41) * vib;
    this.cageGroup.position.z = Math.cos(this.elapsed * 35) * vib;
    const rumbleStrength = Math.min(0.36, startClunk + endBrake + speedNorm * 0.11);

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
      travelM,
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
    for (const grp of [this.cageGroup, this.shaftGroup]) {
      for (const child of [...grp.children]) {
        grp.remove(child);
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh) obj.geometry.dispose();
        });
      }
    }
  }
}
