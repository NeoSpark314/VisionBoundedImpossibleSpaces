import * as THREE from "three";
import type { Tile, WalkableMask } from "@vision-spaces/engine";

export type GamePhase = "lobby" | "descending" | "dungeon" | "final_chamber";
export type DungeonMode = "dungeon" | "lab" | "course";

export interface GridTransform {
  readonly width: number;
  readonly height: number;
  readonly tileSize: number;
  readonly ceilingHeight: number;
  /** Physical world-space center X (meters) of the discretized play area (non-zero for off-center XR bounds). */
  readonly originOffsetX?: number;
  /** Physical world-space center Z (meters) of the discretized play area (non-zero for off-center XR bounds). */
  readonly originOffsetZ?: number;
  /** Counter-clockwise Y-axis rotation (radians) aligning grid East/North with the physical room. */
  readonly rotationYaw?: number;
}

export const GAME_VERSION = "v0.3-dev";
export const DEFAULT_TILE_SIZE = 0.5; // 50 cm default
export const MIN_TILE_SIZE = 0.5;
export const MAX_TILE_SIZE = 1.0;
export const DEFAULT_CEILING_HEIGHT = 2.2;
export const MIN_CEILING_HEIGHT = 1.9;
export const MAX_CEILING_HEIGHT = 3.0;

/** Clamp a physical ceiling height (meters) cleanly to 1 cm precision within `[minHeight, MAX_CEILING_HEIGHT]`. */
export function clampCeilingHeight(v: number, minHeight = MIN_CEILING_HEIGHT): number {
  const lo = Math.max(MIN_CEILING_HEIGHT, Math.min(MAX_CEILING_HEIGHT, minHeight));
  return Math.round(Math.max(lo, Math.min(MAX_CEILING_HEIGHT, v)) * 100) / 100;
}

/** Rotate a grid-local XZ offset `(lx, lz)` into world XZ using Three.js right-handed Y-up yaw `θ`. */
export function rotateLocalXZ(lx: number, lz: number, yaw = 0): { x: number; z: number } {
  if (yaw === 0) return { x: lx, z: lz };
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    x: lx * c + lz * s,
    z: -lx * s + lz * c,
  };
}

/** Inverse-rotate a world XZ point `(wx, wz)` into grid-local XZ relative to `(ox, oz)` and `yaw`. */
export function worldToLocalXZ(
  wx: number,
  wz: number,
  ox = 0,
  oz = 0,
  yaw = 0
): { lx: number; lz: number } {
  const dx = wx - ox;
  const dz = wz - oz;
  if (yaw === 0) return { lx: dx, lz: dz };
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return {
    lx: dx * c - dz * s,
    lz: dx * s + dz * c,
  };
}

/** Unit world-space East (+gx) and North (+gy, local -Z) basis vectors for a possibly rotated grid. */
export function gridBasisXZ(tf: GridTransform): {
  east: { x: number; z: number };
  north: { x: number; z: number };
} {
  const yaw = tf.rotationYaw ?? 0;
  return {
    east: rotateLocalXZ(1, 0, yaw),
    north: rotateLocalXZ(0, -1, yaw),
  };
}

/**
 * Convert engine grid coordinate (gx, gy) to Three.js world-space center (x, y, z).
 * Grid North (+gy) maps to local World -Z, rotated by `rotationYaw` around `(originOffsetX, originOffsetZ)`.
 */
export function gridToWorld(
  tile: Tile,
  tf: GridTransform,
  y = 0
): THREE.Vector3 {
  const ox = tf.originOffsetX ?? 0;
  const oz = tf.originOffsetZ ?? 0;
  const yaw = tf.rotationYaw ?? 0;
  const lx = (tile[0] - (tf.width - 1) / 2) * tf.tileSize;
  const lz = -(tile[1] - (tf.height - 1) / 2) * tf.tileSize;
  const rot = rotateLocalXZ(lx, lz, yaw);
  return new THREE.Vector3(ox + rot.x, y, oz + rot.z);
}

/**
 * Convert world position (x, z) into continuous grid coordinates (fx, fy)
 * where integer values lie at tile centers and +-0.5 are tile borders.
 */
export function worldToContinuousGrid(
  pos: THREE.Vector3,
  tf: GridTransform
): { fx: number; fy: number } {
  const ox = tf.originOffsetX ?? 0;
  const oz = tf.originOffsetZ ?? 0;
  const yaw = tf.rotationYaw ?? 0;
  const { lx, lz } = worldToLocalXZ(pos.x, pos.z, ox, oz, yaw);
  const fx = lx / tf.tileSize + (tf.width - 1) / 2;
  const fy = -lz / tf.tileSize + (tf.height - 1) / 2;
  return { fx, fy };
}

/** Convert world position to nearest integer grid tile (or null if outside bounds). */
export function worldToTile(
  pos: THREE.Vector3,
  tf: GridTransform
): { tile: Tile; localOffsetX: number; localOffsetY: number } | null {
  const { fx, fy } = worldToContinuousGrid(pos, tf);
  const gx = Math.round(fx);
  const gy = Math.round(fy);
  if (gx < 0 || gx >= tf.width || gy < 0 || gy >= tf.height) return null;
  return {
    tile: [gx, gy],
    localOffsetX: fx - gx,
    localOffsetY: fy - gy,
  };
}

export interface PlayAreaFit {
  readonly label: string;
  readonly source: "xr_boundary" | "desktop_preset" | "manual_grid";
  readonly mask: WalkableMask;
  readonly tileSize: number;
  readonly ceilingHeight?: number;
  readonly originOffsetX: number;
  readonly originOffsetZ: number;
  readonly rotationYaw: number;
  readonly polygonMeters: readonly (readonly [number, number])[];
}

/** Unified per-hand VR tracking & action snapshot (real WebXR controller or Desktop Emulator hand). */
export type HandSide = "left" | "right";
export interface HandState {
  /** Aim and physical palm are distinct. Joint providers can supply normalized finger curls. */
  readonly source?: "controller" | "joints" | "desktop";
  readonly indexTip?: THREE.Vector3;
  readonly pullDir?: THREE.Vector3;
  readonly curls?: readonly [number, number, number, number, number];
  readonly pos: THREE.Vector3 | null;
  readonly quat: THREE.Quaternion | null;
  readonly aimDir: THREE.Vector3 | null;
  readonly linearVel: THREE.Vector3;
  readonly gripDown: boolean;
  readonly gripPressed: boolean;
  readonly gripReleased: boolean;
  readonly triggerDown: boolean;
  readonly triggerPressed: boolean;
  readonly triggerReleased: boolean;
}

/** Unified per-frame input snapshot produced identically by WebXR and Desktop input drivers. */
export interface FrameInput {
  readonly headPos: THREE.Vector3;
  /** Optional head orientation for faithful POV replay (populated by WebXR and Desktop inputs). */
  readonly headQuat?: THREE.Quaternion;
  readonly lanternTargetPos: THREE.Vector3;
  /** Live world-space VR hand/controller positions for direct physical touch/push interactables (null if untracked/emulated). */
  readonly leftHandPos: THREE.Vector3 | null;
  readonly rightHandPos: THREE.Vector3 | null;
  /** Full per-hand orientation, throw velocity, grip & trigger states for VR toys and mechanisms. */
  readonly leftHand?: HandState;
  readonly rightHand?: HandState;
  readonly uiRaycaster: THREE.Raycaster;
  readonly uiTriggerDown: boolean;
  readonly uiTriggerPressed: boolean;
  readonly uiTriggerReleased: boolean;
  /** Optional right-thumbstick horizontal/vertical axes (-1..1) for XR fine adjustment. */
  readonly stickX: number;
  readonly stickY: number;
}

/** Extension interface for 3D handles, levers, doors, buttons, and grab-able props. */
export interface IInteractable {
  readonly id: string;
  readonly label: string;
  readonly mesh: THREE.Object3D;
  onHover?(hovering: boolean, hit?: THREE.Intersection): void;
  onPress?(raycaster: THREE.Raycaster, hit: THREE.Intersection): void;
  onDrag?(raycaster: THREE.Raycaster): void;
  onRelease?(raycaster: THREE.Raycaster): void;
  onActivate?(): void;
}
