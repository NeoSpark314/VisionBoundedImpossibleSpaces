import * as THREE from "three";
import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import type { BatchedBoxOptions, GeometryBatcher, RgbColor } from "./geometryBatcher.js";
import { loft, type Point3 } from "./loft.js";

/**
 * Parts shared by everything the player can work with, so all of it reads as made by one
 * smith and one carpenter. Dark iron holds things together. Worn oak between two iron
 * ferrules, thick enough to fill the fist, always means "take hold here".
 */
export const DARK_IRON: RgbColor = [0.98, 0.9, 0.84];
/** Iron rubbed bright by hands or by a moving part. */
export const POLISHED_IRON: RgbColor = [1.75, 1.95, 2.15];
/** Old bronze of keys, hubs and rings. Greener and darker than gold, so nobody takes it for loot. */
export const AGED_BRONZE: RgbColor = [1.55, 1.62, 0.9];
/** Oak darkened by age, and oak bleached by many hands. */
export const AGED_OAK: RgbColor = [0.78, 0.76, 0.74];
export const WORN_OAK: RgbColor = [1.42, 1.34, 1.2];

/** Oak of wheels and gears. Lighter than a frame, because it works in the dark of an opening. */
export const WHEEL_OAK: RgbColor = [1.12, 1.06, 0.98];

const GRIP_RADIUS = 0.027;
export const OAK_UV = [3.8, 1.95] as const;

const FRONT = new THREE.Vector3(0, 0, 1);

/** Every part shows another patch of the one shared texture, so that no two look copied. */
const patch = (x: number, y: number, z: number) => [(x * 7.31 + z * 3.17 + 5) % 1, (y * 5.23 + z * 4.41 + 5) % 1] as const;
/** Texture repeats per metre, across and along. Only oak differs from the rest. */
const repeats = (mat: THREE.Material): readonly [number, number] => mat.userData.repeats ?? [1, 1];

/** Box cut from the shared texture at its true scale, with the grain along its longest side. */
export function addBar(batch: GeometryBatcher, mat: THREE.Material, o: BatchedBoxOptions) {
  const [u, v] = patch(o.cx + (o.rotZ ?? 0), o.cy, o.cz);
  const across = repeats(mat)[1];
  batch.addBox(mat, { uvPhaseX: u, uvPhaseY: v, metersPerRepeat: 1 / across, alignVToLongest: across > 1, ...o });
}

/**
 * Cylinder, ring, disc or ball with the shared texture at its true scale. Three.js stretches one whole texture around
 * each of them. Here the texture runs out and back again around the part, which leaves no seam.
 */
export function addRound(batch: GeometryBatcher, mat: THREE.Material, geometry: THREE.BufferGeometry, { tone }: { tone: RgbColor }) {
  const uv = geometry.getAttribute("uv"), at = geometry.getAttribute("position"), [across, along] = repeats(mat);
  const mean = [0, 0, 0];
  for (let i = 0; i < at.count; i++) for (let k = 0; k < 3; k++) mean[k]! += at.getComponent(i, k) / at.count;
  const [pu, pv] = patch(mean[0]!, mean[1]!, mean[2]!), around = (t: number) => 1 - Math.abs(2 * t - 1);
  const set = (i: number, u: number, v: number) => uv.setXY(i, pu + u * across, pv + v * along);
  const disc = (i: number, r: number) => set(i, uv.getX(i) * 2 * r, uv.getY(i) * 2 * r);
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    if (geometry instanceof THREE.CylinderGeometry) {
      const { radiusTop: r, height, radialSegments, heightSegments } = geometry.parameters;
      if (i < (radialSegments + 1) * (heightSegments + 1)) set(i, around(u) * Math.PI * r, v * height);
      else disc(i, r);
    } else if (geometry instanceof THREE.TorusGeometry) {
      const { radius, tube, arc } = geometry.parameters;
      set(i, around(v) * Math.PI * tube, (arc < 6 ? u : around(u) / 2) * arc * radius);
    } else if (geometry instanceof THREE.CircleGeometry) disc(i, geometry.parameters.radius);
    else if (geometry instanceof THREE.SphereGeometry) set(i, around(u) * Math.PI * geometry.parameters.radius, v * geometry.parameters.thetaLength * geometry.parameters.radius);
  }
  batch.addBufferGeometry(mat, geometry, { tone });
}

/** Square hand-forged bolt head standing on a surface. */
export function boltHead(batch: GeometryBatcher, mats: MaterialLibrary, at: Point3, facing: Point3 = [0, 0, 1], size = 0.022) {
  const q = new THREE.Quaternion().setFromUnitVectors(FRONT, new THREE.Vector3(...facing).normalize());
  const h = size / 2;
  const ring = (r: number, z: number): Point3[] => ([[-r, -r], [r, -r], [r, r], [-r, r]] as const).map(([x, y]) => {
    const p = new THREE.Vector3(x, y, z).applyQuaternion(q);
    return [p.x + at[0], p.y + at[1], p.z + at[2]] as const;
  });
  loft(batch, mats.ironGrate, [ring(h, -0.002), ring(h * 0.92, size * 0.26), ring(h * 0.34, size * 0.62)], {
    tone: [1.75, 1.65, 1.55], uv: [1, 1], uvPhase: [at[0] * 7, at[1] * 7], shade: (_, k) => k ? 1.1 : 0.6,
  });
}

/** Flat forged strap following `path`, whose normals point away from the surface it holds. */
export function ironStrap(batch: GeometryBatcher, mats: MaterialLibrary, path: readonly { p: Point3; n: Point3 }[],
  side: Point3, width: number, thickness = 0.007, closed = false) {
  const e = Math.min(0.003, thickness * 0.45);
  const rings = path.map(({ p, n }) => {
    const at = (s: number, t: number): Point3 =>
      [p[0] + side[0] * s + n[0] * t, p[1] + side[1] * s + n[1] * t, p[2] + side[2] * s + n[2] * t];
    const w = width / 2;
    return [at(-w, 0), at(w, 0), at(w, thickness - e), at(w - e, thickness), at(e - w, thickness), at(-w, thickness - e)];
  });
  loft(batch, mats.ironGrate, rings, {
    tone: DARK_IRON, uv: [1, 1], uvPhase: [path[0]!.p[0] * 5, path[0]!.p[1] * 5], closed,
    shade: i => i === 0 ? 0 : i === 2 || i === 4 ? 1.5 : 1,
  });
}

/** Oak grip along x, held between two iron ferrules. */
export function oakGrip(batch: GeometryBatcher, mats: MaterialLibrary, at: Point3, length: number) {
  // Slightly swollen in the middle and polished where the palm rests.
  const half = length / 2, radius = GRIP_RADIUS, sides = 10, n = 4;
  const ring = (k: number): Point3[] => {
    const x = k / n * 2 - 1, r = radius * (1 - 0.16 * x * x);
    return Array.from({ length: sides }, (_, i) => {
      const a = i / sides * 2 * Math.PI;
      return [at[0] + x * half, at[1] + Math.cos(a) * r, at[2] + Math.sin(a) * r] as const;
    });
  };
  loft(batch, mats.timberWood, Array.from({ length: n + 1 }, (_, k) => ring(k)), {
    tone: WORN_OAK, uv: OAK_UV, uvPhase: [at[0] * 3, at[1] * 3], shade: (_, k) => k === 1 || k === 2 ? 1.12 : 0.94,
  });
  for (const s of [-1, 1]) {
    const ferrule = new THREE.CylinderGeometry(radius * 1.04, radius * 1.04, 0.014, sides).rotateZ(Math.PI / 2);
    addRound(batch, mats.ironGrate, ferrule.translate(at[0] + s * half, at[1], at[2]), { tone: POLISHED_IRON });
  }
}

/**
 * Flat piece cut out of a board or a plate, in the xy plane, `depth` thick around `z`. `grain` is the direction of the
 * fibres. Edges are worn lighter, and `tint` may darken or lighten it from place to place.
 */
export function cutPiece(batch: GeometryBatcher, mat: THREE.Material, outline: readonly (readonly [number, number])[], depth: number,
  o: { tone: RgbColor; z?: number; grain?: number; uv?: readonly [number, number]; bevel?: number; tint?: (x: number, y: number) => number }) {
  const { tone, z = 0, grain = Math.PI / 2, uv: [across, along] = [1, 1], bevel = 0.003, tint } = o;
  const geometry = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y))), {
    depth: depth - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1,
  }).translate(0, 0, z + bevel - depth / 2);
  const at = geometry.getAttribute("position"), n = geometry.getAttribute("normal"), uv = geometry.getAttribute("uv");
  const cos = Math.cos(grain), sin = Math.sin(grain), shift = outline[0]![0] * 7.3 + outline[0]![1] * 3.1 + grain;
  const colors = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), y = at.getY(i), side = Math.abs(n.getZ(i)) < 0.9;
    uv.setXY(i, shift + (y * cos - x * sin + (side ? at.getZ(i) : 0)) * across, shift + (x * cos + y * sin) * along);
    const light = (tint?.(x, y) ?? 1) * (!side ? 1 : Math.abs(n.getZ(i)) > 0.1 ? 1.3 : 0.82);
    for (let k = 0; k < 3; k++) colors[3 * i + k] = tone[k]! * light;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  batch.addBufferGeometry(mat, geometry);
}

/** Round boss, washer or pin along z between `from` and `to`. One that stands on something needs no `back`. */
export function boss(batch: GeometryBatcher, mat: THREE.Material, [x, y]: readonly [number, number], r: number, from: number, to: number, tone: RgbColor, sides = 10, back = false) {
  if (!back) addRound(batch, mat, new THREE.CircleGeometry(r, sides).rotateZ(-Math.PI / 2).translate(x, y, to), { tone });
  addRound(batch, mat, new THREE.CylinderGeometry(r, r, to - from, sides, 1, !back).rotateX(Math.PI / 2).translate(x, y, (from + to) / 2), { tone });
}
