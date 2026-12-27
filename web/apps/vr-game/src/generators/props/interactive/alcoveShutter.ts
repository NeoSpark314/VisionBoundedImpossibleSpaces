import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface AlcoveShutterSockets extends Record<string, unknown> {
  readonly shutterPivot: THREE.Group;
  readonly latchSocket: THREE.Object3D;
}

/**
 * Procedural placeholder for a hinged wall-alcove cupboard shutter / iron-grate door.
 * Fits cleanly inside a `WallSlot` recess so players physically swing it open to grab hidden props.
 */
export function buildAlcoveShutterProp(mats: MaterialLibrary): PropBuildResult<AlcoveShutterSockets> {
  const root = new THREE.Group();
  root.name = "prop_alcove_shutter";

  const w = 0.24;
  const h = 0.30;
  const frameT = 0.022;

  const frameBatch = new GeometryBatcher();
  frameBatch.addBox(mats.ironGrate, { cx: -w * 0.5, cy: 0, cz: 0, sx: frameT, sy: h + frameT, sz: 0.028, aoFront: 0.85 });
  frameBatch.addBox(mats.ironGrate, { cx: w * 0.5, cy: 0, cz: 0, sx: frameT, sy: h + frameT, sz: 0.028, aoFront: 0.85 });
  frameBatch.addBox(mats.ironGrate, { cx: 0, cy: h * 0.5, cz: 0, sx: w, sy: frameT, sz: 0.028, aoFront: 0.85 });
  frameBatch.addBox(mats.ironGrate, { cx: 0, cy: -h * 0.5, cz: 0, sx: w, sy: frameT, sz: 0.028, aoFront: 0.85 });
  const frameStats = frameBatch.flushToGroup(root);

  // Door leaf pivoted on left vertical hinge (-w/2)
  const shutterPivot = new THREE.Group();
  shutterPivot.name = "socket_shutterPivot";
  shutterPivot.position.set(-w * 0.5 + frameT * 0.4, 0, 0.006);
  root.add(shutterPivot);

  const leafW = w - frameT;
  const leafH = h - frameT;
  const leafBatch = new GeometryBatcher();
  leafBatch.addBox(mats.timberWood, { cx: leafW * 0.5, cy: 0, cz: 0, sx: leafW, sy: leafH, sz: 0.018, aoFront: 0.92 });
  leafBatch.addBox(mats.ironGrate, { cx: leafW * 0.5, cy: leafH * 0.28, cz: 0.01, sx: leafW, sy: 0.022, sz: 0.008, aoFront: 0.88 });
  leafBatch.addBox(mats.ironGrate, { cx: leafW * 0.5, cy: -leafH * 0.28, cz: 0.01, sx: leafW, sy: 0.022, sz: 0.008, aoFront: 0.88 });
  leafBatch.addBox(mats.brass, { cx: leafW - 0.032, cy: 0, cz: 0.022, sx: 0.022, sy: 0.055, sz: 0.022, aoFront: 1.0 });
  const leafStats = leafBatch.flushToGroup(shutterPivot);

  const latchSocket = new THREE.Object3D();
  latchSocket.name = "socket_latchSocket";
  latchSocket.position.set(leafW - 0.032, 0, 0.028);
  shutterPivot.add(latchSocket);

  return {
    root,
    sockets: { shutterPivot, latchSocket },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, 0, 0], halfExtents: [w * 0.52, h * 0.52, 0.022] },
    stats: {
      drawCalls: frameStats.drawCalls + leafStats.drawCalls,
      triangles: frameStats.triangles + leafStats.triangles,
    },
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const alcoveShutterPropSpec: PropGeneratorSpec<AlcoveShutterSockets> = {
  id: "alcove_shutter",
  label: "Hinged Wall Alcove Shutter",
  category: "interactive",
  artStatus: "placeholder",
  artBrief: "Sculpt slatted oak-and-iron grate shutter with forged pintle hinges and chunky brass pull ring.",
  requiredSockets: ["shutterPivot", "latchSocket"],
  build: (mats) => buildAlcoveShutterProp(mats),
};
