import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface WayfinderTrimSockets extends Record<string, unknown> {
  readonly chevronMount: THREE.Object3D;
}

/**
 * Procedural placeholder for Baked-In Diegetic Wayfinder Trim:
 * subtle carved stone/brass directional chevron mounted on doorway lintels or floor thresholds
 * to distinguish the Main Descent Backbone from side spur alcoves without floating HUD arrows.
 */
export function buildWayfinderTrimProp(mats: MaterialLibrary): PropBuildResult<WayfinderTrimSockets> {
  const root = new THREE.Group();
  root.name = "prop_wayfinder_trim";

  const batcher = new GeometryBatcher();
  // Carved limestone backing medallion
  batcher.addBeveledStone(mats.trimStone, {
    x0: -0.08,
    x1: 0.08,
    y0: -0.045,
    y1: 0.045,
    zBase: 0,
    depth: 0.016,
    bevel: 0.005,
    uvPhaseX: 0,
    uvPhaseY: 0,
    aoBase: 0.68,
    aoFace: 0.92,
  });
  // Inlaid antique-brass directional chevron pointing +X (rotated in placement to point deeper)
  const armGeoA = new THREE.BoxGeometry(0.062, 0.016, 0.01);
  batcher.addBufferGeometry(mats.brass, armGeoA, {
    matrix: new THREE.Matrix4()
      .makeTranslation(0.01, 0.014, 0.018)
      .multiply(new THREE.Matrix4().makeRotationZ(-0.55)),
    ao: 1.0,
  });
  const armGeoB = new THREE.BoxGeometry(0.062, 0.016, 0.01);
  batcher.addBufferGeometry(mats.brass, armGeoB, {
    matrix: new THREE.Matrix4()
      .makeTranslation(0.01, -0.014, 0.018)
      .multiply(new THREE.Matrix4().makeRotationZ(0.55)),
    ao: 1.0,
  });
  const stats = batcher.flushToGroup(root);

  const chevronMount = new THREE.Object3D();
  chevronMount.name = "socket_chevronMount";
  chevronMount.position.set(0, 0, 0.02);
  root.add(chevronMount);

  return {
    root,
    sockets: { chevronMount },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, 0, 0.012], halfExtents: [0.085, 0.05, 0.014] },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const wayfinderTrimPropSpec: PropGeneratorSpec<WayfinderTrimSockets> = {
  id: "wayfinder_trim",
  label: "Diegetic Wayfinder Chevron",
  category: "decor",
  artStatus: "placeholder",
  artBrief: "Sculpt recessed mason's compass chevron relief with burnished brass inlay for backbone lintels & thresholds.",
  requiredSockets: ["chevronMount"],
  build: (mats) => buildWayfinderTrimProp(mats),
};
