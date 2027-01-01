import type * as THREE from "three";
import type { BatchBuildStats } from "./geometryBatcher.js";

export interface MechanismClosure {
  /** Moving visual node whose animated transform drives a kinematic Rapier collider. */
  readonly node: THREE.Object3D;
  /** Optional local bounds in `node`'s frame (auto-computed from geometry if omitted). */
  readonly box?: THREE.Box3;
  readonly material?: import("./contactGeometry.js").ContactMaterial;
  /** Mechanism progress at or above which this closure is cleared/disabled. */
  readonly openAt?: number;
}

export interface MechanismFragment {
  /** Wall-mounted piece hidden at `progress >= threshold` and spawned as a physical body in live play. */
  readonly node: THREE.Object3D;
  readonly threshold: number;
  readonly material?: import("./contactGeometry.js").ContactMaterial;
  readonly massKg?: number;
}

export interface MechanismPart {
  readonly kind: import("../../mechanisms/registry.js").MechanismKind;
  readonly grip?: THREE.Object3D;
  /** Local volumes for hand contact and obstruction of returning parts. */
  readonly touch?: THREE.Box3;
  readonly clearance?: THREE.Box3;
  readonly allowDrivingHand?: boolean;
  readonly root: THREE.Group;
  /** Coin row center in the fixed housing’s local frame. */
  readonly shelf?: readonly [number, number, number];
  /** How much lies on the shelf. Only `puzzle` holds gems. */
  readonly lootTier?: "common" | "rich" | "puzzle" | "hoard";
  /** True when the pocket sits on a deep `exclusive` backing wall (space for a tucked urn/vial). */
  readonly deepPocket?: boolean;
  /** Minimum mechanism progress in `[0, 1]` before shelf rewards can be extracted (defaults to 0.35). */
  readonly openThreshold?: number;
  /** Animated solid barriers automatically mirrored as kinematic colliders by the runtime. */
  readonly closures?: readonly MechanismClosure[];
  /** Breakable pieces that detach into real falling rigidbodies when progress crosses their threshold. */
  readonly fragments?: readonly MechanismFragment[];
  /** Optional Eulerian one-stroke puzzle bound to a `trace` mechanism. */
  readonly tracePuzzle?: import("../../mechanisms/eulerGraph.js").EulerPuzzle;
  /** Optional live per-edge gold inlay updater during free-order Eulerian tracing. */
  readonly onTrace?: (state: import("../../mechanisms/eulerGraph.js").TraceVisualState | null) => void;
  readonly nodeId: number;
  /** Shared by all slices of one winch, independent of physical tile reuse. */
  readonly key: string;
  /** Hand volume in the frame of `root`, for parts that stand free instead of facing out of a wall. */
  readonly reach?: THREE.Box3;
  /** Keys of mechanisms that must be complete before this one moves. */
  readonly needs?: readonly string[];
  /** Item that fits on this part. Seating it completes the part. */
  readonly seats?: string;
  /** Key of a mechanism that holds this part fast as soon as it has moved. */
  readonly lockedBy?: string;
  /** Basket whose content moves this part. `inside` is in the frame of `node`. */
  readonly pan?: { readonly node: THREE.Object3D; readonly inside: THREE.Box3 };
  /** Chains of this part that give way to whatever touches them. */
  readonly chains?: readonly import("../../mechanisms/slackChain.js").SlackChain[];
  /** Main machine of a floor. Once it is complete, the great waterwheel in the cistern turns. */
  readonly wakesWheel?: boolean;
  /** Stone eyes that follow the lantern. They look along their own z axis. */
  readonly eyes?: readonly THREE.Object3D[];
  /** Key of another mechanism that starts to move once this one is complete. */
  readonly opens?: string;
  /**
   * How far this one lifts what it `opens` while it still works, from 0 to 1. What it lifts stays closed to the player
   * until this one is complete. With 1 it is fully open at that moment.
   */
  readonly lift?: number;
  /** Way of a leaf that comes down, from its foot when closed to its foot when open. */
  readonly drop?: THREE.Box3;
}

export type Cardinal = "N" | "E" | "S" | "W";

/**
 * Exact visibility-proven backing-cell clearance behind a closed wall face `(u, dir)`:
 * - `"corner_shared"`: a convex 90-degree L-turn wraps around the backing cell on both sides
 *   (or unknown/unfrozen frontier) — strictly enforces `recessHalfWidthRatio + recessDepthRatio <= 0.46`.
 * - `"one_sided"`: only one side has a convex corner around the backing cell.
 * - `"exclusive"`: neither side wraps around the backing cell, so by Condition (C2) no other
 *   simultaneously visible tile can ever share that backing cell — permitting deep sculpted alcoves.
 */
export type WallBackingClearance = "corner_shared" | "one_sided" | "exclusive";

/**
 * Whole tiles from the `[left, right]` end of a face to an outside corner on the same wall line.
 * `0` means the face itself ends on the corner. A corner reshapes stones up to 0.76 m away (the
 * longest stone plus a dropped joint), so anything beyond two 50 cm tiles is left undefined.
 */
export type WallLineEnds = readonly [0 | 1 | 2 | undefined, 0 | 1 | 2 | undefined];

export type CornerStyle = "stone_quoin" | "timber_post";

/** Built-in wall kit IDs (open string extension via `string & {}` for new self-registered kits). */
export type BuiltinWallKitId =
  | "brick_plain"
  | "sliding_bolt"
  | "loose_stone"
  | "push_stone"
  | "fractured_cache"
  | "winch_gate"
  | "brick_cracked"
  | "irregular_stones"
  | "buttress_wall"
  | "drainage_vent"
  | "timber_braced"
  | "trace_tablet"
  | "trace_gauge"
  | "clearance_slot"
  | "concave_niche"
  | "roman_plaque"
  | "delver_slate"
  | "grand_arch_alcove"
  | "guild_relief_wall"
  | "sluice_works"
  | "urn_gallery"
  | "quarry_window"
  | "cliff_parapet"
  | "depth_lift_brake";

export type WallKitId = BuiltinWallKitId | (string & {});

export type BuiltinFloorKitId = "flagstone" | "cobble" | "iron_grate";
export type FloorKitId = BuiltinFloorKitId | (string & {});

export type BuiltinCeilingKitId = "slab" | "timber_rafters" | "shaft" | "room_vault";
export type CeilingKitId = BuiltinCeilingKitId | (string & {});

export type VistaPortalKind = "window" | "balcony";
export type VistaMotif = "aqueduct" | "cistern_shaft" | "stair_chasm";

/** Pure geometric portal aperture emitted by perimeter window or cliff-balcony wall kits. */
export interface VistaPortalAnchor {
  readonly kind: VistaPortalKind;
  /** Tile-local center of the stencil aperture quad (meters). */
  readonly localPos: readonly [number, number, number];
  /** Tile-local Euler rotation [rx, ry, rz] (YXZ) orienting +Z normal toward the viewer. */
  readonly localRot: readonly [number, number, number];
  /** Aperture quad width & height (meters). */
  readonly width: number;
  readonly height: number;
  /** True when the portal faces outside the physical play area. */
  readonly isOuterPerimeter: boolean;
  /** Deterministic seed selecting vista sector motif & elevation offset. */
  readonly motifSeed: number;
  /** Optional wall-mechanism key (`balcony_door:<nodeId>`) physically sealing this vista while closed. */
  readonly gateKey?: string;
}

/**
 * Architectural Socket Contract Constants:
 * - WALL_THICKNESS: static Rapier physics collider thickness behind z = -tileSize/2
 *   (visual walls are pure zero-overlap FrontSide shells + inward 3D relief at z >= -tileSize/2)
 * - CORNER_POST_SIZE: vertical corner quoin / pilaster placed ONLY at concave 90-degree corners
 * - PLINTH_HEIGHT / CORNICE_HEIGHT: trim bands cleanly trimmed by insetL/insetR to butt flush against pilasters
 * - MAX_CORNER_SAFE_RECESS_SUM: proven r = 1 bound `halfWidthRatio + recessDepthRatio <= 0.46`
 *   so two perpendicular recesses around a 90-degree corner can NEVER intersect.
 */
export const WALL_THICKNESS = 0.08;
export const CORNER_POST_SIZE = 0.056;
export const PLINTH_HEIGHT = 0.08;
export const CORNICE_HEIGHT = 0.095;
/** How far each trim band stands proud of the wall plane. */
export const PLINTH_DEPTH = 0.022;
export const CORNICE_DEPTH = 0.03;
export const MAX_CORNER_SAFE_RECESS_SUM = 0.46;
/** Proven safe recess limits when `backingClearance === "exclusive"` and physical interior backing exists. */
export const MAX_EXCLUSIVE_RECESS_DEPTH = 0.44;
export const MAX_EXCLUSIVE_RECESS_HALF_WIDTH = 0.30;

/**
 * Axis-aligned keep-out / cutout rectangle in local wall-face coordinates:
 * - `x` runs horizontally along the wall in `[-tileSize/2, +tileSize/2]`
 * - `y` runs vertically from floor (`0`) to ceiling (`wallHeight`)
 */
export interface WallKeepOutRect {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  /** The kit fills this area up to its edge, so stones cut here need no visible end faces. */
  readonly filled?: boolean;
}

/**
 * Pure geometric mounting anchor emitted by procedural wall kits (e.g., an alcove shelf
 * or shutter frame) in tile-local coordinates (`rotationYaw` applied at runtime by world systems).
 * Eliminates hard-coded shelf heights/depths in gameplay code when art adjusts wall proportions.
 */
export interface WallMountAnchor {
  readonly urn?: import("../props/dynamic/clayVase.js").UrnShape;
  readonly kind: "alcove_shelf" | "shutter_frame" | "wall_mount";
  readonly cardinal: Cardinal;
  readonly localPos: readonly [number, number, number];
  readonly localYaw: number;
  readonly width: number;
  readonly depth: number;
}

/**
 * Sliced multi-tile wall run context (`length >= 2`) shared across contiguous collinear faces.
 * Every tile emits only its own local `[-tileSize/2, +tileSize/2]` slice (never overhanging
 * onto neighbor tiles) so `TileReconciler` can stream tiles in/out of V_box with zero pop.
 */
export interface WallSpanContext {
  /** 0-based tile index along local +X of this wall face (`0` = left cap, `length - 1` = right cap). */
  readonly index: number;
  /** Total number of contiguous tiles in this wall span (`>= 2`). */
  readonly length: number;
  /** Deterministic seed shared across all slices of this span. */
  readonly spanSeed: number;
  /** True when this wall span sits along a room perimeter (`kind === "room"`). */
  readonly isRoomWall: boolean;
}

/**
 * Gameplay-decoupled wall slot descriptor.
 * Gameplay systems (`src/world/`) only declare slots and keep-out rectangles;
 * procedural wall generators (`src/generators/walls/`) automatically cut shells,
 * frame 3D masonry blocks, and trim bands cleanly around every slot.
 */
export type WallSlot =
  | { readonly kind: "none" }
  | {
      readonly kind: "recess_niche";
      readonly width: number;
      readonly height: number;
      readonly centerY: number;
      readonly depth: number;
    }
  | {
      readonly kind: "plaque";
      readonly label: string;
      readonly width: number;
      readonly height: number;
      readonly centerY: number;
    }
  | {
      readonly kind: "interactable_mount";
      readonly id: string;
      readonly width: number;
      readonly height: number;
      readonly centerY: number;
    };

/** Macro 3D masonry relief styles built as real beveled geometry (with micro-grain normal maps). */
export type MasonryReliefStyle =
  | "running_bond"
  | "cracked_bond"
  | "irregular_fieldstone";

/** Compute the local-face keep-out rectangle for a slot (expanded by optional `padding` meters). */
export function slotKeepOutRect(slot: WallSlot | undefined, padding = 0): WallKeepOutRect | null {
  if (!slot || slot.kind === "none") return null;
  const hw = slot.width * 0.5 + padding;
  const hh = slot.height * 0.5 + padding;
  return {
    minX: -hw,
    maxX: hw,
    minY: slot.centerY - hh,
    maxY: slot.centerY + hh,
  };
}

/**
 * Behavioral prop categories under `src/generators/props/`:
 * - `hero`: focal player props (lantern, lift pedestal)
 * - `interactive`: world mechanisms (push buttons, levers, keyed doors, chests, pressure plates, floor handles)
 * - `dynamic`: breakable / throwable physics toys (vases, skulls, stones, crates)
 * - `collectible`: pickup items (coins, keys, relics)
 * - `decor`: static ambient dressing (chains, banners)
 */
export type PropCategory = "hero" | "interactive" | "dynamic" | "collectible" | "decor";

/** Production readiness tag shown in `preview.html` and `art/ASSET_HANDOFF_CHECKLIST.md`. */
export type PropArtStatus = "placeholder" | "polished";

/**
 * Pure data physics collider hint returned by procedural prop generators so `src/physics/`
 * can construct matching Rapier rigidbodies/colliders without generators ever importing Rapier.
 */
export type PropColliderHint =
  | {
      readonly kind: "box";
      readonly center: readonly [number, number, number];
      readonly halfExtents: readonly [number, number, number];
    }
  | {
      readonly kind: "cylinder";
      readonly center: readonly [number, number, number];
      readonly radius: number;
      readonly halfHeight: number;
      /** Raised edge standing on the top face, so things set down there stay on. */
      readonly rim?: { readonly height: number; readonly thickness: number };
    }
  | {
      readonly kind: "sphere";
      readonly center: readonly [number, number, number];
      readonly radius: number;
    };

/** Standard return envelope for every standalone procedural prop generator. */
export interface PropBuildResult<TSockets extends Record<string, unknown> = Record<string, never>> {
  readonly root: THREE.Group;
  readonly sockets: TSockets;
  readonly bounds: THREE.Box3;
  readonly colliderHint?: PropColliderHint;
  readonly stats: BatchBuildStats;
  /** Dispose only geometries owned by this prop instance (never shared materials). */
  readonly dispose: () => void;
}

/**
 * Advisory Quest VR performance guidelines per generator category.
 * Displayed as green/amber/red telemetry in `preview.html` and test summaries (not hard failures).
 */
export const GENERATOR_BUDGET_GUIDELINES = {
  wall: { maxExtraDrawCalls: 0, targetTriangles: 4000 },
  floor: { maxExtraDrawCalls: 0, targetTriangles: 1400 },
  ceiling: { maxExtraDrawCalls: 0, targetTriangles: 1400 },
  tileTotal: { maxDrawCalls: 8, targetTriangles: 12000 },
  propHero: { maxDrawCalls: 6, targetTriangles: 6000 },
  propInteractive: { maxDrawCalls: 5, targetTriangles: 2800 },
  propDynamic: { maxDrawCalls: 3, targetTriangles: 2000 },
  propCollectible: { maxDrawCalls: 2, targetTriangles: 1200 },
  propDecor: { maxDrawCalls: 3, targetTriangles: 2000 },
} as const;

export function guidelineForPropCategory(
  category: PropCategory
): { readonly maxDrawCalls: number; readonly targetTriangles: number } {
  switch (category) {
    case "hero":
      return GENERATOR_BUDGET_GUIDELINES.propHero;
    case "interactive":
      return GENERATOR_BUDGET_GUIDELINES.propInteractive;
    case "dynamic":
      return GENERATOR_BUDGET_GUIDELINES.propDynamic;
    case "collectible":
      return GENERATOR_BUDGET_GUIDELINES.propCollectible;
    case "decor":
      return GENERATOR_BUDGET_GUIDELINES.propDecor;
  }
}
