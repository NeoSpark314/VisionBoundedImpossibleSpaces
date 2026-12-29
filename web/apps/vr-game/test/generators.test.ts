import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { GeometryBatcher } from "../src/generators/core/geometryBatcher.js";
import { DELVER_LORE_PLATES } from "../src/generators/core/delverLore.js";
import { doorwayMark } from "../src/world/tileReconciler.js";
import { disposeOwnedGeometries } from "../src/generators/core/uvTools.js";
import { createSpaceSession, makeRectMask, type VirtualNode, type PlacedRoom } from "@vision-spaces/engine";
import {
  getCeilingKit,
  getFloorKit,
  getPropGenerator,
  getWallKit,
  listCeilingKits,
  listFloorKits,
  listMultiTileWallKits,
  listPropGenerators,
  listWallKits,
} from "../src/generators/core/registry.js";
import {
  GENERATOR_BUDGET_GUIDELINES,
  guidelineForPropCategory,
  MAX_CORNER_SAFE_RECESS_SUM,
} from "../src/generators/core/types.js";
import { buildClayVaseProp, buildClayVaseShards } from "../src/generators/props/dynamic/clayVase.js";
import { hangingChainPropSpec } from "../src/generators/props/dynamic/hangingChain.js";
import { ensureGeneratorsRegistered } from "../src/generators/index.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { buildTileAssembly } from "../src/graphics/tileBuilder.js";
import { WallSpanPlanner, computeWallBackingClearance, hasInteriorBacking } from "../src/graphics/wallSpanPlanner.js";
import { poseMechanisms } from "../src/generators/core/mechanismPose.js";
import { buildLiftCurb } from "../src/generators/props/hero/liftDeck.js";
import { ElevatorRig } from "../src/scenes/elevatorRig.js";
import { OpenAirLiftRig } from "../src/scenes/openAirLiftRig.js";
import { emitBalconyDoor } from "../src/generators/walls/balconyDoor.js";
import { wallProfile } from "../src/preview/inspection.js";
import { buildShowcase, shots } from "../src/preview/showcase.js";
import { findCoplanarOverlaps } from "./coplanarCheck.js";

describe("Procedural 3D Generator Contract Suite (Auto-Discovered)", () => {
  ensureGeneratorsRegistered();
  const mats = new MaterialLibrary(undefined,128);

  it("checks physical backing for every slice, including mask holes and reversed faces", () => {
    const mask = makeRectMask(5, 5, [[3, 3]]);
    expect(hasInteriorBacking(mask, [2, 4], "N")).toBe(false);
    expect(hasInteriorBacking(mask, [4, 3], "E")).toBe(false);
    expect(hasInteriorBacking(mask, [0, 3], "W")).toBe(false);
    expect(hasInteriorBacking(mask, [2, 0], "S")).toBe(false);
    expect(hasInteriorBacking(mask, [2, 2], "N")).toBe(true);
    for (let index = 0; index < 3; index++) {
      const span = { index, length: 3 };
      expect(hasInteriorBacking(mask, [1 + index, 2], "N", span)).toBe(false);
      expect(hasInteriorBacking(mask, [3 - index, 4], "S", span)).toBe(false);
      expect(hasInteriorBacking(mask, [2, 3 - index], "E", span)).toBe(false);
      expect(hasInteriorBacking(mask, [4, 1 + index], "W", span)).toBe(false);
    }
  });

  it("only emits live cache controls when the physical neighbor is in the fit", () => {
    const build = (blocked: boolean) => {
      const addMechanism = vi.fn();
      const tile = buildTileAssembly({
        cell: { tile: [1, 1], isFloor: true, isBlocked: false, virtualNodeId: 7, kind: "corridor",
          roomId: null, walls: { N: true, E: false, S: false, W: false } },
        virtualCoord: [-9, 8], backboneIndex: 3, doorwayArches: [], addMechanism,
        playArea: makeRectMask(3, 3, blocked ? [[1, 2]] : []),
        forcedDecoration: { cornerStyle: "stone_quoin", romanLabel: null,
          wallKits: { N: "loose_stone", E: "brick_plain", S: "brick_plain", W: "brick_plain" },
          floorKit: "flagstone", ceilingKit: "slab", roomCornerPillar: false },
      }, 42, { width: 3, height: 3, tileSize: 0.5, ceilingHeight: 2.35 }, mats);
      disposeOwnedGeometries(tile.group);
      return addMechanism;
    };
    expect(build(false)).toHaveBeenCalledOnce();
    expect(build(true)).not.toHaveBeenCalled();
  });

  it.each([0.5, 0.65, 0.8, 1])("matches stone cut vertices across mixed kits at %s m", tileSize => {
    const stone = new THREE.MeshStandardMaterial();
    const half = tileSize / 2;
    const edge = (left: boolean, floor: boolean) => {
      const batch = new GeometryBatcher(), group = new THREE.Group();
      const ctx = { deepStone: left, tileSize, wallHeight: 2.35,
        cardinal: "N" as const, virtualCoord: [left ? -1 : 0, 2] as const, nodeId: left ? 12 : 13,
        worldSeed: 42, faceSeed: left ? 173 : 54, romanLabel: null, insetL: 0, insetR: 0,
        mats: Object.assign(Object.create(mats), { stoneBlock: stone }) };
      if (floor) getFloorKit(left ? "flagstone" : "cobble").emit({ ...ctx, kind: "corridor" }, batch);
      else getWallKit(left ? "irregular_stones" : "brick_cracked").emit(ctx, batch, group);
      batch.flushToGroup(group);
      const mesh = group.children.find(o => o instanceof THREE.Mesh && o.material === stone) as THREE.Mesh;
      const { position, normal, uv, color } = mesh.geometry.attributes;
      const samples = new Set<string>();
      for (let i = 0; i < position!.count; i++) {
        if (Math.abs(position!.getX(i) - (left ? half : -half)) > 1e-6) continue;
        const values = [position!.getY(i), position!.getZ(i), uv!.getX(i), uv!.getY(i)];
        for (const attr of [normal!, color!]) values.push(attr.getX(i), attr.getY(i), attr.getZ(i));
        samples.add(values.map(v => Math.round(v * 1e5)).join(","));
      }
      disposeOwnedGeometries(group);
      return samples;
    };
    for (const floor of [false, true]) {
      const a = edge(true, floor);
      expect(a.size).toBeGreaterThan(8);
      expect(edge(false, floor)).toEqual(a);
    }
    stone.dispose();
  });

  it.each([0.5, 0.65, 0.8, 1])("seals tapered quarry walls and leaves corner clearance at %s m", tileSize => {
    const half = tileSize / 2;
    for (const id of ["brick_plain", "irregular_stones", "brick_cracked"]) {
      const group = new THREE.Group(), batch = new GeometryBatcher();
      getWallKit(id).emit({
        mats, deepStone: true, tileSize, wallHeight: 2.35, cardinal: "N",
        virtualCoord: [1, 2], nodeId: 7, worldSeed: 42, faceSeed: 71, romanLabel: null, insetL: 0, insetR: 0,
      }, batch, group);
      batch.flushToGroup(group);
      const box = new THREE.Box3().setFromObject(group);
      expect(box.min.z).toBeCloseTo(-half - 0.048, 5);
      group.traverse(mesh => {
        if (!(mesh instanceof THREE.Mesh)) return;
        const pos = mesh.geometry.getAttribute("position");
        let margin = Infinity;
        for (let i = 0; i < pos.count; i++) {
          const setback = -half - pos.getZ(i);
          if (setback > 1e-6) margin = Math.min(margin, half - Math.abs(pos.getX(i)) - setback);
        }
        expect(margin).toBeGreaterThan(0.019);
      });
      const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
      for (let i = 0; i < 80; i++) {
        ray.ray.origin.set(tileSize * ((i + 0.5) / 80 - 0.5), 0.21 + (i * 13 % 61) * 0.031, 0);
        const hit = ray.intersectObject(group)[0];
        expect(hit?.distance).toBeLessThanOrEqual(half + 0.04801);
      }
      disposeOwnedGeometries(group);
    }
  });

  it("validates every registered WallKit for corner-safety, slot keep-outs, AO colors, and determinism", () => {
    const kits = listWallKits();
    expect(kits.length).toBeGreaterThanOrEqual(9);
    const widest = Math.max(...kits.map(k => k.recessHalfWidthRatio));
    const deepest = Math.max(...kits.map(k => k.recessDepthRatio));
    expect(widest + deepest).toBeLessThanOrEqual(MAX_CORNER_SAFE_RECESS_SUM + 1e-9);

    const tileSize = 0.5;
    const halfS = tileSize * 0.5;
    const tf = { width: 5, height: 5, tileSize, ceilingHeight: 2.35 };
    const advisoryNotes: string[] = [];

    for (const kit of kits) {
      // Hard r = 1 spatial invariants
      expect(
        kit.recessHalfWidthRatio + kit.recessDepthRatio,
        `WallKit ${kit.id} violates r=1 corner-safe recess bound`
      ).toBeLessThanOrEqual(MAX_CORNER_SAFE_RECESS_SUM + 1e-9);
      expect(
        kit.maxChestProtrusionRatio,
        `WallKit ${kit.id} exceeds chest-height walkway clearance`
      ).toBeLessThanOrEqual(0.07 + 1e-9);

      // Build standalone face via GeometryBatcher with an interactable_mount WallSlot
      const buildOnce = () => {
        const g = new THREE.Group();
        const batcher = new GeometryBatcher();
        const propHost = new THREE.Group();
        kit.emit(
          {
            tileSize,
            wallHeight: 2.35,
            cardinal: "N",
            virtualCoord: [2, 2],
            nodeId: 42,
            worldSeed: 7,
            faceSeed: 7 * 31 + 42 * 17 + 1,
            romanLabel: "X",
            insetL: 0,
            insetR: 0,
            slot: { kind: "interactable_mount", id: "test_lever", width: 0.14, height: 0.22, centerY: 1.25 },
            mats,
          },
          batcher,
          propHost
        );
        if (propHost.children.length > 0) g.add(propHost);
        const stats = batcher.flushToGroup(g);
        return { g, stats };
      };

      const a = buildOnce();
      const b = buildOnce();
      expect(a.stats.triangles, `WallKit ${kit.id} emitted zero triangles`).toBeGreaterThan(0);
      expect(a.stats.triangles, `WallKit ${kit.id} must be deterministic`).toBe(b.stats.triangles);

      // Non-recessed walls must never protrude outward past z = -tileSize/2
      if (kit.recessDepthRatio === 0) {
        a.g.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(a.g);
        expect(box.min.z, `WallKit ${kit.id} protrudes outward behind -s/2`).toBeGreaterThanOrEqual(-halfS - 1e-5);
      }

      // Every batched mesh must carry vertex color AO attribute
      a.g.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          expect(obj.geometry.getAttribute("color"), `WallKit ${kit.id} missing vertex AO color`).toBeDefined();
        }
      });

      // Advisory VR performance guideline (informational only, never fails build)
      if (a.stats.triangles > GENERATOR_BUDGET_GUIDELINES.wall.targetTriangles) {
        advisoryNotes.push(
          `[advisory] WallKit ${kit.id}: ${a.stats.triangles} tris (guide <= ${GENERATOR_BUDGET_GUIDELINES.wall.targetTriangles})`
        );
      }
    }

    // Smoke-test full tile composition with a gameplay WallSlot
    const tile = buildTileAssembly(
      {
        cell: {
          tile: [1, 1],
          isFloor: true,
          isBlocked: false,
          virtualNodeId: 7,
          kind: "corridor",
          roomId: null,
          walls: { N: true, E: false, S: true, W: false },
        },
        virtualCoord: [1, 1],
        backboneIndex: 3,
        doorwayArches: ["E"],
      },
      42,
      tf,
      mats
    );
    expect(tile.stats.drawCalls).toBeGreaterThan(0);
    expect(tile.stats.triangles).toBeGreaterThan(0);
    void advisoryNotes;
  });

  it.each([0.5, 0.65, 0.8, 1])("keeps grate and shaft linings flush without double faces at %s m", tileSize => {
    for (const pit of [true, false]) {
      const group = new THREE.Group(), batch = new GeometryBatcher();
      if (pit) getFloorKit("iron_grate").emit({
        tileSize, virtualCoord: [0, 0], kind: "corridor", worldSeed: 42, mats,
      }, batch);
      else getCeilingKit("shaft").emit({
        tileSize, ceilingHeight: 2.35, phaseX: 0, phaseZ: 0, mats,
      }, batch);
      batch.flushToGroup(group);
      const halfOpening = tileSize * (pit ? 0.39 : 0.36);
      for (const sign of [-1, 1]) {
        for (const dir of [new THREE.Vector3(sign, 0, 0), new THREE.Vector3(0, 0, sign)]) {
          for (const offset of [-0.001, 0.001]) {
            const y = (pit ? -0.05 : 2.41) + offset;
            const ray = new THREE.Raycaster(new THREE.Vector3(0, y, 0), dir, halfOpening - 0.001, halfOpening + 0.001);
            const hits = ray.intersectObject(group);
            expect(hits).toHaveLength(1);
            expect(hits[0]!.distance).toBeCloseTo(halfOpening, 5);
          }
        }
      }
      disposeOwnedGeometries(group);
    }
  });

  it("validates every registered FloorKit and CeilingKit for footprint bounds and AO colors", () => {
    const floors = listFloorKits();
    const ceilings = listCeilingKits();
    expect(floors.length).toBeGreaterThanOrEqual(3);
    expect(ceilings.length).toBeGreaterThanOrEqual(4);

    const tileSize = 0.5;
    const halfS = tileSize * 0.5;

    for (const fk of floors) {
      const g = new THREE.Group();
      const batcher = new GeometryBatcher();
      fk.emit(
        { tileSize, virtualCoord: [1, 1], kind: "corridor", worldSeed: 42, mats },
        batcher
      );
      const stats = batcher.flushToGroup(g);
      expect(stats.triangles, `FloorKit ${fk.id} emitted zero triangles`).toBeGreaterThan(0);
      g.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(g);
      expect(box.min.x, `FloorKit ${fk.id} min.x`).toBeGreaterThanOrEqual(-halfS - 1e-4);
      expect(box.max.x, `FloorKit ${fk.id} max.x`).toBeLessThanOrEqual(halfS + 1e-4);
      expect(box.min.z, `FloorKit ${fk.id} min.z`).toBeGreaterThanOrEqual(-halfS - 1e-4);
      expect(box.max.z, `FloorKit ${fk.id} max.z`).toBeLessThanOrEqual(halfS + 1e-4);
    }

    for (const ck of ceilings) {
      const g = new THREE.Group();
      const batcher = new GeometryBatcher();
      ck.emit(
        { tileSize, ceilingHeight: 2.35, phaseX: 0.5, phaseZ: 0.5, mats },
        batcher
      );
      const stats = batcher.flushToGroup(g);
      expect(stats.triangles, `CeilingKit ${ck.id} emitted zero triangles`).toBeGreaterThan(0);
      g.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(g);
      expect(box.min.x, `CeilingKit ${ck.id} min.x`).toBeGreaterThanOrEqual(-halfS - 1e-4);
      expect(box.max.x, `CeilingKit ${ck.id} max.x`).toBeLessThanOrEqual(halfS + 1e-4);
    }
  });

  it("validates every registered PropGenerator for required sockets, finite bounds, determinism, and clean disposal", () => {
    const props = listPropGenerators();
    expect(props.length).toBeGreaterThanOrEqual(27);

    for (const spec of props) {
      expect(
        spec.artStatus === "placeholder" || spec.artStatus === "polished",
        `Prop ${spec.id} must declare artStatus ("placeholder" | "polished")`
      ).toBe(true);
      const builtA = spec.build(mats, undefined, 42);
      const builtB = spec.build(mats, undefined, 42);

      // Hard structural contracts
      expect(builtA.root, `Prop ${spec.id} missing root`).toBeInstanceOf(THREE.Group);
      expect(builtA.stats.drawCalls, `Prop ${spec.id} drawCalls`).toBeGreaterThan(0);
      expect(builtA.stats.triangles, `Prop ${spec.id} triangles`).toBeGreaterThan(0);
      expect(builtA.stats.triangles, `Prop ${spec.id} determinism`).toBe(builtB.stats.triangles);
      expect(builtA.bounds.isEmpty(), `Prop ${spec.id} non-empty bounds`).toBe(false);

      // Every required named socket must be present
      for (const socketName of spec.requiredSockets) {
        expect(
          builtA.sockets[socketName],
          `Prop ${spec.id} missing required socket "${socketName}"`
        ).toBeDefined();
      }

      // Clean disposal must never throw
      expect(() => builtA.dispose()).not.toThrow();
      expect(() => builtB.dispose()).not.toThrow();

      // Advisory guideline check (logged as info only, never fails build)
      const guide = guidelineForPropCategory(spec.category);
      expect(guide.maxDrawCalls).toBeGreaterThan(0);
      expect(guide.targetTriangles).toBeGreaterThan(0);
    }
  });

  it("enforces the r = 1 Vision-Bounded Horizon rule: zero lights, zero self-illuminating walls/floors/ceilings, and 100% lantern fog across all dungeon kits and props", () => {
    const lib = new MaterialLibrary(undefined, 128);
    const tileSize = 0.5;
    // Lobby/UI un-fogged props & the player's own lantern are explicitly exempt from dungeon wall fog
    const nonDungeonPropIds = new Set([
      "lantern",
      "elevator_pedestal",
      "push_button",
      "move_handle",
      "rotate_handle",
      "ceiling_handle",
    ]);

    try {
      // 1. Every WallKit (single-tile and every slice of multi-tile kits) must emit zero Lights,
      //    zero self-illuminating emissive pixels, and 100% horizontal lantern-fogged materials.
      for (const kit of listWallKits()) {
        const spanLen =
          kit.supportedSpanLengths && kit.supportedSpanLengths.length > 0
            ? Math.max(...kit.supportedSpanLengths)
            : 1;
        for (let idx = 0; idx < spanLen; idx++) {
          const g = new THREE.Group();
          const batcher = new GeometryBatcher();
          const propHost = new THREE.Group();
          kit.emit(
            {
              tileSize,
              wallHeight: 2.35,
              cardinal: "N",
              virtualCoord: [idx, 0],
              nodeId: 10 + idx,
              worldSeed: 42,
              faceSeed: 100 + idx,
              romanLabel: "X",
              insetL: 0,
              insetR: 0,
              span:
                spanLen >= 2
                  ? { index: idx, length: spanLen, spanSeed: 42, isRoomWall: true }
                  : undefined,
              mats: lib,
            },
            batcher,
            propHost
          );
          if (propHost.children.length > 0) g.add(propHost);
          batcher.flushToGroup(g);

          g.traverse((node) => {
            expect(node, `WallKit ${kit.id} must never spawn a THREE.Light`).not.toBeInstanceOf(
              THREE.Light
            );
            if (!(node instanceof THREE.Mesh)) return;
            const mat = node.material as THREE.MeshStandardMaterial;
            expect(mat.fog, `WallKit ${kit.id} material must have fog=true`).toBe(true);
            expect(
              mat.userData.hasLanternXzFog,
              `WallKit ${kit.id} material must use horizontal r=1 lantern fog`
            ).toBe(true);
            if ("emissive" in mat && mat.emissive instanceof THREE.Color) {
              expect(
                mat.emissive.getHex(),
                `WallKit ${kit.id} must never be self-illuminating (emissive must be 0)`
              ).toBe(0);
            }
          });
          g.traverse((n) => {
            if (n instanceof THREE.Mesh) n.geometry.dispose();
          });
        }
      }

      // 2. Every dungeon prop must emit zero Lights and stay 100% bound to horizontal lantern fog.
      for (const spec of listPropGenerators()) {
        if (nonDungeonPropIds.has(spec.id)) continue;
        const prop = spec.build(lib, undefined, 0);
        try {
          prop.root.traverse((node) => {
            expect(node, `Prop ${spec.id} must never spawn a THREE.Light`).not.toBeInstanceOf(
              THREE.Light
            );
            if (!(node instanceof THREE.Mesh)) return;
            const mat = node.material as THREE.Material & { fog?: boolean; emissive?: THREE.Color };
            expect(mat.fog, `Prop ${spec.id} material must have fog=true`).toBe(true);
            expect(
              mat.userData.hasLanternXzFog,
              `Prop ${spec.id} material must use horizontal r=1 lantern fog`
            ).toBe(true);
          });
        } finally {
          prop.dispose();
        }
      }
    } finally {
      lib.dispose();
    }
  });

  it("keeps all inscriptions on distinct regions of the same fogged material", () => {
    const lib = new MaterialLibrary(undefined, 128);
    const atlas = lib.getLorePlateMaterial();
    const seen = new Set<string>();
    for (const [seed] of DELVER_LORE_PLATES.entries()) {
      const plate = getPropGenerator("lore_plate").build(lib, undefined, seed);
      const text = plate.root.children.find(n => n instanceof THREE.Mesh && n.material === atlas) as THREE.Mesh;
      const uv = text.geometry.getAttribute("uv");
      expect(uv.count).toBe(4);
      seen.add(Array.from(uv.array).join(","));
      plate.dispose();
    }
    expect(seen.size).toBe(DELVER_LORE_PLATES.length);
    expect(lib.getLorePlateMaterial()).toBe(atlas);
    lib.dispose();
  });

  it.each(["grand_arch_alcove", "sluice_works", "urn_gallery"])(
    "keeps %s sealed, flush at the sill and inside each streamed tile", id => {
      const kit = getWallKit(id);
      const lib = new MaterialLibrary(undefined, 128);
      const sill = id === "grand_arch_alcove" ? 0.79 : id === "sluice_works" ? 0.61 : 0.81;
      const sizes = [0.5, 0.65, 0.8, 1.0];
      const variations = new Set<string>();
      for (const length of kit.supportedSpanLengths!) {
        for (const tileSize of sizes) {
          const half = tileSize / 2;
          for (const spanSeed of [0, 7, 42, -13]) {
            for (let index = 0; index < length; index++) {
              const blocked = spanSeed === -13 && index === 0;
              const g = new THREE.Group();
              const batch = new GeometryBatcher();
              kit.emit({
                mats: lib, tileSize, wallHeight: 2.35, cardinal: "N",
                virtualCoord: [index, 0], nodeId: index, worldSeed: 11, faceSeed: index,
                romanLabel: null, insetL: index === 0 ? 0.0812 : 0, insetR: index === length - 1 ? 0.0812 : 0,
                span: { length, index, spanSeed, isRoomWall: true },
                slot: blocked ? { kind: "interactable_mount", id: "lever", width: 0.16, height: 0.24, centerY: 1.34 } : undefined,
              }, batch, g);
              batch.flushToGroup(g);
              if (!index && !blocked && tileSize === 0.5 && length === 2) {
                const hardware = g.children.find(n => n instanceof THREE.Mesh && n.material === lib.ironGrate) as THREE.Mesh;
                variations.add(hardware.geometry.getAttribute("position").array.join(","));
              }
              const box = new THREE.Box3().setFromObject(g);
              expect(box.min.x).toBeGreaterThanOrEqual(-half - 1e-6);
              expect(box.max.x).toBeLessThanOrEqual(half + 1e-6);
              expect(box.min.z).toBeGreaterThanOrEqual(-half - kit.recessDepthRatio * tileSize - 1e-6);
              expect(box.max.z + half).toBeLessThanOrEqual(kit.maxChestProtrusionRatio * tileSize + 1e-6);
              const distance = (x: number, y: number) => new THREE.Raycaster(
                new THREE.Vector3(x, y, 0), new THREE.Vector3(0, 0, -1)
              ).intersectObject(g)[0]?.distance;
              if (blocked) {
                expect(distance(0, 1.34)).toBeCloseTo(half, 5);
              } else {
                const seam = (index ? -1 : 1) * (half - 0.0001);
                expect(distance(seam, sill - 0.014)).toBeCloseTo(half - 0.03, 5);
                for (const y of [0.96, 1.34, 1.59, 1.74, 1.83]) {
                  expect(distance(seam, y)).toBeDefined();
                  expect(distance(0, y)).toBeDefined();
                }
                if (id === "grand_arch_alcove") {
                  expect(distance(seam, 1.8)).toBeCloseTo(half + kit.recessDepthRatio * tileSize, 5);
                  expect(distance(0, 1.8)).toBeLessThanOrEqual(half + 1e-6);
                }
              }
              disposeOwnedGeometries(g);
            }
          }
        }
      }
      expect(variations.size).toBeGreaterThan(1);
      lib.dispose();
    }
  );

  it.each([2, 3])("keeps all 3 variants of a %i-tile quarry structural span inside independent, flush slices", length => {
    const kit = getWallKit("guild_relief_wall");
    const lib = new MaterialLibrary(undefined, 128);
    const variantSigs = new Set<string>();
    for (const spanSeed of [30, 31, 32]) {
      for (const tileSize of [0.5, 0.65, 0.8, 1.0]) {
        const half = tileSize / 2;
        for (const blocked of [false, true]) {
          for (let index = 0; index < length; index++) {
            const g = new THREE.Group();
            const batch = new GeometryBatcher();
            kit.emit({
              mats: lib, tileSize, wallHeight: 2.35, cardinal: "N",
              virtualCoord: [index, 0], nodeId: index, worldSeed: 11, faceSeed: index,
              romanLabel: null, insetL: index === 0 ? 0.0812 : 0, insetR: index === length - 1 ? 0.0812 : 0,
              span: { length, index, spanSeed, isRoomWall: true },
              slot: blocked ? { kind: "interactable_mount", id: "lever", width: 0.16, height: 0.24, centerY: 1.34 } : undefined,
            }, batch, g);
            batch.flushToGroup(g);
            const box = new THREE.Box3().setFromObject(g);
            expect(box.min.x).toBeGreaterThanOrEqual(-half - 1e-6);
            expect(box.max.x).toBeLessThanOrEqual(half + 1e-6);
            expect(box.min.z).toBeGreaterThanOrEqual(-half - 1e-6);
            expect(box.max.z + half).toBeLessThanOrEqual(kit.maxChestProtrusionRatio * tileSize + 1e-6);
            // Zero bright decorative brass stars or museum lore plates on passive quarry walls
            expect(g.children.some(n => n instanceof THREE.Mesh && n.material === lib.collectibleMetal)).toBe(false);
            if (blocked) {
              const ray = new THREE.Raycaster(new THREE.Vector3(0, 1.34, 0), new THREE.Vector3(0, 0, -1));
              expect(ray.intersectObject(g)[0]!.distance).toBeCloseTo(half, 5);
            } else if (tileSize === 0.5 && index === 0) {
              const tris = g.children.reduce((acc, n) => acc + (n instanceof THREE.Mesh ? (n.geometry.index?.count ?? 0) : 0), 0);
              variantSigs.add(`${spanSeed % 3}:${tris}`);
            }
            disposeOwnedGeometries(g);
          }
        }
      }
    }
    expect(variantSigs.size).toBe(3);
    lib.dispose();
  });

  it("marks the approach to each forward doorway and distinguishes side spurs", () => {
    const corridor: VirtualNode = {
      id: 0, kind: "corridor", roomId: null, backboneIndex: 5, tile: [0, 0], virtualCoord: [0, 0],
    };
    const entry: VirtualNode = { ...corridor, id: 1, kind: "room", roomId: 0, backboneIndex: 6 };
    const exit: VirtualNode = { ...entry, id: 2, backboneIndex: null };
    const room: PlacedRoom = {
      id: 0, role: "passthrough", doorNodeIds: [1, 2], nodeIds: [1, 2], origin: [0, 0], width: 2, height: 1,
    };
    expect(doorwayMark(corridor, entry, [room])).toBe("forward");
    expect(doorwayMark(entry, corridor, [room])).toBeUndefined();
    expect(doorwayMark(exit, corridor, [room])).toBe("forward");
    expect(doorwayMark(corridor, exit, [room])).toBeUndefined();
    const start = { ...room, role: "start" as const, doorNodeIds: [1] };
    const end = { ...room, role: "final" as const, doorNodeIds: [1] };
    expect(doorwayMark(entry, corridor, [start])).toBe("forward");
    expect(doorwayMark(corridor, entry, [start])).toBeUndefined();
    expect(doorwayMark(corridor, entry, [end])).toBe("forward");
    expect(doorwayMark(entry, corridor, [end])).toBeUndefined();
    const spur: VirtualNode = { ...corridor, kind: "spur", backboneIndex: null };
    expect(doorwayMark(corridor, spur, [])).toBe("spur");
    expect(doorwayMark(spur, corridor, [])).toBeUndefined();
  });

  it("plans deterministic, frontier-safe multi-tile wall spans across contiguous room and corridor walls", () => {
    const multiKits = listMultiTileWallKits();
    expect(multiKits.length).toBeGreaterThanOrEqual(2);

    const session = createSpaceSession({
      playArea: makeRectMask(5, 5),
      maxWinding: 4,
      straightness: 0.4,
      revisitAvoidance: 12,
      seed: 42,
    });
    session.startInRoom({ width: 2, height: 2 }, true);
    session.advanceFrontier(18);
    session.requestPassThroughRoom({ width: 2, height: 2 });
    session.advanceFrontier(10);

    const planner = new WallSpanPlanner(42);
    const vis = session.getVisibleWorld(0);
    const seenSpanKeys = new Map<string, string>();
    let foundMultiTileSpan = false;

    for (const cell of vis.cells) {
      if (!cell.isFloor || cell.virtualNodeId === null) continue;
      const spans = planner.getTileSpans(session, cell.virtualNodeId, cell.walls);
      for (const [dir, sp] of Object.entries(spans)) {
        if (!sp) continue;
        foundMultiTileSpan = true;
        expect(sp.length).toBeGreaterThanOrEqual(2);
        expect(sp.index).toBeGreaterThanOrEqual(0);
        expect(sp.index).toBeLessThan(sp.length);
        seenSpanKeys.set(`${cell.virtualNodeId}:${dir}`, `${sp.kitId}@${sp.index}/${sp.length}`);
      }
    }

    // Advance frontier further and confirm previously planned spans stay 100% frozen (pop-free)
    session.advanceFrontier(12);
    for (const cell of vis.cells) {
      if (!cell.isFloor || cell.virtualNodeId === null) continue;
      const spansAgain = planner.getTileSpans(session, cell.virtualNodeId, cell.walls);
      for (const [key, expected] of seenSpanKeys.entries()) {
        const [nidStr, dir] = key.split(":");
        if (Number(nidStr) !== cell.virtualNodeId) continue;
        const sp = spansAgain[dir as "N" | "E" | "S" | "W"];
        expect(sp ? `${sp.kitId}@${sp.index}/${sp.length}` : "").toBe(expected);
      }
    }
    expect(foundMultiTileSpan).toBe(true);
  });

  it("keeps exploration props non-emissive and inside lantern fog", () => {
    const lib = new MaterialLibrary(undefined, 128);
    try {
      const ids = listPropGenerators().map(p => p.id);
      expect(ids).not.toContain("wall_sconce");
      expect(ids).not.toContain("chamber_brazier");
      for (const id of ["wood_crank", "wall_lever", "portcullis_gate", "secret_brick", "hanging_chain", "gold_coin", "potion_vial"]) {
        const prop = getPropGenerator(id).build(lib);
        try {
          prop.root.traverse((node) => {
            expect(node).not.toBeInstanceOf(THREE.Light);
            if (!(node instanceof THREE.Mesh)) return;
            const material = node.material;
            expect(material.fog).toBe(true);
            expect(material.userData.hasLanternXzFog).toBe(true);
            expect(material).toBeInstanceOf(THREE.MeshStandardMaterial);
            expect(material.emissive.getHex()).toBe(0);
          });
        } finally {
          prop.dispose();
        }
      }
    } finally {
      lib.dispose();
    }
  });

  it("keeps single-tile variants in bounds with clear gameplay mounts", () => {
    const lib = new MaterialLibrary(undefined, 128);
    for (const kit of listWallKits().filter(k => !k.supportedSpanLengths)) {
      for (const tileSize of [0.5, 0.65, 0.8, 1.0]) {
        const half = tileSize / 2;
        const variants = new Set<number>();
        for (const seed of [1, 7, 42, -1]) {
          const batch = new GeometryBatcher();
          const g = new THREE.Group();
          const blocked = seed === -1;
          kit.emit({
            mats: lib, tileSize, wallHeight: 2.35, cardinal: "N",
            faceSeed: seed, worldSeed: seed, virtualCoord: [1, 0], nodeId: 1,
            insetL: 0.0812, insetR: 0.0812, romanLabel: "VI",
            slot: blocked ? { kind: "interactable_mount", id: "lever", width: 0.16, height: 0.26, centerY: 1.4 } : undefined,
          }, batch, g);
          batch.flushToGroup(g);
          const box = new THREE.Box3().setFromObject(g);
          expect(box.min.x, kit.id).toBeGreaterThanOrEqual(-half - 1e-6);
          expect(box.max.x, kit.id).toBeLessThanOrEqual(half + 1e-6);
          expect(box.min.z, kit.id).toBeGreaterThanOrEqual(-half - tileSize * kit.recessDepthRatio - 1e-6);
          let sum = 0;
          g.traverse(n => {
            if (!(n instanceof THREE.Mesh)) return;
            const pos = n.geometry.getAttribute("position");
            let front = 0;
            for (let i = 0; i < pos.count; i++) {
              const y = pos.getY(i);
              sum += pos.getX(i) + y + pos.getZ(i);
              if (y > 0.4 && y < 1.95) front = Math.max(front, pos.getZ(i) + half);
            }
            expect(front, kit.id).toBeLessThanOrEqual(tileSize * kit.maxChestProtrusionRatio + 1e-6);
          });
          if (!blocked) variants.add(sum);
          else for (const x of [-0.079, 0, 0.079]) {
            const ray = new THREE.Raycaster(new THREE.Vector3(x, 1.4, 0), new THREE.Vector3(0, 0, -1));
            expect(ray.intersectObject(g)[0]?.distance, kit.id).toBeCloseTo(half, 5);
          }
          disposeOwnedGeometries(g);
        }
        expect(variants.size, kit.id).toBeGreaterThan(1);
      }
    }
    lib.dispose();
  });

  it("merges four stone layers into one draw without changing the triangle count", () => {
    const lib = new MaterialLibrary(undefined, 128);
    const build = (merge: boolean) => {
      const group = new THREE.Group(), batch = new GeometryBatcher(merge ? lib : undefined);
      lib.stoneLayers.forEach((mat, i) => batch.addFrontRect(mat, i, i + 1, 0, 1, 0, 0, 0, 1));
      const stats = batch.flushToGroup(group);
      if (merge) {
        const mesh = group.children[0] as THREE.Mesh;
        expect(mesh.material).toBe(lib.quarry);
        const layers = mesh.geometry.getAttribute("stoneLayer");
        const indices = mesh.geometry.index!;
        for (let i = 0; i < indices.count; i++) expect(layers.getX(indices.getX(i))).toBe(Math.floor(i / 6));
      }
      disposeOwnedGeometries(group);
      return stats;
    };
    expect(build(false)).toEqual({ drawCalls: 4, triangles: 8 });
    expect(build(true)).toEqual({ drawCalls: 1, triangles: 8 });
    lib.dispose();
  });

  it.each(shots)("isolates the $name preview lights from its dungeon assets", shot => {
    const lib = new MaterialLibrary(undefined, 128);
    const set = buildShowcase(shot, 0.5, 42, lib);
    expect(set.rig.children.some(n => n instanceof THREE.Light)).toBe(true);
    set.rig.visible = false;
    let meshes = 0;
    set.group.traverseVisible(n => {
      expect(n).not.toBeInstanceOf(THREE.Light);
      if (!(n instanceof THREE.Mesh)) return;
      meshes++;
      expect(n.material.userData.hasLanternXzFog).toBe(true);
    });
    expect(meshes).toBeGreaterThan(shot.width * shot.length);
    set.release();
    disposeOwnedGeometries(set.group);
    lib.dispose();
  });

  it.each(["loose_stone", "fractured_cache", "winch_gate"])("seals %s through every inspection pose", id => {
    const kit = getWallKit(id);
    const lib = new MaterialLibrary(undefined, 128);
    for (const tileSize of [0.5, 0.65, 1]) {
      const half = tileSize / 2;
      for (const length of kit.supportedSpanLengths ?? [1]) {
        for (let index = 0; index < length; index++) {
          const g = new THREE.Group(), batch = new GeometryBatcher();
          kit.emit({ mats: lib, tileSize, wallHeight: 2.35, cardinal: "N",
            virtualCoord: [index, 0], nodeId: index, worldSeed: 42, faceSeed: 0,
            romanLabel: null, insetL: 0, insetR: 0,
            span: length > 1 ? { length, index, spanSeed: 42, isRoomWall: false } : undefined,
          }, batch, g);
          batch.flushToGroup(g);
          for (const t of [0, 0.25, 0.5, 0.75, 1, 0]) {
            poseMechanisms(g, t);
            const {front, back} = wallProfile(g, tileSize);
            if (!t || id !== "loose_stone") expect(front).toBeLessThanOrEqual(0.07 * tileSize + 1e-6);
            expect(back).toBeLessThanOrEqual(kit.recessDepthRatio * tileSize + 1e-6);
            const box = new THREE.Box3().setFromObject(g, true);
            expect(box.min.x).toBeGreaterThanOrEqual(-half - 1e-6);
            expect(box.max.x).toBeLessThanOrEqual(half + 1e-6);
            for (const x of [-0.08, 0, 0.08]) {
              const ray = new THREE.Raycaster(new THREE.Vector3(x, 1.21, 0), new THREE.Vector3(0, 0, -1));
              const hit = ray.intersectObject(g).find(h => h.object.parent === g);
              expect(hit?.distance).toBeLessThanOrEqual(half + tileSize * kit.recessDepthRatio + 1e-6);
            }
          }
          disposeOwnedGeometries(g);
        }
      }
    }
    lib.dispose();
  });

  it("keeps the seeded liquid separate from the movable stopper", () => {
    const tints = new Set<string>();
    for (const seed of [0, 1, 2]) {
      const vial = getPropGenerator("potion_vial").build(mats, undefined, seed);
      try {
        const stopper = vial.sockets.corkSocket as THREE.Group;
        expect(stopper.children).toHaveLength(1);
        const liquidGroup = vial.sockets.liquid as THREE.Group;
        const fill = liquidGroup.children.find(child =>
          child instanceof THREE.Mesh && child.material === mats.potionLiquid) as THREE.Mesh;
        expect(fill).toBeTruthy();
        const tint = fill.geometry.getAttribute("color");
        tints.add([tint.getX(0), tint.getY(0), tint.getZ(0)].join(","));
      } finally {
        vial.dispose();
      }
    }
    expect(tints.size).toBe(3);
  });

  it.each([0, 1, 2])("fits the fracture pieces to pottery variant %i", (seed) => {
    const vase = buildClayVaseProp(mats, seed);
    const pieces = buildClayVaseShards(mats, seed);
    try {
      expect(pieces).toHaveLength(5);
      const bounds = new THREE.Box3();
      for (const piece of pieces) {
        expect(piece.colliderHint?.kind).toBe("box");
        expect(piece.bounds.containsPoint(piece.sockets.centerOfMass.position)).toBe(true);
        bounds.union(piece.bounds);
      }
      expect(bounds.min.distanceTo(vase.bounds.min)).toBeLessThan(1e-6);
      expect(bounds.max.distanceTo(vase.bounds.max)).toBeLessThan(1e-6);
      expect(vase.bounds.max.y).toBeCloseTo([0.28, 0.208, 0.24][seed]!, 5);
    } finally {
      pieces.forEach((piece) => piece.dispose());
      vase.dispose();
    }
  });

  it.each([3, 6, 10])("drives %i forged links from independent pivots", (linkCount) => {
    const chain = hangingChainPropSpec.build(mats, { linkCount });
    const { links, tipSocket } = chain.sockets;
    const mesh = chain.root.children.find((child) => child instanceof THREE.InstancedMesh) as THREE.InstancedMesh;
    const disposed = vi.fn();
    mesh.addEventListener("dispose", disposed);
    try {
      expect(links).toHaveLength(linkCount);
      expect(mesh.count).toBe(linkCount);
      const version = mesh.instanceMatrix.version;
      chain.root.updateMatrixWorld(true);
      expect(mesh.instanceMatrix.version).toBe(version);
      const last = links[linkCount - 1]!;
      const before = tipSocket.getWorldPosition(new THREE.Vector3());
      last.position.x += 0.12;
      chain.root.updateMatrixWorld(true);
      const transform = new THREE.Matrix4();
      mesh.getMatrixAt(linkCount - 1, transform);
      expect(transform.elements[12]).toBeCloseTo(last.position.x);
      expect(tipSocket.getWorldPosition(new THREE.Vector3()).x - before.x).toBeCloseTo(0.12);
      expect(mesh.boundingBox!.max.x).toBeGreaterThan(0.12);
      expect(mesh.instanceMatrix.version).toBeGreaterThan(version);
    } finally {
      chain.dispose();
    }
    expect(disposed).toHaveBeenCalledOnce();
  });

  it("cycles through distinct key silhouettes without moving the grip or bit", () => {
    const key = getPropGenerator("dungeon_key");
    const bows = [0, 1, 2, 3].map((seed) => {
      const built = key.build(mats, undefined, seed);
      try {
        expect((built.sockets.gripPivot as THREE.Object3D).position.toArray()).toEqual([0, 0.032, 0]);
        expect((built.sockets.bitTip as THREE.Object3D).position.toArray()).toEqual([0, 0.155, 0]);
        const mesh = built.root.children.find((child) => child instanceof THREE.Mesh) as THREE.Mesh;
        const positions = mesh.geometry.getAttribute("position");
        const bow = new THREE.Box3();
        for (let i = 0; i < positions.count; i++) {
          if (positions.getY(i) < 0.06) bow.expandByPoint(new THREE.Vector3().fromBufferAttribute(positions, i));
        }
        return bow;
      } finally {
        built.dispose();
      }
    });
    expect(bows[0]).toEqual(bows[3]);
    expect(bows[0]).not.toEqual(bows[1]);
    expect(bows[1]).not.toEqual(bows[2]);
    expect(bows[2]).not.toEqual(bows[0]);
  });

  it("batches arbitrary Three.js BufferGeometries via GeometryBatcher.addBufferGeometry()", () => {
    const batcher = new GeometryBatcher();
    const mat = new THREE.MeshStandardMaterial();
    const m1 = new THREE.Matrix4().makeTranslation(0, 0.2, 0);
    const m2 = new THREE.Matrix4().makeTranslation(0, -0.2, 0);

    batcher.addBufferGeometry(mat, new THREE.CylinderGeometry(0.1, 0.1, 0.2, 8), { matrix: m1 });
    batcher.addBufferGeometry(mat, new THREE.OctahedronGeometry(0.08, 1), { matrix: m2, ao: 0.85 });

    const g = new THREE.Group();
    const stats = batcher.flushToGroup(g);
    expect(stats.drawCalls).toBe(1);
    expect(stats.triangles).toBeGreaterThan(20);
    const mesh = g.children[0] as THREE.Mesh;
    expect(mesh.geometry.getAttribute("color")).toBeDefined();
    mesh.geometry.dispose();
    mat.dispose();
  });

  it("ensures every non-sealed recessed wall kit automatically emits a physical opening and interactive shelves declare closures", () => {
    const sealedDecorative = new Set(["sluice_works", "drainage_vent", "quarry_window"]);
    for (const kit of listWallKits()) {
      if (kit.recessDepthRatio <= 0 || sealedDecorative.has(kit.id)) continue;
      const spanLen = kit.supportedSpanLengths?.length ? Math.max(...kit.supportedSpanLengths) : 1;
      for (let index = 0; index < spanLen; index++) {
        const g = new THREE.Group();
        const batch = new GeometryBatcher();
        const contacts: import("../src/generators/core/contactGeometry.js").WallContacts = { boxes: [] };
        const mechanisms: import("../src/generators/core/types.js").WallMechanism[] = [];
        kit.emit({
          mats, tileSize: 0.5, wallHeight: 2.35, cardinal: "N",
          virtualCoord: [index, 0], nodeId: 10 + index, worldSeed: 42, faceSeed: 42 + index,
          romanLabel: null, insetL: 0, insetR: 0,
          contacts,
          addMechanism: part => mechanisms.push(part),
          span: spanLen > 1 ? { index, length: spanLen, spanSeed: 42, isRoomWall: true } : undefined,
        }, batch, g);
        batch.flushToGroup(g);
        expect(contacts.opening, `Recessed WallKit ${kit.id} slice ${index} must emit contacts.opening`).toBeDefined();
        expect(contacts.opening!.depth, `WallKit ${kit.id} opening depth`).toBeGreaterThan(0.08);
        for (const mech of mechanisms) {
          if (mech.shelf) {
            expect(mech.closures?.length ?? 0, `WallKit ${kit.id} shelf mechanism must declare physical closures`).toBeGreaterThan(0);
          }
        }
        disposeOwnedGeometries(g);
      }
    }
  });

  it("guarantees exclusive backing cells are never shared by any other visible tile in V_box and allows deep alcoves safely", () => {
    const mask = makeRectMask(5, 5);
    const session = createSpaceSession({
      playArea: mask,
      maxWinding: 4,
      straightness: 0.35,
      revisitAvoidance: 12,
      seed: 19,
    });
    session.startInRoom({ width: 2, height: 2 }, true);
    session.advanceFrontier(24);
    session.requestPassThroughRoom({ width: 2, height: 2 });
    session.advanceFrontier(18);
    session.attachDeadEndSpurs(4, 4, 2);

    const nodes = session.getNodes();
    const dirs = [
      { dir: "N" as const, dx: 0, dy: 1 },
      { dir: "E" as const, dx: 1, dy: 0 },
      { dir: "S" as const, dx: 0, dy: -1 },
      { dir: "W" as const, dx: -1, dy: 0 },
    ];
    let exclusiveCount = 0;

    // For every visible window V_box(v), verify that no backing cell W claimed as "exclusive"
    // by a visible tile A is ALSO faced by ANY other visible floor tile B != A in the same V_box(v).
    for (let v = 0; v < nodes.length; v++) {
      const vis = session.getVisibleWorld(v);
      const floors = vis.cells.filter(c => c.isFloor && c.virtualNodeId !== null);
      const backers = new Map<string, { nodeId: number; dir: string; exclusive: boolean }[]>();
      for (const c of floors) {
        const nid = c.virtualNodeId!;
        for (const { dir, dx, dy } of dirs) {
          if (!c.walls[dir]) continue;
          const bKey = `${c.tile[0] + dx},${c.tile[1] + dy}`;
          const { clearance } = computeWallBackingClearance(session, nid, dir);
          const list = backers.get(bKey) ?? [];
          list.push({ nodeId: nid, dir, exclusive: clearance === "exclusive" });
          backers.set(bKey, list);
          if (clearance === "exclusive") exclusiveCount++;
        }
      }
      for (const [bKey, entries] of backers.entries()) {
        if (entries.some(e => e.exclusive)) {
          expect(
            entries.length,
            `Backing cell ${bKey} at V_box(${v}) marked exclusive but shared by ${entries.map(e => `${e.nodeId}:${e.dir}`).join(", ")}`
          ).toBe(1);
        }
      }
    }
    expect(exclusiveCount).toBeGreaterThan(20);

    // Confirm concave_niche deepens and widens cleanly on exclusive backing vs corner_shared
    const buildNiche = (clearance: "corner_shared" | "exclusive") => {
      const g = new THREE.Group();
      const batch = new GeometryBatcher();
      const contacts: import("../src/generators/core/contactGeometry.js").WallContacts = { boxes: [] };
      getWallKit("concave_niche").emit({
        mats, tileSize: 0.5, wallHeight: 2.35, cardinal: "N",
        virtualCoord: [1, 1], nodeId: 10, worldSeed: 42, faceSeed: 42,
        romanLabel: null, insetL: 0.056, insetR: 0.056,
        deepStone: true, backingClearance: clearance, contacts,
      }, batch, g);
      batch.flushToGroup(g);
      const box = new THREE.Box3().setFromObject(g);
      disposeOwnedGeometries(g);
      return { box, opening: contacts.opening! };
    };
    const shared = buildNiche("corner_shared");
    const excl = buildNiche("exclusive");
    expect(excl.opening.depth).toBeGreaterThan(shared.opening.depth * 1.45);
    expect(excl.opening.right - excl.opening.left).toBeGreaterThan((shared.opening.right - shared.opening.left) * 1.35);
    expect(excl.box.min.x).toBeGreaterThanOrEqual(-0.25 - 1e-5);
    expect(excl.box.max.x).toBeLessThanOrEqual(0.25 + 1e-5);
  });

  it("catches visible coplanar Z-fighting across all wall, floor, and ceiling kits plus lift curb/shaft", () => {
    const tileSize = 0.5;
    const halfS = tileSize * 0.5;

    // 1. Every registered WallKit must have zero exact visible coplanar face overlaps
    //    (ignore outward-facing solid masonry backfaces and flush tile-seam side caps).
    for (const kit of listWallKits()) {
      const spanLen = kit.supportedSpanLengths?.length ? kit.supportedSpanLengths[0]! : 1;
      for (let index = 0; index < spanLen; index++) {
        const g = new THREE.Group();
        const batch = new GeometryBatcher();
        kit.emit(
          {
            mats,
            tileSize,
            wallHeight: 2.2,
            cardinal: "N",
            virtualCoord: [index, 1],
            nodeId: 5 + index,
            worldSeed: 42,
            faceSeed: 42 + index,
            romanLabel: "XV",
            insetL: 0,
            insetR: 0,
            span:
              spanLen > 1
                ? { index, length: spanLen, spanSeed: 42, isRoomWall: true }
                : undefined,
          },
          batch,
          g
        );
        batch.flushToGroup(g);
        const res = findCoplanarOverlaps(g, {
          distTol: 0.00015,
          minArea: 2e-4,
          ignoreTri: (t) =>
            t.nz < -0.9 || (Math.abs(t.nx) > 0.9 && Math.abs(Math.abs(t.cx) - halfS) < 0.005),
        });
        expect(
          res.hitCount,
          `WallKit ${kit.id} (slice ${index}) has visible coplanar Z-fighting: ${JSON.stringify(res.worst)}`
        ).toBe(0);
        disposeOwnedGeometries(g);
      }
    }

    // 2. Strict sub-millimeter clearance check on roman_plaque (tablet + multi-row tally marks)
    for (const romanLabel of ["V", "XV", "XXX"]) {
      const g = new THREE.Group();
      const batch = new GeometryBatcher();
      getWallKit("roman_plaque").emit(
        {
          mats,
          tileSize,
          wallHeight: 2.2,
          cardinal: "N",
          virtualCoord: [1, 1],
          nodeId: 15,
          worldSeed: 42,
          faceSeed: 42,
          romanLabel,
          insetL: 0,
          insetR: 0,
        },
        batch,
        g
      );
      batch.flushToGroup(g);
      const res = findCoplanarOverlaps(g, {
        distTol: 0.0015,
        minArea: 2.5e-5,
        ignoreTri: (t) => t.nz < -0.9,
      });
      expect(
        res.hitCount,
        `roman_plaque (${romanLabel}) has near-coplanar Z-fighting: ${JSON.stringify(res.worst)}`
      ).toBe(0);
      disposeOwnedGeometries(g);
    }

    // 3. Every registered FloorKit and CeilingKit must have zero visible coplanar overlaps
    for (const kit of listFloorKits()) {
      const g = new THREE.Group();
      const batch = new GeometryBatcher();
      kit.emit({ mats, tileSize, virtualCoord: [1, 1], kind: "corridor", worldSeed: 42 }, batch);
      batch.flushToGroup(g);
      const res = findCoplanarOverlaps(g, {
        distTol: 0.00015,
        minArea: 2e-4,
        ignoreTri: (t) => t.ny < -0.9,
      });
      expect(
        res.hitCount,
        `FloorKit ${kit.id} has visible coplanar Z-fighting: ${JSON.stringify(res.worst)}`
      ).toBe(0);
      disposeOwnedGeometries(g);
    }

    for (const kit of listCeilingKits()) {
      const g = new THREE.Group();
      const batch = new GeometryBatcher();
      kit.emit({ mats, tileSize, ceilingHeight: 2.2, phaseX: 0, phaseZ: 0 }, batch);
      batch.flushToGroup(g);
      const res = findCoplanarOverlaps(g, {
        distTol: 0.00015,
        minArea: 2e-4,
        ignoreTri: (t) => t.ny > 0.9,
      });
      expect(
        res.hitCount,
        `CeilingKit ${kit.id} has visible coplanar Z-fighting: ${JSON.stringify(res.worst)}`
      ).toBe(0);
      disposeOwnedGeometries(g);
    }

    // 4. Lift deck + raised stone curb + elevator shaft must have zero sub-millimeter Z-fighting
    const rig = new ElevatorRig();
    const span = 0.5;
    rig.prepare(span, 2.2, mats);
    const curb = buildLiftCurb(mats, span);
    const upperLanding = new THREE.Group();
    upperLanding.add(curb);
    rig.start(new THREE.Vector3(), 0, upperLanding);
    const rigRes = findCoplanarOverlaps(rig.root, { distTol: 0.0015, minArea: 2.5e-5 });
    expect(
      rigRes.hitCount,
      `ElevatorRig + lift curb has coplanar Z-fighting: ${JSON.stringify(rigRes.worst)}`
    ).toBe(0);
    rig.stop();
    disposeOwnedGeometries(upperLanding);

    // 5. Mid-Dungeon Open-Air Vista Lift rig (cage + 22 m shaft & guide-column) must have zero Z-fighting
    const openLift = new OpenAirLiftRig();
    openLift.start(new THREE.Vector3(), 0, 1.0, 2.2, mats);
    const openLiftRes = findCoplanarOverlaps(openLift.root, { distTol: 0.0015, minArea: 2.5e-5 });
    expect(
      openLiftRes.hitCount,
      `OpenAirLiftRig has coplanar Z-fighting: ${JSON.stringify(openLiftRes.worst)}`
    ).toBe(0);
    openLift.stop();

    // 6. Telescoping counterweighted balcony door must have zero coplanar Z-fighting (closed & open)
    const doorGroup = new THREE.Group();
    const doorBatch = new GeometryBatcher();
    emitBalconyDoor(mats, 0.5, 2.2, 21, 0, doorBatch, doorGroup);
    doorBatch.flushToGroup(doorGroup);
    for (const pose of [0, 0.5, 1]) {
      poseMechanisms(doorGroup, pose);
      const doorRes = findCoplanarOverlaps(doorGroup, { distTol: 0.0015, minArea: 2.5e-5 });
      expect(
        doorRes.hitCount,
        `BalconyDoor (pose=${pose}) has coplanar Z-fighting: ${JSON.stringify(doorRes.worst)}`
      ).toBe(0);
    }
    disposeOwnedGeometries(doorGroup);
  });
});
