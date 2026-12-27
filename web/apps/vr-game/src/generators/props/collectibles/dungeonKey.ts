import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface DungeonKeySockets extends Record<string, unknown> {
  readonly gripPivot: THREE.Object3D;
  readonly bitTip: THREE.Object3D;
}

/**
 * Procedural placeholder for Forged Dungeon Keys (3 alloy variants via `seed % 3`: Brass Sun, Iron Cross, Verdigris Moon).
 * `gripPivot` sits at the bow handle; `bitTip` sits at the lock-engaging teeth.
 */
export function buildDungeonKeyProp(
  mats: MaterialLibrary,
  seed = 0
): PropBuildResult<DungeonKeySockets> {
  const root = new THREE.Group();
  root.name = "prop_dungeon_key";

  const variant = Math.abs(seed) % 3;
  const mat = variant === 1 ? mats.ironGrate : mats.brass;
  const tone: readonly [number, number, number] =
    variant === 2 ? [0.58, 0.88, 0.78] : variant === 1 ? [0.92, 0.94, 0.98] : [1.12, 1.0, 0.74];

  const batcher = new GeometryBatcher();
  // Chunky ornate bow ring
  const bow = new THREE.TorusGeometry(0.028, 0.007, 6, 12);
  batcher.addBufferGeometry(mat, bow, {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.028, 0),
    tone,
    ao: 1.0,
  });
  // Shaft
  const shaft = new THREE.CylinderGeometry(0.006, 0.006, 0.11, 8);
  batcher.addBufferGeometry(mat, shaft, {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.105, 0),
    tone,
    ao: 0.96,
  });
  // Silhouette-coded key teeth
  batcher.addBox(mat, { cx: 0.016, cy: 0.145, cz: 0, sx: 0.028, sy: 0.012, sz: 0.009, tone, aoFront: 0.96 });
  batcher.addBox(mat, { cx: 0.013, cy: 0.125, cz: 0, sx: 0.022, sy: 0.010, sz: 0.009, tone, aoFront: 0.96 });
  const stats = batcher.flushToGroup(root);

  const gripPivot = new THREE.Object3D();
  gripPivot.name = "socket_gripPivot";
  gripPivot.position.set(0, 0.032, 0);
  root.add(gripPivot);

  const bitTip = new THREE.Object3D();
  bitTip.name = "socket_bitTip";
  bitTip.position.set(0, 0.155, 0);
  root.add(bitTip);

  return {
    root,
    sockets: { gripPivot, bitTip },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0.006, 0.082, 0], halfExtents: [0.035, 0.085, 0.012] },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const dungeonKeyPropSpec: PropGeneratorSpec<DungeonKeySockets> = {
  id: "dungeon_key",
  label: "Forged Dungeon Key",
  category: "collectible",
  artStatus: "placeholder",
  artBrief: "Sculpt 3 distinct bow silhouettes (Sun / Cross / Crescent) with collar rings and chunky warded key bits.",
  requiredSockets: ["gripPivot", "bitTip"],
  build: (mats, _params, seed) => buildDungeonKeyProp(mats, seed ?? 0),
};
