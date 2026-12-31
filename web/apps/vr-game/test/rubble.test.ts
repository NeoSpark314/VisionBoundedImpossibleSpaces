import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { GeometryBatcher } from "../src/generators/core/geometryBatcher.js";
import { emitWallRubble } from "../src/generators/core/rubble.js";
import { emitWornBlock } from "../src/generators/core/wornBlock.js";

const mat = new THREE.MeshBasicMaterial();

function build(emit: (batch: GeometryBatcher) => void) {
  const group = new THREE.Group(), batch = new GeometryBatcher();
  emit(batch);
  batch.flushToGroup(group);
  group.updateMatrixWorld(true);
  return group;
}

/** Outward-facing closed shapes hide their back faces from every direction above the floor. */
function backFacesSeenFrom(group: THREE.Group, from: THREE.Vector3, target: THREE.Vector3) {
  mat.side = THREE.DoubleSide;
  const dir = target.clone().sub(from).normalize();
  const hit = new THREE.Raycaster(from, dir).intersectObject(group)[0];
  mat.side = THREE.FrontSide;
  return hit ? hit.face!.normal.dot(dir) >= 0 : false;
}

describe("Rubble and worn blocks", () => {
  it.each([0.5, 0.8])("keeps chips inside a %s m tile and low at the wall foot", tileSize => {
    let chips = 0;
    for (let tile = -12; tile < 12; tile++) {
      const group = build(batch => emitWallRubble(batch, mat, {
        tileSize, insetL: 0.05, insetR: 0, phase: (tile + 0.5) * tileSize, seed: 7,
      }));
      if (!group.children.length) continue;
      chips++;
      const box = new THREE.Box3().setFromObject(group), half = tileSize / 2;
      expect(box.min.x).toBeGreaterThanOrEqual(-half + 0.05 - 1e-6);
      expect(box.max.x).toBeLessThanOrEqual(half + 1e-6);
      expect(box.min.z).toBeGreaterThan(-half);
      expect(box.max.z).toBeLessThan(-half + 0.16);
      expect(box.max.y).toBeLessThan(0.1);
      for (let i = 0; i < 20; i++) {
        const x = (i / 19 - 0.5) * tileSize;
        expect(backFacesSeenFrom(group, new THREE.Vector3(x, 1, 0.3), new THREE.Vector3(x, 0, -half + 0.05))).toBe(false);
      }
    }
    expect(chips).toBeGreaterThan(12);
  });

  it("closes worn blocks from every side", () => {
    for (let seed = 0; seed < 12; seed++) {
      const group = build(batch => emitWornBlock(batch, mat, {
        cx: 0, cz: 0, y0: 0, y1: 0.3, size: 0.1, tone: [1, 1, 1], seed,
      }));
      for (let i = 0; i < 24; i++) {
        const angle = i / 24 * Math.PI * 2;
        const from = new THREE.Vector3(Math.cos(angle), 0.6, Math.sin(angle));
        const target = new THREE.Vector3(0, 0.15, 0);
        expect(new THREE.Raycaster(from, target.clone().sub(from).normalize()).intersectObject(group).length).toBeGreaterThan(0);
        expect(backFacesSeenFrom(group, from, target)).toBe(false);
      }
    }
  });
});
