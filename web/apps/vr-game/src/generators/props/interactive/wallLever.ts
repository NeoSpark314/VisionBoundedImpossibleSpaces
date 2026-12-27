import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface WallLeverSockets extends Record<string, unknown> {
  readonly handlePivot: THREE.Group;
  readonly ratchetWheel: THREE.Object3D;
}

/**
 * Procedural placeholder for the Forged Wall Lever.
 * Mounted on `WallSlot: interactable_mount`; `handlePivot` rotates around X through a 90° downward pull.
 */
export function buildWallLeverProp(mats: MaterialLibrary): PropBuildResult<WallLeverSockets> {
  const root = new THREE.Group();
  root.name = "prop_wall_lever";

  const plateBatch = new GeometryBatcher();
  // Riveted iron wall backplate + housing cheeks
  plateBatch.addBox(mats.ironGrate, { cx: 0, cy: 0, cz: 0.012, sx: 0.13, sy: 0.24, sz: 0.024, aoFront: 0.86 });
  for (const sx of [-1, 1]) {
    plateBatch.addBox(mats.ironGrate, { cx: sx * 0.036, cy: 0, cz: 0.042, sx: 0.018, sy: 0.12, sz: 0.055, aoFront: 0.9 });
  }
  const plateStats = plateBatch.flushToGroup(root);

  const ratchetWheel = new THREE.Object3D();
  ratchetWheel.name = "socket_ratchetWheel";
  ratchetWheel.position.set(0, 0, 0.046);
  root.add(ratchetWheel);

  const handlePivot = new THREE.Group();
  handlePivot.name = "socket_handlePivot";
  handlePivot.position.set(0, 0, 0.046);
  handlePivot.rotation.x = -0.65; // Resting "up" position
  root.add(handlePivot);

  const handleBatch = new GeometryBatcher();
  // Forged lever arm + chunky brass/oak grip bar
  const arm = new THREE.CylinderGeometry(0.012, 0.015, 0.24, 8);
  handleBatch.addBufferGeometry(mats.ironGrate, arm, {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.11, 0),
    ao: 0.92,
  });
  const grip = new THREE.CylinderGeometry(0.02, 0.02, 0.11, 10);
  const gripMat = new THREE.Matrix4()
    .makeTranslation(0, 0.23, 0)
    .multiply(new THREE.Matrix4().makeRotationZ(Math.PI * 0.5));
  handleBatch.addBufferGeometry(mats.brass, grip, { matrix: gripMat, ao: 1.0 });
  const handleStats = handleBatch.flushToGroup(handlePivot);

  return {
    root,
    sockets: { handlePivot, ratchetWheel },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, 0.04, 0.09], halfExtents: [0.08, 0.15, 0.11] },
    stats: {
      drawCalls: plateStats.drawCalls + handleStats.drawCalls,
      triangles: plateStats.triangles + handleStats.triangles,
    },
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const wallLeverPropSpec: PropGeneratorSpec<WallLeverSockets> = {
  id: "wall_lever",
  label: "Forged Wall Lever",
  category: "interactive",
  artStatus: "placeholder",
  artBrief: "Sculpt beveled iron backplate with corner bolts, toothed ratchet quadrant, and turned oak-and-brass pull grip.",
  requiredSockets: ["handlePivot", "ratchetWheel"],
  build: (mats) => buildWallLeverProp(mats),
};
