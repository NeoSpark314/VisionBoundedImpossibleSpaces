import * as THREE from "three";
import { afterAll, describe, expect, it } from "vitest";
import { GeometryBatcher } from "../src/generators/core/geometryBatcher.js";
import { emitMasonryRelief } from "../src/generators/core/masonryRelief.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";

describe("Stones cut by a fitting", () => {
  const mats = new MaterialLibrary(undefined, 128);
  afterAll(() => mats.dispose());

  it.each([false, true])("closes every cut face around an opening (deep stone %s)", deepStone => {
    const hole = { minX: -0.12, maxX: 0.1, minY: 1.1, maxY: 1.4 };
    let hits = 0;
    for (let seed = 1; seed < 8; seed++) {
      const group = new THREE.Group(), batch = new GeometryBatcher();
      emitMasonryRelief(batch, mats, {
        style: "running_bond", deepStone, tileSize: 0.5, yMin: 0.08, yMax: 2, insetL: 0, insetR: 0,
        worldU0: 0, worldSeed: seed, seed, keepOuts: [hole],
      });
      batch.flushToGroup(group);
      const mesh = group.children[0] as THREE.Mesh;
      (mesh.material as THREE.Material).side = THREE.DoubleSide;
      group.updateMatrixWorld(true);
      // Look from the middle of the opening just above the mortar: only front faces may be seen.
      const from = new THREE.Vector3(-0.01, 1.25, -0.244);
      for (let i = 0; i < 90; i++) {
        const a = i / 90 * Math.PI * 2, dir = new THREE.Vector3(Math.cos(a), Math.sin(a), 0);
        const hit = new THREE.Raycaster(from, dir, 0, 0.21).intersectObject(group)[0];
        if (!hit) continue;
        expect(hit.face!.normal.dot(dir)).toBeLessThan(0);
        const { x, y } = hit.point;
        const edge = Math.min(Math.abs(x - hole.minX), Math.abs(x - hole.maxX), Math.abs(y - hole.minY), Math.abs(y - hole.maxY));
        // The rest pass through open joints and meet the flank of a stone farther out.
        if (edge < 1e-4) hits++;
      }
      (mesh.material as THREE.Material).side = THREE.FrontSide;
      mesh.geometry.dispose();
    }
    expect(hits).toBeGreaterThan(250);
  });
});
