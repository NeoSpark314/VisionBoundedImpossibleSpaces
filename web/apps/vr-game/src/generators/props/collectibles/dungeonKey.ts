import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface DungeonKeySockets extends Record<string, unknown> {
  readonly gripPivot: THREE.Object3D;
  readonly bitTip: THREE.Object3D;
}

/** Seed selects the Brass Sun, Iron Cross or Verdigris Moon, each with matching wards. */
export function buildDungeonKeyProp(
  mats: MaterialLibrary,
  seed = 0
): PropBuildResult<DungeonKeySockets> {
  const root = new THREE.Group();
  root.name = "prop_dungeon_key";

  const variant = Math.abs(seed) % 3;
  const alloy = variant === 1 ? [0.26, 0.235, 0.21] as const
    : variant === 2 ? [0.12, 0.46, 0.36] as const : [0.82, 0.46, 0.12] as const;
  const batcher = new GeometryBatcher();
  function forge(geometry: THREE.BufferGeometry, ao = 1): void {
    geometry.scale(0.001, 0.001, 0.001);
    batcher.addBufferGeometry(mats.collectibleMetal, geometry, { tone: alloy, ao });
  }

  // Forged outlines lie in the XY plane. Dimensions are millimetres.
  function blank(shape: THREE.Shape, thickness: number, bevel: number): THREE.BufferGeometry {
    return new THREE.ExtrudeGeometry(shape, {
      depth: thickness, bevelSegments: 1, bevelSize: bevel, bevelThickness: bevel, curveSegments: 8,
    }).translate(0, 0, -thickness / 2);
  }

  if (variant === 1) {
    const cross = new THREE.Shape();
    cross.moveTo(-11, 6);
    cross.lineTo(11, 6);
    cross.lineTo(6, 25);
    cross.lineTo(26, 20);
    cross.lineTo(26, 44);
    cross.lineTo(6, 39);
    cross.lineTo(11, 58);
    cross.lineTo(-11, 58);
    cross.lineTo(-6, 39);
    cross.lineTo(-26, 44);
    cross.lineTo(-26, 20);
    cross.lineTo(-6, 25);
    cross.closePath();
    const eye = new THREE.Path();
    eye.moveTo(0, 22);
    eye.lineTo(-10, 32);
    eye.lineTo(0, 42);
    eye.lineTo(10, 32);
    eye.closePath();
    cross.holes.push(eye);
    forge(blank(cross, 8, 2));
    for (let i = 0; i < 4; i++) {
      const stud = new THREE.OctahedronGeometry(1).scale(6, 6, 11);
      forge(stud.translate(0, 19, 0).rotateZ(i * Math.PI / 2).translate(0, 32, 0), 0.52);
    }
  } else if (variant === 2) {
    const moon = new THREE.Shape();
    moon.moveTo(16, 8);
    moon.bezierCurveTo(-40, -13, -40, 77, 16, 56);
    moon.bezierCurveTo(-17, 53, -17, 11, 16, 8);
    forge(blank(moon, 8, 1.6));
    // A raised, worn spine follows the outside of the crescent.
    const spine = new THREE.CubicBezierCurve3(
      new THREE.Vector3(6, 7, 0), new THREE.Vector3(-31, 0, 0),
      new THREE.Vector3(-31, 64, 0), new THREE.Vector3(6, 57, 0)
    );
    for (const z of [-5, 5]) {
      forge(new THREE.TubeGeometry(spine, 12, 1.8, 6).translate(0, 0, z), 0.78);
    }
  } else {
    forge(new THREE.TorusGeometry(19, 5, 6, 16).translate(0, 32, 0));
    for (let i = 0; i < 12; i++) {
      const ray = new THREE.ConeGeometry(4.5, i % 2 ? 8 : 11, 5);
      forge(ray.translate(0, 25, 0).rotateZ(i * Math.PI / 6).translate(0, 32, 0));
    }
  }

  forge(new THREE.CylinderGeometry(5, 6, 101, 10).translate(0, 106.5, 0), 0.84);
  for (const y of [59, 67, 112, 154]) {
    const radius = y === 59 ? 9 : 7;
    forge(new THREE.CylinderGeometry(radius, radius, 4, 10).translate(0, y, 0), 0.6);
    forge(new THREE.TorusGeometry(radius - 1, 2, 5, 8).rotateX(Math.PI / 2).translate(0, y, 0));
  }
  const bit = new THREE.Shape();
  const notch = 14 + 4 * variant;
  bit.moveTo(3, 120);
  bit.lineTo(notch - 4, 120);
  bit.lineTo(notch - 4, 126);
  bit.lineTo(notch + 4, 126);
  bit.lineTo(notch + 4, 120);
  bit.lineTo(31, 120);
  bit.lineTo(31, 130);
  bit.lineTo(23, 130);
  bit.lineTo(23, 139);
  bit.lineTo(31, 139);
  bit.lineTo(31, 149);
  bit.lineTo(3, 149);
  bit.closePath();
  forge(blank(bit, 6, 1));
  const stats = batcher.flushToGroup(root);

  const gripPivot = new THREE.Object3D();
  gripPivot.name = "socket_gripPivot";
  gripPivot.position.set(0, 0.032, 0);
  root.add(gripPivot);

  const bitTip = new THREE.Object3D();
  bitTip.name = "socket_bitTip";
  bitTip.position.set(0, 0.155, 0);
  root.add(bitTip);

  return {
    root,
    sockets: { gripPivot, bitTip },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0.006, 0.082, 0], halfExtents: [0.035, 0.085, 0.012] },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const dungeonKeyPropSpec: PropGeneratorSpec<DungeonKeySockets> = {
  id: "dungeon_key", variantCount: 3,
  label: "Forged Dungeon Key",
  category: "collectible",
  artStatus: "polished",
  requiredSockets: ["gripPivot", "bitTip"],
  build: (mats, _params, seed) => buildDungeonKeyProp(mats, seed ?? 0),
};
