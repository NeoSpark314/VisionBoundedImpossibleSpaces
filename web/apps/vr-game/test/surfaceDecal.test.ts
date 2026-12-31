import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { DEFAULT_CEILING_HEIGHT } from "../src/core/types.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { buildTileAssembly } from "../src/graphics/tileBuilder.js";
import { excludeFromDecals, projectDecal } from "../src/graphics/surfaceDecal.js";
import { ensureGeneratorsRegistered } from "../src/generators/index.js";
import { makeCell, makeDeco } from "../src/preview/fixtures.js";

ensureGeneratorsRegistered();
const z = new THREE.Vector3(0, 0, 1), up = new THREE.Vector3(0, 1, 0);
const box = (point: THREE.Vector3, size: number) => ({ point, normal: z, up, halfWidth: size, halfHeight: size, depth: 0.07 });

function area(position: Float32Array) {
  const v = [0, 1, 2].map(() => new THREE.Vector3());
  let sum = 0;
  for (let i = 0; i < position.length; i += 9) {
    v.forEach((p, k) => p.fromArray(position, i + k * 3));
    sum += new THREE.Triangle(v[0], v[1], v[2]).getArea();
  }
  return sum;
}

describe("surface decals", () => {
  it("cuts exactly the box out of a flat wall and keeps the winding", () => {
    const wall = new THREE.Group();
    wall.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 3, 3), new THREE.MeshStandardMaterial()));
    const patch = projectDecal(wall, box(new THREE.Vector3(0.1, 0.05, 0), 0.2), 0)!;
    expect(area(patch.position)).toBeCloseTo(0.16, 5);
    expect(Math.max(...patch.uv)).toBeCloseTo(1, 5);
    expect(Math.min(...patch.uv)).toBeCloseTo(-1, 5);
    const [a, b, c] = [0, 3, 6].map(i => new THREE.Vector3().fromArray(patch.position, i));
    expect(b!.sub(a!).cross(c!.sub(a!)).z).toBeGreaterThan(0);
  });

  it("leaves moving parts, clear glass and surfaces facing away dry", () => {
    const wall = new THREE.Group(), door = new THREE.Group();
    door.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial()));
    excludeFromDecals(door);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial());
    back.rotation.y = Math.PI;
    wall.add(door, back, new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ transparent: true })));
    expect(projectDecal(wall, box(new THREE.Vector3(), 0.2))).toBeNull();
  });

  it("follows real masonry within the relief of the wall", () => {
    const mats = new MaterialLibrary(undefined, 128);
    const tile = buildTileAssembly({
      cell: makeCell(0, 0, 7, "corridor", { N: true, E: true, S: false, W: true }), virtualCoord: [0, 0], backboneIndex: 1,
      doorwayArches: [], forcedDecoration: makeDeco({ wallKits: { N: "irregular_stones" } }),
    }, 5, { width: 1, height: 1, tileSize: 0.5, ceilingHeight: DEFAULT_CEILING_HEIGHT }, mats).group;
    const point = new THREE.Vector3(0, 1.2, -0.25);
    const patch = projectDecal(tile, box(point, 0.12))!;
    let deepest = 0, bulge = 0;
    for (let i = 2; i < patch.position.length; i += 3) {
      deepest = Math.min(deepest, patch.position[i]! + 0.25);
      bulge = Math.max(bulge, patch.position[i]! + 0.25);
    }
    expect(bulge - deepest).toBeGreaterThan(0.01);
    expect(deepest).toBeGreaterThan(-0.0715);
    expect(patch.position.length / 9).toBeLessThan(900);
    mats.dispose();
  });
});
