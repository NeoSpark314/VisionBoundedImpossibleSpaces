import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface PotionVialSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
  readonly corkSocket: THREE.Object3D;
}

const VIAL_TINTS: readonly (readonly [number, number, number])[] = [
  [0.24, 0.85, 0.56], // Emerald
  [0.98, 0.68, 0.24], // Amber
  [0.34, 0.62, 0.96], // Cobalt
];

/**
 * Procedural placeholder for a Thick-Glass Popping Potion Vial (throwable alcoves toy).
 */
export function buildPotionVialProp(
  mats: MaterialLibrary,
  seed = 0
): PropBuildResult<PotionVialSockets> {
  const root = new THREE.Group();
  root.name = "prop_potion_vial";

  const tint = VIAL_TINTS[Math.abs(seed) % VIAL_TINTS.length]!;
  const batcher = new GeometryBatcher();

  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.032, 0.0),
    new THREE.Vector2(0.044, 0.035),
    new THREE.Vector2(0.042, 0.085),
    new THREE.Vector2(0.017, 0.115),
    new THREE.Vector2(0.022, 0.145),
    new THREE.Vector2(0.016, 0.148),
  ];
  batcher.addBufferGeometry(mats.lanternGlass, new THREE.LatheGeometry(profile, 8), {
    tone: tint,
    ao: 1.0,
  });

  // Chunky wooden cork stopper
  const cork = new THREE.CylinderGeometry(0.015, 0.012, 0.028, 8);
  batcher.addBufferGeometry(mats.timberWood, cork, {
    matrix: new THREE.Matrix4().makeTranslation(0, 0.156, 0),
    tone: [0.92, 0.78, 0.56],
    ao: 0.92,
  });

  const stats = batcher.flushToGroup(root);

  const centerOfMass = new THREE.Object3D();
  centerOfMass.name = "socket_centerOfMass";
  centerOfMass.position.set(0, 0.072, 0);
  root.add(centerOfMass);

  const corkSocket = new THREE.Object3D();
  corkSocket.name = "socket_corkSocket";
  corkSocket.position.set(0, 0.156, 0);
  root.add(corkSocket);

  return {
    root,
    sockets: { centerOfMass, corkSocket },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "cylinder", center: [0, 0.082, 0], radius: 0.044, halfHeight: 0.082 },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const potionVialPropSpec: PropGeneratorSpec<PotionVialSockets> = {
  id: "potion_vial",
  label: "Faceted Potion Vial",
  category: "dynamic",
  artStatus: "placeholder",
  artBrief: "Sculpt octagonal thick glass flask with inner glowing liquid core, brass neck collar & wax-sealed cork.",
  requiredSockets: ["centerOfMass", "corkSocket"],
  build: (mats, _params, seed) => buildPotionVialProp(mats, seed ?? 0),
};
