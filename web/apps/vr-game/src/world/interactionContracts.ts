import type * as THREE from "three";
import type { Cardinal } from "../generators/core/types.js";

/**
 * Shared VR Interaction Primitive Contracts for "The Sunken Mason's Vault".
 *
 * All gameplay controllers (`src/world/`) and physics drivers (`src/physics/`) implement
 * these interfaces and bind strictly to named `sockets` + `colliderHint` returned by
 * `src/generators/props/*`, so procedural art placeholders can be upgraded to final sculpted
 * geometry with zero gameplay rewrites.
 */

export type KeyAlloy = "brass_sun" | "iron_cross" | "verdigris_moon";

export type InteractionPrimitiveKind =
  | "magnetic_collectible"
  | "grabbable_breakable"
  | "hinged_pivot"
  | "lever_ratchet"
  | "push_button"
  | "pendulum_chain"
  | "lantern_reactive";

/** 1. Dungeons-of-Eternity-style force-pull collectible (coins, small gems, optional keys). */
export interface IMagneticCollectible {
  readonly kind: "magnetic_collectible";
  readonly id: string;
  readonly value: number;
  readonly root: THREE.Object3D;
  /** True once pulled into the player's hand/pouch. */
  readonly collected: boolean;
  /** Begin magnetic flight arc toward `targetHand` with staggered launch delay (`delaySec`). */
  beginForcePull(targetHand: "left" | "right", delaySec: number): void;
}

/** 2. Directly grabbable & throwable VR rigidbody prop, optionally breakable on impact. */
export interface IGrabbableProp {
  readonly kind: "grabbable_breakable";
  readonly id: string;
  readonly root: THREE.Object3D;
  readonly heldBy: "left" | "right" | null;
  readonly breakThresholdSpeed: number | null;
  onGrab(hand: "left" | "right"): void;
  onRelease(linearVelocity: THREE.Vector3, angularVelocity: THREE.Vector3): void;
}

/** 3. Physically hinged 1-axis mechanism (treasure chests, keyed doors, wall alcove shutters). */
export interface IHingedMechanism {
  readonly kind: "hinged_pivot";
  readonly id: string;
  readonly pivot: THREE.Object3D;
  /** Normalized opening angle `0` (closed) to `1` (fully open). */
  readonly openRatio: number;
  readonly lockedByKey: KeyAlloy | null;
  tryUnlock(alloy: KeyAlloy): boolean;
  setOpenRatio(ratio: number): void;
}

/** 4. Ratcheted angular lever or vertical ceiling pull-chain driving a linked world target. */
export interface ILeverRatchet {
  readonly kind: "lever_ratchet";
  readonly id: string;
  readonly targetId: string;
  /** Normalized pull progress `0..1` with discrete tactile ratchet detents. */
  readonly pullProgress: number;
  readonly triggered: boolean;
  readonly ratchetNotches: number;
}

/** 5. Articulated soft-body hanging iron chain that sways & clanks on hand/lantern contact. */
export interface IPendulumChain {
  readonly kind: "pendulum_chain";
  readonly id: string;
  readonly anchor: THREE.Object3D;
  readonly links: readonly THREE.Object3D[];
}

/** 6. Left-hand lantern proximity interaction (for example, burning cobwebs). */
export interface ILanternReactive {
  readonly kind: "lantern_reactive";
  readonly id: string;
  readonly triggerPoint: THREE.Object3D;
  readonly activationRadiusMeters: number;
  readonly activated: boolean;
  onLanternIgnite(): void;
}

/**
 * Declarative per-tile prop placement record generated deterministically from `virtualNodeId`
 * (or scripted room/puzzle templates). `TileReconciler` + prop spawners turn these into live
 * generator instances + physics/interaction bindings.
 */
export interface WorldPropPlacement {
  readonly instanceId: string;
  readonly propId: string;
  readonly virtualNodeId: number;
  readonly mount:
    | { readonly kind: "floor"; readonly localX: number; readonly localZ: number; readonly yaw: number }
    | { readonly kind: "wall"; readonly cardinal: Cardinal; readonly centerY: number; readonly offsetX?: number }
    | { readonly kind: "ceiling"; readonly localX: number; readonly localZ: number; readonly yaw?: number }
    | { readonly kind: "doorway"; readonly cardinal: Cardinal };
  readonly linkedTargetId?: string;
  readonly lockedByKey?: KeyAlloy;
  readonly lorePlateIndex?: number;
  readonly coinCount?: number;
}

export { DELVER_LORE_PLATES, type LorePlateEntry } from "../generators/core/delverLore.js";
