import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface PressurePlateSockets extends Record<string, unknown> {
  readonly plateGroup: THREE.Group;
}

/**
 * Procedural placeholder for a Weighted Floor Pressure Plate.
 * Depresses downward (`-y`) ~2 cm when stepped on or weighted by a thrown skull/stone/vase.
 */
export function buildPressurePlateProp(mats: MaterialLibrary): PropBuildResult<PressurePlateSockets> {
  const root = new THREE.Group();
  root.name = "prop_pressure_plate";

  const size = 0.34;
  // Static recessed border + 4 antique-brass corner guide pins
  const frameBatch = new GeometryBatcher();
  frameBatch.addBox(mats.stoneMortarBed, { cx: 0, cy: 0.006, cz: 0, sx: size + 0.04, sy: 0.012, sz: size + 0.04, aoFront: 0.65 });
  const pinOff = size * 0.5 + 0.008;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pin = new THREE.CylinderGeometry(0.012, 0.014, 0.032, 8);
      frameBatch.addBufferGeometry(mats.brass, pin, {
        matrix: new THREE.Matrix4().makeTranslation(sx * pinOff, 0.016, sz * pinOff),
        ao: 1.0,
      });
    }
  }
  const frameStats = frameBatch.flushToGroup(root);

  // Depressible carved stone slab
  const plateGroup = new THREE.Group();
  plateGroup.name = "socket_plateGroup";
  root.add(plateGroup);

  const slabBatch = new GeometryBatcher();
  slabBatch.addBeveledFloorSlab(mats.trimStone, {
    x0: -size * 0.5,
    x1: size * 0.5,
    z0: -size * 0.5,
    z1: size * 0.5,
    yBase: 0.004,
    thickness: 0.026,
    bevel: 0.012,
    uvPhaseX: 0,
    uvPhaseZ: 0,
    tone: [1.02, 0.98, 0.92],
    aoBase: 0.72,
    aoTop: 0.98,
  });
  const slabStats = slabBatch.flushToGroup(plateGroup);

  return {
    root,
    sockets: { plateGroup },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, 0.015, 0], halfExtents: [size * 0.52, 0.018, size * 0.52] },
    stats: {
      drawCalls: frameStats.drawCalls + slabStats.drawCalls,
      triangles: frameStats.triangles + slabStats.triangles,
    },
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const pressurePlatePropSpec: PropGeneratorSpec<PressurePlateSockets> = {
  id: "pressure_plate",
  label: "Weighted Floor Pressure Plate",
  category: "interactive",
  artStatus: "placeholder",
  artBrief: "Sculpt recessed carved rune medallion slab with 4 antique-brass corner guide pins and beveled stone rim.",
  requiredSockets: ["plateGroup"],
  build: (mats) => buildPressurePlateProp(mats),
};
