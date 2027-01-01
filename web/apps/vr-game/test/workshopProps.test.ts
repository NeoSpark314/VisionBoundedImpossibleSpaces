import * as THREE from "three";
import { afterAll, expect, it } from "vitest";
import { poseMechanisms } from "../src/generators/core/mechanismPose.js";
import { buildOakBarrelProp } from "../src/generators/props/dynamic/oakBarrel.js";
import { buildBarredGateProp } from "../src/generators/props/interactive/barredGate.js";
import { buildOakChestProp } from "../src/generators/props/interactive/oakChest.js";
import { buildPushStoneProp } from "../src/generators/props/interactive/pushStone.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";

const mats = new MaterialLibrary(undefined, 128);
const TILE = 0.5;
const boundsAt = (root: THREE.Object3D, pose: number) => {
  poseMechanisms(root, pose);
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(root, true);
};
afterAll(() => mats.dispose());

it("keeps the chest on its own tile and above the floor while it opens", () => {
  const chest = buildOakChestProp(mats);
  const { clampLeft, clampRight, lid } = chest.sockets;
  for (let t = 0; t <= 1.001; t += 0.05) {
    poseMechanisms(clampLeft!, 1);
    poseMechanisms(clampRight!, 1);
    const box = boundsAt(lid, t).union(new THREE.Box3().setFromObject(chest.root, true));
    expect(box.min.y).toBeGreaterThan(-0.002);
    // The lid sweeps its grip out over the clamps. It must come to rest inside the tile.
    if (t === 0 || t > 0.4) expect(Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z)).toBeLessThan(TILE / 2);
  }
  chest.dispose();
});

it("ends the push stone flush with the wall, so no hand has to go in", () => {
  const stone = buildPushStoneProp(mats);
  const out = boundsAt(stone.root, 0).max.z, flush = boundsAt(stone.root, 1).max.z;
  expect(out).toBeGreaterThan(0.03);
  expect(Math.abs(flush)).toBeLessThan(0.006);
  stone.dispose();
});

it("lifts the gate above head height and leaves a lantern-sized table on the barrel", () => {
  const gate = buildBarredGateProp(mats);
  poseMechanisms(gate.root, 1);
  gate.root.updateMatrixWorld(true);
  expect(new THREE.Box3().setFromObject(gate.sockets.leaf).min.y).toBeGreaterThan(1.85);
  gate.dispose();
  const barrel = buildOakBarrelProp(mats);
  const size = barrel.bounds.getSize(new THREE.Vector3());
  expect(Math.max(size.x, size.z)).toBeLessThan(0.42);
  expect(barrel.bounds.max.y - barrel.sockets.tabletop.position.y).toBeGreaterThan(0.015);
  barrel.dispose();
});
