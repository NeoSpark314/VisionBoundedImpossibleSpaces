import * as THREE from "three";
import type { Tile, WalkableMask } from "@vision-spaces/engine";

export type GamePhase = "lobby" | "descending" | "dungeon" | "final_chamber";

export interface GridTransform {
  readonly width: number;
  readonly height: number;
  readonly tileSize: number;
  readonly ceilingHeight: number;
}

export const DEFAULT_TILE_SIZE = 0.5; // 50 cm default
export const MIN_TILE_SIZE = 0.45;
export const MAX_TILE_SIZE = 1.0;
export const DEFAULT_CEILING_HEIGHT = 2.35;

/**
 * Convert engine grid coordinate (gx, gy) to Three.js world-space center (x, y, z).
 * Grid North (+gy) maps to World -Z (standard forward in Three.js/WebXR).
 */
export function gridToWorld(
  tile: Tile,
  tf: GridTransform,
  y = 0
): THREE.Vector3 {
  const x = (tile[0] - (tf.width - 1) / 2) * tf.tileSize;
  const z = -((tile[1] - (tf.height - 1) / 2) * tf.tileSize);
  return new THREE.Vector3(x, y, z);
}

/**
 * Convert world position (x, z) into continuous grid coordinates (fx, fy)
 * where integer values lie at tile centers and +-0.5 are tile borders.
 */
export function worldToContinuousGrid(
  pos: THREE.Vector3,
  tf: GridTransform
): { fx: number; fy: number } {
  const fx = pos.x / tf.tileSize + (tf.width - 1) / 2;
  const fy = -pos.z / tf.tileSize + (tf.height - 1) / 2;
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
  readonly source: "xr_boundary" | "desktop_preset";
  readonly mask: WalkableMask;
  readonly tileSize: number;
  readonly polygonMeters: readonly (readonly [number, number])[];
}

/** Extension interface for future levers, doors, buttons, and grab-able props. */
export interface IInteractable {
  readonly id: string;
  readonly label: string;
  readonly mesh: THREE.Object3D;
  onHover?(hovering: boolean): void;
  onActivate?(): void;
}
