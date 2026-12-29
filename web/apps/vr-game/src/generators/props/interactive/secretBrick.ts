import { bindPose } from "../../core/mechanismPose.js";
import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface SecretBrickSockets extends Record<string, unknown> {
  readonly centerOfMass: THREE.Object3D;
  readonly plungerGroup: THREE.Group;
}

type Point = readonly [number, number];

/** Closed stone solids with bevels on both faces so extracted pieces have real backs. */
export function stonePlug(mats: MaterialLibrary, outline: Point[], parent: THREE.Group, bevel: number) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.049, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1,
  });
  const batch = new GeometryBatcher();
  batch.addBufferGeometry(mats.stoneBlock, geo.translate(0, 0, -0.035));
  return batch.flushToGroup(parent);
}

export function buildSecretBrickProp(mats: MaterialLibrary): PropBuildResult<SecretBrickSockets> {
  const root = new THREE.Group(), plungerGroup = new THREE.Group();
  root.name = "prop_secret_brick";
  plungerGroup.name = "socket_plungerGroup";
  bindPose(plungerGroup, t => { plungerGroup.position.z = .12 * t; plungerGroup.visible = t < 1; });
  root.add(plungerGroup);
  // A knuckle-wide notch under the lower edge gives the player a purchase.
  const stats = stonePlug(mats, [
    [-0.097, -0.052], [-0.077, -0.079], [-0.061, -0.079], [-0.042, -0.047],
    [0.038, -0.043], [0.061, -0.079], [0.086, -0.076], [0.097, -0.051],
    [0.094, 0.06], [0.066, 0.079], [-0.081, 0.076], [-0.097, 0.047],
  ], plungerGroup, 0.011);
  const centerOfMass = new THREE.Object3D();
  centerOfMass.position.z = -0.01;
  plungerGroup.add(centerOfMass);
  return { root, sockets: { plungerGroup, centerOfMass }, stats, bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, 0, -0.01], halfExtents: [0.109, 0.091, 0.036] },
    dispose: () => disposeOwnedGeometries(root) };
}

export const secretBrickPropSpec: PropGeneratorSpec<SecretBrickSockets> = {
  id: "secret_brick", label: "Loose handhold stone", category: "interactive",
  artStatus: "polished", requiredSockets: ["plungerGroup"], build: buildSecretBrickProp,
};
