import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import { emitCompass } from "../../core/guildMarks.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface WayfinderTrimSockets extends Record<string, unknown> {
  readonly chevronMount: THREE.Object3D;
}

/** The brass compass points along +X before placement on a threshold or lintel. */
export function buildWayfinderTrimProp(mats: MaterialLibrary): PropBuildResult<WayfinderTrimSockets> {
  const root = new THREE.Group();
  root.name = "prop_wayfinder_trim";

  const batcher = new GeometryBatcher();
  batcher.addBeveledStone(mats.trimStone, {
    x0: -0.08, x1: 0.08, y0: -0.045, y1: 0.045,
    zBase: 0, depth: 0.013, bevel: 0.005, uvPhaseX: 0, uvPhaseY: 0,
    aoBase: 0.52, aoFace: 0.87,
  });
  emitCompass(batcher, mats, new THREE.Matrix4().makeScale(0.001, 0.001, 0.001));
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
  artStatus: "polished",
  requiredSockets: ["chevronMount"],
  build: (mats) => buildWayfinderTrimProp(mats),
};
