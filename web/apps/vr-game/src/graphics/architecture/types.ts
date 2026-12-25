import type { Tile } from "@vision-spaces/engine";
import type { Cardinal, DepthTier } from "../../world/nodeMetadata.js";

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
}

/**
 * Gameplay-decoupled wall slot descriptor.
 * Gameplay systems (`src/world/`) only declare slots and keep-out rectangles;
 * the procedural architecture layer (`src/graphics/architecture/`) automatically
 * cuts shells, frames 3D masonry blocks, and trims bands cleanly around every slot.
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
  | "dressed_ashlar"
  | "irregular_fieldstone";

/**
 * Pure data blueprint for a single wall face, consumed by the composable wall pipeline.
 */
export interface WallFaceDescriptor {
  readonly tileSize: number;
  readonly wallHeight: number;
  readonly depthTier: DepthTier;
  readonly cardinal: Cardinal;
  readonly virtualCoord: Tile;
  readonly nodeId: number;
  readonly faceSeed: number;
  /** World-space horizontal origin (meters) along this face's local +X axis for seamless cross-tile brick alignment. */
  readonly worldU0: number;
  /** Width of any concave corner pilaster on the left (-X) edge of this face (0 if none). */
  readonly insetL: number;
  /** Width of any concave corner pilaster on the right (+X) edge of this face (0 if none). */
  readonly insetR: number;
  readonly slot: WallSlot;
}

/** Compute the local-face keep-out rectangle for a slot (expanded by optional `padding` meters). */
export function slotKeepOutRect(slot: WallSlot, padding = 0): WallKeepOutRect | null {
  if (slot.kind === "none") return null;
  const hw = slot.width * 0.5 + padding;
  const hh = slot.height * 0.5 + padding;
  return {
    minX: -hw,
    maxX: hw,
    minY: slot.centerY - hh,
    maxY: slot.centerY + hh,
  };
}

/** Compute the world-space horizontal phase (in meters) along a cardinal wall's local +X axis. */
export function wallWorldUOrigin(virtualCoord: Tile, cardinal: Cardinal, tileSize: number): number {
  const [vx, vy] = virtualCoord;
  // Matches tileBuilder wallHolder rotations:
  // N (0): local +X = +gx,  S (PI): local +X = -gx,
  // E (-PI/2): local +X = -gy, W (+PI/2): local +X = +gy
  switch (cardinal) {
    case "N":
      return vx * tileSize;
    case "S":
      return -vx * tileSize;
    case "E":
      return -vy * tileSize;
    case "W":
      return vy * tileSize;
  }
}
