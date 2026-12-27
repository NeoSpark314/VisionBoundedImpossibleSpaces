import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface GoldCoinSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
}

/**
 * Procedural placeholder for a Chunky Stamped Octagonal Antique Gold Coin (`~3.8 cm` VR-readable scale).
 * Designed for Dungeons-of-Eternity-style magnetic force-pull (`pling-pling-pling!`).
 */
export function buildGoldCoinProp(mats: MaterialLibrary): PropBuildResult<GoldCoinSockets> {
  const root = new THREE.Group();
  root.name = "prop_gold_coin";

  const batcher = new GeometryBatcher();
  // Chunky octagonal stamped coin body + raised inner rim
  const body = new THREE.CylinderGeometry(0.019, 0.019, 0.005, 8);
  batcher.addBufferGeometry(mats.brass, body, {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.0025, 0),
    tone: [1.18, 1.06, 0.65],
    ao: 1.0,
  });
  const stamp = new THREE.CylinderGeometry(0.013, 0.013, 0.007, 8);
  batcher.addBufferGeometry(mats.brass, stamp, {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.0035, 0),
    tone: [1.08, 0.96, 0.56],
    ao: 0.94,
  });
  const stats = batcher.flushToGroup(root);

  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  centerOfMass.position.set(0, 0.003, 0);
  root.add(centerOfMass);

  return {
    root,
    sockets: { centerOfMass },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: [0, 0.003, 0], radius: 0.02, halfHeight: 0.004 },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const goldCoinPropSpec: PropGeneratorSpec<GoldCoinSockets> = {
  id: "gold_coin",
  label: "Stamped Octagonal Gold Coin",
  category: "collectible",
  artStatus: "placeholder",
  artBrief: "Sculpt hand-struck beveled octagonal coin rim with embossed mason crown/compass emblem & bright gold sheen.",
  requiredSockets: ["centerOfMass"],
  build: (mats) => buildGoldCoinProp(mats),
};
