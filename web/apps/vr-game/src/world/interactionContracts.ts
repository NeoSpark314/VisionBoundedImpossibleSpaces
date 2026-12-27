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

/** 6. Left-hand lantern proximity interaction (igniting wall sconces, burning cobwebs, braziers). */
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

/** Curated, short, arm's-length readable Bronze Delver Plates (baked-in guidance + dungeon wit). */
export interface LorePlateEntry {
  readonly id: string;
  readonly title: string;
  readonly lines: readonly string[];
  readonly hintTag: "navigation" | "force_pull" | "sconces" | "secrets" | "breakables" | "flavor";
}

export const DELVER_LORE_PLATES: readonly LorePlateEntry[] = [
  {
    id: "delver_01_sconces",
    title: "SURVEYOR NOTE I",
    lines: ["Touch your lantern to", "unlit iron sconces.", "These halls fold back."],
    hintTag: "sconces",
  },
  {
    id: "delver_02_force_pull",
    title: "VAULT STEWARD",
    lines: ["Reach out and pull", "scattered coin to hand.", "Gold remembers greed."],
    hintTag: "force_pull",
  },
  {
    id: "delver_03_vases",
    title: "MASON'S WARNING",
    lines: ["Stop smashing the urns.", "They hold my wages,", "not ancient curses."],
    hintTag: "breakables",
  },
  {
    id: "delver_04_chevrons",
    title: "GUILD MARK",
    lines: ["Brass threshold leads", "ever deeper below.", "Iron marks a side cache."],
    hintTag: "navigation",
  },
  {
    id: "delver_05_bricks",
    title: "APPRENTICE TIP",
    lines: ["If a limestone block", "sits proud of the mortar,", "give it a firm push."],
    hintTag: "secrets",
  },
  {
    id: "delver_06_chains",
    title: "WINCH KEEPER",
    lines: ["Mind hanging chains.", "Some only clank—", "brass rings pull down."],
    hintTag: "secrets",
  },
  {
    id: "delver_07_plates",
    title: "HEAVY WORK",
    lines: ["Floor plates need weight.", "A spare skull or stone", "saves your knees."],
    hintTag: "secrets",
  },
  {
    id: "delver_08_humor",
    title: "DELVER BARNABY",
    lines: ["Counted 40 steps east.", "Ended up behind myself.", "Bringing chalk next run."],
    hintTag: "flavor",
  },
];
