import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import { turn } from "../../core/propProfiles.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface PotionVialSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
  readonly corkSocket: THREE.Object3D;
}

// Linear shadow, body and meniscus colors for emerald, amber and cobalt.
const potions = [
  [[0.003, 0.075, 0.038], [0.012, 0.53, 0.22], [0.24, 1.65, 0.81]],
  [[0.19, 0.025, 0.001], [1.32, 0.29, 0.008], [2.4, 1.04, 0.17]],
  [[0.006, 0.022, 0.16], [0.034, 0.22, 1.18], [0.23, 0.85, 2.1]],
] as const;

/** A single translucent shell around a lantern-lit fill. No refraction pass. */
export function buildPotionVialProp(
  mats: MaterialLibrary,
  seed = 0
): PropBuildResult<PotionVialSockets> {
  const root = new THREE.Group();
  root.name = "prop_potion_vial";
  const [shadow, body, rim] = potions[Math.abs(Math.trunc(seed)) % potions.length]!;
  const batch = new GeometryBatcher();
  const glass = turn([
    [0, 0, 0.58], [34, 0, 0.76], [42, 4, 1], [44, 12, 0.8],
    [44, 82, 0.83], [41, 90, 1], [22, 109, 0.93], [18, 115, 0.65],
    [18, 133, 0.8], [23, 136, 0.95], [24, 144, 1], [21, 148, 1],
    [14, 148, 0.77], [13, 138, 0.6], [14, 113, 0.58], [36, 87, 0.82],
    [39, 81, 0.91], [39, 13, 0.7], [33, 9, 0.93], [0, 9, 0.74],
  ], 8, true);
  batch.addBufferGeometry(mats.vialGlass, glass.scale(0.001, 0.001, 0.001), { tone: [0.64, 0.87, 0.92] });
  const liquid = turn([
    [0, 10, shadow], [32, 10, shadow], [38, 14, body], [38, 21, shadow],
    [38, 57, body], [38, 73, body], [38, 76, rim], [35, 74, rim], [0, 74, body],
  ], 8, true);
  batch.addBufferGeometry(mats.vialInlay, liquid.scale(0.001, 0.001, 0.001));

  // Match the polished brass and elixir roughness so they share a draw.
  const collar = turn([
    [17, 114, 0.52], [22, 116, 1], [22, 120, 0.84], [20, 122, 0.53],
    [20, 130, 0.84], [22, 131, 1], [22, 134, 1], [17, 135, 0.63],
  ], 8, true);
  batch.addBufferGeometry(mats.vialInlay, collar.scale(0.001, 0.001, 0.001), { tone: [0.85, 0.49, 0.13] });
  for (let i = 0; i < 8; i++) {
    const stud = new THREE.OctahedronGeometry(3).translate(0, 126, 18.5).rotateY((i + 0.5) * Math.PI / 4);
    batch.addBufferGeometry(mats.vialInlay, stud.scale(0.001, 0.001, 0.001), { tone: [1, 0.63, 0.21] });
  }

  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  centerOfMass.position.set(0, 0.072, 0);
  const corkSocket = new THREE.Group();
  corkSocket.name = "socket_corkSocket";
  corkSocket.position.set(0, 0.156, 0);
  root.add(centerOfMass, corkSocket);

  // The wax travels with the stopper when the cork pops.
  const stopper = new GeometryBatcher();
  const cork = turn([
    [0, -25, 0.47], [12, -25, 0.53], [14, -8, 0.68], [17, 10, 0.91],
    [15, 14, 1], [0, 14, 0.91],
  ], 10, true);
  stopper.addBufferGeometry(mats.beeswax, cork.scale(0.001, 0.001, 0.001), { tone: [0.44, 0.19, 0.064] });
  const red = [0.43, 0.025, 0.013] as const;
  const seal = turn([[14, -9, 0.55], [20, -8, 0.84], [19, -4, 1], [15, -2, 0.8]], 10);
  stopper.addBufferGeometry(mats.beeswax, seal.scale(0.001, 0.001, 0.001), { tone: red });
  for (const [a, length] of [[0.24, 13], [0.67, 8], [-1.4, 11], [2.8, 9]] as const) {
    const drip = new THREE.IcosahedronGeometry(1, 1).scale(3, length / 2, 3);
    drip.rotateX(-0.49).translate(0, -6 - length / 2, 21).rotateY(a);
    stopper.addBufferGeometry(mats.beeswax, drip.scale(0.001, 0.001, 0.001), { tone: red });
  }
  const base = batch.flushToGroup(root);
  const cap = stopper.flushToGroup(corkSocket);
  return {
    root,
    sockets: { centerOfMass, corkSocket },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: [0, 0.082, 0], radius: 0.044, halfHeight: 0.082 },
    stats: { drawCalls: base.drawCalls + cap.drawCalls, triangles: base.triangles + cap.triangles },
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const potionVialPropSpec: PropGeneratorSpec<PotionVialSockets> = {
  id: "potion_vial", variantCount: potions.length,
  label: "Faceted Potion Vial",
  category: "dynamic",
  artStatus: "polished",
  requiredSockets: ["centerOfMass", "corkSocket"],
  build: (mats, _params, seed) => buildPotionVialProp(mats, seed ?? 0),
};
