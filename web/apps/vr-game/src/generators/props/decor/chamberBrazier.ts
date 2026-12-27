import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface ChamberBrazierSockets extends Record<string, unknown> {
  /** Center of the ember bowl where warm dying embers / ignited flames sit. */
  readonly emberBed: THREE.Object3D;
}

/**
 * Procedural placeholder for a Heavy Wrought-Iron Tripod Chamber Brazier (`3×3` vault landmark).
 */
export function buildChamberBrazierProp(mats: MaterialLibrary): PropBuildResult<ChamberBrazierSockets> {
  const root = new THREE.Group();
  root.name = "prop_chamber_brazier";

  const batcher = new GeometryBatcher();
  // 3 heavy splayed forged iron legs
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.BoxGeometry(0.026, 0.56, 0.026);
    const m = new THREE.Matrix4()
      .makeRotationY(a)
      .multiply(new THREE.Matrix4().makeTranslation(0.14, 0.27, 0))
      .multiply(new THREE.Matrix4().makeRotationZ(0.22));
    batcher.addBufferGeometry(mats.ironGrate, leg, { matrix: m, ao: 0.86 });
  }
  // Iron fire basket bowl
  const bowl = new THREE.CylinderGeometry(0.22, 0.13, 0.14, 8);
  batcher.addBufferGeometry(mats.ironGrate, bowl, {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.54, 0),
    ao: 0.9,
  });
  // Glowing ember mound inside bowl
  const embers = new THREE.DodecahedronGeometry(0.12, 0);
  batcher.addBufferGeometry(mats.lanternGlass, embers, {
    matrix: new THREE.Matrix4()
      .makeTranslation(0, 0.58, 0)
      .multiply(new THREE.Matrix4().makeScale(1.25, 0.45, 1.25)),
    tone: [1.0, 0.45, 0.12],
    ao: 1.0,
  });
  const stats = batcher.flushToGroup(root);

  const emberBed = new THREE.Object3D();
  emberBed.name = "socket_emberBed";
  emberBed.position.set(0, 0.62, 0);
  root.add(emberBed);

  return {
    root,
    sockets: { emberBed },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: [0, 0.32, 0], radius: 0.22, halfHeight: 0.32 },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const chamberBrazierPropSpec: PropGeneratorSpec<ChamberBrazierSockets> = {
  id: "chamber_brazier",
  label: "Wrought-Iron Chamber Brazier",
  category: "decor",
  artStatus: "placeholder",
  artBrief: "Sculpt clawed tripod legs, riveted iron fire-cage ribs, ash bed & glowing charcoal embers.",
  requiredSockets: ["emberBed"],
  build: (mats) => buildChamberBrazierProp(mats),
};
