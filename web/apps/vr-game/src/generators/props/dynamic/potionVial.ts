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

/** Shared palette for emerald, ruby-red, and cobalt elixirs (linear RGB in the bottle, sRGB once spilled). */
export const POTION_PALETTES = [
  { name: "emerald", body: [0.024, 0.56, 0.24] as const, splatHex: 0x1e8f4b },
  { name: "ruby", body: [0.88, 0.055, 0.042] as const, splatHex: 0xa61c18 },
  { name: "cobalt", body: [0.048, 0.26, 1.02] as const, splatHex: 0x2558b8 },
] as const;

export function getPotionPalette(seed: number) {
  return POTION_PALETTES[Math.abs(Math.trunc(seed)) % POTION_PALETTES.length]!;
}

const SIDES = 16;
/** Outside of the hand-blown bottle in millimetres, foot to lip. */
const OUTER: readonly (readonly [number, number])[] = [
  [30, 0], [38, 2], [43, 8], [44, 18], [44, 72], [42.5, 83], [37, 94], [28, 104], [21, 111], [18, 118],
  [18, 132], [22, 135], [24.5, 141], [23, 147], [18, 149],
];
const WALL = 4.5;

function outerRadius(y: number): number {
  for (let i = 1; i < OUTER.length; i++) {
    const [r1, y1] = OUTER[i]!, [r0, y0] = OUTER[i - 1]!;
    if (y <= y1) return r0 + (r1 - r0) * Math.max(0, (y - y0) / (y1 - y0));
  }
  return OUTER[OUTER.length - 1]![0];
}

/**
 * Hand-blown potion vial with a full inner cavity driven by the Half-Life: Alyx–style
 * sloshing fluid shader (`mats.potionLiquid`). The glass has a real inner wall, so its two
 * bright rims show the thickness without a refraction pass.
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
    [0, 5, 0.7], [20, 3, 0.74], ...OUTER.map(([r, y]) => [r, y, 0.95] as const),
    [14, 146, 0.8], [13.5, 116, 0.75], [23, 104, 0.8], [33, 92, 0.85], [38, 81, 0.9], [39.5, 70, 0.9],
    [39.5, 16, 0.9], [36, 11, 0.95], [22, 10, 0.85], [0, 13, 0.8],
  ], SIDES);
  batch.addBufferGeometry(mats.vialGlass, glass.scale(0.001, 0.001, 0.001), { tone: [0.72, 0.9, 0.92] });

  // Forged neck collar & octagonal grip studs
  const collar = turn([
    [17, 114, 0.52], [22, 116, 1], [22, 120, 0.84], [20, 122, 0.53],
    [20, 130, 0.84], [22, 131, 1], [22, 134, 1], [17, 135, 0.63],
  ], SIDES);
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

  // Full closed inner bottle cavity (y = 10..113 mm) so the shader clips cleanly at any tilt
  // or full inversion, exposing inner back-faces as the glossy sloshing top meniscus.
  const liquidBatch = new GeometryBatcher();
  const cavity = turn([
    [0, 13.5, palette.body],
    [22, 10.5, palette.body],
    [35.5, 11.5, palette.body],
    [39, 16, palette.body],
    [39, 70, palette.body],
    [37.5, 81, palette.body],
    [32.5, 92, palette.body],
    [22.5, 104, palette.body],
    [13, 113, palette.body],
    [0, 113, palette.body],
  ], SIDES);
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
  ], 12);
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

/** Curved pieces of the actual bottle wall, its thick foot, and the popped wax-sealed cork. */
export function buildPotionGlassShards(
  mats: MaterialLibrary,
  seed = 0
): PropBuildResult<Record<string, unknown>>[] {
  const palette = getPotionPalette(seed);
  const out: PropBuildResult<Record<string, unknown>>[] = [];
  // Wet with potion, so the pieces keep a hint of its color.
  const tone: readonly [number, number, number] = [
    0.58 + palette.body[0] * 0.24, 0.74 + palette.body[1] * 0.22, 0.80 + palette.body[2] * 0.20,
  ];
  // Center angle, center height, half angle, half height. The last one is the neck and shoulder.
  const pieces = [
    [0.0, 38, 0.52, 25], [1.35, 62, 0.44, 24], [2.6, 34, 0.5, 21], [3.8, 58, 0.4, 27], [5.1, 40, 0.48, 23],
    [4.4, 108, 0.95, 20],
  ] as const;

  pieces.forEach(([angle, height, halfAngle, halfHeight], i) => {
    const root = new THREE.Group();
    root.name = `potion_glass_shard_${i}`;
    const batch = new GeometryBatcher();
    batch.addBufferGeometry(mats.vialGlass, bottleShard(angle, height, halfAngle, halfHeight, seed * 7 + i), { tone });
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
  });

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

/** One jagged piece of the bottle wall in metres: outer face, inner face and the broken edge between them. */
function bottleShard(angle: number, height: number, halfAngle: number, halfHeight: number, seed: number): THREE.BufferGeometry {
  const rim = 11;
  const outline = Array.from({ length: rim }, (_, i) => {
    const a = i / rim * Math.PI * 2;
    // Alternate long points and shallow bites, never the same twice around.
    const reach = (i % 2 ? 0.72 : 1) + 0.16 * Math.sin(seed * 2.7 + i * 4.1);
    return [Math.cos(a) * reach, Math.sin(a) * reach] as const;
  });
  // Rings from the middle outward follow the curve of the bottle.
  const params = [[0, 0] as const, ...[0.5, 1].flatMap(k => outline.map(([x, y]) => [x * k, y * k] as const))];
  const positions: number[] = [], colors: number[] = [];
  const point = ([x, y]: readonly [number, number], inside: boolean) => {
    const mm = height + y * halfHeight, a = angle + x * halfAngle;
    const r = outerRadius(mm) - (inside ? WALL : 0);
    return [Math.cos(a) * r / 1000, mm / 1000, Math.sin(a) * r / 1000];
  };
  const triangle = (a: number[], b: number[], c: number[], tone: number) => {
    positions.push(...a, ...b, ...c);
    for (let i = 0; i < 9; i++) colors.push(tone);
  };
  for (const inside of [false, true]) {
    const p = params.map(v => point(v, inside));
    const face = (a: number, b: number, c: number) =>
      inside ? triangle(p[a]!, p[b]!, p[c]!, 0.85) : triangle(p[a]!, p[c]!, p[b]!, 0.95);
    for (let i = 0; i < rim; i++) {
      const next = (i + 1) % rim;
      face(0, 1 + i, 1 + next);
      face(1 + i, 1 + rim + i, 1 + rim + next);
      face(1 + i, 1 + rim + next, 1 + next);
    }
  }
  for (let i = 0; i < rim; i++) {
    const a = outline[i]!, b = outline[(i + 1) % rim]!;
    triangle(point(a, false), point(b, true), point(b, false), 1);
    triangle(point(a, false), point(a, true), point(b, true), 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2));
  geo.computeVertexNormals();
  // Keep both faces smooth around the bottle and leave the broken edge sharp.
  const p = geo.attributes.position!, n = geo.attributes.normal!;
  const faces = rim * 3 * 3 * 2;
  for (let i = 0; i < faces; i++) {
    const sign = i < faces / 2 ? 1 : -1, x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z) || 1;
    const lean = n.getY(i);
    const flat = Math.sqrt(Math.max(0, 1 - lean * lean));
    n.setXYZ(i, sign * x / r * flat, lean, sign * z / r * flat);
  }
  return geo;
}

export const potionVialPropSpec: PropGeneratorSpec<PotionVialSockets> = {
  id: "potion_vial",
  variantCount: POTION_PALETTES.length,
  label: "Hand-blown Potion Vial",
  category: "dynamic",
  artStatus: "polished",
  requiredSockets: ["centerOfMass", "corkSocket", "liquid"],
  build: (mats, _params, seed) => buildPotionVialProp(mats, seed ?? 0),
};
