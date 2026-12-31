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

const CURTAIN_BEAM = 0.086;
const HALF = 0.069;
/** Height of the chain plates below the ceiling. */
export const CURTAIN_DROP = -CURTAIN_BEAM - 0.006;
/** Uneven spacing, depth and length, so the chains part one after another. */
export const CURTAIN_CHAINS = [[-0.145, 0.02, 10], [0.005, -0.022, 9], [0.142, 0.014, 10]] as const;

/** The beam alone. Live chains hang from it at `CURTAIN_CHAINS`. y = 0 is the ceiling. */
export function buildCurtainBeam(mats: MaterialLibrary, width = 0.5): PropBuildResult<Record<string, never>> {
  const root = new THREE.Group();
  root.name = "prop_curtain_beam";
  const batch = new GeometryBatcher();
  hewnOak(batch, mats.timberWood, { cx: 0, cy: -CURTAIN_BEAM / 2, cz: 0, sx: width, sy: CURTAIN_BEAM, sz: 0.136, tone: AGED_OAK });
  for (const [x] of CURTAIN_CHAINS) {
    // A strap runs under the beam and carries the chain's plate.
    const path = [[0, HALF, 0, 1], [-CURTAIN_BEAM, HALF, -1, 1], [-CURTAIN_BEAM, -HALF, -1, -1], [0, -HALF, 0, -1]] as const;
    ironStrap(batch, mats, path.map(([y, z, ny, nz]) => ({ p: [x, y, z], n: [0, ny, nz] })), [-1, 0, 0], 0.052);
    for (const z of [-1, 1]) boltHead(batch, mats, [x, -CURTAIN_BEAM * 0.45, z * (HALF + 0.006)], [0, 0, z]);
  }
  const stats = batch.flushToGroup(root);
  return { root, sockets: {}, stats, bounds: new THREE.Box3().setFromObject(root), dispose: () => disposeOwnedGeometries(root) };
}

/** Three long chains on an oak beam across a passage, to be shouldered aside. */
export function buildChainCurtainProp(mats: MaterialLibrary, width?: number): PropBuildResult<ChainCurtainSockets> {
  const root = new THREE.Group(), beam = buildCurtainBeam(mats, width);
  root.name = "prop_chain_curtain";
  root.add(beam.root);
  const stats = { ...beam.stats };
  const chains = CURTAIN_CHAINS.map(([x, z, linkCount]) => {
    const chain = buildHangingChainProp(mats, { linkCount });
    chain.root.position.set(x, CURTAIN_DROP, z);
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
      beam.dispose();
    },
  };
}

export const chainCurtainPropSpec: PropGeneratorSpec<ChainCurtainSockets> = {
  id: "chain_curtain", label: "Chain curtain", category: "interactive", artStatus: "polished",
  requiredSockets: ["anchors"], build: mats => buildChainCurtainProp(mats),
};
