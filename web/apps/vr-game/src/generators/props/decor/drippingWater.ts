import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface DrippingWaterSockets extends Record<string, unknown> {
  readonly dripOrigin: THREE.Object3D;
  readonly puddleCenter: THREE.Object3D;
}

/**
 * Procedural Dripping Ceiling Water & Glossy Wet Floor Puddle (`decor` studio prop,
 * sharing `mats.flowingWater` with the live `AmbientWaterDrips` system).
 */
export function buildDrippingWaterProp(mats: MaterialLibrary): PropBuildResult<DrippingWaterSockets> {
  const root = new THREE.Group();
  root.name = "prop_dripping_water";

  const batcher = new GeometryBatcher();
  // Glossy animated puddle film sitting just above y = 0 + ripple ring
  const puddle = new THREE.CylinderGeometry(0.15, 0.16, 0.003, 18);
  batcher.addBufferGeometry(mats.flowingWater, puddle, {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.0025, 0),
    tone: [0.75, 0.86, 0.92],
    ao: 0.95,
  });
  const ripple = new THREE.TorusGeometry(0.055, 0.0025, 6, 18);
  batcher.addBufferGeometry(mats.vialGlass, ripple, {
    matrix: new THREE.Matrix4()
      .makeTranslation(0, 0.005, 0)
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI * 0.5)),
    tone: [0.78, 0.9, 0.98],
    ao: 1.0,
  });
  // Teardrop falling from ceiling origin
  batcher.addBufferGeometry(mats.vialGlass, new THREE.OctahedronGeometry(0.009, 1), {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.52, 0).multiply(new THREE.Matrix4().makeScale(0.6, 1.55, 0.6)),
    tone: [0.82, 0.94, 1.0],
    ao: 1.0,
  });
  const stats = batcher.flushToGroup(root);

  const puddleCenter = new THREE.Object3D();
  puddleCenter.name = "socket_puddleCenter";
  puddleCenter.position.set(0, 0.005, 0);
  root.add(puddleCenter);

  const dripOrigin = new THREE.Object3D();
  dripOrigin.name = "socket_dripOrigin";
  dripOrigin.position.set(0, 1.85, 0);
  root.add(dripOrigin);

  return {
    root,
    sockets: { dripOrigin, puddleCenter },
    bounds: new THREE.Box3().setFromObject(root),
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const drippingWaterPropSpec: PropGeneratorSpec<DrippingWaterSockets> = {
  id: "dripping_water",
  label: "Dripping Water & Wet Puddle",
  category: "decor",
  artStatus: "polished",
  artBrief: "Glossy animated puddle film with falling teardrop and splash ripple rings.",
  requiredSockets: ["dripOrigin", "puddleCenter"],
  build: (mats) => buildDrippingWaterProp(mats),
};
