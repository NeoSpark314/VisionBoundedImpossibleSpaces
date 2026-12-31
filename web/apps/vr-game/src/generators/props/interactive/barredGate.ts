import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import { hewnOak } from "../../core/hewnOak.js";
import { loft, type Point3 } from "../../core/loft.js";
import { bindPose } from "../../core/mechanismPose.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";
import { AGED_OAK, boltHead, DARK_IRON, ironStrap } from "../../core/workshop.js";

export interface BarredGateSockets extends Record<string, unknown> {
  readonly leaf: THREE.Group;
}

const POST = 0.062, BARS = [-0.141, -0.047, 0.047, 0.141] as const;
/** Depth of the oak frame along the passage. */
export const GATE_DEPTH = 0.13;
const CLICKS = 9;

/** Oak posts against both side walls and a lintel that hides the raised feet. */
export function emitGateFrame(frame: GeometryBatcher, mats: MaterialLibrary, width: number, height: number) {
  const postX = width / 2 - POST / 2;
  for (const s of [-1, 1]) {
    hewnOak(frame, mats.timberWood, { cx: s * postX, cy: (height - 0.1) / 2, cz: 0, sx: POST, sy: height - 0.1, sz: 0.12, tone: AGED_OAK });
    for (const y of [0.09, 1.06]) {
      frame.addBox(mats.ironGrate, { cx: s * postX, cy: y, cz: 0, sx: POST + 0.01, sy: 0.056, sz: GATE_DEPTH, tone: DARK_IRON });
      for (const z of [-1, 1]) boltHead(frame, mats, [s * postX, y, z * 0.065], [0, 0, z], 0.022);
    }
  }
  for (const z of [-1, 1])
    hewnOak(frame, mats.timberWood, { cx: 0, cy: height - 0.065, cz: z * 0.053, sx: width, sy: 0.13, sz: 0.055, tone: AGED_OAK });
}

/** The sliding iron grid. Pose 1 leaves its feet behind the lintel and the rest above the ceiling. */
export function buildGateLeaf(mats: MaterialLibrary, width: number, height: number) {
  const leaf = new THREE.Group(), top = height - 0.16, lift = height - 0.12;
  leaf.name = "socket_leaf";
  // The hidden winch gains one tooth at a time.
  const tooth = 2 * Math.PI * CLICKS;
  bindPose(leaf, t => { leaf.position.y = lift * (t - 0.6 * Math.sin(tooth * t) / tooth); });

  const batch = new GeometryBatcher(), spread = (width - 2 * POST) / 0.376;
  for (const [i, bar] of BARS.entries()) {
    const x = bar * spread;
    // Square stock with broken edges, drawn out to a point at the foot.
    const ring = (y: number, r: number): Point3[] => {
      const c = r * 0.62;
      return ([[c, r], [r, c], [r, -c], [c, -r], [-c, -r], [-r, -c], [-r, c], [-c, r]] as const)
        .map(([a, b]) => [x + a, y, b] as const);
    };
    loft(batch, mats.ironGrate, [ring(0.012, 0.004), ring(0.075, 0.021), ring(0.1, 0.0175), ring(top / 2, 0.0175), ring(top, 0.0175)], {
      tone: DARK_IRON, uv: [1, 1], uvPhase: [i * 0.37, i * 0.21], shade: side => side % 2 ? 1 : 1.22,
    });
  }
  for (const y of [0.1, 0.39, 0.67, 0.93].map(k => k * top)) for (const z of [-1, 1]) {
    const half = width / 2 - POST - 0.004;
    const path = [-half, half].map(x => ({ p: [x * z, y, z * 0.0165] as const, n: [0, 0, z] as const }));
    ironStrap(batch, mats, path, [0, -1, 0], 0.058, 0.01);
    for (const x of BARS) boltHead(batch, mats, [x * spread, y, z * 0.026], [0, 0, z], 0.024);
  }
  const stats = batch.flushToGroup(leaf);
  const box = new THREE.Box3(new THREE.Vector3(POST - width / 2, 0, -0.03), new THREE.Vector3(width / 2 - POST, top, 0.03));
  return { leaf, box, stats };
}

/** Heavy barred gate across one passage tile. Its leaf slides up between two oak posts. */
export function buildBarredGateProp(mats: MaterialLibrary, width = 0.5, height = 2.2): PropBuildResult<BarredGateSockets> {
  const root = new THREE.Group(), frame = new GeometryBatcher();
  root.name = "prop_barred_gate";
  emitGateFrame(frame, mats, width, height);
  const frameStats = frame.flushToGroup(root);
  const { leaf, box, stats } = buildGateLeaf(mats, width, height);
  root.add(leaf);
  return {
    root, sockets: { leaf },
    stats: { drawCalls: frameStats.drawCalls + stats.drawCalls, triangles: frameStats.triangles + stats.triangles },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: box.getCenter(new THREE.Vector3()).toArray(), halfExtents: box.getSize(new THREE.Vector3()).multiplyScalar(0.5).toArray() },
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const barredGatePropSpec: PropGeneratorSpec<BarredGateSockets> = {
  id: "barred_gate", label: "Barred passage gate", category: "interactive", artStatus: "polished",
  requiredSockets: ["leaf"], build: mats => buildBarredGateProp(mats),
};
