import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher } from "../../core/geometryBatcher.js";
import { turn } from "../../core/propProfiles.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { disposeOwnedGeometries } from "../../core/uvTools.js";

export interface WallSconceSockets extends Record<string, unknown> {
  /** Historical socket name for the unlit wick. Only the player's lantern supplies light. */
  readonly flameOrigin: THREE.Object3D;
}

/** Fleur backplate against z = 0, with the wick facing into the room along +Z. */
export function buildWallSconceProp(mats: MaterialLibrary): PropBuildResult<WallSconceSockets> {
  const root = new THREE.Group();
  root.name = "prop_wall_sconce";
  const batch = new GeometryBatcher();
  const iron = [0.17, 0.145, 0.125] as const;
  const brass = [0.77, 0.43, 0.13] as const;
  function forge(geo: THREE.BufferGeometry, tone: readonly [number, number, number] = iron): void {
    batch.addBufferGeometry(mats.collectibleMetal, geo.scale(0.001, 0.001, 0.001), { tone });
  }

  const half = [
    [0, 89], [14, 66], [9, 48], [24, 58], [36, 54], [38, 40],
    [30, 34], [27, 44], [17, 36], [17, 20], [24, 12], [20, -40],
    [26, -50], [11, -63], [0, -80],
  ] as const;
  const outline = half.map(([x, y]) => new THREE.Vector2(x, y));
  const plate = new THREE.Shape([...outline, ...outline.slice(1, -1).reverse().map(v => new THREE.Vector2(-v.x, v.y))]);
  forge(new THREE.ExtrudeGeometry(plate, {
    depth: 7, bevelSize: 2.5, bevelThickness: 3, bevelSegments: 1,
  }).translate(0, 0, 3));
  for (const y of [-50, 8, 63]) {
    forge(new THREE.IcosahedronGeometry(7).scale(1, 1, 0.73).translate(0, y, 13), brass);
  }

  // The main arm carries the pan. A curled brace returns toward the wall.
  forge(new THREE.CylinderGeometry(8, 10, 72, 8).rotateX(Math.PI / 2).translate(0, -21, 44));
  const scroll = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -34, 10), new THREE.Vector3(0, -45, 28),
    new THREE.Vector3(0, -61, 43), new THREE.Vector3(0, -59, 61),
    new THREE.Vector3(0, -45, 63), new THREE.Vector3(0, -40, 54),
    new THREE.Vector3(0, -46, 48),
  ]);
  forge(new THREE.TubeGeometry(scroll, 17, 5, 6));
  forge(new THREE.IcosahedronGeometry(7).translate(0, -46, 48), brass);
  forge(turn([
    [0, -31, 0.6], [9, -27, 0.85], [11, -13, 0.62], [22, -9, 0.9],
    [33, 3, 0.95], [36, 10, 1], [35, 15, 1], [31, 15, 0.9],
    [28, 8, 0.64], [21, 3, 0.45], [0, 3, 0.4],
  ], 12, true).translate(0, 0, 78));
  forge(new THREE.TorusGeometry(34, 2.6, 6, 12).rotateX(Math.PI / 2).translate(0, 13, 78), brass);

  const wax = [0.98, 0.73, 0.36] as const;
  const candle = turn([
    [0, 3, 0.48], [23, 3, 0.53], [22, 18, 0.8], [20, 72, 0.97],
    [21, 84, 1], [18, 89, 1], [14, 88, 0.95], [10, 81, 0.78], [0, 80, 0.72],
  ], 16);
  const pos = candle.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) < 84) continue;
    const a = Math.atan2(pos.getX(i), pos.getZ(i));
    pos.setY(i, pos.getY(i) + 2.7 * Math.sin(3 * a) + 1.4 * Math.cos(5 * a));
  }
  candle.computeVertexNormals();
  batch.addBufferGeometry(mats.beeswax, candle.translate(0, 0, 78).scale(0.001, 0.001, 0.001), { tone: wax });
  for (const [a, end, r] of [[0.08, 46, 4], [0.44, 66, 3], [1.32, 54, 4], [-1, 29, 3.5], [3, 50, 4]] as const) {
    const drip = turn([[0, end, 0.8], [r, end + 4, 1], [r * 0.7, end + 10, 0.9],
      [r, 80, 1], [0, 86, 1]], 7);
    drip.translate(0, 0, 20).rotateY(a).translate(0, 0, 78);
    batch.addBufferGeometry(mats.beeswax, drip.scale(0.001, 0.001, 0.001), { tone: wax });
  }
  forge(new THREE.CylinderGeometry(1.4, 2, 18, 6).translate(0, 89, 78), [0.025, 0.014, 0.009]);

  const flameOrigin = new THREE.Object3D();
  flameOrigin.name = "socket_flameOrigin";
  flameOrigin.position.set(0, 0.098, 0.078);
  root.add(flameOrigin);
  const stats = batch.flushToGroup(root);
  return {
    root,
    sockets: { flameOrigin },
    bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, 0.01, 0.055], halfExtents: [0.042, 0.095, 0.058] },
    stats,
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const wallSconcePropSpec: PropGeneratorSpec<WallSconceSockets> = {
  id: "wall_sconce",
  label: "Unlit Beeswax Wall Sconce",
  category: "decor",
  artStatus: "polished",
  requiredSockets: ["flameOrigin"],
  build: (mats) => buildWallSconceProp(mats),
};
