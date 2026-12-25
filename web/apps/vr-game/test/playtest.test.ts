import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { checkFloorPlan, d1, tileKey } from "@vision-spaces/engine";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { loadDebugConfig, nextBiomeOverride } from "../src/core/debugConfig.js";
import {
  DESKTOP_ROOM_PRESETS,
  fitPlayAreaFromPolygon,
  fitPlayAreaFromPreset,
} from "../src/core/playArea.js";
import { gridToWorld } from "../src/core/types.js";
import { MAX_CORNER_SAFE_RECESS_SUM, WALL_KIT_REGISTRY } from "../src/graphics/wallKits.js";
import { LanternRig } from "../src/physics/lanternRig.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import { computeNodeDecoration, selectBiome, toRomanNumeral } from "../src/world/nodeMetadata.js";
import { ProgressionGuard, slideDesktopPosition } from "../src/world/progressionGuard.js";

function createMockSound() {
  return {
    unlock: vi.fn(),
    setDungeonAmbience: vi.fn(),
    playLanternClank: vi.fn(),
    playUiClick: vi.fn(),
    playElevatorDescent: vi.fn(),
  } as unknown as SoundEngine & { playLanternClank: ReturnType<typeof vi.fn> };
}

describe("Impossible Descent — Automated Headless Playtest", () => {
  it("discretizes all desktop presets & arbitrary XR boundary polygons cleanly at 50cm and 75cm", () => {
    for (const preset of DESKTOP_ROOM_PRESETS) {
      const fit50 = fitPlayAreaFromPreset(preset, 0.5);
      const dir = new DungeonDirector(fit50, 42);
      expect(dir.capabilities.dominantSccSize, `${preset.id} @ 50cm SCC`).toBeGreaterThan(0);
      expect(checkFloorPlan(dir.session.toFloorPlanGraph(), "box").valid, `${preset.id} V_box`).toBe(true);
      expect(checkFloorPlan(dir.session.toFloorPlanGraph(), "occ").valid, `${preset.id} V_occ`).toBe(true);
    }

    // Custom non-convex WebXR tracking polygon (3.8m x 3.6m with a furniture notch)
    const xrPoly: [number, number][] = [
      [-1.9, 1.8],
      [1.9, 1.8],
      [1.9, -0.7],
      [0.7, -0.7],
      [0.7, -1.8],
      [-1.9, -1.8],
    ];
    const xrFit = fitPlayAreaFromPolygon(xrPoly, 0.5);
    expect(xrFit.mask.blocked.length).toBeGreaterThan(0);
    const xrDir = new DungeonDirector(xrFit, 99);
    expect(xrDir.capabilities.dominantSccSize).toBeGreaterThan(0);
    expect(checkFloorPlan(xrDir.session.toFloorPlanGraph(), "box").valid).toBe(true);

    // 75cm tiles on Large preset (4.2 x 3.6m -> 5 x 4)
    const large75 = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[2]!, 0.75);
    expect(large75.mask.width).toBeGreaterThanOrEqual(5);
    expect(large75.mask.height).toBeGreaterThanOrEqual(4);
  });

  it("drives Rapier3D lantern physically against a stone wall without tunneling and fires clank impulse", async () => {
    const physics = await PhysicsWorld.create();
    const sound = createMockSound();
    const haptics: number[] = [];

    const lantern = new LanternRig(
      physics,
      sound,
      new THREE.MeshStandardMaterial(),
      new THREE.MeshStandardMaterial(),
      0.5
    );
    lantern.setHapticCallback((s) => haptics.push(s));

    // Place a solid stone wall collider at x = +0.25 (matching a 50cm tile East wall)
    physics.setTileColliders("0,0", [
      {
        center: new THREE.Vector3(0.29, 1.15, 0),
        halfExtents: new THREE.Vector3(0.04, 1.15, 0.25),
      },
    ]);

    lantern.teleport(new THREE.Vector3(0.0, 1.15, 0.0));

    // Push the hand target straight through the wall to x = +0.45 over 45 frames (90 Hz)
    const desired = new THREE.Vector3(0.45, 1.15, 0.0);
    for (let f = 0; f < 45; f++) {
      lantern.updateTarget(desired, 1 / 90);
      physics.step(1 / 90);
      lantern.syncVisual();
    }

    const finalPos = lantern.getWorldPosition();
    // Lantern cylinder radius is 0.062, wall inner face is at x = 0.25 -> must stop near <= 0.21
    expect(finalPos.x).toBeLessThan(0.23);
    expect(lantern.getHandLagDistance()).toBeGreaterThan(0.18);
    expect(sound.playLanternClank).toHaveBeenCalled();
    expect(haptics.length).toBeGreaterThan(0);
  });

  it("simulates linear walking, backtracking, infinite streaming, off-path beacon, head blackout, and final steering", () => {
    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5); // 3.2 x 3.2 m -> 6x6 @ 50cm
    const director = new DungeonDirector(fit, 17);
    const guard = new ProgressionGuard();
    guard.reset(director.startNodeId, director.transform.tileSize);

    const nodes = () => director.session.getNodes();
    const tl = () => director.session.getTimeline();

    // 1. Walk linearly forward for 22 timeline steps, verifying ProgressionGuard advances cleanly
    let stepsWalked = 0;
    for (let i = 1; i < Math.min(23, tl().length); i++) {
      const targetNodeId = tl()[i]!;
      const curNode = nodes()[guard.getActiveNodeId()]!;
      const nxtNode = nodes()[targetNodeId]!;
      if (d1(curNode.tile, nxtNode.tile) !== 1) continue;

      const worldPos = gridToWorld(nxtNode.tile, director.transform, 1.2);
      const headPos = new THREE.Vector3(worldPos.x, 1.62, worldPos.z);
      const res = guard.update(director, headPos, worldPos, 1 / 60);
      expect(res.activeNodeChanged).toBe(true);
      expect(res.activeNodeId).toBe(targetNodeId);
      expect(res.lanternOffPath).toBe(false);
      expect(res.headOutOfBounds).toBe(false);
      stepsWalked++;
    }
    expect(stepsWalked).toBeGreaterThanOrEqual(15);

    // Confirm infinite streaming maintained exact V_box = V_occ validity
    const fpAfterWalk = director.session.toFloorPlanGraph();
    expect(checkFloorPlan(fpAfterWalk, "box").valid).toBe(true);
    expect(checkFloorPlan(fpAfterWalk, "occ").valid).toBe(true);

    // 2. Backtrack 3 steps and confirm exact node decoration persistence
    const visitedId = guard.getActiveNodeId();
    const visBefore = director.getVisibleWorld(visitedId);
    const curCellBefore = visBefore.cells.find((c) => c.virtualNodeId === visitedId)!;
    const decoBefore = computeNodeDecoration(
      director.worldSeed,
      visitedId,
      curCellBefore.kind!,
      nodes()[visitedId]!.backboneIndex,
      curCellBefore.walls
    );

    const nbrs = director.session.getNeighbors(visitedId);
    const backId = nbrs[0]!;
    const backPos = gridToWorld(nodes()[backId]!.tile, director.transform, 1.2);
    const backRes = guard.update(director, new THREE.Vector3(backPos.x, 1.62, backPos.z), backPos, 1 / 60);
    expect(backRes.activeNodeId).toBe(backId);

    // Step forward again to visitedId
    const fwdPos = gridToWorld(nodes()[visitedId]!.tile, director.transform, 1.2);
    const fwdRes = guard.update(director, new THREE.Vector3(fwdPos.x, 1.62, fwdPos.z), fwdPos, 1 / 60);
    expect(fwdRes.activeNodeId).toBe(visitedId);

    const visAfter = director.getVisibleWorld(visitedId);
    const curCellAfter = visAfter.cells.find((c) => c.virtualNodeId === visitedId)!;
    const decoAfter = computeNodeDecoration(
      director.worldSeed,
      visitedId,
      curCellAfter.kind!,
      nodes()[visitedId]!.backboneIndex,
      curCellAfter.walls
    );
    expect(decoAfter).toEqual(decoBefore);

    // 3. Test off-path lantern detection + glowing return beacon
    const farOffPath = new THREE.Vector3(9.5, 1.2, 9.5);
    const offRes = guard.update(director, new THREE.Vector3(fwdPos.x, 1.62, fwdPos.z), farOffPath, 1 / 60);
    expect(offRes.lanternOffPath).toBe(true);
    expect(offRes.activeNodeId).toBe(visitedId); // progression frozen!
    expect(guard.beaconGroup.visible).toBe(true);

    // 4. Test head-in-wall / out-of-bounds fade-to-black blackout
    let alpha = 0;
    const outHead = new THREE.Vector3(9.5, 1.62, 9.5);
    for (let f = 0; f < 40; f++) {
      const r = guard.update(director, outHead, fwdPos, 1 / 60);
      expect(r.headOutOfBounds).toBe(true);
      alpha = r.blackoutAlpha;
    }
    expect(alpha).toBeGreaterThan(0.95);
    expect(guard.blackoutSphere.visible).toBe(true);

    // Return head inside valid tile -> blackout clears smoothly
    for (let f = 0; f < 60; f++) {
      alpha = guard.update(director, new THREE.Vector3(fwdPos.x, 1.62, fwdPos.z), fwdPos, 1 / 60).blackoutAlpha;
    }
    expect(alpha).toBeLessThan(0.05);

    // 4b. Test Desktop wall-sliding prevents accidental wall clipping
    const curVis = director.getVisibleWorld(visitedId);
    const curCell = curVis.cells.find((c) => c.virtualNodeId === visitedId)!;
    if (curCell.walls.E) {
      const slid = slideDesktopPosition(director, visitedId, fwdPos.x, fwdPos.z, fwdPos.x + 0.4, fwdPos.z);
      expect(slid.x).toBe(fwdPos.x);
    }

    // 5. Steer into a verified 1-exit final chamber in <= 5 steps
    const fin = director.steerToFinalRoom();
    expect(fin).not.toBeNull();
    expect(fin!.stepsTaken).toBeLessThanOrEqual(5);
    expect(checkFloorPlan(director.session.toFloorPlanGraph(), "box").valid).toBe(true);

    // Sanity-check Roman numeral helper
    expect(toRomanNumeral(5)).toBe("V");
    expect(toRomanNumeral(15)).toBe("XV");
    expect(toRomanNumeral(40)).toBe("XL");
    // Avoid unused tileKey warning
    expect(tileKey([0, 0])).toBe("0,0");
  });

  it("enforces the r = 1 corner-safe recess envelope on all WallKitSpecs and coherent biome progression", () => {
    for (const [id, spec] of Object.entries(WALL_KIT_REGISTRY)) {
      expect(
        spec.recessHalfWidthRatio + spec.recessDepthRatio,
        `WallKit ${id} violates corner-safe recess bound`
      ).toBeLessThanOrEqual(MAX_CORNER_SAFE_RECESS_SUM + 1e-9);
      expect(
        spec.maxChestProtrusionRatio,
        `WallKit ${id} exceeds chest-height protrusion budget`
      ).toBeLessThanOrEqual(0.07 + 1e-9);
    }

    // Verify clean depth-based biome progression (far from +-3 transition windows)
    expect(selectBiome(42, 2, 2, "corridor")).toBe("hewn_crypt");
    expect(selectBiome(42, 25, 25, "corridor")).toBe("timber_catacombs");
    expect(selectBiome(42, 48, 48, "corridor")).toBe("mossy_cistern");
    expect(selectBiome(42, 75, 75, "corridor")).toBe("ancient_sanctum");

    // Rigid rooms always receive vaulted ceilings
    const roomDeco = computeNodeDecoration(42, 10, "room", null, {
      N: true,
      E: false,
      S: false,
      W: true,
    });
    expect(roomDeco.ceilingKit).toBe("room_vault");
  });

  it("supports DebugConfig URL params, biome override, kit showcase cycling, and jump helpers", () => {
    const cfg = loadDebugConfig("?debug=1&skip=1&biome=mossy_cistern&showcase=1&light=1");
    expect(cfg.debugMode).toBe(true);
    expect(cfg.skipElevator).toBe(true);
    expect(cfg.biomeOverride).toBe("mossy_cistern");
    expect(cfg.showcaseKits).toBe(true);
    expect(cfg.inspectorLight).toBe(true);
    expect(nextBiomeOverride("mossy_cistern")).toBe("ancient_sanctum");

    // Showcase mode visits all 6 wall kits across 6 consecutive corridor steps
    const seenKits = new Set<string>();
    for (let step = 0; step < 6; step++) {
      const deco = computeNodeDecoration(
        42,
        step,
        "corridor",
        step,
        { N: true, E: false, S: true, W: false },
        { biomeOverride: "mossy_cistern", showcaseKits: true }
      );
      expect(deco.biome).toBe("mossy_cistern");
      seenKits.add(deco.wallKits.N);
    }
    expect(seenKits.size).toBe(6);

    // Jump helpers advance, find next room, and find nearest spur cleanly
    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, 0.5);
    const dir = new DungeonDirector(fit, 42);
    const j10 = dir.findForwardStepNode(dir.startNodeId, 10);
    expect(j10).not.toBe(dir.startNodeId);
    const nextRoom = dir.findNextRoomNode(dir.startNodeId);
    expect(nextRoom).not.toBeNull();
    const spur = dir.findNearestSpurNode(dir.startNodeId);
    expect(spur).not.toBeNull();
  });
});
