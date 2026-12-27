import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface PullChainSockets extends Record<string, unknown> {
  readonly anchorTop: THREE.Object3D;
  readonly ringHandle: THREE.Group;
}

/**
 * Procedural placeholder for a functional Ceiling/Wall Pull-Chain.
 * `anchorTop` mounts at ceiling/bracket (`y = 0`); `ringHandle` hangs at reach height and pulls downward (`-y`).
 */
export function buildPullChainProp(mats: MaterialLibrary): PropBuildResult<PullChainSockets> {
  const root = new THREE.Group();
  root.name = "prop_pull_chain";

  const chainLen = 0.72;
  const anchorTop = new THREE.Object3D();
  anchorTop.name = "socket_anchorTop";
  root.add(anchorTop);

  // Ceiling pulley / iron collar + hanging links
  const topBatch = new GeometryBatcher();
  const collar = new THREE.CylinderGeometry(0.05, 0.04, 0.045, 8);
  topBatch.addBufferGeometry(mats.ironGrate, collar, {
    matrix: new THREE.Matrix4().makeTranslation(0, -0.022, 0),
    ao: 0.85,
  });
  const linkCount = 8;
  const step = (chainLen - 0.14) / linkCount;
  for (let i = 0; i < linkCount; i++) {
    const link = new THREE.TorusGeometry(0.022, 0.006, 6, 10);
    const m = new THREE.Matrix4()
      .makeTranslation(0, -0.065 - i * step, 0)
      .multiply(new THREE.Matrix4().makeRotationY((i % 2) * (Math.PI * 0.5)))
      .multiply(new THREE.Matrix4().makeScale(0.75, 1.35, 1));
    topBatch.addBufferGeometry(mats.ironGrate, link, { matrix: m, ao: 0.9 });
  }
  const topStats = topBatch.flushToGroup(root);

  // Chunky burnished-brass pull ring at bottom
  const ringHandle = new THREE.Group();
  ringHandle.name = "socket_ringHandle";
  ringHandle.position.set(0, -chainLen, 0);
  root.add(ringHandle);

  const ringBatch = new GeometryBatcher();
  const torus = new THREE.TorusGeometry(0.056, 0.012, 8, 16);
  ringBatch.addBufferGeometry(mats.brass, torus, { ao: 1.0 });
  const ringStats = ringBatch.flushToGroup(ringHandle);

  return {
    root,
    sockets: { anchorTop, ringHandle },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: [0, -chainLen * 0.5, 0], radius: 0.068, halfHeight: chainLen * 0.52 },
    stats: {
      drawCalls: topStats.drawCalls + ringStats.drawCalls,
      triangles: topStats.triangles + ringStats.triangles,
    },
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const pullChainPropSpec: PropGeneratorSpec<PullChainSockets> = {
  id: "pull_chain",
  label: "Ceiling Ratchet Pull-Chain",
  category: "interactive",
  artStatus: "placeholder",
  artBrief: "Sculpt forged ceiling ratchet housing, heavy hammered oval iron links, and weighted antique-brass pull ring.",
  requiredSockets: ["anchorTop", "ringHandle"],
  build: (mats) => buildPullChainProp(mats),
};
