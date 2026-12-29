import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { checkFloorPlan, makeRectMask } from "@vision-spaces/engine";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset } from "../src/core/playArea.js";
import { DEFAULT_CEILING_HEIGHT } from "../src/core/types.js";
import { ensureGeneratorsRegistered } from "../src/generators/index.js";
import { disposeOwnedGeometries } from "../src/generators/core/uvTools.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { buildTileAssembly } from "../src/graphics/tileBuilder.js";
import { computeFaceVistaSafe } from "../src/graphics/wallSpanPlanner.js";
import { buildSunkenCisternGeometries } from "../src/graphics/vista/sunkenCisternDiorama.js";
import {
  CABLEWAY_LOWER_FLOOR,
  CABLEWAY_UPPER_FLOOR,
  sampleCablewayPosition,
} from "../src/graphics/vista/liftCableway.js";
import {
  computePortalVisibility,
  selectVistaMotif,
  VistaSystem,
  type WorldVistaPortal,
} from "../src/graphics/vista/vistaSystem.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { OpenAirLiftRig } from "../src/scenes/openAirLiftRig.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import { TileReconciler } from "../src/world/tileReconciler.js";

function makePortal(key: string, x: number, z: number, kind: WorldVistaPortal["kind"] = "window"): WorldVistaPortal {
  return {
    key,
    kind,
    worldPos: new THREE.Vector3(x, kind === "abyss" ? -0.35 : 1.3, z),
    worldQuat: new THREE.Quaternion(),
    tileCenterXZ: new THREE.Vector2(x, z),
    width: 0.34,
    height: 0.78,
    isOuterPerimeter: true,
    motifSeed: key.length * 37 + Math.round(x * 10),
  };
}

describe("Subterranean Vistas — Sunken Quarry Cistern & Stencil Portals", () => {
  it("builds bounded, non-empty, vertex-colored Sunken Cistern geometry within Quest 3 triangle budget", () => {
    const geos = buildSunkenCisternGeometries();
    expect(geos.triangleCount).toBeGreaterThan(2000);
    expect(geos.triangleCount).toBeLessThan(35000);

    for (const geo of [geos.masonry, geos.water, geos.shafts, geos.embers]) {
      const pos = geo.getAttribute("position");
      const col = geo.getAttribute("color");
      expect(pos.count).toBeGreaterThan(0);
      expect(col.count).toBe(pos.count);
      for (let i = 0; i < Math.min(300, pos.count); i++) {
        expect(Number.isFinite(pos.getX(i))).toBe(true);
        expect(Number.isFinite(pos.getY(i))).toBe(true);
        expect(Number.isFinite(pos.getZ(i))).toBe(true);
      }
    }
    geos.dispose();
  });

  it("keeps geometrically-occluded vistas at 100% brightness and gates balconies strictly behind closed doors", () => {
    const s = 0.5;
    const center = new THREE.Vector2(0, 0);
    // 100% full realistic outdoor brightness across the visible neighborhood (zero artificial fade-in!)
    expect(computePortalVisibility(new THREE.Vector2(0, 0), center, s)).toBe(1);
    expect(computePortalVisibility(new THREE.Vector2(s * 1.25, 0.2), center, s)).toBe(1);
    // Late unseen unmount safety clamp strictly before d_inf = 2 unmount at >= 1.47s
    const mid = computePortalVisibility(new THREE.Vector2(s * 1.36, 0), center, s);
    expect(mid).toBeGreaterThan(0.1);
    expect(mid).toBeLessThan(0.9);
    expect(computePortalVisibility(new THREE.Vector2(0, s * 1.47), center, s)).toBe(0);

    // Closed balcony door suppresses stencil portal completely (0 active slots, 0 audio);
    // cracking it open reveals the chasm immediately at 100% brightness!
    const vista = new VistaSystem();
    const gatedBalcony: WorldVistaPortal = {
      ...makePortal("balcony_1", 0, 0, "balcony"),
      gateKey: "balcony_door:21",
    };
    const progress = new Map<string, number>();
    vista.update(1 / 60, [gatedBalcony], new THREE.Vector2(0, 0), s, progress);
    expect(vista.activePortals).toBe(0);
    expect(vista.proximity).toBe(0);

    progress.set("balcony_door:21", 0.35);
    vista.update(1 / 60, [gatedBalcony], new THREE.Vector2(0, 0), s, progress);
    expect(vista.activePortals).toBe(1);
    expect(vista.proximity).toBeGreaterThan(0.4);
    vista.dispose();
  });

  it("selects deterministic architectural motifs across seeds", () => {
    const a = selectVistaMotif(42);
    const b = selectVistaMotif(42);
    expect(a).toEqual(b);
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) seen.add(selectVistaMotif(i * 19 + 7).motif);
    expect(seen.size).toBe(3);
  });

  it("manages stencil portal slots, culls distant portals, warms up cleanly, and toggles 360 open mode", () => {
    const vista = new VistaSystem();
    const warmupBatches = [...vista.warmup()];
    expect(warmupBatches.length).toBe(1);
    expect(warmupBatches[0]!.length).toBeGreaterThanOrEqual(6);
    // Every warmup object must be detached (parent === null) so GeometryWarmup.draw() never throws
    for (const obj of warmupBatches[0]!) expect(obj.parent).toBeNull();

    // Verify Three.js stencil test activation: stencilWrite MUST be true with stencilWriteMask=0x00
    // on depth-reset & diorama materials in portal mode (otherwise Three.js disables gl.STENCIL_TEST!).
    const slot0 = vista.root.children[0]!;
    const maskMat = (slot0.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
    const resetMat = (slot0.children[1] as THREE.Mesh).material as THREE.ShaderMaterial;
    const dioramaMeshes = slot0.children[2]!.children as THREE.Mesh[];
    expect(maskMat.stencilWrite).toBe(true);
    expect(maskMat.stencilWriteMask).toBe(0xff);
    expect(resetMat.stencilWrite).toBe(true);
    expect(resetMat.stencilWriteMask).toBe(0x00);
    expect(resetMat.stencilFunc).toBe(THREE.EqualStencilFunc);
    for (const dm of dioramaMeshes) {
      const m = dm.material as THREE.ShaderMaterial;
      expect(m.stencilWrite).toBe(true);
      expect(m.stencilWriteMask).toBe(0x00);
      expect(m.stencilFunc).toBe(THREE.EqualStencilFunc);
      expect(m.stencilRef).toBe(1);
    }

    const portals = [
      makePortal("near_a", 0, 0),
      makePortal("near_b", 0.5, 0, "abyss"),
      makePortal("far_c", 2.0, 0),
    ];
    vista.update(1 / 60, portals, new THREE.Vector2(0, 0), 0.5);
    expect(vista.activePortals).toBe(2);
    expect(vista.proximity).toBe(1);

    // Moving past 1.4s culls all portals cleanly (zero active draws)
    vista.update(1 / 60, portals, new THREE.Vector2(5, 5), 0.5);
    expect(vista.activePortals).toBe(0);
    expect(vista.proximity).toBe(0);

    // Open 360 mode activates slot 0 without stencil clipping
    vista.setOpenMode(true, new THREE.Vector3(0, 0, 0), 0.5, 0.85, -2);
    expect(vista.activePortals).toBe(1);
    expect(vista.proximity).toBeCloseTo(0.85, 4);

    vista.setOpenMode(false);
    expect(vista.activePortals).toBe(0);
    vista.dispose();
  });

  it("emits barred quarry_window and abyss_grate VistaPortalAnchors cleanly without opening perimeter physics", () => {
    ensureGeneratorsRegistered();
    const mats = new MaterialLibrary(undefined, 128);
    const tf = { width: 3, height: 3, tileSize: 0.5, ceilingHeight: DEFAULT_CEILING_HEIGHT };
    const built = buildTileAssembly(
      {
        cell: {
          tile: [1, 2],
          isFloor: true,
          isBlocked: false,
          virtualNodeId: 5,
          kind: "corridor",
          roomId: null,
          walls: { N: true, E: false, S: false, W: false },
        },
        playArea: makeRectMask(3, 3),
        virtualCoord: [1, 2],
        backboneIndex: 2,
        doorwayArches: [],
        forcedDecoration: {
          cornerStyle: "stone_quoin",
          wallKits: { N: "quarry_window", E: "irregular_stones", S: "irregular_stones", W: "irregular_stones" },
          romanLabel: null,
          floorKit: "abyss_grate",
          ceilingKit: "slab",
          roomCornerPillar: false,
        },
      },
      42,
      tf,
      mats
    );
    expect(built.vistaPortals).toHaveLength(2);
    const winPortal = built.vistaPortals.find((p) => p.kind === "window")!;
    const abyssPortal = built.vistaPortals.find((p) => p.kind === "abyss")!;
    expect(winPortal.isOuterPerimeter).toBe(true);
    expect(winPortal.width).toBeGreaterThan(0.15);
    expect(winPortal.height).toBeGreaterThan(0.5);
    expect(abyssPortal.localPos[1]).toBeLessThan(-0.2);
    // Security bars sit flush on the inside face and emit an `iron` contact surface (zero invisible gap!)
    expect(built.contacts?.faces.N?.opening).toBeUndefined();
    const ironGrille = built.contacts?.faces.N?.boxes.find((b) => b.material === "iron");
    expect(ironGrille).toBeDefined();
    expect(ironGrille!.z1).toBeGreaterThanOrEqual(0.016);
    disposeOwnedGeometries(built.group);
    mats.dispose();
  });

  it("mounts Lab and 4x4 Test Course vista portals in TileReconciler with valid world poses", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const reconciler = new TileReconciler(physics, mats);

    const labDir = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5), 42, "lab");
    // Step to SE tile of 3x2 Lab where quarry_window + abyss_grate live
    const seNode = labDir.session.getNodes().find((n) => n.virtualCoord[0] === 2 && n.virtualCoord[1] === 0)!;
    reconciler.sync(labDir, seNode.id);
    expect(reconciler.vistaPortals.some((p) => p.kind === "window")).toBe(true);
    expect(reconciler.vistaPortals.some((p) => p.kind === "abyss")).toBe(true);

    const fit4x4 = {
      label: "4x4",
      source: "manual_grid" as const,
      mask: makeRectMask(4, 4),
      tileSize: 0.5,
      originOffsetX: 0,
      originOffsetZ: 0,
      rotationYaw: 0,
      polygonMeters: [[-1, 1], [1, 1], [1, -1], [-1, -1]] as [number, number][],
    };
    const courseDir = new DungeonDirector(fit4x4, 42, "course");
    // Side-wall outer-perimeter window on node 1 (S) & node 4 (E) — never at a straight hallway end!
    reconciler.sync(courseDir, 1);
    expect(reconciler.vistaPortals.some((p) => p.kind === "window" && p.isOuterPerimeter)).toBe(true);
    reconciler.sync(courseDir, 4);
    expect(reconciler.vistaPortals.some((p) => p.kind === "window" && p.isOuterPerimeter)).toBe(true);
    reconciler.sync(courseDir, 8);
    expect(reconciler.vistaPortals.some((p) => p.kind === "abyss")).toBe(true);

    // Verify sightline-safe rule on TestCourse geometry:
    // - Node 2 E caps straight 3-tile South hall (0 -> 1 -> 2) -> vistaSafe MUST be false!
    // - Node 1 S and Node 4 E are side walls (closed opposite face) -> vistaSafe MUST be true!
    expect(computeFaceVistaSafe(courseDir.session, 2, "E")).toBe(false);
    expect(computeFaceVistaSafe(courseDir.session, 5, "N")).toBe(false);
    expect(computeFaceVistaSafe(courseDir.session, 1, "S")).toBe(true);
    expect(computeFaceVistaSafe(courseDir.session, 4, "E")).toBe(true);

    reconciler.clear();
    mats.dispose();
  });

  it("promotes perimeter dead-end spurs to seamless Cliff Overlook Balconies without violating setback bounds", () => {
    ensureGeneratorsRegistered();
    const mats = new MaterialLibrary(undefined, 128);
    const tf = { width: 4, height: 4, tileSize: 0.5, ceilingHeight: DEFAULT_CEILING_HEIGHT };
    const mechs: import("../src/generators/core/types.js").WallMechanism[] = [];
    const built = buildTileAssembly(
      {
        cell: {
          tile: [3, 3],
          isFloor: true,
          isBlocked: false,
          virtualNodeId: 21,
          kind: "spur",
          roomId: null,
          walls: { N: true, E: true, S: false, W: true },
        },
        playArea: makeRectMask(4, 4),
        virtualCoord: [3, 3],
        backboneIndex: null,
        doorwayArches: ["S"],
        addMechanism: (m) => mechs.push(m),
        forcedDecoration: {
          cornerStyle: "stone_quoin",
          wallKits: { N: "cliff_parapet", E: "cliff_parapet", S: "irregular_stones", W: "irregular_stones" },
          romanLabel: null,
          floorKit: "flagstone",
          ceilingKit: "slab",
          roomCornerPillar: false,
        },
      },
      42,
      tf,
      mats
    );
    const balconies = built.vistaPortals.filter((p) => p.kind === "balcony");
    expect(balconies).toHaveLength(2);
    // Corner balcony faces share the exact same motifSeed & balcony_door gateKey
    expect(balconies[0]!.motifSeed).toBe(balconies[1]!.motifSeed);
    expect(balconies[0]!.gateKey).toBe("balcony_door:21");
    expect(balconies[1]!.gateKey).toBe("balcony_door:21");
    expect(balconies.every((p) => p.isOuterPerimeter)).toBe(true);
    // Balcony archway automatically emits the solid counterweighted oak-and-iron shutter mechanism with physical closure
    const door = mechs.find((m) => m.kind === "balcony_door");
    expect(door).toBeDefined();
    expect(door!.key).toBe("balcony_door:21");
    expect(door!.closures?.length).toBe(1);
    expect(built.contacts?.faces.N?.opening).toBeUndefined();
    expect(built.contacts?.faces.E?.opening).toBeUndefined();
    expect(built.contacts?.faces.N?.boxes.some((b) => b.material === "iron")).toBe(true);
    expect(built.contacts?.faces.E?.boxes.some((b) => b.material === "iron")).toBe(true);
    disposeOwnedGeometries(built.group);
    mats.dispose();
  });

  it("drives a solid 3-act Mid-Dungeon Open-Air Vista Lift from Floor 1 to anchored Floor 2", async () => {
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const reconciler = new TileReconciler(physics, mats);
    const rig = new OpenAirLiftRig();

    try {
      const floor1 = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5), 42, "dungeon");
      expect(floor1.depth).toBe(1);
      const fin = floor1.steerToFinalRoom();
      expect(fin).not.toBeNull();

      const fp = floor1.getDepthLiftFootprint()!;
      expect(fp).not.toBeNull();
      expect(fp.wide).toBe(true);
      const brake = floor1.getDepthLiftBrakePlacement()!;
      expect(brake).not.toBeNull();
      expect(floor1.isDepthLift(brake.nodeId)).toBe(true);

      // Mounting the Depth Lift Chamber emits the tactile iron brake mechanism & toggleable oak lift deck
      reconciler.sync(floor1, brake.nodeId);
      expect(reconciler.mechanisms.some((m) => m.kind === "brake" && m.key === `depth_lift:${brake.nodeId}`)).toBe(true);
      reconciler.setLiftDeckVisible(false);
      let hiddenDecks = 0;
      reconciler.root.traverse((o) => {
        if (o.userData.isLiftDeck && !o.visible) hiddenDecks++;
      });
      expect(hiddenDecks).toBeGreaterThanOrEqual(4);
      reconciler.setLiftDeckVisible(true);

      // Floor 2 anchors onto the EXACT physical footprint & player tile (zero VR teleportation!)
      const playerTile = floor1.session.getNodes()[brake.nodeId]!.tile;
      const floor2 = floor1.createNextFloor(brake.nodeId);
      expect(floor2.depth).toBe(2);
      expect(floor2.liftRoom?.origin).toEqual(fp.origin);
      expect(floor2.startTile).toEqual(playerTile);
      expect(checkFloorPlan(floor2.session.toFloorPlanGraph(), "box").valid).toBe(true);

      // Verify 3-act OpenAirLiftRig progression: solid departure -> open 360° vista -> solid landing
      rig.start(fp.center, 0, fp.span, floor1.transform.ceilingHeight, mats);
      const t0 = rig.update(0.1, false);
      expect(t0.vistaAlpha).toBe(0);
      expect(t0.upperCleared).toBe(false);
      expect(t0.showLowerFloor).toBe(false);

      // Mid-ride holds safely in the open chasm if Floor 2 isn't warmed up yet
      let mid = t0;
      for (let i = 0; i < 120; i++) mid = rig.update(0.08, false);
      expect(mid.upperCleared).toBe(true);
      expect(mid.vistaAlpha).toBeGreaterThan(0.95);
      expect(mid.showLowerFloor).toBe(false);
      expect(mid.finished).toBe(false);

      // Once Floor 2 is ready, vista seals cleanly behind lower throat before Floor 2 glides to y = 0
      let sawLowerGlide = false;
      let arrivalCues = 0;
      let maxHorizTravel = 0;
      let last = mid;
      for (let i = 0; i < 120 && !last.finished; i++) {
        last = rig.update(0.08, true);
        maxHorizTravel = Math.max(maxHorizTravel, Math.abs(last.dioramaPos.z - CABLEWAY_UPPER_FLOOR.z));
        if (last.showLowerFloor && !last.finished) {
          sawLowerGlide = true;
          expect(last.vistaAlpha).toBeLessThan(0.35);
        }
        if (last.arrivalCue) arrivalCues++;
      }
      expect(maxHorizTravel).toBeGreaterThan(15);
      expect(sawLowerGlide).toBe(true);
      expect(arrivalCues).toBe(1);
      expect(last.finished).toBe(true);
      expect(last.remainingM).toBe(0);
      expect(last.dioramaPos.distanceTo(CABLEWAY_LOWER_FLOOR)).toBeLessThan(1e-4);
      expect(last.vistaAlpha).toBe(0);
    } finally {
      rig.stop();
      reconciler.clear();
      mats.dispose();
    }
  });

  it("guarantees a collision-free 3D flight corridor along the entire Quarry Cableway spline", () => {
    const geos = buildSunkenCisternGeometries();
    try {
      const pos = geos.masonry.getAttribute("position");
      const samples: THREE.Vector3[] = [];
      for (let i = 0; i <= 60; i++) {
        samples.push(sampleCablewayPosition(i / 60));
      }

      const v0 = new THREE.Vector3();
      const v1 = new THREE.Vector3();
      const v2 = new THREE.Vector3();
      const triBox = new THREE.Box3();
      const hullBox = new THREE.Box3();
      // Full passenger lift envelope: +-1.45 m horizontal (covers 1.0 m deck + generous margin), y in [-0.25, +2.05] m
      const halfXZ = 1.45;
      let worstHit: { t: number; center: number[]; pos: number[] } | null = null;

      for (let i = 0; i + 2 < pos.count; i += 3) {
        v0.fromBufferAttribute(pos, i);
        v1.fromBufferAttribute(pos, i + 1);
        v2.fromBufferAttribute(pos, i + 2);
        triBox.makeEmpty().expandByPoint(v0).expandByPoint(v1).expandByPoint(v2);

        for (let sIdx = 0; sIdx < samples.length; sIdx++) {
          const p = samples[sIdx]!;
          hullBox.min.set(p.x - halfXZ, p.y - 0.25, p.z - halfXZ);
          hullBox.max.set(p.x + halfXZ, p.y + 2.05, p.z + halfXZ);
          if (!triBox.intersectsBox(hullBox)) continue;
          // Precise triangle-box intersection check (eliminates false positives from large diagonal boxes)
          const tri = new THREE.Triangle(v0, v1, v2);
          if (hullBox.intersectsTriangle(tri)) {
            worstHit = {
              t: +(sIdx / 60).toFixed(3),
              center: [
                +((v0.x + v1.x + v2.x) / 3).toFixed(2),
                +((v0.y + v1.y + v2.y) / 3).toFixed(2),
                +((v0.z + v1.z + v2.z) / 3).toFixed(2),
              ],
              pos: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)],
            };
            break;
          }
        }
        if (worstHit) break;
      }

      expect(
        worstHit,
        `Sunken Cistern geometry intrudes into Quarry Cableway corridor: ${JSON.stringify(worstHit)}`
      ).toBeNull();
    } finally {
      geos.dispose();
    }
  });
});
