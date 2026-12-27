import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface LorePlateSockets extends Record<string, unknown> {
  /** Center of the front engraved face (`+z`), where a canvas text plate or decal mounts. */
  readonly plateFace: THREE.Object3D;
}

/**
 * Procedural placeholder for an Engraved Bronze Delver Wall Plate (`WallSlot: plaque`).
 */
export function buildLorePlateProp(mats: MaterialLibrary): PropBuildResult<LorePlateSockets> {
  const root = new THREE.Group();
  root.name = "prop_lore_plate";

  const w = 0.28;
  const h = 0.19;
  const batcher = new GeometryBatcher();
  // Beveled stone backing frame + riveted bronze face plate
  batcher.addBeveledStone(mats.trimStone, {
    x0: -(w + 0.036) * 0.5,
    x1: (w + 0.036) * 0.5,
    y0: -(h + 0.036) * 0.5,
    y1: (h + 0.036) * 0.5,
    zBase: 0,
    depth: 0.02,
    bevel: 0.006,
    uvPhaseX: 0,
    uvPhaseY: 0,
    aoBase: 0.65,
    aoFace: 0.9,
  });
  batcher.addBox(mats.brass, { cx: 0, cy: 0, cz: 0.022, sx: w, sy: h, sz: 0.01, tone: [0.85, 0.78, 0.65], aoFront: 0.96 });
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      batcher.addBox(mats.ironGrate, {
        cx: sx * (w * 0.44), cy: sy * (h * 0.41), cz: 0.029, sx: 0.014, sy: 0.014, sz: 0.008, aoFront: 0.9,
      });
    }
  }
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
  artStatus: "placeholder",
  artBrief: "Sculpt notched antique-bronze cartouche plaque with 4 forged corner rivets and beveled recessed inscription bed.",
  requiredSockets: ["plateFace"],
  build: (mats) => buildLorePlateProp(mats),
};
