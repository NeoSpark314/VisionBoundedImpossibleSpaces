import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import { turn } from "../../core/propProfiles.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface PotionVialSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
  readonly corkSocket: THREE.Object3D;
  readonly liquid: THREE.Object3D;
}

/** Shared palette for emerald, ruby-red, and cobalt elixirs (linear RGB for liquid + sRGB tint for splats). */
export const POTION_PALETTES = [
  { name: "emerald", body: [0.024, 0.56, 0.24] as const, splatHex: 0x1e8f4b },
  { name: "ruby", body: [0.88, 0.055, 0.042] as const, splatHex: 0xa61c18 },
  { name: "cobalt", body: [0.048, 0.26, 1.02] as const, splatHex: 0x2558b8 },
] as const;

export function getPotionPalette(seed: number) {
  return POTION_PALETTES[Math.abs(Math.trunc(seed)) % POTION_PALETTES.length]!;
}

/**
 * Faceted alchemical potion vial with a full inner cavity driven by the Half-Life: Alyx–style
 * sloshing fluid shader (`mats.potionLiquid`). No refraction pass; 100% pure generator.
 */
export function buildPotionVialProp(
  mats: MaterialLibrary,
  seed = 0
): PropBuildResult<PotionVialSockets> {
  const root = new THREE.Group();
  root.name = "prop_potion_vial";
  const palette = getPotionPalette(seed);

  const batch = new GeometryBatcher();
  const glass = turn([
    [0, 0, 0.58], [34, 0, 0.76], [42, 4, 1], [44, 12, 0.8],
    [44, 82, 0.83], [41, 90, 1], [22, 109, 0.93], [18, 115, 0.65],
    [18, 133, 0.8], [23, 136, 0.95], [24, 144, 1], [21, 148, 1],
    [14, 148, 0.77], [13, 138, 0.6], [14, 113, 0.58], [36, 87, 0.82],
    [39, 81, 0.91], [39, 13, 0.7], [33, 9, 0.93], [0, 9, 0.74],
  ], 8, true);
  batch.addBufferGeometry(mats.vialGlass, glass.scale(0.001, 0.001, 0.001), { tone: [0.64, 0.87, 0.92] });

  // Forged neck collar & octagonal grip studs
  const collar = turn([
    [17, 114, 0.52], [22, 116, 1], [22, 120, 0.84], [20, 122, 0.53],
    [20, 130, 0.84], [22, 131, 1], [22, 134, 1], [17, 135, 0.63],
  ], 8, true);
  batch.addBufferGeometry(mats.vialInlay, collar.scale(0.001, 0.001, 0.001), { tone: [0.85, 0.49, 0.13] });
  for (let i = 0; i < 8; i++) {
    const stud = new THREE.OctahedronGeometry(3).translate(0, 126, 18.5).rotateY((i + 0.5) * Math.PI / 4);
    batch.addBufferGeometry(mats.vialInlay, stud.scale(0.001, 0.001, 0.001), { tone: [1, 0.63, 0.21] });
  }

  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  centerOfMass.position.set(0, 0.072, 0);
  const corkSocket = new THREE.Group();
  corkSocket.name = "socket_corkSocket";
  corkSocket.position.set(0, 0.156, 0);
  const liquid = new THREE.Group();
  liquid.name = "socket_liquid";
  root.add(centerOfMass, corkSocket, liquid);

  // Full closed inner bottle cavity (y = 10..112 mm) so the shader clips cleanly at any tilt
  // or full inversion, exposing inner back-faces as the glossy sloshing top meniscus.
  const liquidBatch = new GeometryBatcher();
  const cavity = turn([
    [0, 10, palette.body],
    [32, 10, palette.body],
    [37.5, 14, palette.body],
    [37.5, 81, palette.body],
    [34.5, 87, palette.body],
    [13.5, 111, palette.body],
    [0, 111, palette.body],
  ], 10, true);
  liquidBatch.addBufferGeometry(mats.potionLiquid, cavity.scale(0.001, 0.001, 0.001));
  const liqStats = liquidBatch.flushToGroup(liquid);
  liquid.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.name = "potion_liquid_mesh";
      obj.castShadow = false;
    }
  });

  // The wax travels with the stopper when the cork pops.
  const stopper = new GeometryBatcher();
  const cork = turn([
    [0, -25, 0.47], [12, -25, 0.53], [14, -8, 0.68], [17, 10, 0.91],
    [15, 14, 1], [0, 14, 0.91],
  ], 10, true);
  stopper.addBufferGeometry(mats.beeswax, cork.scale(0.001, 0.001, 0.001), { tone: [0.44, 0.19, 0.064] });
  const red = [0.43, 0.025, 0.013] as const;
  const seal = turn([[14, -9, 0.55], [20, -8, 0.84], [19, -4, 1], [15, -2, 0.8]], 10);
  stopper.addBufferGeometry(mats.beeswax, seal.scale(0.001, 0.001, 0.001), { tone: red });
  for (const [a, length] of [[0.24, 13], [0.67, 8], [-1.4, 11], [2.8, 9]] as const) {
    const drip = new THREE.IcosahedronGeometry(1, 1).scale(3, length / 2, 3);
    drip.rotateX(-0.49).translate(0, -6 - length / 2, 21).rotateY(a);
    stopper.addBufferGeometry(mats.beeswax, drip.scale(0.001, 0.001, 0.001), { tone: red });
  }
  const base = batch.flushToGroup(root);
  const cap = stopper.flushToGroup(corkSocket);
  return {
    root,
    sockets: { centerOfMass, corkSocket, liquid },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: [0, 0.082, 0], radius: 0.044, halfHeight: 0.082 },
    stats: {
      drawCalls: base.drawCalls + liqStats.drawCalls + cap.drawCalls,
      triangles: base.triangles + liqStats.triangles + cap.triangles,
    },
    dispose: () => disposeOwnedGeometries(root),
  };
}

/** Five angular glass bottle shards + the popped wax-sealed cork for shattering potions. */
export function buildPotionGlassShards(
  mats: MaterialLibrary,
  seed = 0
): PropBuildResult<Record<string, unknown>>[] {
  const palette = getPotionPalette(seed);
  const out: PropBuildResult<Record<string, unknown>>[] = [];
  const shardSpecs = [
    { a: 0.0, y: 0.032, w: 0.034, h: 0.046, d: 0.006 },
    { a: 1.25, y: 0.068, w: 0.030, h: 0.052, d: 0.006 },
    { a: 2.55, y: 0.042, w: 0.036, h: 0.040, d: 0.006 },
    { a: 3.85, y: 0.082, w: 0.026, h: 0.044, d: 0.005 },
    { a: 5.10, y: 0.024, w: 0.038, h: 0.034, d: 0.007 },
  ] as const;

  for (let i = 0; i < shardSpecs.length; i++) {
    const sp = shardSpecs[i]!;
    const root = new THREE.Group();
    root.name = `potion_glass_shard_${i}`;
    const batch = new GeometryBatcher();
    const shape = new THREE.Shape([
      new THREE.Vector2(-sp.w * 0.5, -sp.h * 0.42),
      new THREE.Vector2(sp.w * 0.45, -sp.h * 0.5),
      new THREE.Vector2(sp.w * 0.52, sp.h * 0.18),
      new THREE.Vector2(sp.w * 0.08, sp.h * 0.5),
      new THREE.Vector2(-sp.w * 0.46, sp.h * 0.3),
    ]);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: sp.d, bevelEnabled: false });
    geo.translate(0, 0, -sp.d * 0.5);
    const rx = Math.cos(sp.a) * 0.032;
    const rz = Math.sin(sp.a) * 0.032;
    geo.rotateY(-sp.a + Math.PI * 0.5).translate(rx, sp.y, rz);
    // Subtle wet potion tint clinging to the shattered glass edge
    const glassTone: readonly [number, number, number] = [
      0.58 + palette.body[0] * 0.24,
      0.74 + palette.body[1] * 0.22,
      0.80 + palette.body[2] * 0.20,
    ];
    batch.addBufferGeometry(mats.vialGlass, geo, { tone: glassTone });
    const stats = batch.flushToGroup(root);
    const bounds = new THREE.Box3().setFromObject(root);
    const center = bounds.getCenter(new THREE.Vector3());
    const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    out.push({
      root,
      sockets: {},
      bounds,
      colliderHint: {
        kind: "box",
        center: [center.x, center.y, center.z],
        halfExtents: [Math.max(0.012, half.x), Math.max(0.012, half.y), Math.max(0.012, half.z)],
      },
      stats,
      dispose: () => disposeOwnedGeometries(root),
    });
  }

  // Popped wax-sealed cork (distinct tumbling souvenir of the broken flask!)
  const corkRoot = new THREE.Group();
  corkRoot.name = "potion_cork_shard";
  const corkBatch = new GeometryBatcher();
  const corkGeo = turn([
    [0, -14, 0.5], [12, -14, 0.6], [16, 8, 0.92], [14, 13, 1], [0, 13, 0.9],
  ], 8, true);
  corkBatch.addBufferGeometry(mats.beeswax, corkGeo.scale(0.001, 0.001, 0.001).translate(0, 0.145, 0), {
    tone: [0.46, 0.20, 0.07],
  });
  const waxGeo = turn([[13, -2, 0.6], [18, -1, 0.9], [16, 6, 1], [0, 6, 0.85]], 8, true);
  corkBatch.addBufferGeometry(mats.beeswax, waxGeo.scale(0.001, 0.001, 0.001).translate(0, 0.148, 0), {
    tone: [0.43, 0.025, 0.013],
  });
  const corkStats = corkBatch.flushToGroup(corkRoot);
  const corkBounds = new THREE.Box3().setFromObject(corkRoot);
  const cc = corkBounds.getCenter(new THREE.Vector3());
  out.push({
    root: corkRoot,
    sockets: {},
    bounds: corkBounds,
    colliderHint: { kind: "box", center: [cc.x, cc.y, cc.z], halfExtents: [0.017, 0.016, 0.017] },
    stats: corkStats,
    dispose: () => disposeOwnedGeometries(corkRoot),
  });

  return out;
}

/**
 * Pure 2D organic puddle + 5 satellite splash droplets lying in XZ (`y = 0`, upward `+Y` normal).
 * Rendered via a single `InstancedMesh` in `BreakEffects` (zero extra draw calls per puddle).
 */
export function createPotionSplatGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushLobe = (cx: number, cz: number, rx: number, rz: number, segs: number, wobbleAmp: number, phase: number) => {
    const start = positions.length / 3;
    positions.push(cx, 0, cz);
    normals.push(0, 1, 0);
    uvs.push(0.5, 0.5);
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const w = 1 + wobbleAmp * (0.55 * Math.sin(a * 3 + phase) + 0.45 * Math.cos(a * 5 - phase * 1.4));
      const x = cx + Math.cos(a) * rx * w;
      const z = cz + Math.sin(a) * rz * w;
      positions.push(x, 0, z);
      normals.push(0, 1, 0);
      uvs.push(0.5 + x * 2, 0.5 + z * 2);
    }
    for (let i = 0; i < segs; i++) {
      const next = (i + 1) % segs;
      indices.push(start, start + 1 + next, start + 1 + i);
    }
  };

  // Main multi-lobed central puddle (unit radius ~0.16 m before instance scaling)
  pushLobe(0, 0, 0.145, 0.132, 20, 0.24, 0.7);
  // 5 organic satellite droplets splashed outward from impact
  const drops = [
    [0.19, 0.08, 0.036, 0.024, 0.4],
    [-0.17, 0.12, 0.030, 0.022, 1.8],
    [-0.16, -0.14, 0.040, 0.026, 2.9],
    [0.13, -0.17, 0.028, 0.020, 4.1],
    [0.02, 0.21, 0.024, 0.019, 5.2],
  ] as const;
  for (const [x, z, rx, rz, ph] of drops) {
    pushLobe(x, z, rx, rz, 8, 0.14, ph);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

export const potionVialPropSpec: PropGeneratorSpec<PotionVialSockets> = {
  id: "potion_vial",
  variantCount: POTION_PALETTES.length,
  label: "Faceted Potion Vial",
  category: "dynamic",
  artStatus: "polished",
  requiredSockets: ["centerOfMass", "corkSocket", "liquid"],
  build: (mats, _params, seed) => buildPotionVialProp(mats, seed ?? 0),
};
