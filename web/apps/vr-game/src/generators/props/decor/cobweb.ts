import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface CobwebSockets extends Record<string, unknown> {
  readonly webRoot: THREE.Object3D;
}

/**
 * Procedural placeholder for a Corner/Alcove Burnable Cobweb (swipe by hand or singe with lantern flame).
 */
export function buildCobwebProp(mats: MaterialLibrary): PropBuildResult<CobwebSockets> {
  const root = new THREE.Group();
  root.name = "prop_cobweb";

  const batcher = new GeometryBatcher();
  // Chunky stylized radial web strands bridging a 90° corner
  const strandTone: readonly [number, number, number] = [0.92, 0.9, 0.86];
  for (let i = 0; i < 4; i++) {
    const a = (i / 3) * (Math.PI * 0.5);
    const len = 0.28;
    const strand = new THREE.CylinderGeometry(0.0025, 0.0025, len, 4);
    const m = new THREE.Matrix4()
      .makeRotationZ(-a)
      .multiply(new THREE.Matrix4().makeTranslation(0, -len * 0.5, 0));
    batcher.addBufferGeometry(mats.trimStone, strand, { matrix: m, tone: strandTone, ao: 0.9 });
  }
  for (const r of [0.09, 0.17, 0.24]) {
    const arc = new THREE.TorusGeometry(r, 0.0022, 4, 8, Math.PI * 0.5);
    batcher.addBufferGeometry(mats.trimStone, arc, {
      matrix: new THREE.Matrix4().makeRotationZ(-Math.PI * 0.5),
      tone: strandTone,
      ao: 0.88,
    });
  }
  const stats = batcher.flushToGroup(root);

  const webRoot = new THREE.Object3D();
  webRoot.name = "socket_webRoot";
  webRoot.position.set(0.08, -0.08, 0);
  root.add(webRoot);

  return {
    root,
    sockets: { webRoot },
    bounds: new THREE.Box3().setFromObject(root),
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const cobwebPropSpec: PropGeneratorSpec<CobwebSockets> = {
  id: "cobweb",
  label: "Burnable Corner Cobweb",
  category: "decor",
  artStatus: "placeholder",
  artBrief: "Sculpt sagging translucent dusty corner web strands with thin silk cross-threads that catch warm amber rim light.",
  requiredSockets: ["webRoot"],
  build: (mats) => buildCobwebProp(mats),
};
