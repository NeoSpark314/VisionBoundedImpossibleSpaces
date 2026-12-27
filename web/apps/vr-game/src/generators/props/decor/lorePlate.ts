import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import { emitLorePlate } from "../../core/guildMarks.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface LorePlateSockets extends Record<string, unknown> {
  /** Center of the front engraved face (`+z`), where a canvas text plate or decal mounts. */
  readonly plateFace: THREE.Object3D;
}

/** Cast bronze inscription with a reserved mount just above the recessed text. */
export function buildLorePlateProp(mats: MaterialLibrary, seed = 0): PropBuildResult<LorePlateSockets> {
  const root = new THREE.Group();
  root.name = "prop_lore_plate";

  const w = 0.28;
  const h = 0.19;
  const batcher = new GeometryBatcher();
  emitLorePlate(batcher, mats, seed);
  const stats = batcher.flushToGroup(root);

  const plateFace = new THREE.Object3D();
  plateFace.name = "socket_plateFace";
  plateFace.position.set(0, 0, 0.028);
  root.add(plateFace);

  return {
    root,
    sockets: { plateFace },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, 0, 0.015], halfExtents: [w * 0.56, h * 0.56, 0.02] },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const lorePlatePropSpec: PropGeneratorSpec<LorePlateSockets> = {
  id: "lore_plate",
  label: "Engraved Bronze Delver Plate",
  category: "decor",
  artStatus: "polished",
  requiredSockets: ["plateFace"],
  build: (mats, _params, seed) => buildLorePlateProp(mats, seed),
};
