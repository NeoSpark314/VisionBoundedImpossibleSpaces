import * as THREE from "three";
import { expect, it } from "vitest";
import { listCeilingKits, listFloorKits, listPropGenerators, listWallKits } from "../src/generators/core/registry.js";
import type { CeilingKitId, FloorKitId, WallKitId } from "../src/generators/core/types.js";
import { ensureGeneratorsRegistered } from "../src/generators/index.js";
import { buildLiftDeck } from "../src/generators/props/hero/liftDeck.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { buildTileAssembly } from "../src/graphics/tileBuilder.js";
import { makeCell, makeDeco } from "../src/preview/fixtures.js";
import { OpenAirLiftRig } from "../src/scenes/openAirLiftRig.js";

ensureGeneratorsRegistered();
const mats = new MaterialLibrary(undefined, 64);

/** How often the texture repeats per meter on a triangle, in the directions where it is stretched and squeezed most. */
function textureScale(p: readonly THREE.Vector3[], uv: readonly THREE.Vector2[]) {
  const e = p[1]!.clone().sub(p[0]!), f = p[2]!.clone().sub(p[0]!), area = e.clone().cross(f).length() / 2;
  const x = e.length(), fx = f.dot(e) / x, fy = 2 * area / x;
  const a = uv[1]!.clone().sub(uv[0]!), b = uv[2]!.clone().sub(uv[0]!);
  const ux = a.x / x, vx = a.y / x, uy = (b.x - ux * fx) / fy, vy = (b.y - vx * fx) / fy;
  const sum = ux * ux + vx * vx + uy * uy + vy * vy, det = Math.abs(ux * vy - uy * vx);
  const root = Math.sqrt(Math.max(0, sum * sum - 4 * det * det));
  return { area, most: Math.sqrt((sum + root) / 2), least: Math.sqrt(Math.max(0, sum - root) / 2) };
}

/** Share of the iron surface whose texture is off by more than a factor of two when stretched, or three when squeezed. */
function offScale(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  let iron = 0, blurred = 0, squeezed = 0, worst = { area: 0, at: "" };
  root.traverse(mesh => {
    if (!(mesh instanceof THREE.Mesh) || mesh.material !== mats.ironGrate) return;
    const pos = mesh.geometry.getAttribute("position"), uv = mesh.geometry.getAttribute("uv"), index = mesh.geometry.getIndex();
    const world = mesh.matrixWorld.clone();
    if (mesh instanceof THREE.InstancedMesh) {
      const own = new THREE.Matrix4();
      mesh.getMatrixAt(0, own);
      world.multiply(own);
    }
    for (let i = 0; i < (index ?? pos).count; i += 3) {
      const at = [0, 1, 2].map(k => index ? index.getX(i + k) : i + k);
      const p = at.map(k => new THREE.Vector3().fromBufferAttribute(pos, k).applyMatrix4(world));
      const { area, most, least } = textureScale(p, at.map(k => new THREE.Vector2().fromBufferAttribute(uv, k)));
      if (area < 1e-9) continue;
      iron += area;
      const off = least < 0.5 || most > 3;
      if (least < 0.5) blurred += area;
      else if (off) squeezed += area;
      if (off && area > worst.area) worst = { area, at: `${p[0]!.toArray().map(v => v.toFixed(3))} least ${least.toFixed(2)} most ${most.toFixed(2)}` };
    }
  });
  return { blurred: blurred / iron, squeezed: squeezed / iron, iron, worst: worst.at };
}

function tile(wall: WallKitId, floor: FloorKitId, ceiling: CeilingKitId, span = 1) {
  const group = new THREE.Group();
  for (let index = 0; index < span; index++) {
    const walls = { N: true, E: false, S: false, W: false };
    group.add(buildTileAssembly({
      cell: makeCell(index, 0, index, "room", walls, 0), virtualCoord: [index, 0], backboneIndex: index, doorwayArches: [],
      backingClearance: { N: "exclusive" },
      wallSpans: span > 1 ? { N: { kitId: wall, length: span, index, spanSeed: 42, isRoomWall: true } } : {},
      forcedDecoration: makeDeco({ wallKits: { N: wall }, floorKit: floor, ceilingKit: ceiling }),
    }, 42, { width: span, height: 1, tileSize: 0.5, ceilingHeight: 2.35 }, mats).group);
  }
  return group;
}

const parts: [string, () => THREE.Object3D][] = [
  ...listPropGenerators().map((p): [string, () => THREE.Object3D] => [p.id, () => p.build(mats).root]),
  ...listWallKits().map((k): [string, () => THREE.Object3D] =>
    ["wall " + k.id, () => tile(k.id, "flagstone", "slab", Math.max(1, ...k.supportedSpanLengths ?? []))]),
  ...listFloorKits().map((k): [string, () => THREE.Object3D] => ["floor " + k.id, () => tile("brick_plain", k.id, "slab")]),
  ...listCeilingKits().map((k): [string, () => THREE.Object3D] => ["ceiling " + k.id, () => tile("brick_plain", "flagstone", k.id)]),
  ["lift deck", () => buildLiftDeck(mats, 0.5, 2.2)],
  ["open lift", () => {
    const rig = new OpenAirLiftRig();
    rig.start(new THREE.Vector3(), 0, 1, 2.2, mats);
    return rig.root;
  }],
];

it("shows the iron texture at true scale on every part", () => {
  const withIron: string[] = [];
  for (const [name, build] of parts) {
    const { iron, blurred, squeezed, worst } = offScale(build());
    if (!iron) continue;
    withIron.push(name);
    // Up close, a stretched texture is a smear. A squeezed one only shows on narrow bevels and the inside of rings.
    expect(blurred, `${name}: blurred at ${worst}`).toBeLessThan(0.001);
    expect(squeezed, `${name}: squeezed at ${worst}`).toBeLessThan(0.05);
  }
  for (const name of ["hanging_chain", "chain_curtain", "wall chain_hoist", "wall weigh_basket", "lift deck", "open lift"])
    expect(withIron).toContain(name);
});
