import * as THREE from "three";
import type { MaterialLibrary } from "../../graphics/materialLibrary.js";
import type { GeometryBatcher, RgbColor } from "./geometryBatcher.js";
import { loft, type Point3 } from "./loft.js";

/**
 * Parts shared by everything the player can work with, so all of it reads as made by one
 * smith and one carpenter. Dark iron holds things together. Worn oak between two iron
 * ferrules, thick enough to fill the fist, always means "take hold here".
 */
export const DARK_IRON: RgbColor = [0.98, 0.9, 0.84];
/** Iron rubbed bright by hands or by a moving part. */
export const POLISHED_IRON: RgbColor = [1.75, 1.95, 2.15];
/** Old bronze of keys, hubs and rings. */
export const AGED_BRONZE: RgbColor = [2.5, 1.62, 0.72];
/** Oak darkened by age, and oak bleached by many hands. */
export const AGED_OAK: RgbColor = [0.78, 0.76, 0.74];
export const WORN_OAK: RgbColor = [1.42, 1.34, 1.2];

const GRIP_RADIUS = 0.027;
export const OAK_UV = [3.8, 1.95] as const;

const FRONT = new THREE.Vector3(0, 0, 1);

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
    batch.addBufferGeometry(mats.ironGrate, ferrule.translate(at[0] + s * half, at[1], at[2]), { tone: POLISHED_IRON });
  }
}
