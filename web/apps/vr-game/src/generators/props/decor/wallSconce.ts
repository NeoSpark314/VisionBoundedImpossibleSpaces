import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface WallSconceSockets extends Record<string, unknown> {
  /** Tip of the candle/torch wick where `LanternReactive` ignites a persistent breadcrumb flame. */
  readonly flameOrigin: THREE.Object3D;
}

/**
 * Procedural placeholder for an Ignitable Wrought-Iron Wall Sconce.
 * Players hold their left-hand lantern near `flameOrigin` to permanently light this tile's breadcrumb!
 */
export function buildWallSconceProp(mats: MaterialLibrary): PropBuildResult<WallSconceSockets> {
  const root = new THREE.Group();
  root.name = "prop_wall_sconce";

  const batcher = new GeometryBatcher();
  // Riveted iron wall backplate + protruding bracket arm
  batcher.addBox(mats.ironGrate, { cx: 0, cy: 0, cz: 0.01, sx: 0.068, sy: 0.17, sz: 0.018, aoFront: 0.85 });
  batcher.addBox(mats.ironGrate, { cx: 0, cy: -0.02, cz: 0.045, sx: 0.02, sy: 0.02, sz: 0.07, aoFront: 0.88 });
  // Iron candle cup
  batcher.addBufferGeometry(mats.ironGrate, new THREE.CylinderGeometry(0.036, 0.024, 0.028, 8), {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.002, 0.078),
    ao: 0.9,
  });
  // Chunky melted beeswax candle stub
  batcher.addBufferGeometry(mats.trimStone, new THREE.CylinderGeometry(0.02, 0.022, 0.075, 8), {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.052, 0.078),
    tone: [0.98, 0.91, 0.72],
    ao: 0.96,
  });
  const stats = batcher.flushToGroup(root);

  const flameOrigin = new THREE.Object3D();
  flameOrigin.name = "socket_flameOrigin";
  flameOrigin.position.set(0, 0.098, 0.078);
  root.add(flameOrigin);

  return {
    root,
    sockets: { flameOrigin },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, 0.01, 0.055], halfExtents: [0.042, 0.095, 0.058] },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const wallSconcePropSpec: PropGeneratorSpec<WallSconceSockets> = {
  id: "wall_sconce",
  label: "Ignitable Wall Sconce",
  category: "decor",
  artStatus: "placeholder",
  artBrief: "Sculpt scrolled wrought-iron wall bracket, riveted fleur backplate, hammered drip pan & melted wax drips.",
  requiredSockets: ["flameOrigin"],
  build: (mats) => buildWallSconceProp(mats),
};
