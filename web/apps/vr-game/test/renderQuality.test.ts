import { expect, it, vi } from "vitest";
import * as THREE from "three";
import { RenderQuality, prepareCasters } from "../src/graphics/renderQuality.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { loadTextures, saveTextures } from "../src/core/texturePreference.js";
import { FrameMeter } from "../src/graphics/frameMeter.js";

it("cycles independent controls and releases obsolete lantern maps", () => {
  const quality = new RenderQuality(new URLSearchParams("shadow=256&strength=0.6"));
  const light = new THREE.PointLight(0xffcc88, 2, 2.8);
  quality.apply(light);
  expect(light.castShadow).toBe(true);
  expect(light.shadow.intensity).toBe(0.6);
  expect(light.shadow.mapSize.x).toBe(256);
  new RenderQuality(new URLSearchParams()).apply(light);
  expect(light.shadow.mapSize.x).toBe(512);
  new RenderQuality(new URLSearchParams("shadow=0")).apply(light);
  expect(light.castShadow).toBe(false);
  quality.apply(light);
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

it("starts with normal textures, and remembers the player's choice", () => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
  try {
    const quality = new RenderQuality(new URLSearchParams(), loadTextures());
    expect(quality.label("textures")).toBe("Textures · Normal");
    quality.cycle("textures");
    saveTextures(quality.textures);
    const next = new RenderQuality(new URLSearchParams(), loadTextures());
    expect(next.label("textures")).toBe("Textures · High");
    // The address wins, which measurements rely on.
    expect(new RenderQuality(new URLSearchParams("textures=normal"), loadTextures()).textures).toBe("normal");
    next.cycle("textures");
    saveTextures(next.textures);
    expect(loadTextures()).toBe("normal");
  } finally { vi.unstubAllGlobals(); }
});

it("bakes only stone and iron again when the texture detail changes", () => {
  const mats = new MaterialLibrary(undefined, 64), all = mats.getWarmupStatus().total;
  mats.stepFloorWarmup();
  // Nothing that still waits gets lost.
  mats.setTextureDetail("high");
  expect(mats.getWarmupStatus().total).toBe(all);
  mats.ensureFloorReady();
  mats.setTextureDetail("high");
  expect(mats.getWarmupStatus().ready).toBe(true);
  mats.setTextureDetail("normal");
  expect(mats.getWarmupStatus()).toMatchObject({ ready: false, total: 5 });
  mats.ensureFloorReady();
  mats.dispose();
});
