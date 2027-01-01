import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import { hewnOak } from "../../core/hewnOak.js";
import { loft, type Point3 } from "../../core/loft.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult, PropColliderHint } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";
import { addBar, addRound, AGED_BRONZE, boss, cutPiece, DARK_IRON, OAK_UV, WHEEL_OAK, WORN_OAK } from "../../core/workshop.js";

/** One tooth every 50 mm of pitch circle, so that all gears fit each other. */
const TOOTH_PITCH = 0.05, TOOTH = 0.0115;
export const GEAR_THICKNESS = 0.04;
export const LOOSE_TEETH = 12;
export const gearRadius = (teeth: number) => teeth * TOOTH_PITCH / (2 * Math.PI);

/** Radius of every hub. */
const HUB = 0.034;

/** Ring of oak pieces in the xy plane. `outer` gives their outline between two angles, and dark pegs hold every joint. */
export function emitFelloes(batch: GeometryBatcher, mats: MaterialLibrary, pieces: number, from: number, inner: number,
  outer: (from: number, to: number) => (readonly [number, number])[], depth: number, z = 0) {
  const step = 2 * Math.PI / pieces, gap = 0.007, bends = Math.ceil(8 / pieces);
  for (let i = 0; i < pieces; i++) {
    const a = from + i * step, b = a + step, arc: (readonly [number, number])[] = [];
    for (let k = bends; k >= 0; k--) {
      const t = a + gap + (b - a - 2 * gap) * k / bends;
      arc.push([Math.cos(t) * inner, Math.sin(t) * inner]);
    }
    const shade = [1, 0.84, 1.1, 0.92][i % 4]!, rim = Math.max(...outer(a + gap, b - gap).map(p => Math.hypot(...p)));
    cutPiece(batch, mats.timberWood, [...outer(a + gap, b - gap), ...arc], depth, {
      tone: WHEEL_OAK, z, grain: (a + b) / 2 + Math.PI / 2, uv: OAK_UV,
      // Grease near the hub, and wood rubbed pale where it touches something.
      tint: (x, y) => shade * (0.72 + 0.42 * (Math.hypot(x, y) - inner) / (rim - inner)),
    });
  }
}

/** Two crossed beams between the hub and the rim. */
export function emitSpokes(batch: GeometryBatcher, mats: MaterialLibrary, angle: number, reach: number, depth: number, z = 0) {
  for (const k of [0, 1]) hewnOak(batch, mats.timberWood, { cx: 0, cy: 0, cz: z, sx: 0.03, sy: 2 * reach, sz: depth, rotZ: angle + k * Math.PI / 2, tone: WHEEL_OAK });
}

/** Hub of old bronze around a dark hole. */
export function emitHub(batch: GeometryBatcher, mats: MaterialLibrary, half: number, at: readonly [number, number, number] = [0, 0, 0], back = false) {
  const [x, y, z] = at, r = HUB;
  boss(batch, mats.ironGrate, [x, y], r, z - half, z + half, AGED_BRONZE, 12, back);
  for (const s of back ? [-1, 1] : [1]) addRound(batch, mats.ironGrate, new THREE.TorusGeometry(r - 0.006, 0.0055, 5, 12).translate(x, y, z + s * half), { tone: AGED_BRONZE });
  boss(batch, mats.ironGrate, [x, y], r - 0.012, z - half - 0.001, z + half + 0.001, [0.14, 0.13, 0.12], 10, back);
}

/**
 * Oak gear in the xy plane, centred on its axle along z. Its first tooth points along x. Its rim is pegged together
 * from a few pieces like a cart wheel. The hub is separate, because a round one need not turn.
 */
export function emitGear(batch: GeometryBatcher, mats: MaterialLibrary, teeth: number, bothSides = false) {
  const r = gearRadius(teeth), step = 2 * Math.PI / teeth, half = GEAR_THICKNESS / 2, inner = Math.max(0.026, r - 0.037);
  const pieces = teeth % 4 || teeth < 12 ? 2 : 4, from = -step / 2;
  emitFelloes(batch, mats, pieces, from, inner, (a, b) => {
    const points: (readonly [number, number])[] = [], at = (t: number, radius: number) => points.push([Math.cos(t) * radius, Math.sin(t) * radius]);
    at(a, r - TOOTH);
    for (let i = Math.ceil(a / step); i * step < b; i++)
      for (const [t, radius] of [[-0.27, r - TOOTH], [-0.17, r + TOOTH], [0.17, r + TOOTH], [0.27, r - TOOTH]] as const) at((i + t) * step, radius);
    at(b, r - TOOTH);
    return points;
  }, GEAR_THICKNESS);
  if (inner > HUB) emitSpokes(batch, mats, Math.PI / 4, inner + 0.006, GEAR_THICKNESS - 0.012);
  // Dark pegs on both sides of every joint.
  const middle = (inner + r - TOOTH) / 2;
  for (let i = 0; i < pieces; i++) for (const s of [-1, 1]) {
    const t = from + i * 2 * Math.PI / pieces + s * 0.011 / middle;
    boss(batch, mats.timberWood, [Math.cos(t) * middle, Math.sin(t) * middle], 0.0055, bothSides ? -half - 0.003 : 0, half + 0.003, [0.42, 0.38, 0.34], 6, bothSides);
  }
  // One pale peg makes slow turning visible.
  const t = step * (teeth >> 2);
  boss(batch, mats.timberWood, [Math.cos(t) * middle, Math.sin(t) * middle], 0.0105, -half - 0.007, half + 0.007, WORN_OAK, 8, bothSides);
}

type PartSockets = { readonly centerOfMass: THREE.Object3D };

function part(name: string, height: number, colliderHint: PropColliderHint, emit: (batch: GeometryBatcher) => void): PropBuildResult<PartSockets> {
  const root = new THREE.Group(), batch = new GeometryBatcher(), centerOfMass = new THREE.Object3D();
  root.name = "prop_" + name;
  emit(batch);
  const stats = batch.flushToGroup(root);
  centerOfMass.name = "socket_centerOfMass";
  centerOfMass.position.y = height;
  root.add(centerOfMass);
  return { root, sockets: { centerOfMass }, stats, colliderHint, bounds: new THREE.Box3().setFromObject(root), dispose: () => disposeOwnedGeometries(root) };
}

/** The missing gear. It lies flat on its side, so its axle points up. */
export const oakGearPropSpec: PropGeneratorSpec<PartSockets> = {
  id: "oak_gear", label: "Loose oak gear", category: "dynamic", artStatus: "polished", requiredSockets: ["centerOfMass"],
  build(mats) {
    const y = GEAR_THICKNESS / 2 + 0.01;
    return part("oak_gear", y, { kind: "cylinder", center: [0, y, 0], radius: gearRadius(LOOSE_TEETH) + 0.006, halfHeight: y }, batch => {
      const gear = new THREE.Group(), flat = new GeometryBatcher();
      emitGear(flat, mats, LOOSE_TEETH, true);
      emitHub(flat, mats, GEAR_THICKNESS / 2 + 0.008, [0, 0, 0], true);
      flat.flushToGroup(gear);
      for (const mesh of gear.children as THREE.Mesh[])
        batch.addBufferGeometry(mesh.material as THREE.Material, mesh.geometry.rotateX(-Math.PI / 2).translate(0, y, 0));
    });
  },
};

const WEIGHT = [0.096, 0.1, 0.1] as const;

/** Blocky iron weight with a ring to take hold of. */
export const ironWeightPropSpec: PropGeneratorSpec<PartSockets> = {
  id: "iron_weight", label: "Iron weight", category: "dynamic", artStatus: "polished", requiredSockets: ["centerOfMass"],
  build(mats) {
    const [sx, sy, sz] = WEIGHT;
    return part("iron_weight", sy / 2, { kind: "box", center: [0, sy / 2, 0], halfExtents: [sx / 2, sy / 2, sz / 2] }, batch => {
      // Cast in one piece: a foot, a body that narrows upward, and a shoulder that carries the ring.
      const ring = ([y, k]: readonly [number, number]): Point3[] => {
        const x = sx / 2 * k, z = sz / 2 * k, c = 0.009;
        return [[-x + c, z], [x - c, z], [x, z - c], [x, c - z], [x - c, -z], [c - x, -z], [-x, c - z], [-x, z - c]].map(([px, pz]) => [px!, y, pz!] as const);
      };
      const profile = [[0, 0.95], [0.005, 1], [0.024, 1], [0.03, 0.9], [0.07, 0.76], [0.075, 0.84], [0.094, 0.84], [sy, 0.74]] as const;
      loft(batch, mats.ironGrate, profile.map(ring), { tone: [1.35, 1.27, 1.18], uv: [1.6, 1.6],
        // Cut corners and the edges of both collars are rubbed.
        shade: (side, k) => (side % 2 ? 1.45 : 1) * ([0.8, 1.15, 1.5, 0.72, 0.9, 1.2, 1.55][k] ?? 1) });
      for (const s of [-1, 1]) addBar(batch, mats.ironGrate, { cx: s * 0.02, cy: sy + 0.006, cz: 0, sx: 0.014, sy: 0.026, sz: 0.026, tone: DARK_IRON });
      addRound(batch, mats.ironGrate, new THREE.TorusGeometry(0.028, 0.0095, 6, 12).translate(0, sy + 0.026, 0), { tone: AGED_BRONZE });
    });
  },
};

/** Middle of the bow, tip and thickness of the key along x. */
export const KEY = { bow: -0.05, tip: 0.083, flat: 0.011 } as const;

/** Big bronze key along x, lying flat, with the middle of its thickness at y = 0. */
export function emitKey(batch: GeometryBatcher, mats: MaterialLibrary) {
  const bronze = (geometry: THREE.BufferGeometry, light = 1) => addRound(batch, mats.ironGrate, geometry, { tone: AGED_BRONZE.map(c => c * light) as [number, number, number] });
  const shaft = (r: number, from: number, to: number, light = 1) =>
    bronze(new THREE.CylinderGeometry(r, r, to - from, 8).rotateZ(Math.PI / 2).translate((from + to) / 2, 0, 0), light);
  // Eight-sided bow, thick enough for two fingers.
  bronze(new THREE.TorusGeometry(0.0225, 0.0095, 6, 8).rotateX(Math.PI / 2).rotateY(Math.PI / 8).translate(KEY.bow, 0, 0), 1.1);
  shaft(0.0095, KEY.bow + 0.028, KEY.tip);
  for (const [x, r] of [[KEY.bow + 0.034, 0.0135], [KEY.bow + 0.046, 0.0125], [KEY.tip - 0.003, 0.011]] as const) shaft(r, x - 0.004, x + 0.004, 1.25);
  // Two broad bits with a step cut into the longer one.
  for (const [x, from, to, wide] of [[KEY.tip - 0.012, 0.004, 0.021, 0.014], [KEY.tip - 0.014, 0.02, 0.036, 0.01], [KEY.tip - 0.033, 0.004, 0.028, 0.013]] as const)
    addBar(batch, mats.ironGrate, { cx: x, cy: 0, cz: (from + to) / 2, sx: wide, sy: 0.016, sz: to - from, tone: AGED_BRONZE });
}

/** Key to a locked chest. */
export const ironKeyPropSpec: PropGeneratorSpec<PartSockets> = {
  id: "iron_key", label: "Big bronze key", category: "dynamic", artStatus: "polished", requiredSockets: ["centerOfMass"],
  build(mats) {
    return part("iron_key", KEY.flat, { kind: "box", center: [0, KEY.flat, 0], halfExtents: [0.083, KEY.flat, 0.03] }, batch =>
      batch.withTransform(0, 0, KEY.flat, 0, () => emitKey(batch, mats)));
  },
};

/** Half the length and the radius of a piece of chalk along x. */
export const CHALK = { half: 0.055, radius: 0.014 } as const;

/** Thick stub of chalk, worn round at the end that draws. */
export const chalkStubPropSpec: PropGeneratorSpec<PartSockets> = {
  id: "chalk_stub", label: "Chalk", category: "dynamic", artStatus: "polished", requiredSockets: ["centerOfMass"],
  build(mats) {
    const { half, radius: r } = CHALK;
    return part("chalk_stub", r, { kind: "box", center: [0, r, 0], halfExtents: [half, r, r] }, batch => {
      const profile = [[0, -half], [r * 0.9, -half], [r, 0.004 - half], [r * 0.94, half * 0.4], [r * 0.8, half - 0.008], [r * 0.45, half], [0, half]] as const;
      batch.addBufferGeometry(mats.agedBone, new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 9).rotateZ(-Math.PI / 2).translate(0, r, 0), { tone: [1.9, 1.95, 2.05] });
    });
  },
};
