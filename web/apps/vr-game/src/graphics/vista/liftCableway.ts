import * as THREE from "three";

/**
 * Single source of truth for the Mid-Dungeon Quarry Cableway flight path inside the
 * Sunken Quarry Cistern diorama (all coordinates in diorama-local metres, forward = +Z).
 *
 * Shared by:
 * - `sunkenCisternDiorama.ts` (builds the Upper Departure Bastion, twin overhead haulage cables,
 *   and Lower Receiving Gatehouse aligned to the exact waypoints)
 * - `openAirLiftRig.ts` & `descentController.ts` (drives rigid-frame 3-act vertical -> diagonal -> vertical travel)
 * - `vista.test.ts` (verifies strict triangle clearance along the entire open-air flight corridor)
 */
export const CABLEWAY_DURATION_SEC = 15.2;

/** Departure Floor d chamber level inside the Upper Cliff Bastion. */
export const CABLEWAY_UPPER_FLOOR = new THREE.Vector3(0, 21.6, 3.0);
/** Bottom mouth of the Upper Bastion shaft where the lift breaks out into the open cavern (4.6 m vertical drop). */
export const CABLEWAY_UPPER_MOUTH = new THREE.Vector3(0, 17.0, 3.0);
/** Receiving shaft mouth inside the Lower Cliffside Gatehouse across the chasm. */
export const CABLEWAY_LOWER_MOUTH = new THREE.Vector3(0, 6.5, 21.0);
/** Arrival Floor d+1 chamber level deep inside the Lower Gatehouse shaft (10.0 m vertical drop). */
export const CABLEWAY_LOWER_FLOOR = new THREE.Vector3(0, -3.5, 21.0);

/** Minimum guaranteed clear horizontal/vertical radius (metres) around the open-air cableway spline. */
export const CABLEWAY_CLEAR_RADIUS_M = 2.0;

/** Normalized timing boundaries for the 3-act cableway ride. */
export const CABLEWAY_T_BREAKAWAY = 0.05;
export const CABLEWAY_T_EXIT_UPPER = 0.20;
export const CABLEWAY_T_ENTER_LOWER = 0.70;
/** Holds strictly under 100% post-hatch blackout inside the deep shaft if Floor d+1 warmup needs extra frames. */
export const CABLEWAY_T_HOLD_WARMUP = 0.875;

function smootherstep(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Evaluate the smooth 3-act 3D lift position in diorama-local space (zero rotation!):
 * - `0.00..0.05`: mechanical brake release clunk at `CABLEWAY_UPPER_FLOOR`
 * - `0.05..0.20`: pure vertical drop (`4.6 m`) clearing the `1.58 m` upper shaft collar + `2.45 m`
 *                 overhead trolley yoke completely before any forward travel begins!
 * - `0.20..0.70`: smooth C1 cubic Bezier diagonal cableway glide (`18 m` forward + `10.5 m` down)
 *                 with strictly vertical departure & arrival tangents (`P1.z = P0.z`, `P2.z = P3.z`)
 *                 so the lift enters the vaulted Gatehouse above the dock rim and centers cleanly
 *                 over `z = 21.0` before descending a single millimeter into the receiving well!
 * - `0.70..1.00`: pure vertical `10.0 m` shaft descent through the closing oak-and-iron hatch,
 *                 deep dark masonry shaft + brief blackout warmup hold, and cushioned Floor d+1 docking
 */
export function sampleCablewayPosition(progress: number, out = new THREE.Vector3()): THREE.Vector3 {
  const t = Math.max(0, Math.min(1, progress));

  if (t <= CABLEWAY_T_BREAKAWAY) {
    return out.copy(CABLEWAY_UPPER_FLOOR);
  }

  if (t <= CABLEWAY_T_EXIT_UPPER) {
    const u = (t - CABLEWAY_T_BREAKAWAY) / (CABLEWAY_T_EXIT_UPPER - CABLEWAY_T_BREAKAWAY);
    // Smooth ease-in vertically (`u^2` blended with linear so vertical exit joins the Bezier cleanly)
    const eased = 0.35 * u + 0.65 * (u * u * (3 - 2 * u));
    return out.lerpVectors(CABLEWAY_UPPER_FLOOR, CABLEWAY_UPPER_MOUTH, eased);
  }

  if (t <= CABLEWAY_T_ENTER_LOWER) {
    const u = (t - CABLEWAY_T_EXIT_UPPER) / (CABLEWAY_T_ENTER_LOWER - CABLEWAY_T_EXIT_UPPER);
    // Mostly constant cruise speed with gentle S-curve easing at both ends for VR vestibular comfort
    const s = 0.62 * u + 0.38 * smootherstep(u);
    const inv = 1 - s;
    // Cubic Bezier from UPPER_MOUTH to LOWER_MOUTH with STRICTLY VERTICAL departure/arrival tangents:
    // P0 = (0, 17.0, 3.0), P1 = (0, 13.0, 3.0), P2 = (0, 10.5, 21.0), P3 = (0, 6.5, 21.0)
    const p0y = CABLEWAY_UPPER_MOUTH.y;
    const p0z = CABLEWAY_UPPER_MOUTH.z;
    const p1y = p0y - 4.0;
    const p1z = p0z;
    const p2y = CABLEWAY_LOWER_MOUTH.y + 4.0;
    const p2z = CABLEWAY_LOWER_MOUTH.z;
    const p3y = CABLEWAY_LOWER_MOUTH.y;
    const p3z = CABLEWAY_LOWER_MOUTH.z;

    const b0 = inv * inv * inv;
    const b1 = 3 * inv * inv * s;
    const b2 = 3 * inv * s * s;
    const b3 = s * s * s;
    return out.set(0, b0 * p0y + b1 * p1y + b2 * p2y + b3 * p3y, b0 * p0z + b1 * p1z + b2 * p2z + b3 * p3z);
  }

  // Pure vertical hydraulic docking descent (`3.6 m`) directly into Floor d+1
  const u = (t - CABLEWAY_T_ENTER_LOWER) / (1 - CABLEWAY_T_ENTER_LOWER);
  const eased = 1 - (1 - u) * (1 - u) * (1 - 0.35 * u);
  return out.lerpVectors(CABLEWAY_LOWER_MOUTH, CABLEWAY_LOWER_FLOOR, Math.max(0, Math.min(1, eased)));
}
