import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import { hewnOak } from "../../core/hewnOak.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";
import { AGED_OAK, boltHead, ironStrap } from "../../core/workshop.js";
import { buildHangingChainProp } from "../dynamic/hangingChain.js";

export interface ChainCurtainSockets extends Record<string, unknown> {
  /** Hanging points of the individual chains, left to right. */
  readonly anchors: readonly THREE.Object3D[];
}

const BEAM = 0.086, HALF = 0.069;
/** Uneven spacing, depth and length, so the chains part one after another. */
const CHAINS = [[-0.145, 0.02, 10], [0.005, -0.022, 9], [0.142, 0.014, 10]] as const;

/** Three long chains on an oak beam across a passage, to be shouldered aside. y = 0 is the ceiling. */
export function buildChainCurtainProp(mats: MaterialLibrary, width = 0.5): PropBuildResult<ChainCurtainSockets> {
  const root = new THREE.Group();
  root.name = "prop_chain_curtain";
  const batch = new GeometryBatcher();
  hewnOak(batch, mats.timberWood, { cx: 0, cy: -BEAM / 2, cz: 0, sx: width, sy: BEAM, sz: 0.136, tone: AGED_OAK });
  for (const [x] of CHAINS) {
    // A strap runs under the beam and carries the chain's plate.
    const path = [[0, HALF, 0, 1], [-BEAM, HALF, -1, 1], [-BEAM, -HALF, -1, -1], [0, -HALF, 0, -1]] as const;
    ironStrap(batch, mats, path.map(([y, z, ny, nz]) => ({ p: [x, y, z], n: [0, ny, nz] })), [-1, 0, 0], 0.052);
    for (const z of [-1, 1]) boltHead(batch, mats, [x, -BEAM * 0.45, z * (HALF + 0.006)], [0, 0, z]);
  }
  const stats = { ...batch.flushToGroup(root) };
  const chains = CHAINS.map(([x, z, linkCount]) => {
    const chain = buildHangingChainProp(mats, { linkCount });
    chain.root.position.set(x, -BEAM - 0.006, z);
    root.add(chain.root);
    stats.drawCalls += chain.stats.drawCalls;
    stats.triangles += chain.stats.triangles;
    return chain;
  });
  root.updateMatrixWorld(true);
  return {
    root, sockets: { anchors: chains.map(c => c.sockets.anchorTop) }, stats,
    bounds: new THREE.Box3().setFromObject(root),
    dispose: () => {
      for (const chain of chains) chain.dispose();
      disposeOwnedGeometries(root);
    },
  };
}

export const chainCurtainPropSpec: PropGeneratorSpec<ChainCurtainSockets> = {
  id: "chain_curtain", label: "Chain curtain", category: "interactive", artStatus: "polished",
  requiredSockets: ["anchors"], build: mats => buildChainCurtainProp(mats),
};
