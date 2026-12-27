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
 * Procedural placeholder for a Forged Iron Portcullis Gate blocking a corridor doorway (`tileSize` wide).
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
  root.add(gateLeaf);

  const batcher = new GeometryBatcher();
  // Vertical iron bars with pointed bottom tips
  const bars = 4;
  for (let i = 0; i < bars; i++) {
    const x = -w * 0.36 + (i / (bars - 1)) * (w * 0.72);
    batcher.addBox(mats.ironGrate, { cx: x, cy: h * 0.5 + 0.04, cz: 0, sx: 0.022, sy: h - 0.06, sz: 0.022, aoFront: 0.88 });
  }
  // Horizontal riveted iron cross-rails
  for (const yRatio of [0.16, 0.52, 0.86]) {
    batcher.addBox(mats.ironGrate, { cx: 0, cy: h * yRatio, cz: 0, sx: w * 0.92, sy: 0.036, sz: 0.032, aoFront: 0.84 });
  }
  const stats = batcher.flushToGroup(gateLeaf);

  return {
    root,
    sockets: { gateLeaf, winchMount },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, h * 0.5, 0], halfExtents: [w * 0.48, h * 0.5, 0.025] },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const portcullisGatePropSpec: PropGeneratorSpec<PortcullisGateSockets> = {
  id: "portcullis_gate",
  label: "Forged Iron Portcullis Gate",
  category: "interactive",
  artStatus: "placeholder",
  artBrief: "Sculpt octagonal spiked vertical bars, riveted cross-straps, side stone guide channels & overhead winch drum.",
  requiredSockets: ["gateLeaf", "winchMount"],
  build: (mats) => buildPortcullisGateProp(mats),
};
