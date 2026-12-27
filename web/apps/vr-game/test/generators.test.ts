import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { GeometryBatcher } from "../src/generators/core/geometryBatcher.js";
import { DELVER_LORE_PLATES } from "../src/generators/core/delverLore.js";
import { doorwayMark } from "../src/world/tileReconciler.js";
import { disposeOwnedGeometries } from "../src/generators/core/uvTools.js";
import { createSpaceSession, makeRectMask, type VirtualNode, type PlacedRoom } from "@vision-spaces/engine";
import {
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
import { WallSpanPlanner } from "../src/graphics/wallSpanPlanner.js";
import { buildShowcase, shots } from "../src/preview/showcase.js";

function createMockMaterials(): MaterialLibrary {
  const mat = new THREE.MeshStandardMaterial();
  return {
    wallDamp: mat,
    stoneBlock: mat,
    stoneMortarBed: mat,
    timberWood: mat,
    ceilingStone: mat,
    pitDarkStone: mat,
    ironGrate: mat,
    brass: mat,
    collectibleMetal: new THREE.MeshStandardMaterial({ vertexColors: true }),
    firedClay: mat,
    glazedClay: mat,
    agedBone: mat,
    beeswax: new THREE.MeshStandardMaterial({ vertexColors: true }),
    vialInlay: new THREE.MeshStandardMaterial({ vertexColors: true }),
    vialGlass: new THREE.MeshStandardMaterial({ vertexColors: true }),
    embers: new THREE.MeshBasicMaterial({ vertexColors: true }),
    lanternGlass: mat,
    trimStone: mat,
    getLorePlateMaterial: () => mat,
    getRomanPlaqueMaterial: () => mat,
    applyDungeonFog: vi.fn(),
  } as unknown as MaterialLibrary;
}

describe("Procedural 3D Generator Contract Suite (Auto-Discovered)", () => {
  ensureGeneratorsRegistered();
  const mats = createMockMaterials();

  it("validates every registered WallKit for corner-safety, slot keep-outs, AO colors, and determinism", () => {
    const kits = listWallKits();
    expect(kits.length).toBeGreaterThanOrEqual(9);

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
            depthTier: "upper",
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
        wallSlots: {
          N: { kind: "interactable_mount", id: "lever_1", width: 0.14, height: 0.24, centerY: 1.2 },
        },
      },
      42,
      tf,
      mats
    );
    expect(tile.stats.drawCalls).toBeGreaterThan(0);
    expect(tile.stats.triangles).toBeGreaterThan(0);
    void advisoryNotes;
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
        { tileSize, virtualCoord: [1, 1], depthTier: "damp", kind: "corridor", worldSeed: 42, mats },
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
        { tileSize, ceilingHeight: 2.35, phaseX: 0.5, phaseZ: 0.5, depthTier: "upper", mats },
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
              depthTier: "upper",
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
      const sizes = [0.45, 0.5, 0.65, 0.8];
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
                mats: lib, tileSize, wallHeight: 2.35, depthTier: "deep", cardinal: "N",
                virtualCoord: [index, 0], nodeId: index, worldSeed: 11, faceSeed: index,
                romanLabel: null, insetL: index === 0 ? 0.0812 : 0, insetR: index === length - 1 ? 0.0812 : 0,
                span: { length, index, spanSeed, isRoomWall: true },
                slot: blocked ? { kind: "interactable_mount", id: "lever", width: 0.16, height: 0.24, centerY: 1.34 } : undefined,
              }, batch, g);
              batch.flushToGroup(g);
              if (!index && !blocked && tileSize === 0.5 && length === 2) {
                const metal = g.children.find(n => n instanceof THREE.Mesh && n.material === lib.collectibleMetal) as THREE.Mesh;
                variations.add(metal.geometry.getAttribute("position").array.join(","));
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

  it.each([2, 3])("keeps a %i-tile guild relief inside independent, flush slices", length => {
    const kit = getWallKit("guild_relief_wall");
    const lib = new MaterialLibrary(undefined, 128);
    const atlas = lib.getLorePlateMaterial();
    for (const tileSize of [0.45, 0.5, 0.65, 0.8]) {
      const half = tileSize / 2;
      for (const blocked of [false, true]) {
        let plates = 0;
        for (let index = 0; index < length; index++) {
          const g = new THREE.Group();
          const batch = new GeometryBatcher();
          kit.emit({
            mats: lib, tileSize, wallHeight: 2.35, depthTier: "deep", cardinal: "N",
            virtualCoord: [index, 0], nodeId: index, worldSeed: 11, faceSeed: index,
            romanLabel: null, insetL: index === 0 ? 0.0812 : 0, insetR: index === length - 1 ? 0.0812 : 0,
            span: { length, index, spanSeed: 43, isRoomWall: true },
            slot: blocked ? { kind: "interactable_mount", id: "lever", width: 0.16, height: 0.24, centerY: 1.34 } : undefined,
          }, batch, g);
          batch.flushToGroup(g);
          const box = new THREE.Box3().setFromObject(g);
          expect(box.min.x).toBeGreaterThanOrEqual(-half - 1e-6);
          expect(box.max.x).toBeLessThanOrEqual(half + 1e-6);
          expect(box.min.z).toBeGreaterThanOrEqual(-half - 1e-6);
          expect(box.max.z + half).toBeLessThanOrEqual(kit.maxChestProtrusionRatio * tileSize + 1e-6);
          if (blocked) {
            const ray = new THREE.Raycaster(new THREE.Vector3(0, 1.34, 0), new THREE.Vector3(0, 0, -1));
            expect(ray.intersectObject(g)[0]!.distance).toBeCloseTo(half, 5);
          }
          // Check the brass rails themselves, not just the wall shell.
          const metal = g.children.find(n => n instanceof THREE.Mesh && n.material === lib.collectibleMetal)!;
          const rail = new THREE.Box3().setFromObject(metal);
          if (index > 0) expect(rail.min.x).toBeCloseTo(-half, 6);
          if (index < length - 1) expect(rail.max.x).toBeCloseTo(half, 6);
          plates += g.children.filter(n => n instanceof THREE.Mesh && n.material === atlas).length;
          disposeOwnedGeometries(g);
        }
        expect(plates).toBe(blocked ? 0 : 1);
      }
    }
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

  it("keeps the candle and vials non-emissive and all three props inside lantern fog", () => {
    const lib = new MaterialLibrary(undefined, 128);
    try {
      for (const id of ["wall_sconce", "chamber_brazier", "potion_vial"]) {
        const prop = getPropGenerator(id).build(lib);
        try {
          prop.root.traverse((node) => {
            expect(node).not.toBeInstanceOf(THREE.Light);
            if (!(node instanceof THREE.Mesh)) return;
            const material = node.material;
            expect(material.fog).toBe(true);
            expect(material.userData.hasLanternXzFog).toBe(true);
            if (id !== "chamber_brazier") {
              expect(material).toBeInstanceOf(THREE.MeshStandardMaterial);
              expect(material.emissive.getHex()).toBe(0);
            }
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
      for (const tileSize of [0.45, 0.5, 0.65, 0.8]) {
        const half = tileSize / 2;
        const variants = new Set<number>();
        for (const seed of [1, 7, 42, -1]) {
          const batch = new GeometryBatcher();
          const g = new THREE.Group();
          const blocked = seed === -1;
          kit.emit({
            mats: lib, tileSize, wallHeight: 2.35, cardinal: "N", depthTier: "deep",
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

  it.each(shots)("isolates the $name preview lights from its dungeon assets", shot => {
    const lib = new MaterialLibrary(undefined, 128);
    const set = buildShowcase(shot, "upper", 0.5, 42, lib);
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

  it("keeps the corridor candle clear of players and yields to gameplay mounts", () => {
    const kit = getWallKit("sconce_wall");
    const iron = new THREE.MeshStandardMaterial();
    for (const tileSize of [0.45, 0.5, 0.65, 0.8]) {
      for (const blocked of [true, false]) {
        const batch = new GeometryBatcher();
        const group = new THREE.Group();
        kit.emit({
          mats: { ...mats, ironGrate: iron } as MaterialLibrary,
          tileSize, wallHeight: 2.35, depthTier: "upper", cardinal: "N",
          virtualCoord: [0, 0], nodeId: 1, worldSeed: 42, faceSeed: 1,
          romanLabel: null, insetL: 0, insetR: 0,
          slot: blocked ? { kind: "interactable_mount", id: "lever", width: 0.12, height: 0.2, centerY: 1.56 } : undefined,
        }, batch, group);
        batch.flushToGroup(group);
        const mount = group.children.find(child => child instanceof THREE.Mesh && child.material === iron);
        expect(Boolean(mount)).toBe(!blocked);
        if (mount) {
          const front = new THREE.Box3().setFromObject(mount).max.z + tileSize / 2;
          expect(front).toBeLessThanOrEqual(kit.maxChestProtrusionRatio * tileSize);
        }
        group.traverse(child => { if (child instanceof THREE.Mesh) child.geometry.dispose(); });
      }
    }
    iron.dispose();
  });

  it("keeps the seeded liquid separate from the movable stopper", () => {
    const tints = new Set<string>();
    for (const seed of [0, 1, 2]) {
      const vial = getPropGenerator("potion_vial").build(mats, undefined, seed);
      try {
        const stopper = vial.sockets.corkSocket as THREE.Group;
        expect(stopper.children).toHaveLength(1);
        const fill = vial.root.children.find(child =>
          child instanceof THREE.Mesh && child.material === mats.vialInlay) as THREE.Mesh;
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
});
