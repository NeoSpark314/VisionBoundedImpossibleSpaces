import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult, PropColliderHint } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";
import { AGED_BRONZE, AGED_OAK, boltHead, DARK_IRON, POLISHED_IRON, WORN_OAK } from "../../core/workshop.js";

/** One tooth every 50 mm of pitch circle, so that all gears fit each other. */
const TOOTH_PITCH = 0.05, TOOTH = 0.0115;
export const GEAR_THICKNESS = 0.04;
export const LOOSE_TEETH = 12;
export const gearRadius = (teeth: number) => teeth * TOOTH_PITCH / (2 * Math.PI);

/** Oak gear in the xy plane, centred on its axle along z. Its first tooth points along x. */
export function emitGear(batch: GeometryBatcher, mats: MaterialLibrary, teeth: number, peg = true) {
  const r = gearRadius(teeth), step = 2 * Math.PI / teeth, shape = new THREE.Shape(), half = GEAR_THICKNESS / 2;
  for (let i = 0; i < teeth; i++)
    for (const [k, [at, radius]] of ([[-0.27, r - TOOTH], [-0.17, r + TOOTH], [0.17, r + TOOTH], [0.27, r - TOOTH]] as const).entries()) {
      const a = (i + at) * step, x = Math.cos(a) * radius, y = Math.sin(a) * radius;
      if (i || k) shape.lineTo(x, y);
      else shape.moveTo(x, y);
    }
  shape.closePath();
  const bevel = 0.003;
  const body = new THREE.ExtrudeGeometry(shape, { depth: GEAR_THICKNESS - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1 });
  batch.addBufferGeometry(mats.timberWood, body.translate(0, 0, bevel - half), { tone: AGED_OAK });
  // Two straps keep the boards together, and a hub carries the load.
  for (const s of [-1, 1]) {
    batch.addBox(mats.ironGrate, { cx: 0, cy: s * r * 0.5, cz: 0, sx: r * 1.3, sy: 0.02, sz: GEAR_THICKNESS + 0.01, tone: DARK_IRON });
    for (const x of [-1, 1]) for (const z of [-1, 1]) boltHead(batch, mats, [x * r * 0.5, s * r * 0.5, z * (half + 0.005)], [0, 0, z], 0.014);
  }
  for (const [radius, depth, tone] of [[0.034, GEAR_THICKNESS + 0.016, DARK_IRON], [0.022, GEAR_THICKNESS + 0.02, [0.2, 0.19, 0.18]]] as const)
    batch.addBufferGeometry(mats.ironGrate, new THREE.CylinderGeometry(radius, radius, depth, 10).rotateX(Math.PI / 2), { tone });
  // One pale peg makes slow turning visible.
  if (peg) batch.addBufferGeometry(mats.timberWood, new THREE.CylinderGeometry(0.01, 0.01, GEAR_THICKNESS + 0.016, 8)
    .rotateX(Math.PI / 2).translate(r * 0.78, 0, 0), { tone: WORN_OAK });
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
  id: "oak_gear", label: "Loose oak gear", category: "dynamic", artStatus: "placeholder", requiredSockets: ["centerOfMass"],
  build(mats) {
    const y = GEAR_THICKNESS / 2 + 0.01;
    return part("oak_gear", y, { kind: "cylinder", center: [0, y, 0], radius: gearRadius(LOOSE_TEETH) + 0.006, halfHeight: y }, batch => {
      const gear = new THREE.Group(), flat = new GeometryBatcher();
      emitGear(flat, mats, LOOSE_TEETH);
      flat.flushToGroup(gear);
      for (const mesh of gear.children as THREE.Mesh[])
        batch.addBufferGeometry(mesh.material as THREE.Material, mesh.geometry.rotateX(-Math.PI / 2).translate(0, y, 0));
    });
  },
};

const WEIGHT = [0.096, 0.1, 0.1] as const;

/** Blocky iron weight with a ring to take hold of. */
export const ironWeightPropSpec: PropGeneratorSpec<PartSockets> = {
  id: "iron_weight", label: "Iron weight", category: "dynamic", artStatus: "placeholder", requiredSockets: ["centerOfMass"],
  build(mats) {
    const [sx, sy, sz] = WEIGHT;
    return part("iron_weight", sy / 2, { kind: "box", center: [0, sy / 2, 0], halfExtents: [sx / 2, sy / 2, sz / 2] }, batch => {
      batch.addBox(mats.ironGrate, { cx: 0, cy: sy / 2, cz: 0, sx: sx - 0.008, sy, sz: sz - 0.008, tone: DARK_IRON });
      for (const y of [0.014, sy - 0.014]) batch.addBox(mats.ironGrate, { cx: 0, cy: y, cz: 0, sx, sy: 0.022, sz, tone: [1.2, 1.1, 1.02] });
      batch.addBufferGeometry(mats.ironGrate, new THREE.TorusGeometry(0.026, 0.0085, 6, 12).translate(0, sy + 0.02, 0), { tone: POLISHED_IRON });
    });
  },
};

/** Middle of the bow, tip and thickness of the key along x. */
export const KEY = { bow: -0.05, tip: 0.083, flat: 0.011 } as const;

/** Big bronze key along x, lying flat, with the middle of its thickness at y = 0. */
export function emitKey(batch: GeometryBatcher, mats: MaterialLibrary) {
  const bronze = (geometry: THREE.BufferGeometry, light = 1) => batch.addBufferGeometry(mats.ironGrate, geometry, { tone: AGED_BRONZE.map(c => c * light) as [number, number, number] });
  const shaft = (r: number, from: number, to: number, light = 1) =>
    bronze(new THREE.CylinderGeometry(r, r, to - from, 8).rotateZ(Math.PI / 2).translate((from + to) / 2, 0, 0), light);
  bronze(new THREE.TorusGeometry(0.0225, 0.0095, 6, 12).rotateX(Math.PI / 2).translate(KEY.bow, 0, 0), 1.15);
  shaft(0.0095, KEY.bow + 0.028, KEY.tip);
  for (const x of [KEY.bow + 0.036, KEY.bow + 0.052]) shaft(0.0135, x - 0.005, x + 0.005, 1.2);
  for (const [x, length] of [[KEY.tip - 0.012, 0.03], [KEY.tip - 0.032, 0.022]] as const)
    batch.addBox(mats.ironGrate, { cx: x, cy: 0, cz: length / 2 + 0.006, sx: 0.013, sy: 0.016, sz: length, tone: AGED_BRONZE });
}

/** Key to a locked chest. */
export const ironKeyPropSpec: PropGeneratorSpec<PartSockets> = {
  id: "iron_key", label: "Big bronze key", category: "dynamic", artStatus: "placeholder", requiredSockets: ["centerOfMass"],
  build(mats) {
    return part("iron_key", KEY.flat, { kind: "box", center: [0, KEY.flat, 0], halfExtents: [0.083, KEY.flat, 0.03] }, batch =>
      batch.withTransform(0, 0, KEY.flat, 0, () => emitKey(batch, mats)));
  },
};

/** Half the length and the radius of a piece of chalk along x. */
export const CHALK = { half: 0.055, radius: 0.014 } as const;

/** Thick stub of chalk, worn round at the end that draws. */
export const chalkStubPropSpec: PropGeneratorSpec<PartSockets> = {
  id: "chalk_stub", label: "Chalk", category: "dynamic", artStatus: "placeholder", requiredSockets: ["centerOfMass"],
  build(mats) {
    const { half, radius: r } = CHALK;
    return part("chalk_stub", r, { kind: "box", center: [0, r, 0], halfExtents: [half, r, r] }, batch => {
      const profile = [[0, -half], [r * 0.9, -half], [r, 0.004 - half], [r * 0.94, half * 0.4], [r * 0.8, half - 0.008], [r * 0.45, half], [0, half]] as const;
      batch.addBufferGeometry(mats.trimStone, new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 9).rotateZ(-Math.PI / 2).translate(0, r, 0), { tone: [2.1, 2.05, 1.95] });
    });
  },
};
