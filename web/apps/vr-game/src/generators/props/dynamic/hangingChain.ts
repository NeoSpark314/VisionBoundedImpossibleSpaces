import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface HangingChainSockets extends Record<string, unknown> {
  readonly anchorTop: THREE.Object3D;
  readonly tipSocket: THREE.Object3D;
  /** Individual link pivots so `PendulumChain` can attach Rapier spherical joints per link. */
  readonly links: readonly THREE.Group[];
}

/**
 * Procedural placeholder for an Articulated Hanging Iron Chain (ambient clanking VR toy).
 * Each link sits in its own `THREE.Group` under `sockets.links` so physics drives natural sway & clank.
 */
export function buildHangingChainProp(
  mats: MaterialLibrary,
  params?: { readonly linkCount?: number }
): PropBuildResult<HangingChainSockets> {
  const root = new THREE.Group();
  root.name = "prop_hanging_chain";

  const count = Math.max(3, Math.min(10, params?.linkCount ?? 6));
  const linkStep = 0.068;

  const anchorTop = new THREE.Object3D();
  anchorTop.name = "socket_anchorTop";
  root.add(anchorTop);

  // Wall/ceiling forged mounting ring
  const mountBatch = new GeometryBatcher();
  mountBatch.addBox(mats.ironGrate, { cx: 0, cy: -0.012, cz: 0, sx: 0.065, sy: 0.024, sz: 0.065, aoFront: 0.85 });
  let drawCalls = 0;
  let triangles = 0;
  const mountStats = mountBatch.flushToGroup(root);
  drawCalls += mountStats.drawCalls;
  triangles += mountStats.triangles;

  const links: THREE.Group[] = [];
  for (let i = 0; i < count; i++) {
    const linkGroup = new THREE.Group();
    linkGroup.name = `socket_link_${i}`;
    linkGroup.position.set(0, -0.045 - i * linkStep, 0);
    root.add(linkGroup);

    const lb = new GeometryBatcher();
    const torus = new THREE.TorusGeometry(0.024, 0.007, 6, 10);
    const m = new THREE.Matrix4()
      .makeRotationY((i % 2) * (Math.PI * 0.5))
      .multiply(new THREE.Matrix4().makeScale(0.75, 1.38, 1.0));
    lb.addBufferGeometry(mats.ironGrate, torus, { matrix: m, ao: 0.9 });
    const st = lb.flushToGroup(linkGroup);
    drawCalls += st.drawCalls;
    triangles += st.triangles;
    links.push(linkGroup);
  }

  const totalLen = 0.045 + count * linkStep;
  const tipSocket = new THREE.Object3D();
  tipSocket.name = "socket_tipSocket";
  tipSocket.position.set(0, -totalLen, 0);
  root.add(tipSocket);

  return {
    root,
    sockets: { anchorTop, tipSocket, links },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: [0, -totalLen * 0.5, 0], radius: 0.036, halfHeight: totalLen * 0.5 },
    stats: { drawCalls, triangles },
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const hangingChainPropSpec: PropGeneratorSpec<HangingChainSockets> = {
  id: "hanging_chain",
  label: "Hanging Forged Iron Chain",
  category: "dynamic",
  artStatus: "placeholder",
  artBrief: "Sculpt hammered octagonal-section iron links with forged weld seams and heavy bolted ceiling/wall bracket.",
  requiredSockets: ["anchorTop", "tipSocket", "links"],
  build: (mats) => buildHangingChainProp(mats),
};
