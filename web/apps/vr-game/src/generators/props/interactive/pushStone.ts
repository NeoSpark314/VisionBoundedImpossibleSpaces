import * as THREE from "three";
import type { MaterialLibrary } from "../../../graphics/materialLibrary.js";
import { GeometryBatcher, type MeshVertex } from "../../core/geometryBatcher.js";
import { bindPose } from "../../core/mechanismPose.js";
import { STONE_UV_SCALE } from "../../core/quarryRock.js";
import type { PropGeneratorSpec } from "../../core/registry.js";
import type { PropBuildResult } from "../../core/types.js";
import { deterministicRand, disposeOwnedGeometries } from "../../core/uvTools.js";

export interface PushStoneSockets extends Record<string, unknown> {
  readonly plunger: THREE.Group;
}

const HALF_W = 0.088, HALF_H = 0.088, DEPTH = 0.055;
/** How far the stone stands out of the wall, and the whole of its travel. It ends flush. */
export const PUSH_STONE_TRAVEL = 0.035;

/**
 * The slightly odd stone: squarer than its neighbours, standing out of a clean dark
 * joint, with a pale hollow where many palms have pushed it. z = 0 is the wall face.
 */
export function buildPushStoneProp(mats: MaterialLibrary, seed = 0): PropBuildResult<PushStoneSockets> {
  const root = new THREE.Group(), plunger = new THREE.Group();
  root.name = "prop_push_stone";
  plunger.name = "socket_plunger";
  bindPose(plunger, t => { plunger.position.z = -PUSH_STONE_TRAVEL * t; });
  root.add(plunger);

  const rand = (i: number) => deterministicRand(seed + 53, i);
  const spokes = 24;
  // A rectangle with worn, unevenly cut corners.
  const outline = Array.from({ length: spokes }, (_, i) => {
    const a = i / spokes * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a);
    const corner = Math.min(Math.abs(c), Math.abs(s)) / Math.max(Math.abs(c), Math.abs(s));
    const k = (1 - 0.1 * corner ** 8) * (0.975 + rand(i) * 0.025) / Math.max(Math.abs(c), Math.abs(s));
    return [c * k * HALF_W, s * k * HALF_H] as const;
  });
  const vertices: MeshVertex[] = [], triangles: number[] = [];
  const front = PUSH_STONE_TRAVEL;
  // Palm hollow, slightly above the middle and wider than high.
  const hollow = (x: number, y: number) => Math.max(0, 1 - (x / 0.056) ** 2 - ((y - 0.004) / 0.044) ** 2);
  const height = (x: number, y: number) => front - 0.017 * hollow(x, y) ** 0.8
    + 0.0022 * Math.sin(x * 61 + seed) * Math.cos(y * 47) + x * 0.03 - y * 0.02;
  const add = (x: number, y: number, z: number, n: readonly [number, number, number], light: number, wear: number) =>
    vertices.push({ p: [x, y, z], n, wear, uv: [x * STONE_UV_SCALE + rand(70), (y + (front - z)) * STONE_UV_SCALE + rand(71)],
      c: [light, light * 0.97, light * 0.92] });
  const slope = (x: number, y: number) => {
    const e = 0.003;
    return [(height(x - e, y) - height(x + e, y)) / (2 * e), (height(x, y - e) - height(x, y + e)) / (2 * e), 1] as const;
  };
  add(0, 0, height(0, 0), slope(0, 0), 1.48, 1);
  const rings = [0.18, 0.32, 0.44, 0.54, 0.64, 0.8, 0.93];
  for (const k of rings) for (const [ox, oy] of outline) {
    const x = ox * k, y = oy * k, rubbed = Math.min(1, hollow(x, y) * 2);
    add(x, y, height(x, y), slope(x, y), 0.68 + 0.8 * rubbed, rubbed);
  }
  // Worn arris, then the sides running back into the joint.
  for (const [ox, oy] of outline) add(ox, oy, height(ox, oy) - 0.009, [ox * 9, oy * 9, 0.6], 0.98, 1);
  for (const [z, light] of [[0.001, 0.46], [-DEPTH, 0.14]] as const)
    for (const [ox, oy] of outline) add(ox, oy, z, [ox, oy, 0], light, 0);
  for (let i = 0; i < spokes; i++) triangles.push(0, 1 + i, 1 + (i + 1) % spokes);
  for (let r = 0; r + 1 < rings.length + 3; r++) for (let i = 0; i < spokes; i++) {
    const a = 1 + r * spokes + i, b = 1 + r * spokes + (i + 1) % spokes;
    triangles.push(a, a + spokes, b, b, a + spokes, b + spokes);
  }
  const batch = new GeometryBatcher();
  batch.addMesh(mats.stoneBlock, vertices, triangles);
  const stats = batch.flushToGroup(plunger);
  return {
    root, sockets: { plunger }, stats, bounds: new THREE.Box3().setFromObject(root),
    colliderHint: { kind: "box", center: [0, 0, (PUSH_STONE_TRAVEL - DEPTH) / 2],
      halfExtents: [HALF_W, HALF_H, (PUSH_STONE_TRAVEL + DEPTH) / 2] },
    dispose: () => disposeOwnedGeometries(root),
  };
}

export const pushStonePropSpec: PropGeneratorSpec<PushStoneSockets> = {
  id: "push_stone", label: "Odd push stone", category: "interactive", artStatus: "polished",
  requiredSockets: ["plunger"], build: (mats, _, seed) => buildPushStoneProp(mats, seed),
};
