import { bindPose } from "../../core/mechanismPose.js";
import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface PortcullisGateSockets extends Record<string, unknown> {
  readonly gateLeaf: THREE.Group;
  readonly winchMount: THREE.Object3D;
}

/**
 * Sliding grille for a blind sluice (`tileSize` wide).
 * Raising `gateLeaf.position.y` smoothly lifts the barred grate into the arch lintel.
 */
export function buildPortcullisGateProp(
  mats: MaterialLibrary,
  params?: { readonly width?: number; readonly height?: number }
): PropBuildResult<PortcullisGateSockets> {
  const root = new THREE.Group();
  root.name = "prop_portcullis_gate";

  const w = params?.width ?? 0.48;
  const h = params?.height ?? 2.05;

  const winchMount = new THREE.Object3D();
  winchMount.name = "socket_winchMount";
  winchMount.position.set(0, h + 0.08, 0);
  root.add(winchMount);

  const gateLeaf = new THREE.Group();
  gateLeaf.name = "socket_gateLeaf";
  bindPose(gateLeaf, t => { gateLeaf.position.y = .245 * t; });
  root.add(gateLeaf);

  const batcher = new GeometryBatcher();
  // Square forged stock with oxidized faces
  const bars = 4;
  for (let i = 0; i < bars; i++) {
    const x = -w * 0.36 + (i / (bars - 1)) * (w * 0.72);
    batcher.addBeveledStone(mats.ironGrate, {
      x0: x - 0.019, x1: x + 0.019, y0: 0, y1: h, zBase: -0.018, depth: 0.036,
      bevel: 0.005, uvPhaseX: x, uvPhaseY: 0, tone: [1.05, 0.96, 0.88],
    });
  }
  // Horizontal riveted iron cross-rails
  for (const yRatio of [0.16, 0.52, 0.86]) {
    batcher.addBeveledStone(mats.ironGrate, {
      x0: -w * 0.48, x1: w * 0.48, y0: h*yRatio - 0.031, y1: h*yRatio + 0.031,
      zBase: -0.024, depth: 0.048, bevel: 0.006, uvPhaseX: 0, uvPhaseY: yRatio,
    });
    for (const x of [-0.36, -0.12, 0.12, 0.36]) {
      const stud = new THREE.CylinderGeometry(0.01, 0.015, 0.009, 6).rotateX(Math.PI / 2);
      batcher.addBufferGeometry(mats.ironGrate, stud.translate(x * w, h * yRatio, 0.028),
        { tone: [1.3, 1.04, 0.86] });
    }
  }
  const stats = batcher.flushToGroup(gateLeaf);

  return {
    root,
    sockets: { gateLeaf, winchMount },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, h * 0.5, 0], halfExtents: [w * 0.48, h * 0.5, 0.033] },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const portcullisGatePropSpec: PropGeneratorSpec<PortcullisGateSockets> = {
  id: "portcullis_gate",
  label: "Forged Iron Portcullis Gate",
  category: "interactive",
  artStatus: "polished",
  requiredSockets: ["gateLeaf", "winchMount"],
  build: (mats) => buildPortcullisGateProp(mats),
};
