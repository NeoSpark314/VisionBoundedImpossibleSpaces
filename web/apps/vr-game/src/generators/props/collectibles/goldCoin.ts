import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface GoldCoinSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
}

/** Double-struck octagonal coin with a raised mason’s compass on each face. */
export function buildGoldCoinProp(mats: MaterialLibrary): PropBuildResult<GoldCoinSockets> {
  const root = new THREE.Group();
  root.name = "prop_gold_coin";

  const batcher = new GeometryBatcher();
  const gold = [0.98, 0.62, 0.17] as const;
  // Work in millimetres around the midplane so the reverse has the same relief.
  function strike(geometry: THREE.BufferGeometry, ao = 1): void {
    geometry.translate(0, 3, 0).scale(0.001, 0.001, 0.001);
    batcher.addBufferGeometry(mats.collectibleMetal, geometry, { tone: gold, ao });
  }

  strike(new THREE.CylinderGeometry(19, 19, 3.4, 8, 1, true), 0.8);
  for (const side of [1, -1]) {
    const flip = side === 1 ? 0 : Math.PI;
    // Open frusta share edges, leaving no internal caps or overlapping faces.
    const edge = new THREE.CylinderGeometry(17.7, 19, 1.3, 8, 1, true);
    strike(edge.translate(0, 2.35, 0).rotateX(flip));
    // Flat octagonal lip and inward-facing bevel.
    const lip = new THREE.RingGeometry(15, 17.7, 8);
    strike(lip.rotateX(-Math.PI / 2).translate(0, 3, 0).rotateX(flip));
    const bevel = new THREE.LatheGeometry([
      new THREE.Vector2(15, 3), new THREE.Vector2(14, 1.8),
    ], 8);
    strike(bevel.rotateX(flip), 0.65);
    const field = new THREE.CircleGeometry(14, 8);
    strike(field.rotateX(-Math.PI / 2).translate(0, 1.8, 0).rotateX(flip), 0.54);

    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      const ray = new THREE.OctahedronGeometry(1);
      const length = i % 2 === 0 ? 5.3 : 3.2;
      ray.scale(2.35, 1.15, length).translate(0, 1.8, length + 2).rotateY(angle);
      strike(ray.rotateX(flip));
      const bead = new THREE.OctahedronGeometry(0.85);
      strike(bead.translate(0, 1.8, 11.6).rotateY(angle + Math.PI / 8).rotateX(flip));
    }
    const hub = new THREE.CylinderGeometry(2.4, 3.6, 1.2, 8);
    strike(hub.translate(0, 2.4, 0).rotateX(flip));
  }
  const stats = batcher.flushToGroup(root);

  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  centerOfMass.position.set(0, 0.003, 0);
  root.add(centerOfMass);

  return {
    root,
    sockets: { centerOfMass },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: [0, 0.003, 0], radius: 0.02, halfHeight: 0.004 },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const goldCoinPropSpec: PropGeneratorSpec<GoldCoinSockets> = {
  id: "gold_coin",
  label: "Stamped Octagonal Gold Coin",
  category: "collectible",
  artStatus: "polished",
  requiredSockets: ["centerOfMass"],
  build: (mats) => buildGoldCoinProp(mats),
};

/** A small cut stone with the same footprint and pickup path as loose gold. */
export function buildCutGem(mats: MaterialLibrary) {
  const root = new THREE.Group();
  root.name = "prop_cut_gem";
  const batch = new GeometryBatcher();
  const facets = new THREE.CylinderGeometry(.019,.009,.012,8).translate(0,.006,0);
  const crown = new THREE.CylinderGeometry(.010,.019,.008,8).translate(0,.016,0);
  for (const piece of [facets,crown]) {
    const flat = piece.toNonIndexed();
    piece.dispose();
    flat.computeVertexNormals();
    batch.addBufferGeometry(mats.collectibleMetal, flat, {tone:[.045,.72,.56]});
  }
  batch.flushToGroup(root);
  return root;
}
