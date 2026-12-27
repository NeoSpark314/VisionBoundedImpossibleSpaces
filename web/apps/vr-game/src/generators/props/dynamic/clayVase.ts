import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface ClayVaseSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
}

const VASE_PROFILES: readonly (readonly (readonly [number, number])[])[] = [
  // 0: Tall Terracotta Amphora
  [
    [0.0, 0.0],
    [0.048, 0.0],
    [0.082, 0.10],
    [0.076, 0.18],
    [0.038, 0.23],
    [0.052, 0.275],
    [0.042, 0.28],
    [0.032, 0.235],
  ],
  // 1: Squat Dark-Glazed Urn
  [
    [0.0, 0.0],
    [0.062, 0.0],
    [0.102, 0.085],
    [0.092, 0.145],
    [0.055, 0.18],
    [0.068, 0.205],
    [0.056, 0.208],
    [0.046, 0.178],
  ],
  // 2: Cracked Storage Jar
  [
    [0.0, 0.0],
    [0.065, 0.0],
    [0.088, 0.075],
    [0.086, 0.17],
    [0.062, 0.215],
    [0.072, 0.238],
    [0.062, 0.24],
    [0.054, 0.21],
  ],
];

/**
 * Procedural placeholder for Breakable Terracotta Clay Vases & Amphorae (3 silhouettes via `seed % 3`).
 */
export function buildClayVaseProp(
  mats: MaterialLibrary,
  seed = 0
): PropBuildResult<ClayVaseSockets> {
  const root = new THREE.Group();
  root.name = "prop_clay_vase";

  const variant = Math.abs(seed) % VASE_PROFILES.length;
  const pts = VASE_PROFILES[variant]!.map(([r, y]) => new THREE.Vector2(r, y));
  const tone: readonly [number, number, number] =
    variant === 1 ? [0.54, 0.48, 0.44] : variant === 2 ? [0.84, 0.62, 0.46] : [0.92, 0.56, 0.38];

  const batcher = new GeometryBatcher();
  batcher.addBufferGeometry(mats.trimStone, new THREE.LatheGeometry(pts, 12), { tone, ao: 0.94 });
  const stats = batcher.flushToGroup(root);

  const bounds = new THREE.Box3().setFromObject(root);
  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  bounds.getCenter(centerOfMass.position);
  root.add(centerOfMass);

  const size = bounds.getSize(new THREE.Vector3());
  return {
    root,
    sockets: { centerOfMass },
    bounds,
    colliderHint: {
      kind: "cylinder",
      center: [0, size.y * 0.5, 0],
      radius: Math.max(size.x, size.z) * 0.48,
      halfHeight: size.y * 0.5,
    },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const clayVasePropSpec: PropGeneratorSpec<ClayVaseSockets> = {
  id: "clay_vase",
  label: "Breakable Clay Vase / Amphora",
  category: "dynamic",
  artStatus: "placeholder",
  artBrief: "Add sculpted twin ceramic ear handles, ribbed shoulder bands, beveled rim & chunky fracture shard sub-generator.",
  requiredSockets: ["centerOfMass"],
  build: (mats, _params, seed) => buildClayVaseProp(mats, seed ?? 0),
};
