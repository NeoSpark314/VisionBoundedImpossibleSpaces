import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries, hashInt } from "../../core/uvTools.js";

export interface RubbleStoneSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
}

interface CleavePlane {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly d: number;
}

const VARIANTS: readonly {
  readonly scale: readonly [number, number, number];
  readonly planes: readonly CleavePlane[];
}[] = [
  // 0: Fractured ashlar corner block (two crisp dressed faces + diagonal break)
  {
    scale: [1.14, 0.78, 0.96],
    planes: [
      { nx: 0, ny: 1, nz: 0, d: 0.039 },
      { nx: 1, ny: 0.08, nz: 0.12, d: 0.052 },
      { nx: -0.62, ny: 0.56, nz: -0.55, d: 0.044 },
      { nx: 0.15, ny: 0.25, nz: 0.95, d: 0.048 },
    ],
  },
  // 1: Wedge-shaped spall chunk (sloping fractured top, broad resting base)
  {
    scale: [1.22, 0.72, 0.86],
    planes: [
      { nx: 0.32, ny: 0.92, nz: -0.22, d: 0.036 },
      { nx: -0.88, ny: 0.38, nz: 0.28, d: 0.050 },
      { nx: 0.25, ny: 0.30, nz: -0.92, d: 0.044 },
    ],
  },
  // 2: Chunky split cobble with stepped fracture ledge
  {
    scale: [0.96, 0.86, 1.08],
    planes: [
      { nx: -0.18, ny: 0.96, nz: 0.20, d: 0.043 },
      { nx: 0.82, ny: 0.45, nz: -0.35, d: 0.047 },
      { nx: -0.78, ny: 0.22, nz: -0.58, d: 0.049 },
    ],
  },
  // 3: Heavy broken lintel corner (broad dressed front, sheared rear)
  {
    scale: [1.08, 0.82, 1.12],
    planes: [
      { nx: 0.05, ny: 0.98, nz: 0.18, d: 0.041 },
      { nx: 0.74, ny: 0.25, nz: 0.62, d: 0.050 },
      { nx: -0.45, ny: 0.50, nz: -0.74, d: 0.046 },
    ],
  },
];

/**
 * Sculpted fist-sized throwable quarry rubble chunk: chiseled cleaved limestone faces,
 * flat resting underside, and subtle mossy base AO (1 draw call, 4 distinct variants).
 */
export function buildRubbleStoneProp(
  mats: MaterialLibrary,
  seed = 1
): PropBuildResult<RubbleStoneSockets> {
  const root = new THREE.Group();
  root.name = "prop_rubble_stone";

  const vIdx = ((Math.trunc(seed) % VARIANTS.length) + VARIANTS.length) % VARIANTS.length;
  const spec = VARIANTS[vIdx]!;
  const [sx, sy, sz] = spec.scale;

  const baseGeo = new THREE.IcosahedronGeometry(0.062, 1);
  const pos = baseGeo.getAttribute("position") as THREE.BufferAttribute;
  let minY = Infinity;

  // Deterministic micro-chipping + sharp quarry cleavage planes + flat resting bottom
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i) * sx;
    let y = pos.getY(i) * sy;
    let z = pos.getZ(i) * sz;

    const jitter = 0.92 + hashInt(vIdx + 11, Math.round((x + 1) * 400) * 17 + Math.round((y + 1) * 400) * 31 + Math.round((z + 1) * 400), 91) * 0.15;
    x *= jitter;
    y *= jitter;
    z *= jitter;

    for (const p of spec.planes) {
      const len = Math.hypot(p.nx, p.ny, p.nz);
      const nx = p.nx / len;
      const ny = p.ny / len;
      const nz = p.nz / len;
      const dot = x * nx + y * ny + z * nz;
      if (dot > p.d) {
        const excess = dot - p.d;
        x -= nx * excess;
        y -= ny * excess;
        z -= nz * excess;
      }
    }

    // Flatten the underside cleanly so the chunk sits stably on stone floors and shelves
    const floorCut = -0.036 * sy;
    if (y < floorCut) y = floorCut + (y - floorCut) * 0.12;
    if (y < minY) minY = y;
    pos.setXYZ(i, x, y, z);
  }

  // Seat flush at y = 0 and compute crisp flat-faceted quarry normals + mossy underside vertex AO
  baseGeo.translate(0, -minY, 0);
  const flat = baseGeo.index ? baseGeo.toNonIndexed() : baseGeo;
  if (flat !== baseGeo) baseGeo.dispose();
  flat.computeVertexNormals();

  const fPos = flat.getAttribute("position") as THREE.BufferAttribute;
  const fNorm = flat.getAttribute("normal") as THREE.BufferAttribute;
  const fUv = flat.getAttribute("uv") as THREE.BufferAttribute;
  const colors = new Float32Array(fPos.count * 3);
  flat.computeBoundingBox();
  const maxY = Math.max(0.05, flat.boundingBox!.max.y);

  for (let i = 0; i < fPos.count; i++) {
    const x = fPos.getX(i);
    const y = fPos.getY(i);
    const z = fPos.getZ(i);
    const ny = fNorm.getY(i);
    const hNorm = THREE.MathUtils.clamp(y / maxY, 0, 1);

    // Tri-planar-like UV projection scaled to quarry micro-stone grain
    const u = (Math.abs(ny) > 0.65 ? x : x + z) * 4.5 + vIdx * 0.27;
    const v = (Math.abs(ny) > 0.65 ? z : y) * 4.5 + vIdx * 0.19;
    fUv.setXY(i, u, v);

    // Subtle olive-damp underside tint transitioning to warm dry cleaved limestone on upper faces
    const damp = THREE.MathUtils.clamp(1 - hNorm * 2.1, 0, 1);
    const ao = 0.64 + 0.34 * hNorm + Math.max(0, ny) * 0.08;
    colors[i * 3] = (0.90 - damp * 0.14) * ao;
    colors[i * 3 + 1] = (0.87 - damp * 0.06) * ao;
    colors[i * 3 + 2] = (0.81 - damp * 0.16) * ao;
  }
  flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const batcher = new GeometryBatcher();
  batcher.addBufferGeometry(mats.stoneBlock, flat);
  const stats = batcher.flushToGroup(root);

  const bounds = new THREE.Box3().setFromObject(root);
  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  bounds.getCenter(centerOfMass.position);
  root.add(centerOfMass);

  const size = bounds.getSize(new THREE.Vector3());
  const radius = Math.max(0.044, Math.min(size.x, size.y, size.z) * 0.52);

  return {
    root,
    sockets: { centerOfMass },
    bounds,
    colliderHint: {
      kind: "sphere",
      center: [centerOfMass.position.x, centerOfMass.position.y, centerOfMass.position.z],
      radius,
    },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const rubbleStonePropSpec: PropGeneratorSpec<RubbleStoneSockets> = {
  id: "rubble_stone",
  variantCount: VARIANTS.length,
  label: "Fractured Quarry Rubble Stone",
  category: "dynamic",
  artStatus: "polished",
  requiredSockets: ["centerOfMass"],
  build: (mats, _params, seed) => buildRubbleStoneProp(mats, seed ?? 1),
};
