import { makeRectMask, type Tile } from "@vision-spaces/engine";
import { MIN_TILE_SIZE, rotateLocalXZ, worldToLocalXZ, type PlayAreaFit } from "./types.js";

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

/** Normalize an angle into `[-PI/4, PI/4)` since a rectangular grid has 90-degree symmetry. */
function normalizeQuarterTurn(rad: number): number {
  const halfPi = Math.PI / 2;
  let a = ((rad % halfPi) + halfPi) % halfPi;
  if (a >= Math.PI / 4) a -= halfPi;
  return a;
}

/** Normalize any yaw angle into `(-PI, PI]`. */
export function normalizeYaw(rad: number): number {
  let a = (rad + Math.PI) % (2 * Math.PI);
  if (a <= 0) a += 2 * Math.PI;
  return a - Math.PI;
}

interface OrientedFitCandidate {
  readonly yaw: number;
  readonly cols: number;
  readonly rows: number;
  readonly originOffsetX: number;
  readonly originOffsetZ: number;
  readonly blocked: Tile[];
  readonly walkableCount: number;
  readonly localW: number;
  readonly localH: number;
}

function evaluatePolygonAtYaw(
  polyMeters: readonly (readonly [number, number])[],
  tileSize: number,
  yaw: number,
  safetyMarginMeters: number
): OrientedFitCandidate {
  let minLX = Infinity;
  let maxLX = -Infinity;
  let minLZ = Infinity;
  let maxLZ = -Infinity;
  for (const [x, z] of polyMeters) {
    const { lx, lz } = worldToLocalXZ(x, z, 0, 0, yaw);
    if (lx < minLX) minLX = lx;
    if (lx > maxLX) maxLX = lx;
    if (lz < minLZ) minLZ = lz;
    if (lz > maxLZ) maxLZ = lz;
  }

  const localW = maxLX - minLX;
  const localH = maxLZ - minLZ;
  const usableW = Math.max(tileSize * 3, localW - 2 * safetyMarginMeters);
  const usableH = Math.max(tileSize * 3, localH - 2 * safetyMarginMeters);
  const cols = Math.max(3, Math.min(12, Math.floor(usableW / tileSize)));
  const rows = Math.max(3, Math.min(12, Math.floor(usableH / tileSize)));

  const lcx = (minLX + maxLX) / 2;
  const lcz = (minLZ + maxLZ) / 2;
  const worldCenter = rotateLocalXZ(lcx, lcz, yaw);
  const cx = worldCenter.x;
  const cz = worldCenter.z;

  const blocked: Tile[] = [];
  const inset = Math.max(0.05, tileSize * 0.35);

  for (let gx = 0; gx < cols; gx++) {
    for (let gy = 0; gy < rows; gy++) {
      const tileLX = (gx - (cols - 1) / 2) * tileSize;
      const tileLZ = -(gy - (rows - 1) / 2) * tileSize;
      const localPts: readonly [number, number][] = [
        [tileLX, tileLZ],
        [tileLX - inset, tileLZ - inset],
        [tileLX + inset, tileLZ - inset],
        [tileLX - inset, tileLZ + inset],
        [tileLX + inset, tileLZ + inset],
      ];
      let allInside = true;
      for (const [px, pz] of localPts) {
        const w = rotateLocalXZ(px, pz, yaw);
        if (!pointInPolygon(cx + w.x, cz + w.z, polyMeters)) {
          allInside = false;
          break;
        }
      }
      if (!allInside) {
        blocked.push([gx, gy]);
      }
    }
  }

  return {
    yaw,
    cols,
    rows,
    originOffsetX: cx,
    originOffsetZ: cz,
    blocked,
    walkableCount: cols * rows - blocked.length,
    localW,
    localH,
  };
}

export interface BoundarySignature {
  readonly vertexCount: number;
  readonly minDim: number;
  readonly maxDim: number;
  readonly area: number;
}

/**
 * Compute continuous, rotation-invariant geometric features of a WebXR boundary polygon
 * (minimum oriented bounding box extents + area) for robust room matching.
 */
export function computeBoundarySignature(
  polyMeters: readonly (readonly [number, number])[]
): BoundarySignature {
  if (polyMeters.length < 3) {
    return { vertexCount: 0, minDim: 0, maxDim: 0, area: 0 };
  }

  // Signed shoelace polygon area
  let area2 = 0;
  for (let i = 0; i < polyMeters.length; i++) {
    const [x1, z1] = polyMeters[i]!;
    const [x2, z2] = polyMeters[(i + 1) % polyMeters.length]!;
    area2 += x1 * z2 - x2 * z1;
  }
  const area = Math.abs(area2) * 0.5;

  // Minimum oriented bounding box extents (rotation-invariant)
  let bestBoxArea = Infinity;
  let bestD1 = 0;
  let bestD2 = 0;
  for (let i = 0; i < polyMeters.length; i++) {
    const [x1, z1] = polyMeters[i]!;
    const [x2, z2] = polyMeters[(i + 1) % polyMeters.length]!;
    const dx = x2 - x1;
    const dz = z2 - z1;
    if (dx * dx + dz * dz < 1e-6) continue;
    const yaw = normalizeQuarterTurn(Math.atan2(-dz, dx));
    let minLX = Infinity;
    let maxLX = -Infinity;
    let minLZ = Infinity;
    let maxLZ = -Infinity;
    for (const [px, pz] of polyMeters) {
      const { lx, lz } = worldToLocalXZ(px, pz, 0, 0, yaw);
      if (lx < minLX) minLX = lx;
      if (lx > maxLX) maxLX = lx;
      if (lz < minLZ) minLZ = lz;
      if (lz > maxLZ) maxLZ = lz;
    }
    const w = maxLX - minLX;
    const h = maxLZ - minLZ;
    if (w * h < bestBoxArea) {
      bestBoxArea = w * h;
      bestD1 = Math.min(w, h);
      bestD2 = Math.max(w, h);
    }
  }

  return {
    vertexCount: polyMeters.length,
    minDim: bestD1,
    maxDim: bestD2,
    area,
  };
}

/**
 * Continuous tolerance check determining whether two XR boundary polygons describe the same
 * physical room despite small headset tracking/relocalization drift (no quantization cliffs).
 */
export function areBoundarySignaturesSameRoom(a: BoundarySignature, b: BoundarySignature): boolean {
  if (a.vertexCount < 3 || b.vertexCount < 3) return false;
  if (Math.abs(a.minDim - b.minDim) > 0.22) return false;
  if (Math.abs(a.maxDim - b.maxDim) > 0.22) return false;
  const areaTol = Math.max(0.6, Math.max(a.area, b.area) * 0.08);
  return Math.abs(a.area - b.area) <= areaTol;
}

/**
 * Human-readable stable room key derived from a boundary signature (used as storage map key;
 * matching uses continuous `areBoundarySignaturesSameRoom` to avoid bin-boundary cliffs).
 */
export function computeBoundaryFingerprint(
  polyMeters: readonly (readonly [number, number])[]
): string {
  const sig = computeBoundarySignature(polyMeters);
  if (sig.vertexCount < 3) return "empty";
  return `v${sig.vertexCount}:${sig.minDim.toFixed(2)}x${sig.maxDim.toFixed(2)}:a${sig.area.toFixed(2)}`;
}

/**
 * Discretize an arbitrary WebXR `XRBoundedReferenceSpace` boundary polygon
 * (in XZ meters) into a walkable tile grid at `tileSize` with a safety inset.
 *
 * Automatically evaluates candidate edge-aligned orientations so angled Guardian
 * rooms align parallel to real walls and maximize usable walkable tiles.
 */
export function fitPlayAreaFromPolygon(
  polyMeters: readonly (readonly [number, number])[],
  tileSize: number,
  label = "WebXR Tracking Boundary",
  source: PlayAreaFit["source"] = "xr_boundary",
  safetyMarginMeters = 0.08,
  explicitYaw?: number
): PlayAreaFit {
  tileSize = Math.max(MIN_TILE_SIZE, tileSize);
  const candidateYaws: number[] = [];
  if (explicitYaw !== undefined) {
    candidateYaws.push(normalizeYaw(explicitYaw));
  } else {
    candidateYaws.push(0);
    for (let i = 0; i < polyMeters.length; i++) {
      const [x1, z1] = polyMeters[i]!;
      const [x2, z2] = polyMeters[(i + 1) % polyMeters.length]!;
      const dx = x2 - x1;
      const dz = z2 - z1;
      if (dx * dx + dz * dz < 0.04) continue; // ignore tiny <20cm edge noise
      const yaw = normalizeQuarterTurn(Math.atan2(-dz, dx));
      if (!candidateYaws.some((existing) => Math.abs(existing - yaw) < 0.02)) {
        candidateYaws.push(yaw);
      }
    }
  }

  let best: OrientedFitCandidate | null = null;
  for (const yaw of candidateYaws) {
    const cand = evaluatePolygonAtYaw(polyMeters, tileSize, yaw, safetyMarginMeters);
    if (!best) {
      best = cand;
      continue;
    }
    const betterWalkable = cand.walkableCount > best.walkableCount;
    const sameWalkable = cand.walkableCount === best.walkableCount;
    const tighterBox = cand.localW * cand.localH < best.localW * best.localH - 0.05;
    const sameBox = Math.abs(cand.localW * cand.localH - best.localW * best.localH) <= 0.05;
    const closerToAxis = Math.abs(cand.yaw) < Math.abs(best.yaw) - 0.01;

    if (betterWalkable || (sameWalkable && (tighterBox || (sameBox && closerToAxis)))) {
      best = cand;
    }
  }

  const chosen = best!;
  return {
    label,
    source,
    mask: makeRectMask(chosen.cols, chosen.rows, chosen.blocked),
    tileSize,
    originOffsetX: chosen.originOffsetX,
    originOffsetZ: chosen.originOffsetZ,
    rotationYaw: chosen.yaw,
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
  return fitPlayAreaFromPolygon(poly, tileSize, preset.label, "desktop_preset", 0.04, 0);
}

/**
 * Build an explicit manual `cols x rows` rectangular grid positioned at
 * `(originOffsetX, originOffsetZ)` and rotated by `rotationYaw`.
 */
export function fitPlayAreaManualGrid(
  cols: number,
  rows: number,
  tileSize: number,
  originOffsetX = 0,
  originOffsetZ = 0,
  rotationYaw = 0
): PlayAreaFit {
  tileSize = Math.max(MIN_TILE_SIZE, tileSize);
  const c = Math.max(3, Math.min(10, Math.round(cols)));
  const r = Math.max(3, Math.min(10, Math.round(rows)));
  const hw = (c * tileSize) / 2;
  const hh = (r * tileSize) / 2;
  const localCorners: readonly [number, number][] = [
    [-hw, hh],
    [hw, hh],
    [hw, -hh],
    [-hw, -hh],
  ];
  const poly: [number, number][] = localCorners.map(([lx, lz]) => {
    const w = rotateLocalXZ(lx, lz, rotationYaw);
    return [originOffsetX + w.x, originOffsetZ + w.z];
  });
  return {
    label: `${(c * tileSize).toFixed(1)} × ${(r * tileSize).toFixed(1)} m`,
    source: "manual_grid",
    mask: makeRectMask(c, r, []),
    tileSize,
    originOffsetX,
    originOffsetZ,
    rotationYaw: normalizeYaw(rotationYaw),
    polygonMeters: poly,
  };
}
