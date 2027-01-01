import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { checkFloorPlan, makeRectMask } from "@vision-spaces/engine";
import { DESKTOP_ROOM_PRESETS, fitPlayAreaFromPreset } from "../src/core/playArea.js";
import { DEFAULT_CEILING_HEIGHT } from "../src/core/types.js";
import { ensureGeneratorsRegistered } from "../src/generators/index.js";
import { disposeOwnedGeometries } from "../src/generators/core/uvTools.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { buildTileAssembly, resolveTileCeilingHeight } from "../src/graphics/tileBuilder.js";
import { liftLanding } from "../src/graphics/biomeGrammar.js";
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
import { MechanismSystem } from "../src/world/mechanismSystem.js";
import { poseMechanisms } from "../src/generators/core/mechanismPose.js";
import { findCoplanarOverlaps } from "./coplanarCheck.js";

function makePortal(key: string, x: number, z: number, kind: WorldVistaPortal["kind"] = "window"): WorldVistaPortal {
  return {
    key,
    kind,
    worldPos: new THREE.Vector3(x, 1.3, z),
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
    expect(vista.audioPosition).toBeNull();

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
    const dioramaMeshes: THREE.Mesh[] = [];
    slot0.children[2]!.traverse(node => { if (node instanceof THREE.Mesh) dioramaMeshes.push(node); });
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
      makePortal("near_b", 0.5, 0, "balcony"),
      makePortal("far_c", 2.0, 0),
    ];
    vista.update(1 / 60, portals, new THREE.Vector2(0, 0), 0.5);
    expect(vista.activePortals).toBe(2);
    expect(vista.proximity).toBe(1);
    expect(vista.audioPosition).toBe(portals[0]!.worldPos);
    vista.update(1 / 60, portals, new THREE.Vector2(0.5, 0), 0.5);
    expect(vista.audioPosition).toBe(portals[1]!.worldPos);

    // Moving past 1.4s culls all portals cleanly (zero active draws)
    vista.update(1 / 60, portals, new THREE.Vector2(5, 5), 0.5);
    expect(vista.activePortals).toBe(0);
    expect(vista.proximity).toBe(0);
    expect(vista.audioPosition).toBeNull();

    // Open 360 mode activates slot 0 without stencil clipping
    vista.setOpenMode(true, new THREE.Vector3(0, 0, 0), 0.5, 0.85, -2);
    expect(vista.activePortals).toBe(1);
    expect(vista.audioPosition).toBeNull();
    expect(vista.proximity).toBeCloseTo(0.85, 4);

    vista.setOpenMode(false);
    expect(vista.activePortals).toBe(0);
    vista.dispose();
  });

  it("emits barred quarry_window VistaPortalAnchor cleanly without opening perimeter physics or floor/ceiling portals", () => {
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
          floorKit: "iron_grate",
          ceilingKit: "shaft",
          roomCornerPillar: false,
        },
      },
      42,
      tf,
      mats
    );
    expect(built.vistaPortals).toHaveLength(1);
    const winPortal = built.vistaPortals[0]!;
    expect(winPortal.kind).toBe("window");
    expect(winPortal.isOuterPerimeter).toBe(true);
    expect(winPortal.width).toBeGreaterThan(0.15);
    expect(winPortal.height).toBeGreaterThan(0.5);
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
    // Step to SE tile of 3x2 Lab where quarry_window lives
    const seNode = labDir.session.getNodes().find((n) => n.virtualCoord[0] === 2 && n.virtualCoord[1] === 0)!;
    reconciler.sync(labDir, seNode.id);
    expect(reconciler.vistaPortals.some((p) => p.kind === "window")).toBe(true);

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
    const mechs: import("../src/generators/core/types.js").MechanismPart[] = [];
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

      // Mid-ride holds safely under 100% post-hatch blackout inside the deep dark shaft if Floor 2 isn't ready yet!
      let mid = t0;
      for (let i = 0; i < 200; i++) mid = rig.update(0.08, false);
      expect(mid.upperCleared).toBe(true);
      expect(mid.vistaAlpha).toBe(0);
      expect(mid.blackout).toBe(1);
      expect(mid.hatchOpen).toBe(0);
      expect(mid.showLowerFloor).toBe(false);
      expect(mid.finished).toBe(false);

      // Verify liftLanding wall height stays strictly below the Gatehouse dock apron across ALL ceilings
      for (const ceilH of [1.9, 2.2, 2.6, 3.0]) {
        expect(resolveTileCeilingHeight(ceilH, "room", liftLanding.extraHeight)).toBeLessThanOrEqual(3.4);
      }

      // Verify full deep-shaft arrival: open hatch on approach -> close overhead -> 100% blackout ->
      // mount Floor 2 strictly under 100% blackout -> fade open cleanly with arrival chime!
      const checkRig = new OpenAirLiftRig();
      checkRig.start(fp.center, 0, fp.span, floor1.transform.ceilingHeight, mats);
      let sawHatchWideOpen = false;
      let sawBrightEntry = false;
      let sawMountedUnderBlackout = false;
      let hatchClosedCues = 0;
      let arrivalCues = 0;
      let maxHorizTravel = 0;
      let last = checkRig.update(0.01, true);
      for (let i = 0; i < 220 && !last.finished; i++) {
        last = checkRig.update(0.08, true);
        maxHorizTravel = Math.max(maxHorizTravel, Math.abs(last.dioramaPos.z - CABLEWAY_UPPER_FLOOR.z));
        if (last.hatchOpen > 0.98) sawHatchWideOpen = true;
        if (last.progress >= 0.70 && last.progress <= 0.78 && last.vistaAlpha > 0.95) sawBrightEntry = true;
        if (last.hatchClosedCue) hatchClosedCues++;
        if (last.showLowerFloor && !sawMountedUnderBlackout) {
          expect(last.blackout).toBeGreaterThan(0.99);
          sawMountedUnderBlackout = true;
        }
        if (last.arrivalCue) arrivalCues++;
      }
      checkRig.stop();

      expect(maxHorizTravel).toBeGreaterThan(15);
      expect(sawHatchWideOpen).toBe(true);
      expect(sawBrightEntry).toBe(true);
      expect(sawMountedUnderBlackout).toBe(true);
      expect(hatchClosedCues).toBe(1);
      expect(arrivalCues).toBe(1);
      expect(last.finished).toBe(true);
      expect(last.remainingM).toBe(0);
      expect(last.dioramaPos.distanceTo(CABLEWAY_LOWER_FLOOR)).toBeLessThan(1e-4);
      expect(last.vistaAlpha).toBe(0);
      expect(last.blackout).toBe(0);
      expect(last.hatchOpen).toBe(0);
    } finally {
      rig.stop();
      reconciler.clear();
      mats.dispose();
    }
  });

  it("guarantees a collision-free 3D flight corridor along the entire Quarry Cableway spline (diorama + rig collar)", () => {
    const geos = buildSunkenCisternGeometries();
    const mats = new MaterialLibrary(undefined, 128);
    const rig = new OpenAirLiftRig();
    try {
      const pos = geos.masonry.getAttribute("position");
      const samples: THREE.Vector3[] = [];
      for (let i = 0; i <= 80; i++) {
        samples.push(sampleCablewayPosition(i / 80));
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
              t: +(sIdx / 80).toFixed(3),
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

      // Also verify BOTH OpenAirLiftRig's upper collar AND lower dock apron + animated overhead hatch
      // NEVER intersect the passenger/trolley hull (`[-0.49, 0.49] x [0.01, 2.46]`) at ANY time t in [0, 1]!
      rig.start(new THREE.Vector3(0, 0, 0), 0, 1.0, DEFAULT_CEILING_HEIGHT, mats);
      const rigHardware = [rig.root.children[1]!, rig.root.children[2]!]; // upperCollarGroup + lowerDockGroup (incl. hatch!)
      const cageHull = new THREE.Box3(
        new THREE.Vector3(-0.49, 0.01, -0.49),
        new THREE.Vector3(0.49, 2.46, 0.49)
      );
      let rigHit: { t: number; part: string; box: number[] } | null = null;
      const dt = rig.duration / 80;
      for (let step = 0; step <= 80; step++) {
        if (step > 0) rig.update(dt, true);
        rig.root.updateMatrixWorld(true);
        for (let hi = 0; hi < rigHardware.length && !rigHit; hi++) {
          const grp = rigHardware[hi]!;
          if (!grp.visible) continue;
          grp.traverse((obj) => {
            if (rigHit || !(obj instanceof THREE.Mesh)) return;
            const g = obj.geometry;
            const pAttr = g.getAttribute("position");
            const idx = g.index;
            const triCount = idx ? idx.count / 3 : pAttr.count / 3;
            for (let ti = 0; ti < triCount; ti++) {
              const i0 = idx ? idx.getX(ti * 3) : ti * 3;
              const i1 = idx ? idx.getX(ti * 3 + 1) : ti * 3 + 1;
              const i2 = idx ? idx.getX(ti * 3 + 2) : ti * 3 + 2;
              v0.fromBufferAttribute(pAttr, i0).applyMatrix4(obj.matrixWorld);
              v1.fromBufferAttribute(pAttr, i1).applyMatrix4(obj.matrixWorld);
              v2.fromBufferAttribute(pAttr, i2).applyMatrix4(obj.matrixWorld);
              if (cageHull.intersectsTriangle(new THREE.Triangle(v0, v1, v2))) {
                rigHit = {
                  t: +(step / 80).toFixed(3),
                  part: hi === 0 ? "upperCollar" : "lowerDock/hatch",
                  box: [+v0.x.toFixed(2), +v0.y.toFixed(2), +v0.z.toFixed(2)],
                };
                break;
              }
            }
          });
        }
        if (rigHit) break;
      }
      expect(
        rigHit,
        `OpenAirLiftRig hardware intrudes into passenger/trolley hull: ${JSON.stringify(rigHit)}`
      ).toBeNull();

      // Verify subterranean doorway occluder blocks horizontal corridor rays inside the deep shaft (t = 0.78)
      // while leaving upward shaft rays unobstructed until the closing hatch seals overhead!
      rig.start(new THREE.Vector3(0, 0, 0), 0, 1.0, DEFAULT_CEILING_HEIGHT, mats);
      const t78 = rig.update(rig.duration * 0.78, true);
      expect(t78.vistaAlpha).toBeGreaterThan(0.95);
      rig.root.updateMatrixWorld(true);
      const lowerDock = rig.root.children[2]!;
      const occluderMeshes: THREE.Mesh[] = [];
      lowerDock.traverse((o) => {
        if (o instanceof THREE.Mesh && o.renderOrder === 1) occluderMeshes.push(o);
      });
      expect(occluderMeshes.length).toBeGreaterThan(0);
      const ray = new THREE.Raycaster();
      for (const dir of [
        new THREE.Vector3(1, 0, 0),
        new THREE.Vector3(-1, 0, 0),
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(0, 0, -1),
      ]) {
        ray.set(new THREE.Vector3(0, 1.2, 0), dir);
        const hits = ray.intersectObjects(occluderMeshes, false);
        expect(hits.length, `Missing subterranean black occluder along ${dir.toArray()}`).toBeGreaterThan(0);
        expect(hits[0]!.distance).toBeLessThan(2.3);
      }
      // Straight-up ray through the open shaft must NOT hit the occluder ceiling ring
      ray.set(new THREE.Vector3(0, 1.2, 0), new THREE.Vector3(0, 1, 0));
      expect(ray.intersectObjects(occluderMeshes, false)).toHaveLength(0);

      // Verify zero visible coplanar Z-fighting across the Quarry Cableway stations (Upper Bastion + Lower Gatehouse)
      const mesh = new THREE.Mesh(geos.masonry, new THREE.MeshBasicMaterial());
      const zFight = findCoplanarOverlaps(mesh, {
        distTol: 0.002,
        minArea: 0.005,
        ignoreTri: (t) =>
          Math.abs(t.cx) > 6.0 || t.cy < 2.0 || t.cy > 28.0 || t.cz < -3.0 || t.cz > 28.5,
      });
      expect(
        zFight.hitCount,
        `Quarry Cableway masonry has coplanar Z-fighting: ${JSON.stringify(zFight.worst)}`
      ).toBe(0);
    } finally {
      rig.stop();
      mats.dispose();
      geos.dispose();
    }
  });

  it("keeps balcony_door interactive in VR & desktop from both sides at progress=1 and animates counterweight auto-close with sound & clearance", async () => {
    ensureGeneratorsRegistered();
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const tf = { width: 4, height: 4, tileSize: 0.5, ceilingHeight: DEFAULT_CEILING_HEIGHT };
    const director = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5), 42, "lab");
    const balconyNodeId = director.startNodeId;
    const entryNodeId = director.session.getNeighbors(balconyNodeId)[0]!;
    const mechs: import("../src/generators/core/types.js").MechanismPart[] = [];
    const built = buildTileAssembly(
      {
        cell: {
          tile: [0, 0],
          isFloor: true,
          isBlocked: false,
          virtualNodeId: balconyNodeId,
          kind: "spur",
          roomId: null,
          walls: { N: true, E: true, S: false, W: true },
        },
        playArea: makeRectMask(4, 4),
        virtualCoord: [0, 0],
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
    const door = mechs.find((m) => m.kind === "balcony_door")!;
    expect(door).toBeDefined();

    // Verify geometry stays above floor at pose=0 and pull-ring hangs in easy reach at pose=1
    poseMechanisms(door.root, 0);
    door.root.updateMatrixWorld(true);
    const closedBox = new THREE.Box3().setFromObject(door.root);
    expect(closedBox.min.y).toBeGreaterThanOrEqual(-0.02);
    poseMechanisms(door.root, 1);
    door.root.updateMatrixWorld(true);
    const openBox = new THREE.Box3().setFromObject(door.root);
    expect(openBox.min.y).toBeGreaterThan(1.42);
    expect(openBox.min.y).toBeLessThan(1.66);
    poseMechanisms(door.root, 0);

    const sound = {
      playGrabPop: vi.fn(),
      startTravel: vi.fn(),
      playLatch: vi.fn(),
      playSlam: vi.fn(),
      playContact: vi.fn(),
      playImpact: vi.fn(),
    } as unknown as import("../src/audio/soundEngine.js").SoundEngine;
    const haptics = vi.fn();
    const walls = new MechanismSystem(physics);
    door.root.updateMatrixWorld(true);
    const doorWorld = door.root.getWorldPosition(new THREE.Vector3());
    const fog = new THREE.Vector2(doorWorld.x, doorWorld.z);
    const effects = { sound, pulse: () => haptics, reward: vi.fn(), load: () => 0, loose: () => [], touching: () => Infinity, dust: vi.fn(), extract: vi.fn(), detach: vi.fn() };

    const stepVr = (
      activeNode: number,
      localHand: THREE.Vector3,
      gripDown: boolean,
      gripPressed: boolean,
      localHead = new THREE.Vector3(0, 0.5, 0.35),
      dt = 1 / 60
    ) => {
      door.root.updateMatrixWorld(true);
      const handPos = door.root.localToWorld(localHand.clone());
      const headPos = door.root.localToWorld(localHead.clone());
      const input: import("../src/core/types.js").FrameInput = {
        headPos,
        headQuat: new THREE.Quaternion(),
        lanternTargetPos: headPos.clone(),
        leftHandPos: null,
        rightHandPos: handPos,
        leftHand: undefined,
        rightHand: {
          pos: handPos,
          quat: new THREE.Quaternion(),
          aimDir: new THREE.Vector3(0, 0, -1),
          gripDown,
          gripPressed,
          gripReleased: false,
          triggerDown: false,
          triggerPressed: false,
          triggerReleased: false,
          linearVel: new THREE.Vector3(),
        },
        uiRaycaster: new THREE.Raycaster(),
        uiTriggerDown: false,
        uiTriggerPressed: false,
        uiTriggerReleased: false,
        stickX: 0,
        stickY: 0,
      };
      return walls.update(dt, [door], director, activeNode, input, { right: input.rightHand }, fog, [], effects);
    };

    const stepDesktop = (
      activeNode: number,
      localEye: THREE.Vector3,
      localTarget: THREE.Vector3,
      gripDown: boolean,
      gripPressed: boolean,
      dt = 1 / 60
    ) => {
      door.root.updateMatrixWorld(true);
      const headPos = door.root.localToWorld(localEye.clone());
      const targetWorld = door.root.localToWorld(localTarget.clone());
      const aimDir = targetWorld.sub(headPos).normalize();
      const input: import("../src/core/types.js").FrameInput = {
        headPos,
        headQuat: new THREE.Quaternion(),
        lanternTargetPos: headPos.clone(),
        leftHandPos: null,
        rightHandPos: null,
        leftHand: undefined,
        rightHand: {
          pos: headPos.clone(),
          quat: new THREE.Quaternion(),
          aimDir,
          gripDown,
          gripPressed,
          gripReleased: false,
          triggerDown: false,
          triggerPressed: false,
          triggerReleased: false,
          linearVel: new THREE.Vector3(),
        },
        uiRaycaster: new THREE.Raycaster(),
        uiTriggerDown: false,
        uiTriggerPressed: false,
        uiTriggerReleased: false,
        stickX: 0,
        stickY: 0,
      };
      return walls.update(dt, [door], director, activeNode, input, { right: input.rightHand }, fog, [], effects);
    };

    try {
      // 1. VR open from corridor (+Z)
      stepVr(entryNodeId, new THREE.Vector3(0, -0.10, 0.05), true, true);
      for (let i = 1; i <= 12; i++) {
        stepVr(entryNodeId, new THREE.Vector3(0, -0.10 + (0.38 * i) / 12, 0.05), true, false);
      }
      expect(director.mechanismProgress.get(door.key)).toBe(1);
      stepVr(entryNodeId, new THREE.Vector3(0, 0.28, 0.05), false, false);

      // 2. VR close from progress=1 INSIDE balcony (-Z) by grabbing the hanging pull-ring and pulling down
      stepVr(balconyNodeId, new THREE.Vector3(0.14, 0.54, -0.05), true, true, new THREE.Vector3(0, 0.5, -0.25));
      for (let i = 1; i <= 14; i++) {
        stepVr(balconyNodeId, new THREE.Vector3(0.14, 0.54 - (0.42 * i) / 14, -0.05), true, false, new THREE.Vector3(0, 0.5, -0.25));
      }
      expect(director.mechanismProgress.get(door.key)).toBe(0);
      stepVr(balconyNodeId, new THREE.Vector3(0.14, 0.12, -0.05), false, false, new THREE.Vector3(0, 0.5, -0.25));

      // 3. Desktop open from inside balcony (-Z) and toggle shut back to 0 from corridor (+Z)
      stepDesktop(balconyNodeId, new THREE.Vector3(0, 0.4, -0.25), new THREE.Vector3(0, -0.12, 0), true, true);
      for (let i = 0; i < 45; i++) {
        stepDesktop(balconyNodeId, new THREE.Vector3(0, 0.4, -0.25), new THREE.Vector3(0, -0.12, 0), true, false);
      }
      expect(director.mechanismProgress.get(door.key)).toBe(1);
      stepDesktop(balconyNodeId, new THREE.Vector3(0, 0.4, -0.25), new THREE.Vector3(0, 0.54, 0), false, false);

      stepDesktop(entryNodeId, new THREE.Vector3(0, 0.5, 0.35), new THREE.Vector3(0.14, 0.54, 0), true, true);
      for (let i = 0; i < 45; i++) {
        stepDesktop(entryNodeId, new THREE.Vector3(0, 0.5, 0.35), new THREE.Vector3(0.14, 0.54, 0), true, false);
      }
      expect(director.mechanismProgress.get(door.key)).toBe(0);
      stepDesktop(entryNodeId, new THREE.Vector3(0, 0.5, 0.35), new THREE.Vector3(0.14, 0.54, 0), false, false);

      // 4. Counterweight animated auto-close respects clearance, animates smoothly, plays slam impacts, & yields to manual catch
      director.mechanismProgress.set(door.key, 1);
      director.autoClosingDoors.add(door.key);
      // Head standing inside doorway clearance pauses auto-close
      stepVr(entryNodeId, new THREE.Vector3(0, 0.5, 0.45), false, false, new THREE.Vector3(0, 0.3, 0.0));
      expect(director.mechanismProgress.get(door.key)).toBe(1);

      // Once clear, smoothly descends partway
      (sound.playContact as ReturnType<typeof vi.fn>).mockClear();
      (sound.playImpact as ReturnType<typeof vi.fn>).mockClear();
      for (let i = 0; i < 5; i++) {
        stepVr(entryNodeId, new THREE.Vector3(0, 0.5, 0.45), false, false, new THREE.Vector3(0, 0.5, 0.45));
      }
      const mid = director.mechanismProgress.get(door.key)!;
      expect(mid).toBeGreaterThan(0.1);
      expect(mid).toBeLessThan(0.95);
      expect(sound.playContact).toHaveBeenCalled();

      // Catching it mid-descent cancels auto-close immediately
      const ringY = -0.22 + mid * 0.76;
      stepVr(entryNodeId, new THREE.Vector3(0.14, ringY, 0.05), true, true, new THREE.Vector3(0, 0.5, 0.35));
      expect(director.autoClosingDoors.has(door.key)).toBe(false);
      stepVr(entryNodeId, new THREE.Vector3(0.14, ringY, 0.05), false, false, new THREE.Vector3(0, 0.5, 0.35));

      // Re-triggering auto-close finishes smoothly to 0 and fires heavy wood + iron slam impacts
      director.autoClosingDoors.add(door.key);
      for (let i = 0; i < 30; i++) {
        stepVr(entryNodeId, new THREE.Vector3(0, 0.5, 0.45), false, false, new THREE.Vector3(0, 0.5, 0.45));
      }
      expect(director.mechanismProgress.get(door.key)).toBe(0);
      expect(director.autoClosingDoors.has(door.key)).toBe(false);
      const pos = (door.grip ?? door.root).getWorldPosition(new THREE.Vector3());
      expect(sound.playImpact).toHaveBeenCalledWith("wood", "stone", expect.any(Number), { pos });
      expect(sound.playImpact).toHaveBeenCalledWith("iron", "stone", expect.any(Number), { pos });
    } finally {
      walls.reset();
      disposeOwnedGeometries(built.group);
      mats.dispose();
    }
  });
});
