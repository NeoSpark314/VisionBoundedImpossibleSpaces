import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface CryptRelicSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
  readonly glowCore: THREE.Object3D;
}

/**
 * Procedural placeholder for a High-Value Antique-Brass Crypt Relic (Astrolabe / Chalice Trophy).
 */
export function buildCryptRelicProp(mats: MaterialLibrary): PropBuildResult<CryptRelicSockets> {
  const root = new THREE.Group();
  root.name = "prop_crypt_relic";

  const batcher = new GeometryBatcher();
  // Stepped brass base + stem
  batcher.addBufferGeometry(mats.brass, new THREE.CylinderGeometry(0.048, 0.062, 0.025, 8), {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.0125, 0),
    ao: 0.94,
  });
  batcher.addBufferGeometry(mats.brass, new THREE.CylinderGeometry(0.014, 0.02, 0.07, 8), {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.058, 0),
    ao: 0.96,
  });
  // Intersecting brass astrolabe rings
  const ringA = new THREE.TorusGeometry(0.064, 0.008, 6, 16);
  batcher.addBufferGeometry(mats.brass, ringA, {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.155, 0),
    tone: [1.1, 1.0, 0.72],
    ao: 1.0,
  });
  const ringB = new THREE.TorusGeometry(0.052, 0.007, 6, 16);
  batcher.addBufferGeometry(mats.brass, ringB, {
    matrix: new THREE.Matrix4()
      .makeTranslation(0, 0.155, 0)
      .multiply(new THREE.Matrix4().makeRotationY(Math.PI * 0.5))
      .multiply(new THREE.Matrix4().makeRotationX(0.35)),
    tone: [1.1, 1.0, 0.72],
    ao: 1.0,
  });
  // Glowing amber heart crystal
  batcher.addBufferGeometry(mats.lanternGlass, new THREE.OctahedronGeometry(0.024, 0), {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.155, 0),
    ao: 1.0,
  });
  const stats = batcher.flushToGroup(root);

  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  centerOfMass.position.set(0, 0.12, 0);
  root.add(centerOfMass);

  const glowCore = new THREE.Object3D();
  glowCore.name = "socket_glowCore";
  glowCore.position.set(0, 0.155, 0);
  root.add(glowCore);

  return {
    root,
    sockets: { centerOfMass, glowCore },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: [0, 0.115, 0], radius: 0.068, halfHeight: 0.115 },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const cryptRelicPropSpec: PropGeneratorSpec<CryptRelicSockets> = {
  id: "crypt_relic",
  label: "Ornate Brass Crypt Relic",
  category: "collectible",
  artStatus: "placeholder",
  artBrief: "Sculpt engraved gimbaled brass astrolabe/chalice rings with faceted glowing amber core & clawed base.",
  requiredSockets: ["centerOfMass", "glowCore"],
  build: (mats) => buildCryptRelicProp(mats),
};
