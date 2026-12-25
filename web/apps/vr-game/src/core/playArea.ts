import { makeRectMask, type Tile } from "@vision-spaces/engine";
import type { PlayAreaFit } from "./types.js";

export interface SimulatedRoomPreset {
  readonly id: string;
  readonly label: string;
  readonly widthMeters: number;
  readonly heightMeters: number;
  /** Optional L-shape cutout fraction in top-right corner for testing non-rectangular masks. */
  readonly cutoutCornerMeters?: readonly [number, number];
}

export const DESKTOP_ROOM_PRESETS: readonly SimulatedRoomPreset[] = [
  { id: "compact", label: "2.6 × 2.6 m (Compact)", widthMeters: 2.6, heightMeters: 2.6 },
  { id: "living", label: "3.2 × 3.2 m (Living Room)", widthMeters: 3.2, heightMeters: 3.2 },
  { id: "large", label: "4.2 × 3.6 m (Large)", widthMeters: 4.2, heightMeters: 3.6 },
  {
    id: "l_shape",
    label: "3.4 × 3.4 m (L-Shaped)",
    widthMeters: 3.4,
    heightMeters: 3.4,
    cutoutCornerMeters: [1.1, 1.1],
  },
];

/** Standard 2D ray-casting point-in-polygon check on XZ plane. */
function pointInPolygon(x: number, z: number, poly: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]![0];
    const zi = poly[i]![1];
    const xj = poly[j]![0];
    const zj = poly[j]![1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Discretize an arbitrary WebXR `XRBoundedReferenceSpace` boundary polygon
 * (in XZ meters) into a walkable tile grid at `tileSize` with a safety inset.
 */
export function fitPlayAreaFromPolygon(
  polyMeters: readonly (readonly [number, number])[],
  tileSize: number,
  label = "WebXR Tracking Boundary",
  source: PlayAreaFit["source"] = "xr_boundary",
  safetyMarginMeters = 0.08
): PlayAreaFit {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of polyMeters) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  const usableW = Math.max(tileSize * 3, maxX - minX - 2 * safetyMarginMeters);
  const usableH = Math.max(tileSize * 3, maxZ - minZ - 2 * safetyMarginMeters);
  const cols = Math.max(3, Math.min(12, Math.floor(usableW / tileSize)));
  const rows = Math.max(3, Math.min(12, Math.floor(usableH / tileSize)));

  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const blocked: Tile[] = [];

  for (let gx = 0; gx < cols; gx++) {
    for (let gy = 0; gy < rows; gy++) {
      const wx = cx + (gx - (cols - 1) / 2) * tileSize;
      const wz = cz - (gy - (rows - 1) / 2) * tileSize;
      // Require tile center and inset corners to lie inside the physical polygon
      const inset = Math.max(0.05, tileSize * 0.35);
      const pts: [number, number][] = [
        [wx, wz],
        [wx - inset, wz - inset],
        [wx + inset, wz - inset],
        [wx - inset, wz + inset],
        [wx + inset, wz + inset],
      ];
      if (!pts.every(([px, pz]) => pointInPolygon(px, pz, polyMeters))) {
        blocked.push([gx, gy]);
      }
    }
  }

  return {
    label,
    source,
    mask: makeRectMask(cols, rows, blocked),
    tileSize,
    originOffsetX: cx,
    originOffsetZ: cz,
    polygonMeters: polyMeters,
  };
}

/** Build a desktop simulated play-area polygon and discretize it at `tileSize`. */
export function fitPlayAreaFromPreset(preset: SimulatedRoomPreset, tileSize: number): PlayAreaFit {
  const hw = preset.widthMeters / 2;
  const hh = preset.heightMeters / 2;
  let poly: [number, number][];
  if (preset.cutoutCornerMeters) {
    const [cw, ch] = preset.cutoutCornerMeters;
    // Cut out North-East corner (+X, -Z)
    poly = [
      [-hw, hh],
      [hw, hh],
      [hw, -hh + ch],
      [hw - cw, -hh + ch],
      [hw - cw, -hh],
      [-hw, -hh],
    ];
  } else {
    poly = [
      [-hw, hh],
      [hw, hh],
      [hw, -hh],
      [-hw, -hh],
    ];
  }
  return fitPlayAreaFromPolygon(poly, tileSize, preset.label, "desktop_preset", 0.04);
}

/**
 * Build an explicit manual `cols x rows` rectangular grid centered at (0, 0).
 * Ideal for Quest Passthrough calibration (align with real room via OS Recenter, then tune W/D/Tile).
 */
export function fitPlayAreaManualGrid(cols: number, rows: number, tileSize: number): PlayAreaFit {
  const c = Math.max(3, Math.min(10, Math.round(cols)));
  const r = Math.max(3, Math.min(10, Math.round(rows)));
  const hw = (c * tileSize) / 2;
  const hh = (r * tileSize) / 2;
  const poly: [number, number][] = [
    [-hw, hh],
    [hw, hh],
    [hw, -hh],
    [-hw, -hh],
  ];
  return {
    label: `Manual ${c}×${r} (${(c * tileSize).toFixed(1)} × ${(r * tileSize).toFixed(1)} m)`,
    source: "manual_grid",
    mask: makeRectMask(c, r, []),
    tileSize,
    originOffsetX: 0,
    originOffsetZ: 0,
    polygonMeters: poly,
  };
}
