import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface CryptRelicSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
  readonly glowCore: THREE.Object3D;
}

/** Graduated brass astrolabe with crossed gimbals and a suspended amber heart. */
export function buildCryptRelicProp(mats: MaterialLibrary): PropBuildResult<CryptRelicSockets> {
  const root = new THREE.Group();
  root.name = "prop_crypt_relic";

  const batcher = new GeometryBatcher();
  const brass = [0.83, 0.48, 0.15] as const;
  function cast(geometry: THREE.BufferGeometry, ao = 1): void {
    geometry.scale(0.001, 0.001, 0.001);
    batcher.addBufferGeometry(mats.collectibleMetal, geometry, { tone: brass, ao });
  }

  // Turned pedestal, dimensioned in millimetres from the plinth.
  const profile = [
    [0, 0], [56, 0], [62, 5], [62, 11], [54, 15], [54, 20], [48, 24],
    [31, 26], [18, 38], [12, 62], [21, 74], [21, 80], [14, 86], [0, 86],
  ] as const;
  cast(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 10), 0.8);
  for (let i = 0; i < 5; i++) {
    const claw = new THREE.OctahedronGeometry(1).scale(9, 25, 7);
    cast(claw.rotateX(-0.88).translate(0, 30, 35).rotateY(i * 2 * Math.PI / 5));
  }

  // A broad, flat dial surrounds the two inclined hoops. The axle ends
  // connect both hoops to the dial along their common X axis.
  const dial = new THREE.Shape();
  dial.absarc(0, 0, 69, 0, Math.PI * 2, false);
  const opening = new THREE.Path();
  opening.absarc(0, 0, 57, 0, Math.PI * 2, true);
  dial.holes.push(opening);
  const bezel = new THREE.ExtrudeGeometry(dial, {
    depth: 8, bevelThickness: 2, bevelSize: 2, bevelSegments: 1, curveSegments: 10,
  });
  cast(bezel.translate(0, 155, -4));
  for (let i = 0; i < 24; i++) {
    const major = i % 3 === 0;
    const mark = new THREE.OctahedronGeometry(1).scale(major ? 4 : 2, major ? 7 : 4, 12);
    cast(mark.translate(0, 63, 0).rotateZ(i * Math.PI / 12).translate(0, 155, 0), 0.32);
  }
  for (const sign of [-1, 1]) {
    const ring = new THREE.TorusGeometry(sign === 1 ? 49 : 39, 3.5, 5, 12);
    cast(ring.rotateX(sign * 0.84).translate(0, 155, 0));
    const axle = new THREE.CylinderGeometry(5, 5, 48, 8);
    cast(axle.rotateZ(Math.PI / 2).translate(sign * 38, 155, 0), 0.63);
    const socket = new THREE.OctahedronGeometry(1).scale(8, 11, 11);
    cast(socket.translate(sign * 20, 155, 0));
  }
  const crystal = new THREE.OctahedronGeometry(1, 1);
  crystal.scale(0.021, 0.029, 0.021).translate(0, 0.155, 0);
  batcher.addBufferGeometry(mats.lanternGlass, crystal);
  const stats = batcher.flushToGroup(root);

  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  centerOfMass.position.set(0, 0.12, 0);
  root.add(centerOfMass);

  const glowCore = new THREE.Object3D();
  glowCore.name = "socket_glowCore";
  glowCore.position.set(0, 0.155, 0);
  root.add(glowCore);

  return {
    root,
    sockets: { centerOfMass, glowCore },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: [0, 0.115, 0], radius: 0.068, halfHeight: 0.115 },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const cryptRelicPropSpec: PropGeneratorSpec<CryptRelicSockets> = {
  id: "crypt_relic",
  label: "Ornate Brass Crypt Relic",
  category: "collectible",
  artStatus: "polished",
  requiredSockets: ["centerOfMass", "glowCore"],
  build: (mats) => buildCryptRelicProp(mats),
};
