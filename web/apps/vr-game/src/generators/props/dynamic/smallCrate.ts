import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface SmallCrateSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
}

/**
 * Procedural placeholder for a Breakable Iron-Banded Wooden Supply Crate.
 */
export function buildSmallCrateProp(mats: MaterialLibrary, s = .26, name = "small_crate"): PropBuildResult<SmallCrateSockets> {
  const root = new THREE.Group();
  root.name = "prop_" + name;
  const batcher = new GeometryBatcher();
  batcher.addBox(mats.timberWood, { cx: 0, cy: s * 0.5, cz: 0, sx: s, sy: s, sz: s, tone: [0.95, 0.88, 0.78], aoFront: 0.9 });
  // Iron corner hoops
  for (const yRatio of [0.16, 0.84]) {
    batcher.addBox(mats.ironGrate, { cx: 0, cy: s * yRatio, cz: 0, sx: s + 0.012, sy: Math.min(.026, s*.18), sz: s + 0.012, aoFront: 0.86 });
  }
  const stats = batcher.flushToGroup(root);

  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  centerOfMass.position.set(0, s * 0.5, 0);
  root.add(centerOfMass);

  return {
    root,
    sockets: { centerOfMass },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, s * 0.5, 0], halfExtents: [s/2 + .006, s/2, s/2 + .006] },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const blockSpecs: PropGeneratorSpec<SmallCrateSockets>[] = ([
  ["light", .09], ["medium", .14], ["heavy", .17],
] as const).map(([label, width]) => {
  const id = "block_" + label;
  return { id, label: "Stacking block - " + label, category: "dynamic", artStatus: "placeholder",
    requiredSockets: ["centerOfMass"], build: mats => buildSmallCrateProp(mats, width - .012, id) };
});

export const smallCratePropSpec: PropGeneratorSpec<SmallCrateSockets> = {
  id: "small_crate",
  label: "Splintering Wooden Crate",
  category: "dynamic",
  artStatus: "placeholder",
  artBrief: "Sculpt recessed slat panels, diagonal oak cross-bracing, iron corner brackets & splinter plank debris.",
  requiredSockets: ["centerOfMass"],
  build: (mats) => buildSmallCrateProp(mats),
};

/** Five separated oak slats in the crate's local frame. */
export function buildSplinters(mats: MaterialLibrary) {
  return Array.from({length: 5}, (_, i) => {
    const root = new THREE.Group();
    const batch = new GeometryBatcher();
    const x = (i - 2) * .046;
    const h = .14 + (i % 3) * .034;
    batch.addBox(mats.timberWood, {cx:x, cy:.13, cz:0, sx:.039, sy:h, sz:.032});
    const stats = batch.flushToGroup(root);
    return {
      root, stats, sockets: {}, bounds: new THREE.Box3().setFromObject(root),
      colliderHint: {kind:"box", center:[x,.13,0], halfExtents:[.0195,h/2,.016]} as const,
      dispose: () => disposeOwnedGeometries(root),
    };
  });
}
