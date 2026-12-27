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
 * Procedural placeholder for Dripping Ceiling Water & Glossy Wet Floor Puddle (`damp`/`deep` tiers).
 */
export function buildDrippingWaterProp(mats: MaterialLibrary): PropBuildResult<DrippingWaterSockets> {
  const root = new THREE.Group();
  root.name = "prop_dripping_water";

  const batcher = new GeometryBatcher();
  // Glossy dark puddle disc sitting just above y = 0 + ripple ring
  const puddle = new THREE.CylinderGeometry(0.16, 0.16, 0.004, 16);
  batcher.addBufferGeometry(mats.pitDarkStone, puddle, {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.003, 0),
    tone: [0.55, 0.62, 0.72],
    ao: 0.9,
  });
  const ripple = new THREE.TorusGeometry(0.055, 0.003, 6, 16);
  batcher.addBufferGeometry(mats.lanternGlass, ripple, {
    matrix: new THREE.Matrix4()
      .makeTranslation(0, 0.006, 0)
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI * 0.5)),
    tone: [0.7, 0.85, 0.95],
    ao: 1.0,
  });
  // Suspended droplet placeholder
  batcher.addBufferGeometry(mats.lanternGlass, new THREE.OctahedronGeometry(0.012, 0), {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.45, 0).multiply(new THREE.Matrix4().makeScale(0.7, 1.45, 0.7)),
    tone: [0.75, 0.9, 1.0],
    ao: 1.0,
  });
  const stats = batcher.flushToGroup(root);

  const puddleCenter = new THREE.Object3D();
  puddleCenter.name = "socket_puddleCenter";
  puddleCenter.position.set(0, 0.006, 0);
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
  artStatus: "placeholder",
  artBrief: "Sculpt irregular glossy puddle contour, low-roughness specular water film & animated teardrop + ripple rings.",
  requiredSockets: ["dripOrigin", "puddleCenter"],
  build: (mats) => buildDrippingWaterProp(mats),
};
