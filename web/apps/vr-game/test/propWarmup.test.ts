import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { ensureGeneratorsRegistered } from "../src/generators/index.js";
import { getPropGenerator } from "../src/generators/core/registry.js";
import { buildUrn, buildClayVaseShards } from "../src/generators/props/dynamic/clayVase.js";
import { buildHangingChainProp, createChainStock } from "../src/generators/props/dynamic/hangingChain.js";
import { GeometryWarmup } from "../src/graphics/geometryWarmup.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { SoundEngine } from "../src/audio/soundEngine.js";
import { listItemBehaviors } from "../src/generators/props/items.js";
import { PropTemplates } from "../src/world/propTemplates.js";
import { PickupFocus } from "../src/world/contactSpace.js";
import { WorldPropManager } from "../src/world/worldPropManager.js";

ensureGeneratorsRegistered();

function meshes(root: THREE.Object3D) {
  const result: THREE.Mesh[] = [];
  root.traverse(o => { if (o instanceof THREE.Mesh) result.push(o); });
  return result;
}

it("warms pickup highlights once and reuses them after a selection reset", () => {
  const mats = new MaterialLibrary(undefined, 128);
  const library = new PropTemplates(mats);
  for (const _batch of library.warmup()) { /* populate templates */ }
  const roots = [...library.pickupRoots()];
  const originals = roots.flatMap(meshes).filter(m => m.material instanceof THREE.MeshStandardMaterial);
  const sources = originals.map(m => m.material);
  const focus = new PickupFocus();
  const probes = [...focus.warmup(roots)].flat();
  expect(probes.length).toBeGreaterThan(1);
  expect(probes).toHaveLength(new Set(sources).size);
  const warmed = new Set(probes.map(p => p.material));
  for (const probe of probes) {
    expect(probe.parent).toBeNull();
    expect(originals.some(m => m.geometry === probe.geometry)).toBe(true);
  }
  for (const root of roots) {
    focus.show([root]);
    for (const m of meshes(root)) {
      if (m.material instanceof THREE.MeshStandardMaterial) expect(warmed.has(m.material)).toBe(true);
    }
    focus.show([]);
  }
  originals.forEach((m, i) => expect(m.material).toBe(sources[i]));
  focus.dispose();
  library.dispose();
  mats.dispose();
});

it("reuses every warmed item variant with independent transforms and sockets", () => {
  const mats = new MaterialLibrary(undefined,128);
  const library = new PropTemplates(mats);
  const warmed = new Set([...library.warmup()].flat().flatMap(meshes).map(m => m.geometry));
  const dispose = vi.fn();
  for (const geometry of warmed) geometry.addEventListener("dispose",dispose);
  for (const item of listItemBehaviors()) {
    const propId = item.model.id;
    expect(getPropGenerator(propId)).toBe(item.model);
    expect(item.massKg).toBeGreaterThan(0);
    expect(item.friction).toBeGreaterThanOrEqual(0);
    expect(item.restitution).toBeGreaterThanOrEqual(0);
    expect(item.restitution).toBeLessThanOrEqual(1);
    expect(item.breakEffect !== "none").toBe(item.breakSpeed !== null || item.breakImpulse !== null);
    const count = getPropGenerator(propId).variantCount ?? 1;
    for (let seed=0; seed<count; seed++) {
      const first = library.spawn(propId,seed);
      expect(first.colliderHint).toBeDefined();
      const bounds = library.placementBounds(propId, seed);
      expect(bounds.containsBox(first.bounds)).toBe(true);
      expect(bounds.isEmpty()).toBe(false);
      if (propId === "secret_brick") expect(bounds.min.y).toBeLessThanOrEqual(-.091);
      const second = library.spawn(propId,seed+count);
      for (const [i,mesh] of meshes(first.root).entries()) {
        expect(warmed.has(mesh.geometry)).toBe(true);
        expect(mesh.geometry).toBe(meshes(second.root)[i]!.geometry);
      }
      for (const [name,socket] of Object.entries(first.sockets)) {
        const node = socket as THREE.Object3D;
        expect(node).not.toBe(second.sockets[name]);
        expect(first.root.getObjectById(node.id)).toBe(node);
      }
      first.dispose();
      second.dispose();
    }
  }
  for (const seed of [0,1,2,47]) for (const piece of library.shards(seed))
    for (const mesh of meshes(piece.root)) expect(warmed.has(mesh.geometry)).toBe(true);
  for (const piece of library.splinters()) for (const mesh of meshes(piece.root)) expect(warmed.has(mesh.geometry)).toBe(true);
  expect(dispose).not.toHaveBeenCalled();
  library.dispose();
  expect(dispose).toHaveBeenCalledTimes(warmed.size);
  mats.dispose();
});

it("fits single-draw glazed urns and fragments to generated shelf dimensions", () => {
  const mats = new MaterialLibrary(undefined,128);
  const library = new PropTemplates(mats);
  const warmed = new Set([...library.warmup()].flat().flatMap(meshes).map(m => m.geometry));
  for (const jade of [false,true]) for (const height of [.137,.2,.234]) {
    const shape = {height,radius:.041,jade};
    const direct = [buildUrn(mats,shape),...buildClayVaseShards(mats,0,shape)];
    expect(direct[0]!.stats.drawCalls).toBe(1);
    const fitted = [library.spawn("clay_vase",77,shape),...library.shards(77,shape)];
    for (const [i,model] of fitted.entries()) {
      const original = direct[i]!;
      const reference = meshes(original.root);
      model.root.updateMatrixWorld(true);
      for (const [j,mesh] of meshes(model.root).entries()) {
        expect(warmed.has(mesh.geometry)).toBe(true);
        const box = new THREE.Box3().setFromObject(mesh);
        const exact = new THREE.Box3().setFromObject(reference[j]!);
        expect(box.min.distanceTo(exact.min)).toBeLessThan(1e-6);
        expect(box.max.distanceTo(exact.max)).toBeLessThan(1e-6);
      }
      const hint = model.colliderHint!, expected = original.colliderHint!;
      expect(hint.kind).toBe(expected.kind);
      const center = new THREE.Vector3(...hint.center);
      expect(center.distanceTo(new THREE.Vector3(...expected.center))).toBeLessThan(1e-6);
      if (hint.kind === "box" && expected.kind === "box")
        expect(new THREE.Vector3(...hint.halfExtents).distanceTo(new THREE.Vector3(...expected.halfExtents))).toBeLessThan(1e-6);
      original.dispose();
    }
  }
  library.dispose();
  mats.dispose();
});

it("returns chain instance buffers for different lengths without sharing moving poses", () => {
  const mats = new MaterialLibrary(undefined,128);
  const stock = createChainStock(mats);
  const warmed = stock.warmup();
  const linkMesh = (root: THREE.Group) => meshes(root).find(m => m instanceof THREE.InstancedMesh)!;
  const a = buildHangingChainProp(mats,{linkCount:6},stock);
  const b = buildHangingChainProp(mats,{linkCount:9},stock);
  const first = linkMesh(a.root);
  expect(warmed.includes(first)).toBe(true);
  expect(first).not.toBe(linkMesh(b.root));
  expect(first.geometry).toBe(linkMesh(b.root).geometry);
  a.dispose();
  const c = buildHangingChainProp(mats,{linkCount:10},stock);
  expect(linkMesh(c.root)).toBe(first);
  expect(first.count).toBe(10);
  b.dispose();
  c.dispose();
  stock.dispose();
  mats.dispose();
});

it("restores the XR target and hidden meshes even when a warmup draw fails", () => {
  const previous = new THREE.WebGLRenderTarget();
  const root = new THREE.Group();
  root.visible = false;
  const renderer = {
    shadowMap: { enabled: false },
    xr:{enabled:true}, getRenderTarget:()=>previous, getActiveCubeFace:()=>2, getActiveMipmapLevel:()=>1,
    outputColorSpace: THREE.SRGBColorSpace,
    setRenderTarget:vi.fn(), render(scene: THREE.Scene) {
      expect(this.shadowMap.enabled).toBe(true);
      expect(scene.children.some(o => o instanceof THREE.HemisphereLight)).toBe(true);
      expect(scene.children.some(o => o instanceof THREE.PointLight && o.castShadow)).toBe(true);
      expect(this.xr.enabled).toBe(false);
      expect(root.visible).toBe(true);
      expect(root.frustumCulled).toBe(false);
      throw new Error("test failure");
    }
  };
  const upload = new GeometryWarmup(renderer as unknown as THREE.WebGLRenderer, true);
  expect(() => upload.draw([root])).toThrow("test failure");
  expect(renderer.xr.enabled).toBe(true);
  expect(renderer.shadowMap.enabled).toBe(false);
  expect(renderer.setRenderTarget.mock.calls[0]![0]).toMatchObject({
    isXRRenderTarget: true, texture: { colorSpace: THREE.SRGBColorSpace },
  });
  expect(renderer.setRenderTarget).toHaveBeenLastCalledWith(previous,2,1);
  expect(root.visible).toBe(false);
  expect(root.frustumCulled).toBe(true);
  expect(root.parent).toBeNull();
  upload.dispose();
  previous.dispose();
});

it("yields only detached objects from WorldPropManager.warmup() and draws every batch cleanly", async () => {
  const physics = await PhysicsWorld.create();
  const mats = new MaterialLibrary(undefined, 128);
  const manager = new WorldPropManager(physics, mats, new SoundEngine());
  const renderer = {
    shadowMap: { enabled: false },
    xr: { enabled: false },
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget: vi.fn(),
    render: vi.fn(),
  };
  const upload = new GeometryWarmup(renderer as unknown as THREE.WebGLRenderer);
  const probes: THREE.InstancedMesh[] = [];
  const warmed: THREE.Mesh[] = [];
  let batches = 0;
  for (const batch of manager.warmup()) {
    for (const obj of batch) {
      expect(obj.parent).toBeNull();
      if (obj instanceof THREE.InstancedMesh) probes.push(obj);
      if (obj instanceof THREE.Mesh) warmed.push(obj);
    }
    expect(() => upload.draw(batch)).not.toThrow();
    batches++;
  }
  expect(probes.some(p => p.material === mats.ironGrate && p.castShadow)).toBe(true);
  // The ring that shows a hand lagging behind its controller.
  const rings: THREE.Mesh[] = [];
  manager.root.traverse(o => { if (o instanceof THREE.Mesh && o.geometry instanceof THREE.TorusGeometry && o.material instanceof THREE.MeshBasicMaterial) rings.push(o); });
  expect(rings.length).toBeGreaterThanOrEqual(2);
  for (const ring of rings) expect(warmed.some(w => w.geometry === ring.geometry && w.material === ring.material)).toBe(true);
  for (const name of ["impact_dust_motes", "potion_splash_drops"]) {
    const live = manager.root.getObjectByName(name) as THREE.InstancedMesh;
    const probe = probes.find(p => p.geometry === live.geometry);
    expect(probe).not.toBe(live);
    expect(probe?.instanceMatrix).toBe(live.instanceMatrix);
    expect(probe?.instanceColor).toBe(live.instanceColor);
  }
  const marks = manager.root.getObjectByName("potion_liquid_marks") as THREE.Mesh;
  expect(warmed.some(m => m !== marks && m.geometry === marks.geometry && m.material === mats.liquidMark)).toBe(true);
  expect(batches).toBeGreaterThan(5);
  expect(renderer.render).toHaveBeenCalledTimes(batches);
  upload.dispose();
  manager.dispose();
  mats.dispose();
});

it("warms every custom MaterialLibrary shader regardless of tile placement", async () => {
  const physics = await PhysicsWorld.create();
  const mats = new MaterialLibrary(undefined, 128);
  const manager = new WorldPropManager(physics, mats, new SoundEngine());
  const genericFogKeys = new Set(["lantern_xz_fog_v5_mist", "lantern_xz_fog_v5"]);

  const warmedMeshes: THREE.Mesh[] = [];
  for (const batch of manager.warmup()) {
    for (const root of batch) {
      expect(root.parent).toBeNull();
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) warmedMeshes.push(o);
      });
    }
  }
  const warmedMaterials = new Set(warmedMeshes.map((m) => m.material));

  // Every custom onBeforeCompile dungeon shader on MaterialLibrary must have an explicit detached warmup probe
  for (const [key, val] of Object.entries(mats)) {
    if (!(val instanceof THREE.Material)) continue;
    const cacheKey = val.customProgramCacheKey?.() ?? "";
    if (!cacheKey || genericFogKeys.has(cacheKey)) continue;
    expect(
      warmedMaterials.has(val),
      `Custom shader MaterialLibrary.${key} (${cacheKey}) must be covered by a detached warmup probe`
    ).toBe(true);
  }

  // Generic fog shaders share their programs with the tiles, but nothing else is see-through like the lantern's glass,
  // and the lantern can hang outside the view until after the ride.
  expect(warmedMaterials.has(mats.lanternGlass)).toBe(true);

  // traceArc must specifically warm an InstancedMesh carrying `aArcParams` + `color`
  const arcProbe = warmedMeshes.find(
    (m): m is THREE.InstancedMesh => m instanceof THREE.InstancedMesh && m.material === mats.traceArc
  );
  expect(arcProbe).toBeDefined();
  expect(arcProbe!.geometry.getAttribute("aArcParams")).toBeDefined();
  expect(arcProbe!.geometry.getAttribute("color")).toBeDefined();

  // Probe geometries dispose cleanly with WorldPropManager
  const arcGeoDisposed = vi.fn();
  arcProbe!.geometry.addEventListener("dispose", arcGeoDisposed);
  manager.dispose();
  expect(arcGeoDisposed).toHaveBeenCalledOnce();
  mats.dispose();
});
