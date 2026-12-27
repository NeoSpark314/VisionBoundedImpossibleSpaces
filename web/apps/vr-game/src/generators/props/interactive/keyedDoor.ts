import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface KeyedDoorSockets extends Record<string, unknown> {
  readonly doorLeafPivot: THREE.Group;
  readonly lockSocket: THREE.Object3D;
}

/**
 * Procedural placeholder for a Heavy Keyed Iron-Bound Oak Door.
 * `doorLeafPivot` rotates around Y along the left jamb; `lockSocket` marks the waist-high brass keyhole.
 */
export function buildKeyedDoorProp(
  mats: MaterialLibrary,
  params?: { readonly width?: number; readonly height?: number }
): PropBuildResult<KeyedDoorSockets> {
  const root = new THREE.Group();
  root.name = "prop_keyed_door";

  const w = params?.width ?? 0.46;
  const h = params?.height ?? 2.02;

  const doorLeafPivot = new THREE.Group();
  doorLeafPivot.name = "socket_doorLeafPivot";
  doorLeafPivot.position.set(-w * 0.5, 0, 0);
  root.add(doorLeafPivot);

  const batcher = new GeometryBatcher();
  // Heavy oak door slab
  batcher.addBox(mats.timberWood, { cx: w * 0.5, cy: h * 0.5, cz: 0, sx: w, sy: h, sz: 0.048, tone: [0.95, 0.9, 0.85], aoFront: 0.9 });
  // Three riveted iron straps
  for (const yRatio of [0.18, 0.52, 0.84]) {
    batcher.addBox(mats.ironGrate, { cx: w * 0.5, cy: h * yRatio, cz: 0, sx: w + 0.008, sy: 0.045, sz: 0.06, aoFront: 0.86 });
  }
  // Prominent burnished-brass lock escutcheon + pull ring on both sides
  batcher.addBox(mats.brass, { cx: w - 0.075, cy: 1.02, cz: 0, sx: 0.068, sy: 0.11, sz: 0.068, aoFront: 1.0 });
  const stats = batcher.flushToGroup(doorLeafPivot);

  const lockSocket = new THREE.Object3D();
  lockSocket.name = "socket_lockSocket";
  lockSocket.position.set(w - 0.075, 1.02, 0.04);
  doorLeafPivot.add(lockSocket);

  return {
    root,
    sockets: { doorLeafPivot, lockSocket },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, h * 0.5, 0], halfExtents: [w * 0.5, h * 0.5, 0.032] },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const keyedDoorPropSpec: PropGeneratorSpec<KeyedDoorSockets> = {
  id: "keyed_door",
  label: "Keyed Iron-Bound Oak Door",
  category: "interactive",
  artStatus: "placeholder",
  artBrief: "Sculpt individual beveled oak planks, domed iron strap rivets, recessed brass keyhole & forged pull rings.",
  requiredSockets: ["doorLeafPivot", "lockSocket"],
  build: (mats) => buildKeyedDoorProp(mats),
};
