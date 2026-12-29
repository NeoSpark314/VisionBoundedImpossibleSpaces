import { bindPose } from "../../core/mechanismPose.js";
import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface WallLeverSockets extends Record<string, unknown> {
  readonly grip: THREE.Object3D;
  readonly handlePivot: THREE.Group;
  readonly ratchetWheel: THREE.Object3D;
}

/**
 * Short-throw forged pawl with an oak grip.
 * Mounted on `WallSlot: interactable_mount`; `handlePivot` rotates in the wall plane to keep the stroke out of the passage.
 */
export function buildWallLeverProp(mats: MaterialLibrary): PropBuildResult<WallLeverSockets> {
  const root = new THREE.Group();
  root.name = "prop_wall_lever";

  const plateBatch = new GeometryBatcher();
  // Riveted iron wall backplate + housing cheeks
  plateBatch.addBox(mats.ironGrate, { cx: 0, cy: 0, cz: 0.01, sx: 0.19, sy: 0.28, sz: 0.02, aoFront: 0.86 });
  for (const sx of [-1, 1]) {
    plateBatch.addBox(mats.ironGrate, { cx: sx * 0.072, cy: 0, cz: 0.022, sx: 0.032, sy: 0.22, sz: 0.018, aoFront: 0.9 });
  }
  for (const x of [-0.071, 0.071]) {
    for (const y of [-0.092, 0.092]) {
      const stud = new THREE.CylinderGeometry(0.01, 0.015, 0.011, 6).rotateX(Math.PI / 2);
      plateBatch.addBufferGeometry(mats.ironGrate, stud.translate(x, y, 0.036), { tone: [1.32, 1.22, 1.08] });
    }
  }
  const plateStats = plateBatch.flushToGroup(root);

  const ratchetWheel = new THREE.Object3D();
  ratchetWheel.name = "socket_ratchetWheel";
  ratchetWheel.position.set(0, 0, 0.046);
  root.add(ratchetWheel);

  const handlePivot = new THREE.Group();
  handlePivot.name = "socket_handlePivot";
  bindPose(handlePivot, t => { handlePivot.rotation.z = -.72 + 1.44 * t; });
  handlePivot.position.set(0, 0, 0.046);
  handlePivot.rotation.z = -0.72;
  root.add(handlePivot);
  const gripSocket = new THREE.Object3D();
  gripSocket.name = "socket_grip";
  gripSocket.position.set(0,.136,.025);
  handlePivot.add(gripSocket);

  const handleBatch = new GeometryBatcher();
  // Forged lever arm + chunky brass/oak grip bar
  handleBatch.addBufferGeometry(mats.ironGrate, new THREE.CylinderGeometry(0.018, 0.024, 0.136, 8).translate(0, 0.068, 0));
  const boss = new THREE.CylinderGeometry(0.034, 0.045, 0.052, 8).rotateX(Math.PI / 2);
  handleBatch.addBufferGeometry(mats.ironGrate, boss, { tone: [1.4, 0.74, 0.45] });
  const grip = new THREE.CylinderGeometry(0.026, 0.032, 0.085, 10).rotateX(Math.PI / 2);
  handleBatch.addBufferGeometry(mats.timberWood, grip.translate(0, 0.136, 0.025));
  for (const z of [-0.014, 0.061]) {
    const ferrule = new THREE.CylinderGeometry(0.033, 0.034, 0.012, 10).rotateX(Math.PI / 2);
    handleBatch.addBufferGeometry(mats.ironGrate, ferrule.translate(0, 0.136, z));
  }
  const handleStats = handleBatch.flushToGroup(handlePivot);

  return {
    root,
    sockets: { grip: gripSocket, handlePivot, ratchetWheel },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, 0.02, 0.057], halfExtents: [0.13, 0.16, 0.057] },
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
  artStatus: "polished",
  requiredSockets: ["handlePivot", "ratchetWheel"],
  build: (mats) => buildWallLeverProp(mats),
};
