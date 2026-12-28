import { expect, it } from "vitest";
import * as THREE from "three";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { RenderQuality, prepareCasters } from "../src/graphics/renderQuality.js";
import { FrameMeter } from "../src/graphics/frameMeter.js";

it("cycles independent controls and releases obsolete lantern maps", () => {
  const mats = new MaterialLibrary(undefined, 128);
  const quality = new RenderQuality(mats, new URLSearchParams("depth=0&shadow=256&strength=0.6"));
  const light = new THREE.PointLight(0xffcc88, 2, 2.8);
  quality.apply(light);
  expect(light.castShadow).toBe(true);
  expect(light.shadow.intensity).toBe(0.6);
  expect(light.shadow.mapSize.x).toBe(256);
  expect(mats.deepStone).toBe(false);
  expect(mats.batchStone).toBe(true);
  quality.cycle("batch");
  quality.cycle("depth");
  expect(mats.deepStone).toBe(true);
  expect(mats.batchStone).toBe(false);
  let disposed = 0;
  for (const size of [512, 1024, 0]) {
    const target = new THREE.WebGLRenderTarget();
    target.addEventListener("dispose", () => disposed++);
    light.shadow.map = target;
    quality.cycle("strength");
    quality.apply(light);
    expect(light.shadow.map).toBe(target);
    quality.cycle("shadow");
    quality.apply(light);
    expect(light.shadow.map).toBeNull();
    expect(light.castShadow).toBe(size !== 0);
    if (size) expect(light.shadow.mapSize.x).toBe(size);
  }
  expect(disposed).toBe(3);
  expect([light.intensity, light.distance]).toEqual([2, 2.8]);
  mats.dispose();
});

it("casts opaque shells from either side and skips transparent detail", () => {
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial());
  const glass = new THREE.Mesh(wall.geometry, new THREE.MeshStandardMaterial({ transparent: true }));
  wall.add(glass);
  prepareCasters(wall);
  expect(wall.castShadow && wall.receiveShadow).toBe(true);
  expect(wall.material.shadowSide).toBe(THREE.DoubleSide);
  expect(glass.castShadow).toBe(false);
});

it("reports complete frame averages without a GPU timer and discards warmup", () => {
  const info = { autoReset: true, reset() {}, render: { calls: 999, triangles: 999 } };
  const meter = new FrameMeter({ info, getContext: () => ({ getExtension: () => null }) } as unknown as THREE.WebGLRenderer);
  for (let i = 1; i <= 85; i++) {
    meter.begin();
    if (i > 5) info.render = { calls: 14, triangles: 20900 };
    meter.end(i * 10);
  }
  expect(meter.text).toBe("100 fps · 10.0 ms · p95 10.0 · 14 draws · 20.9k tris");
  meter.reset();
  expect(meter.text).toBe("Sampling…");
});
