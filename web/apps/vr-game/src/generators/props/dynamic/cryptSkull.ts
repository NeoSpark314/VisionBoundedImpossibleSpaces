import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface CryptSkullSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
}

/**
 * Procedural placeholder for a Chunky Throwable Crypt Skull (fits nicely in wall alcoves & VR palm).
 */
export function buildCryptSkullProp(mats: MaterialLibrary): PropBuildResult<CryptSkullSockets> {
  const root = new THREE.Group();
  root.name = "prop_crypt_skull";

  const boneTone: readonly [number, number, number] = [0.96, 0.91, 0.8];
  const socketTone: readonly [number, number, number] = [0.24, 0.2, 0.16];

  const batcher = new GeometryBatcher();
  // Cranium dome
  const cranium = new THREE.DodecahedronGeometry(0.072, 1);
  batcher.addBufferGeometry(mats.trimStone, cranium, {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.088, -0.008).multiply(new THREE.Matrix4().makeScale(0.92, 1.0, 1.08)),
    tone: boneTone,
    ao: 0.95,
  });
  // Jaw / cheekbones block
  batcher.addBox(mats.trimStone, {
    cx: 0,
    cy: 0.036,
    cz: 0.032,
    sx: 0.082,
    sy: 0.062,
    sz: 0.068,
    tone: boneTone,
    aoFront: 0.9,
    aoSide: 0.84,
  });
  // Recessed dark eye sockets
  for (const sx of [-1, 1]) {
    batcher.addBox(mats.pitDarkStone, {
      cx: sx * 0.024,
      cy: 0.076,
      cz: 0.062,
      sx: 0.022,
      sy: 0.02,
      sz: 0.016,
      tone: socketTone,
      aoFront: 0.45,
    });
  }
  const stats = batcher.flushToGroup(root);

  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  centerOfMass.position.set(0, 0.078, 0.005);
  root.add(centerOfMass);

  return {
    root,
    sockets: { centerOfMass },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "sphere", center: [0, 0.08, 0.005], radius: 0.082 },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const cryptSkullPropSpec: PropGeneratorSpec<CryptSkullSockets> = {
  id: "crypt_skull",
  label: "Weathered Crypt Skull",
  category: "dynamic",
  artStatus: "placeholder",
  artBrief: "Sculpt chunky beveled brow ridge, zygomatic arches, recessed nasal cavity, and notched upper teeth.",
  requiredSockets: ["centerOfMass"],
  build: (mats) => buildCryptSkullProp(mats),
};
