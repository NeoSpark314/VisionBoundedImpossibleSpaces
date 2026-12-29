import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface RubbleStoneSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
}

/**
 * Procedural placeholder for a Fist-Sized Throwable Limestone Rubble Chunk.
 */
export function buildRubbleStoneProp(
  mats: MaterialLibrary,
  seed = 1
): PropBuildResult<RubbleStoneSockets> {
  const root = new THREE.Group();
  root.name = "prop_rubble_stone";

  const sx = 0.85 + ((Math.abs(seed) * 17) % 5) * 0.08;
  const sy = 0.72 + ((Math.abs(seed) * 31) % 4) * 0.08;
  const sz = 0.88 + ((Math.abs(seed) * 13) % 5) * 0.07;

  const batcher = new GeometryBatcher();
  const rock = new THREE.DodecahedronGeometry(0.056, 0);
  batcher.addBufferGeometry(mats.stoneBlock, rock, {
    matrix: new THREE.Matrix4()
      .makeTranslation(0, 0.048 * sy, 0)
      .multiply(new THREE.Matrix4().makeScale(sx, sy, sz)),
    tone: [0.92, 0.9, 0.86],
    ao: 0.9,
  });
  const stats = batcher.flushToGroup(root);

  const bounds = new THREE.Box3().setFromObject(root);
  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  bounds.getCenter(centerOfMass.position);
  root.add(centerOfMass);

  return {
    root,
    sockets: { centerOfMass },
    bounds,
    colliderHint: { kind: "sphere", center: [0, 0.048 * sy, 0], radius: 0.058 },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const rubbleStonePropSpec: PropGeneratorSpec<RubbleStoneSockets> = {
  id: "rubble_stone", variantCount: 20, // Combined periods 4 and 5.
  label: "Throwable Rubble Stone",
  category: "dynamic",
  artStatus: "placeholder",
  artBrief: "Sculpt chiseled fractured ashlar corner chunks with sharp cleaved planes and mossy underside tint.",
  requiredSockets: ["centerOfMass"],
  build: (mats, _params, seed) => buildRubbleStoneProp(mats, seed ?? 1),
};
