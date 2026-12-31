import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { checkFloorPlan, d1, tileKey } from "@vision-spaces/engine";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import { loadDebugConfig } from "../src/core/debugConfig.js";
import {
  DESKTOP_ROOM_PRESETS,
  areBoundarySignaturesSameRoom,
  computeBoundarySignature,
  fitPlayAreaFromPolygon,
  fitPlayAreaFromPreset,
  fitPlayAreaManualGrid,
} from "../src/core/playArea.js";
import { PlaySpaceManager } from "../src/core/playSpaceStorage.js";
import { gridBasisXZ, gridToWorld, rotateLocalXZ, worldToTile } from "../src/core/types.js";
import type { AnchorPose, IXrAnchorService } from "../src/input/xrAnchorProvider.js";
import { buildSimulatedRoomPolygon, WebXrRuntime } from "../src/input/xrRuntime.js";
import type { XrInput } from "../src/input/xrInput.js";
import {
  applyMagneticAngleSnap,
  computeDragMove,
  computeDragRotate,
} from "../src/scenes/playSpaceHandles.js";
import { MultiTapTrigger } from "../src/ui/theme.js";
import { toRomanNumeral } from "../src/generators/core/uvTools.js";
import {
  computeNodeDecoration,
  SHOWCASE_WALL_SEQUENCE,
} from "../src/graphics/biomeGrammar.js";
import { FOG_FAR_RATIO, FOG_NEAR_RATIO, LightingRig } from "../src/graphics/lighting.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { listWallKits } from "../src/generators/core/registry.js";
import { QUARRY_SETBACK } from "../src/generators/core/masonryRelief.js";
import { ensureGeneratorsRegistered } from "../src/generators/index.js";
import * as tileBuilder from "../src/graphics/tileBuilder.js";
import { buildTileAssembly } from "../src/graphics/tileBuilder.js";
import { LanternRig } from "../src/physics/lanternRig.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { buildTileColliders } from "../src/physics/tileColliders.js";
import { computeElevatorTravelFraction, ElevatorRig } from "../src/scenes/elevatorRig.js";
import { DungeonContentPlanner } from "../src/world/contentPlanner.js";
import { gateKey } from "../src/generators/walls/passageGate.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import {
  HEAD_FADE_FULL,
  HEAD_FADE_START,
  ProgressionGuard,
  RETURN_MARKER_OUTSIDE_THRESHOLD,
  SEAM_HYSTERESIS,
  slideDesktopPosition,
} from "../src/world/progressionGuard.js";
import { layoutButtonRows } from "../src/ui/spatialPanel.js";
import { TileReconciler } from "../src/world/tileReconciler.js";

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
      expect(dir.startTile, `${preset.id} elevator anchored at (0,0)`).toEqual([0, 0]);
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

    // Manual grid override (used on Quest Passthrough / Stationary bounds fallback)
    const manual55 = fitPlayAreaManualGrid(5, 5, 0.5);
    expect(manual55.source).toBe("manual_grid");
    expect(manual55.originOffsetX).toBe(0);
    expect(manual55.originOffsetZ).toBe(0);
    const manualDir = new DungeonDirector(manual55, 42);
    expect(manualDir.capabilities.dominantSccSize).toBeGreaterThan(0);
    expect(manualDir.startTile).toEqual([0, 0]);
    expect(checkFloorPlan(manualDir.session.toFloorPlanGraph(), "box").valid).toBe(true);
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

    // Place a solid stone wall collider at x = +0.25 and floor collider at y = 0
    physics.setTileColliders("0,0", [
      {
        center: new THREE.Vector3(0.29, 1.15, 0),
        halfExtents: new THREE.Vector3(0.04, 1.15, 0.25),
      },
      {
        center: new THREE.Vector3(0, -0.04, 0),
        halfExtents: new THREE.Vector3(0.5, 0.04, 0.5),
      },
    ]);

    // 1. Verify natural pendulum inertia swing when accelerating hand horizontally in open air
    lantern.teleport(new THREE.Vector3(-0.15, 1.15, 0.0));
    let maxSwingTilt = 0;
    for (let f = 0; f < 18; f++) {
      lantern.updateTarget(new THREE.Vector3(0.05, 1.15, 0.0), 1 / 90, false);
      physics.step(1 / 90);
      lantern.syncVisual(true);
      maxSwingTilt = Math.max(maxSwingTilt, lantern.getTiltRadians());
    }
    expect(maxSwingTilt).toBeGreaterThan(0.04);

    // 2. Push the hand target straight through the wall to x = +0.45 over 45 frames (90 Hz)
    lantern.teleport(new THREE.Vector3(0.0, 1.15, 0.0));
    const desired = new THREE.Vector3(0.45, 1.15, 0.0);
    for (let f = 0; f < 45; f++) {
      lantern.updateTarget(desired, 1 / 90, false);
      physics.step(1 / 90);
      lantern.syncVisual(true);
    }

    const finalPos = lantern.getWorldPosition();
    // Lantern capsule radius is 0.058, wall inner face is at x = 0.25 -> must stop near <= 0.21
    expect(finalPos.x).toBeLessThan(0.23);
    expect(lantern.getHandLagDistance()).toBeGreaterThan(0.18);
    expect(lantern.handLagGroup.visible).toBe(true);
    expect(sound.playLanternClank).toHaveBeenCalled();
    expect(haptics.length).toBeGreaterThan(0);

    // 3. Lowering hand toward floor collides cleanly without sinking below y = 0
    lantern.teleport(new THREE.Vector3(0.0, 0.35, 0.0));
    for (let f = 0; f < 45; f++) {
      lantern.updateTarget(new THREE.Vector3(0.0, -0.1, 0.0), 1 / 90, false);
      physics.step(1 / 90);
      lantern.syncVisual(true);
    }
    expect(lantern.getWorldPosition().y).toBeGreaterThan(0.04);

    // 4. Pulling hand far past the wall (> 0.9 m) in dungeon mode (allowSnap = false) must NOT teleport through wall!
    lantern.teleport(new THREE.Vector3(0.0, 1.15, 0.0));
    const farDesired = new THREE.Vector3(1.6, 1.15, 0.0);
    for (let f = 0; f < 45; f++) {
      lantern.updateTarget(farDesired, 1 / 90, false);
      physics.step(1 / 90);
      lantern.syncVisual(true);
    }
    expect(lantern.getWorldPosition().x).toBeLessThan(0.23);
    expect(lantern.getHandLagDistance()).toBeGreaterThan(1.2);
    expect(lantern.handLagGroup.visible).toBe(true);

    // 5. Verify slow-breakaway high-vection ElevatorRig milestones:
    //    initial open -> slow breakaway with live passthrough above rising rim -> blackout -> reveal -> finish
    expect(computeElevatorTravelFraction(0.15)).toBeLessThan(0.03); // deliberate slow start
    const elev = new ElevatorRig();
    elev.prepare(0.5, 2.35, new MaterialLibrary(undefined,128));
    elev.start(new THREE.Vector3());
    let sawInitialOpen = false;
    let sawSlowRimWithLivePassthrough = false;
    let sawBlackout = false;
    let sawSeamlessReveal = false;
    let finished = false;
    const stepDt = 1 / 60;
    for (let f = 0; f < 600; f++) {
      const r = elev.update(stepDt);
      if (r.progress < 0.1 && r.blackout === 0 && r.skylightFactor > 0.95 && r.passthroughFade === 0) {
        sawInitialOpen = true;
      }
      if (r.shaftTopY > 0.5 && r.shaftTopY < 1.8 && r.passthroughFade === 0) {
        sawSlowRimWithLivePassthrough = true;
      }
      if (r.blackout === 1 && r.passthroughFade === 1 && !r.revealDungeon) sawBlackout = true;
      if (r.revealDungeon && !r.finished) sawSeamlessReveal = true;
      if (r.finished) {
        finished = true;
        break;
      }
    }
    expect(sawInitialOpen).toBe(true);
    expect(sawSlowRimWithLivePassthrough).toBe(true);
    expect(sawBlackout).toBe(true);
    expect(sawSeamlessReveal).toBe(true);
    expect(finished).toBe(true);
    expect(elev.root.visible).toBe(false);

    // Verify vertical illumination + strict pop-free fog + early-Z AR-blocking dungeon backdrop
    const testScene = new THREE.Scene();
    const lighting = new LightingRig(testScene);
    lighting.applyLobbyMode(true);
    expect(lighting.dungeonBackdrop.visible).toBe(false);
    expect(lighting.dungeonBackdrop.renderOrder).toBe(500);
    const minPopDistRatio = 1.5 - (1 - SEAM_HYSTERESIS) - 0.04; // accounting for inward trim protrusion
    expect(FOG_FAR_RATIO).toBeLessThan(minPopDistRatio);
    for (const ts of [0.5, 0.65, 0.8, 1.0]) {
      lighting.applyDungeonMode(ts, false);
      expect(lighting.lobbyHemi.intensity).toBe(0);
      expect(lighting.dungeonAmbient.intensity).toBe(0);
      expect(lighting.dungeonBackdrop.visible).toBe(true);
      const bMat = lighting.dungeonBackdrop.material as THREE.MeshBasicMaterial;
      expect(bMat.fog).toBe(false);
      expect(bMat.depthTest).toBe(true);
      expect(bMat.depthWrite).toBe(false);
      expect(testScene.fog).toBeInstanceOf(THREE.Fog);
      const fog = testScene.fog as THREE.Fog;
      expect(fog.near).toBeCloseTo(ts * FOG_NEAR_RATIO, 5);
      expect(fog.far).toBeCloseTo(ts * FOG_FAR_RATIO, 5);
      expect(fog.far).toBeLessThan(ts * minPopDistRatio);
    }
    lantern.setTileSize(0.5);
    expect(lantern.light.distance).toBeGreaterThanOrEqual(2.8);

    // Every diegetic guide material on lantern must opt out of darkness fog (`fog: false`)
    lantern.handLagGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        expect((obj.material as THREE.Material & { fog?: boolean }).fog).toBe(false);
      }
    });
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
      const gate = director.placements.gateAt(targetNodeId);
      if (gate?.gateNode === targetNodeId) {
        // A closed gate holds the lantern back until its stone has been pushed.
        expect(guard.update(director, headPos, worldPos, 1 / 60).activeNodeChanged).toBe(false);
        director.mechanismProgress.set(gateKey(gate.stoneNode), 1);
      }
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

    // Return lantern cleanly back inside valid tile so fixed return latch resets before wall-lean test
    guard.update(director, new THREE.Vector3(fwdPos.x, 1.62, fwdPos.z), fwdPos, 1 / 60, fwdPos);
    expect(guard.beaconGroup.visible).toBe(false);
    expect(guard.getFixedReturnAnchor()).toBeNull();

    // 4. Test distance-locked proximity head blackout (100% black BEFORE clipping wall)
    //    AND verify return marker stays OFF on casual wall leans, then latches FIXED at exit spot!
    guard.beaconGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        expect((obj.material as THREE.Material & { fog?: boolean }).fog).toBe(false);
      }
    });
    expect((guard.blackoutSphere.material as THREE.MeshBasicMaterial).fog).toBe(false);

    // Find a closed wall on the current tile and test casual lean vs genuine exit past wall
    const curVisWall = director.getVisibleWorld(visitedId);
    const curCellWall = curVisWall.cells.find((c) => c.virtualNodeId === visitedId)!;
    const halfS = director.transform.tileSize * 0.5;
    if (curCellWall.walls.E || curCellWall.walls.W || curCellWall.walls.N || curCellWall.walls.S) {
      const midDist = (HEAD_FADE_START + HEAD_FADE_FULL) * 0.5;
      const offsetFor = (clearance: number): THREE.Vector3 => {
        const d = halfS - clearance;
        if (curCellWall.walls.E) return new THREE.Vector3(fwdPos.x + d, 1.62, fwdPos.z);
        if (curCellWall.walls.W) return new THREE.Vector3(fwdPos.x - d, 1.62, fwdPos.z);
        if (curCellWall.walls.N) return new THREE.Vector3(fwdPos.x, 1.62, fwdPos.z - d);
        return new THREE.Vector3(fwdPos.x, 1.62, fwdPos.z + d);
      };

      // Mid-fade (~8.5cm from wall): partial comfort darkness, NO noisy return marker
      const midRes = guard.update(director, offsetFor(midDist), fwdPos, 1 / 90, fwdPos);
      expect(midRes.blackoutAlpha).toBeCloseTo(0.5, 1);
      expect(midRes.returnMarkerActive).toBe(false);
      expect(guard.beaconGroup.visible).toBe(false);

      // 5.5cm inside wall (accidental wall lean): 100% comfort blackout, STILL no early return marker!
      const fullRes = guard.update(director, offsetFor(HEAD_FADE_FULL - 0.005), fwdPos, 1 / 90, fwdPos);
      expect(fullRes.blackoutAlpha).toBe(1.0);
      expect(fullRes.headOutOfBounds).toBe(true);
      expect(guard.blackoutSphere.visible).toBe(true);
      expect(fullRes.returnMarkerActive).toBe(false);
      expect(guard.beaconGroup.visible).toBe(false);
    }

    // Genuinely stepping far outside valid play area -> latches FIXED return anchor at EXACT center of exit tile
    const expectedTileCenter = gridToWorld(nodes()[visitedId]!.tile, director.transform, 0);
    const outHead1 = new THREE.Vector3(
      fwdPos.x + halfS + RETURN_MARKER_OUTSIDE_THRESHOLD + 0.4,
      1.62,
      fwdPos.z + 1.2
    );
    const outHand1 = new THREE.Vector3(outHead1.x, 1.05, outHead1.z);
    const outRes = guard.update(director, outHead1, fwdPos, 1 / 60, outHand1);
    expect(outRes.headOutOfBounds).toBe(true);
    expect(outRes.blackoutAlpha).toBe(1.0);
    expect(outRes.returnMarkerActive).toBe(true);
    expect(guard.blackoutSphere.visible).toBe(true);
    expect(guard.beaconGroup.visible).toBe(true);
    const latchedAnchor = guard.getFixedReturnAnchor();
    expect(latchedAnchor).not.toBeNull();
    expect(latchedAnchor!.x).toBeCloseTo(expectedTileCenter.x, 5);
    expect(latchedAnchor!.z).toBeCloseTo(expectedTileCenter.z, 5);

    // Walking even further away outside valid play area MUST NOT move the latched exit anchor!
    const outHead2 = new THREE.Vector3(9.5, 1.62, 9.5);
    const outHand2 = new THREE.Vector3(9.3, 1.02, 9.4);
    guard.update(director, outHead2, fwdPos, 1 / 60, outHand2);
    const anchorAfterWalk = guard.getFixedReturnAnchor()!;
    expect(anchorAfterWalk.x).toBeCloseTo(latchedAnchor!.x, 6);
    expect(anchorAfterWalk.y).toBeCloseTo(latchedAnchor!.y, 6);
    expect(anchorAfterWalk.z).toBeCloseTo(latchedAnchor!.z, 6);

    // Return head & lantern hand cleanly inside valid tile -> blackout & return marker clear smoothly
    let alpha = outRes.blackoutAlpha;
    let markerActive = true;
    for (let f = 0; f < 60; f++) {
      const r = guard.update(director, new THREE.Vector3(fwdPos.x, 1.62, fwdPos.z), fwdPos, 1 / 60, fwdPos);
      alpha = r.blackoutAlpha;
      markerActive = r.returnMarkerActive;
    }
    expect(alpha).toBeLessThan(0.05);
    expect(markerActive).toBe(false);
    expect(guard.getFixedReturnAnchor()).toBeNull();

    // 4b. Test Desktop wall-sliding prevents accidental wall clipping AND respects barred gates
    const curVis = director.getVisibleWorld(visitedId);
    const curCell = curVis.cells.find((c) => c.virtualNodeId === visitedId)!;
    if (curCell.walls.E) {
      const slid = slideDesktopPosition(director, visitedId, fwdPos.x, fwdPos.z, fwdPos.x + 0.4, fwdPos.z);
      expect(slid.x).toBe(fwdPos.x);
    }
    const openNbrId = director.session.getNeighbors(visitedId)[0];
    if (openNbrId !== undefined) {
      const openNbrPos = gridToWorld(nodes()[openNbrId]!.tile, director.transform, 0);
      director.setEdgeBlocked(visitedId, openNbrId, true);
      const barred = slideDesktopPosition(director, visitedId, fwdPos.x, fwdPos.z, openNbrPos.x, openNbrPos.z);
      expect(barred.x).toBe(fwdPos.x);
      expect(barred.z).toBe(fwdPos.z);
      director.setEdgeBlocked(visitedId, openNbrId, false);
    }

    // Sanity-check declarative SpatialPanel row layout helper stays within [0, 1]^2 with no overlap
    const laidOut = layoutButtonRows([
      { items: [{ id: "a", label: "A", weight: 2, onClick: () => {} }, { id: "b", label: "B", onClick: () => {} }] },
      { height: 1.5, items: [{ id: "c", label: "C", primary: true, onClick: () => {} }] },
    ]);
    expect(laidOut).toHaveLength(3);
    expect(laidOut[0]!.x + laidOut[0]!.w).toBeLessThan(laidOut[1]!.x);
    expect(laidOut[0]!.y + laidOut[0]!.h).toBeLessThan(laidOut[2]!.y);
    expect(laidOut[2]!.y + laidOut[2]!.h).toBeLessThanOrEqual(1.0);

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

  it("organizes seeded corridors into coherent architectural zones and vaults rigid rooms", () => {
    const faces = { N: true, E: true, S: false, W: true };
    const decorate = (id: number, step: number, depth = 1) =>
      computeNodeDecoration(42, id, "corridor", step, faces, undefined, undefined, { floorDepth: depth });

    // Backtracking on the exact same node/step is 100% deterministic
    expect(decorate(2, 3, 1)).toEqual(decorate(2, 3, 1));
    // Across multiple stretches and depths, all 3 floor kits appear cleanly
    const floors = new Set<string>();
    for (let step = 0; step < 60; step++) {
      floors.add(decorate(step, step, (step % 3) + 1).floorKit);
    }
    expect(floors.size).toBe(3);

    // Rigid rooms always receive vaulted ceilings
    const roomDeco = computeNodeDecoration(42, 10, "room", null, {
      N: true,
      E: false,
      S: false,
      W: true,
    });
    expect(roomDeco.ceilingKit).toBe("room_vault");
  });

  it("completes a 3-floor expedition into the Floor 3 Final Vault with non-repeating quarry slates and surface return ascent", async () => {
    const fit = fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[2]!, 0.5);
    const f1 = new DungeonDirector(fit, 42);
    expect(f1.depth).toBe(1);
    expect(f1.isFinalFloor).toBe(false);
    f1.steerToFinalRoom();
    const f1Lift = f1.getDepthLiftBrakePlacement();
    expect(f1Lift).not.toBeNull();
    expect(f1.isReturnLift(f1Lift!.nodeId)).toBe(false);

    // Allocate slates across Floors 1 -> 2 -> 3 without repeating inside one expedition
    const seenSlates = new Set<number>();
    const s1 = f1.allocateLoreIndex(10, "onboarding", 101);
    expect(f1.allocateLoreIndex(10, "onboarding", 101)).toBe(s1); // Frozen on backtrack
    seenSlates.add(s1);

    const f2 = f1.createNextFloor(f1Lift!.nodeId);
    expect(f2.depth).toBe(2);
    expect(f2.isFinalFloor).toBe(false);
    seenSlates.add(f2.allocateLoreIndex(11, "trace_tablet", 202));
    f2.steerToFinalRoom();
    const f2Lift = f2.getDepthLiftBrakePlacement()!;

    const f3 = f2.createNextFloor(f2Lift.nodeId);
    expect(f3.depth).toBe(3);
    expect(f3.isFinalFloor).toBe(true);
    seenSlates.add(f3.allocateLoreIndex(12, "deep_vault", 303));
    expect(seenSlates.size).toBe(3);

    f3.steerToFinalRoom();
    const f3Lift = f3.getDepthLiftBrakePlacement()!;
    expect(f3.isReturnLift(f3Lift.nodeId)).toBe(true);

    // Verify Floor 3 Final Vault receives a celebratory gold hoard & containers (gems are exclusive to trace_tablet)
    const planner = new DungeonContentPlanner();
    const vaultRoom = f3.depthLiftRoom!;
    let vaultCoins = 0;
    let vaultGems = 0;
    let vaultContainers = 0;
    for (const nid of vaultRoom.nodeIds) {
      const cell = f3.getVisibleWorld(nid).cells.find((c) => c.virtualNodeId === nid)!;
      const plan = planner.getTilePlan(f3, nid, cell.kind!, cell.walls);
      for (const p of plan.props) {
        if (p.role === "coin") {
          vaultCoins++;
          if (p.gem) vaultGems++;
        } else if (p.role === "grabbable") {
          vaultContainers++;
        }
      }
    }
    expect(vaultCoins).toBeGreaterThan(6);
    expect(vaultGems).toBe(0);
    expect(vaultContainers).toBeGreaterThanOrEqual(1);

    // Verify Surface Return Ascent animation cleanly transitions vault -> rising shaft -> Lobby
    const mats = new MaterialLibrary(undefined, 128);
    const rig = new ElevatorRig();
    const fp = f3.getDepthLiftFootprint()!;
    rig.startAscent(fp.center, 0, fp.span, f3.transform.ceilingHeight, mats);
    let swapped = false;
    let arrived = false;
    let finished = false;
    for (let i = 0; i < 140 && !finished; i++) {
      const r = rig.updateAscent(0.05);
      if (r.swappedToShaft) swapped = true;
      if (r.arrivalCue) arrived = true;
      if (r.finished) finished = true;
    }
    expect(swapped).toBe(true);
    expect(arrived).toBe(true);
    expect(finished).toBe(true);
    mats.dispose();
  });

  it("supports DebugConfig URL params, kit showcase cycling, and jump helpers", () => {
    const cfg = loadDebugConfig("?debug=1&skip=1&showcase=1&light=1");
    expect(cfg.debugMode).toBe(true);
    expect(cfg.skipElevator).toBe(true);
    expect(cfg.showcaseKits).toBe(true);
    expect(cfg.inspectorLight).toBe(true);

    // Showcase mode visits every registered wall kit across consecutive corridor steps
    const seenKits = new Set<string>();
    for (let step = 0; step < SHOWCASE_WALL_SEQUENCE.length; step++) {
      const deco = computeNodeDecoration(
        42,
        step,
        "corridor",
        step,
        { N: true, E: false, S: true, W: false },
        { showcaseKits: true }
      );
      seenKits.add(deco.wallKits.N);
    }
    expect(seenKits.size).toBe(SHOWCASE_WALL_SEQUENCE.length);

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

  it("aligns off-center WebXR polygons, permits diagonal room movement, follows extended/thrown lanterns, and preserves shared override geometries", async () => {
    // 1. Off-center WebXR boundary polygon centered at (2.8, -2.0)
    const shiftedPoly: [number, number][] = [
      [1.2, -0.4],
      [4.4, -0.4],
      [4.4, -3.6],
      [1.2, -3.6],
    ];
    const shiftedFit = fitPlayAreaFromPolygon(shiftedPoly, 0.5);
    expect(shiftedFit.originOffsetX).toBeCloseTo(2.8, 5);
    expect(shiftedFit.originOffsetZ).toBeCloseTo(-2.0, 5);

    const dir = new DungeonDirector(shiftedFit, 77);
    const startWorld = gridToWorld(dir.startTile, dir.transform, 0);
    expect(startWorld.x).toBeGreaterThan(1.2);
    expect(startWorld.x).toBeLessThan(4.4);
    expect(startWorld.z).toBeGreaterThan(-3.6);
    expect(startWorld.z).toBeLessThan(-0.4);
    const roundTrip = worldToTile(startWorld, dir.transform);
    expect(roundTrip?.tile).toEqual(dir.startTile);

    // 2. Diagonal traversal inside the 2x2 start room should NOT trigger lanternOffPath
    const guard = new ProgressionGuard();
    guard.reset(dir.startNodeId, dir.transform.tileSize);
    const startRoom = dir.session.getRooms()[0]!;
    const nodes = dir.session.getNodes();
    const startTile = nodes[dir.startNodeId]!.tile;
    const diagNodeId = startRoom.nodeIds.find(
      (nid) =>
        Math.abs(nodes[nid]!.tile[0] - startTile[0]) === 1 &&
        Math.abs(nodes[nid]!.tile[1] - startTile[1]) === 1
    );
    expect(diagNodeId).toBeDefined();
    const diagPos = gridToWorld(nodes[diagNodeId!]!.tile, dir.transform, 1.2);
    const diagRes = guard.update(dir, new THREE.Vector3(diagPos.x, 1.62, diagPos.z), diagPos, 1 / 60);
    expect(diagRes.activeNodeChanged).toBe(true);
    expect(diagRes.activeNodeId).toBe(diagNodeId);
    expect(diagRes.lanternOffPath).toBe(false);

    // 3. Lantern-driven progression: extending or throwing the lantern 2 tiles down a straight
    //    open corridor advances activeNodeId with the lantern while leaving the player in clear
    //    open darkness (zero blackout, zero noisy guide) and allowing desktop WASD recovery.
    const tl = dir.session.getTimeline();
    // Find a straight 3-tile corridor triple (a -> b -> c) where d_inf(a, c) == 2
    let triple: [number, number, number] | null = null;
    for (let i = 0; i + 2 < tl.length; i++) {
      const a = tl[i]!;
      const b = tl[i + 1]!;
      const c = tl[i + 2]!;
      const ta = nodes[a]!.tile;
      const tc = nodes[c]!.tile;
      if (Math.max(Math.abs(ta[0] - tc[0]), Math.abs(ta[1] - tc[1])) === 2) {
        triple = [a, b, c];
        break;
      }
    }
    expect(triple).not.toBeNull();
    const [aId, bId, cId] = triple!;
    guard.reset(bId, dir.transform.tileSize);
    const headAtA = gridToWorld(nodes[aId]!.tile, dir.transform, 1.62);
    const lanternAtC = gridToWorld(nodes[cId]!.tile, dir.transform, 1.2);
    const stretchRes = guard.update(dir, headAtA, lanternAtC, 1 / 60, null, false);
    expect(stretchRes.activeNodeId).toBe(cId); // lantern drives visibility & world generation!
    expect(stretchRes.headOutOfBounds).toBe(false);
    expect(stretchRes.blackoutAlpha).toBe(0);
    expect(stretchRes.lanternOffPath).toBe(false);
    expect(stretchRes.returnMarkerActive).toBe(false); // in direct sight down the open corridor

    // Desktop WASD from unmounted tile A must be able to walk forward toward mounted tile B
    const bWorld = gridToWorld(nodes[bId]!.tile, dir.transform, 0);
    const stepTowardB = slideDesktopPosition(
      dir,
      cId,
      headAtA.x,
      headAtA.z,
      headAtA.x + (bWorld.x - headAtA.x) * 0.25,
      headAtA.z + (bWorld.z - headAtA.z) * 0.25
    );
    expect(Math.hypot(stepTowardB.x - bWorld.x, stepTowardB.z - bWorld.z)).toBeLessThan(
      Math.hypot(headAtA.x - bWorld.x, headAtA.z - bWorld.z)
    );

    // 3b. Thrown lantern out of sight around a 90-degree L-turn triggers the guide ONLY while occluded
    // Find a 4-tile L-turn `ba -> bb -> bc -> bd` continuing straight past the corner
    // (`bd - bc === bc - bb`, not an open-sightline S-bend) so `ba` unmounts and `bc`'s closed wall occludes `bd`.
    let lTurn: [number, number, number, number] | null = null;
    for (let i = 0; i + 2 < tl.length && !lTurn; i++) {
      const a = tl[i]!;
      const b = tl[i + 1]!;
      const c = tl[i + 2]!;
      const ta = nodes[a]!.tile;
      const tb = nodes[b]!.tile;
      const tc = nodes[c]!.tile;
      const is90Deg =
        Math.abs(ta[0] - tc[0]) === 1 &&
        Math.abs(ta[1] - tc[1]) === 1 &&
        nodes[a]!.roomId === null &&
        nodes[b]!.roomId === null &&
        nodes[c]!.roomId === null;
      if (!is90Deg || Math.abs(ta[0] - tb[0]) + Math.abs(ta[1] - tb[1]) !== 1) continue;
      const dx = tc[0] - tb[0];
      const dy = tc[1] - tb[1];
      const d = dir.session
        .getNeighbors(c)
        .find((nid) => {
          const td = nodes[nid]!.tile;
          return td[0] - tc[0] === dx && td[1] - tc[1] === dy;
        });
      if (d !== undefined) lTurn = [a, b, c, d];
    }
    expect(lTurn).not.toBeNull();
    const [baId, bbId, bcId, bdId] = lTurn!;
    guard.reset(baId, dir.transform.tileSize);
    const headCorner = gridToWorld(nodes[baId]!.tile, dir.transform, 1.62);
    // Simulate lantern flying ba -> bb -> bc -> bd while uncarried
    for (const nid of [bbId, bcId, bdId]) {
      const lp = gridToWorld(nodes[nid]!.tile, dir.transform, 0.35);
      guard.update(dir, headCorner, lp, 1 / 60, null, false);
    }
    expect(guard.getActiveNodeId()).toBe(bdId);
    const lpFinal = gridToWorld(nodes[bdId]!.tile, dir.transform, 0.15);
    const hiddenRes = guard.update(dir, headCorner, lpFinal, 1 / 60, null, false);
    expect(hiddenRes.headOutOfBounds).toBe(false);
    expect(hiddenRes.returnMarkerActive).toBe(true);
    const anchor = guard.getFixedReturnAnchor()!;
    const expectedAnchor = gridToWorld(nodes[bdId]!.tile, dir.transform, 0);
    expect(anchor.x).toBeCloseTo(expectedAnchor.x, 4);
    expect(anchor.z).toBeCloseTo(expectedAnchor.z, 4);
    // Once player walks into the corner tile `bb` (valid floor), the guide clears cleanly
    const headAtBb = gridToWorld(nodes[bbId]!.tile, dir.transform, 1.62);
    const backInSight = guard.update(dir, headAtBb, lpFinal, 1 / 60, null, false);
    expect(backInSight.returnMarkerActive).toBe(false);

    // 4. TileReconciler mount/unmount & clean disposal
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined,128);

    const reconciler = new TileReconciler(physics, mats);
    reconciler.sync(dir, dir.startNodeId);
    expect(reconciler.root.children.length).toBeGreaterThan(0);
    reconciler.sync(dir, bId);
    reconciler.clear();
    expect(reconciler.root.children.length).toBe(0);

    // 5. Extended Roman numerals
    expect(toRomanNumeral(400)).toBe("CD");
    expect(toRomanNumeral(500)).toBe("D");
    expect(toRomanNumeral(999)).toBe("CMXCIX");
    expect(toRomanNumeral(1000)).toBe("M");
  });

  it("prepares single tiles off-scene and reuses them on visits and backtracking", async () => {
    const dir = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, .5),42);
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined,128);
    const tiles = new TileReconciler(physics,mats);
    const build = vi.spyOn(tileBuilder,"buildTileInSteps");
    try {
      tiles.queueNearby(dir,dir.startNodeId);
      let frames = 0;
      while (tiles.stepWarmup()) expect(build.mock.calls.length).toBe(++frames);
      expect(build.mock.calls.length).toBe(Math.min(64,dir.session.getNodes().length));
      expect(tiles.root.children).toHaveLength(0);
      expect(physics.surfaces.size).toBe(0);
      expect(tiles.mechanisms).toHaveLength(0);
      tiles.sync(dir,dir.startNodeId);
      const initial = tiles.root.children.find(o => o.userData.nodeId === dir.startNodeId)!;
      const dispose = vi.fn();
      initial.traverse(o => {
        if (o instanceof THREE.Mesh) o.geometry.addEventListener("dispose",dispose);
      });
      build.mockClear();
      const route = dir.session.getTimeline().slice(0,8);
      for (const id of [...route,...route.slice().reverse()]) {
        tiles.sync(dir,id);
        expect(tiles.root.children.length).toBe(dir.getVisibleWorld(id).cells.filter(c=>c.isFloor).length);
        expect(physics.surfaces.size).toBeGreaterThan(0);
      }
      expect(build).not.toHaveBeenCalled();
      expect(initial.parent).toBe(tiles.root);
      expect(dispose).not.toHaveBeenCalled();
      // Same seed on a fresh play space must never reuse the previous transform.
      const next = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, .5),42);
      tiles.queueNearby(next,next.startNodeId);
      expect(initial.parent).toBeNull();
      tiles.clear();
      expect(dispose).toHaveBeenCalled();
      expect(physics.surfaces.size).toBe(0);
    } finally {
      build.mockRestore();
      tiles.clear();
      mats.dispose();
    }
  });

  it("builds tiles in small steps while the player walks, and finishes at once when the player is faster", async () => {
    const dir = new DungeonDirector(fitPlayAreaFromPreset(DESKTOP_ROOM_PRESETS[1]!, .5), 42);
    const physics = await PhysicsWorld.create(), mats = new MaterialLibrary(undefined, 128);
    const whole = new TileReconciler(physics, mats), stepped = new TileReconciler(physics, mats);
    const build = vi.spyOn(tileBuilder, "buildTileInSteps");
    const shape = (tiles: TileReconciler, id: number) => {
      tiles.sync(dir, id);
      const vertices: number[] = [];
      tiles.root.traverse(o => { if (o instanceof THREE.Mesh) vertices.push(o.geometry.getAttribute("position").count); });
      return vertices.sort((a, b) => a - b);
    };
    try {
      whole.queueNearby(dir, dir.startNodeId, undefined, 6);
      while (whole.stepWarmup());
      const tiles = build.mock.calls.length;
      build.mockClear();
      stepped.queueNearby(dir, dir.startNodeId, undefined, 6);
      const uploaded = new Set<THREE.BufferGeometry>();
      let frames = 0;
      for (let last = 0; stepped.stream(g => { uploaded.add(g); }); frames++) {
        expect(uploaded.size - last).toBeLessThanOrEqual(1);
        last = uploaded.size;
      }
      expect(build.mock.calls.length).toBe(tiles);
      expect(frames).toBeGreaterThan(8 * tiles);
      expect(uploaded.size).toBeGreaterThanOrEqual(tiles);
      expect(shape(stepped, dir.startNodeId)).toEqual(shape(whole, dir.startNodeId));

      // The player reaches a tile that is only half built.
      const early = new TileReconciler(physics, mats);
      early.queueNearby(dir, dir.startNodeId, undefined, 6);
      for (let i = 0; i < 4; i++) early.stream(() => {});
      expect(shape(early, dir.startNodeId)).toEqual(shape(whole, dir.startNodeId));
      early.clear();
    } finally {
      build.mockRestore();
      whole.clear();
      stepped.clear();
      mats.dispose();
    }
  });

  it("preserves mounted visible tiles untouched across forward/back steps and keeps convex 90-degree turn geometry strictly overlap-free", async () => {
    // 1. TileReconciler persistence: stepping back and forth along a streamed corridor must
    // NEVER rebuild/swap a tile (or toggle a concave niche) while it remains inside V_box!
    const fit = fitPlayAreaManualGrid(6, 6, 0.5);
    const dir = new DungeonDirector(fit, 42);
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined,128);
    const reconciler = new TileReconciler(physics, mats);

    const tl = dir.session.getTimeline();
    const groupByCoord = (): Map<string, THREE.Object3D> => {
      const out = new Map<string, THREE.Object3D>();
      for (const child of reconciler.root.children) {
        out.set(`${child.position.x.toFixed(4)},${child.position.z.toFixed(4)}`, child);
      }
      return out;
    };

    for (let i = 0; i < Math.min(20, tl.length - 1); i++) {
      const a = tl[i]!;
      const b = tl[i + 1]!;
      dir.ensureFrontierAhead(a);
      reconciler.sync(dir, a);
      const visA = dir.getVisibleWorld(a);
      const beforeGroups = groupByCoord();

      dir.ensureFrontierAhead(b);
      reconciler.sync(dir, b);
      const visB = dir.getVisibleWorld(b);
      const afterGroups = groupByCoord();

      const nodeIdsA = new Set(visA.cells.filter((c) => c.isFloor).map((c) => c.virtualNodeId));
      for (const cellB of visB.cells) {
        if (!cellB.isFloor || cellB.virtualNodeId === null || !nodeIdsA.has(cellB.virtualNodeId)) continue;
        const p = gridToWorld(cellB.tile, dir.transform, 0);
        const key = `${p.x.toFixed(4)},${p.z.toFixed(4)}`;
        expect(
          afterGroups.get(key),
          `Shared visible tile ${cellB.virtualNodeId} rebuilt between steps ${i} and ${i + 1}`
        ).toBe(beforeGroups.get(key));
      }
    }

    // 2. Convex 90-degree turn geometry test:
    // On an L-turn A=(0,0) -> B=(0,1) -> C=(1,1) around solid corner tile W=(1,0):
    // - Without interior backing the tile must respect the physical perimeter.
    // - Even when both A's East wall and C's South wall have `concave_niche`, their world-space
    //   recess cavities inside W must stay strictly separated with positive clearance!
    const s = dir.transform.tileSize;
    const halfS = s * 0.5;
    // A one-cell mask leaves no space for quarry setbacks on any side.
    ensureGeneratorsRegistered();
    const nonRecessKits = listWallKits()
      .filter((k) => k.recessDepthRatio === 0)
      .map((k) => k.id);

    for (const kitId of nonRecessKits) {
      const built = buildTileAssembly(
        {
          playArea: {width:1,height:1,blocked:[]},
          cell: {
            tile: [0, 0],
            isFloor: true,
            isBlocked: false,
            virtualNodeId: 100,
            kind: "corridor",
            roomId: null,
            walls: { N: false, E: true, S: true, W: true },
          },
          virtualCoord: [0, 0],
          backboneIndex: 5,
          doorwayArches: [],
          forcedDecoration: {
            cornerStyle: "stone_quoin",
            wallKits: { N: kitId, E: kitId, S: kitId, W: kitId },
            romanLabel: "V",
            floorKit: "flagstone",
            ceilingKit: "slab",
            roomCornerPillar: false,
          },
        },
        42,
        dir.transform,
        mats
      );
      built.group.position.set(0, 0, 0);
      built.group.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(built.group);
      // Visual quarry mortar setback is strictly bounded by QUARRY_SETBACK and corner-tapered;
      // no interactive opening may be emitted on perimeter walls.
      expect(box.min.x, `${kitId} min.x exceeds visual quarry setback`).toBeGreaterThanOrEqual(-halfS - QUARRY_SETBACK - 1e-5);
      expect(box.max.x, `${kitId} max.x exceeds visual quarry setback`).toBeLessThanOrEqual(halfS + QUARRY_SETBACK + 1e-5);
      expect(box.min.z, `${kitId} min.z exceeds visual quarry setback`).toBeGreaterThanOrEqual(-halfS - QUARRY_SETBACK - 1e-5);
      expect(box.max.z, `${kitId} max.z exceeds visual quarry setback`).toBeLessThanOrEqual(halfS + QUARRY_SETBACK + 1e-5);
      for (const face of Object.values(built.contacts?.faces ?? {})) {
        expect(face?.opening, `${kitId} perimeter wall must not emit a physical alcove opening`).toBeUndefined();
      }

      // Verify Quest draw-call batching & real 3D masonry geometry + vertex AO attributes
      expect(built.stats.drawCalls, `${kitId} batched draw calls`).toBeGreaterThan(0);
      expect(built.stats.drawCalls, `${kitId} batched draw calls <= 8`).toBeLessThanOrEqual(8);
      expect(built.stats.triangles, `${kitId} real 3D masonry triangles`).toBeGreaterThan(300);
      expect(built.stats.triangles, `${kitId} triangle budget <= 6000`).toBeLessThanOrEqual(6000);
      built.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          expect(obj.geometry.getAttribute("color"), `${kitId} vertex AO color attribute`).toBeDefined();
        }
      });
    }

    // Dual perpendicular concave_niche test around solid tile W=(1,0):
    // Tile A=(0,0) has East niche; Tile C=(1,1) has South niche.
    // Measure world-space bounding boxes of their protruding cavity parts inside W!
    const tileA = buildTileAssembly(
      {
        cell: {
          tile: [0, 0],
          isFloor: true,
          isBlocked: false,
          virtualNodeId: 201,
          kind: "corridor",
          roomId: null,
          walls: { N: false, E: true, S: false, W: false },
        },
        virtualCoord: [0, 0],
        backboneIndex: 6,
        doorwayArches: [],
        forcedDecoration: {
          cornerStyle: "stone_quoin",
          wallKits: { N: "brick_plain", E: "concave_niche", S: "brick_plain", W: "brick_plain" },
          romanLabel: null,
          floorKit: "flagstone",
          ceilingKit: "slab",
          roomCornerPillar: false,
        },
      },
      42,
      dir.transform,
      mats
    );
    const tileC = buildTileAssembly(
      {
        cell: {
          tile: [1, 1],
          isFloor: true,
          isBlocked: false,
          virtualNodeId: 202,
          kind: "corridor",
          roomId: null,
          walls: { N: false, E: false, S: true, W: false },
        },
        virtualCoord: [1, 1],
        backboneIndex: 8,
        doorwayArches: [],
        forcedDecoration: {
          cornerStyle: "stone_quoin",
          wallKits: { N: "brick_plain", E: "brick_plain", S: "concave_niche", W: "brick_plain" },
          romanLabel: null,
          floorKit: "flagstone",
          ceilingKit: "slab",
          roomCornerPillar: false,
        },
      },
      42,
      dir.transform,
      mats
    );
    tileA.group.updateMatrixWorld(true);
    tileC.group.updateMatrixWorld(true);

    // Collect world-space bounds of vertices protruding strictly inside solid tile W=(1,0)
    const wCenter = gridToWorld([1, 0], dir.transform, 0);
    const collectInsideW = (root: THREE.Object3D): THREE.Box3 => {
      const b = new THREE.Box3();
      const v = new THREE.Vector3();
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const pos = obj.geometry.getAttribute("position") as THREE.BufferAttribute;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
          if (
            v.x > wCenter.x - halfS + 1e-4 &&
            v.x < wCenter.x + halfS - 1e-4 &&
            v.z > wCenter.z - halfS + 1e-4 &&
            v.z < wCenter.z + halfS - 1e-4
          ) {
            b.expandByPoint(v);
          }
        }
      });
      return b;
    };

    const nicheABox = collectInsideW(tileA.group);
    const nicheCBox = collectInsideW(tileC.group);
    expect(nicheABox.isEmpty()).toBe(false);
    expect(nicheCBox.isEmpty()).toBe(false);
    // Strict non-intersection with at least 2 cm solid stone clearance between perpendicular niches!
    expect(nicheABox.intersectsBox(nicheCBox)).toBe(false);
    expect(nicheCBox.min.x - nicheABox.max.x).toBeGreaterThan(0.02);
    expect(nicheABox.min.z - nicheCBox.max.z).toBeGreaterThan(0.02);

    // Verify every recessed niche outer cavity boundary plane has strictly INWARD-facing normals
    // (excluding solid interior shelf/corbel props inside the cavity)
    const nicheCenterA = new THREE.Vector3();
    nicheABox.getCenter(nicheCenterA);
    nicheCenterA.x = (wCenter.x - halfS + nicheABox.max.x) * 0.5;
    let checkedCavityVerts = 0;
    const vPos = new THREE.Vector3();
    const vNorm = new THREE.Vector3();
    const normalMat = new THREE.Matrix3();
    const eps = 1e-3;
    tileA.group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const pos = obj.geometry.getAttribute("position") as THREE.BufferAttribute;
      const nrm = obj.geometry.getAttribute("normal") as THREE.BufferAttribute;
      normalMat.getNormalMatrix(obj.matrixWorld);
      for (let i = 0; i < pos.count; i++) {
        vPos.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
        if (vPos.x > wCenter.x - halfS + 1e-4) {
          const onBoundary =
            Math.abs(vPos.x - nicheABox.max.x) < eps ||
            Math.abs(vPos.y - nicheABox.min.y) < eps ||
            Math.abs(vPos.y - nicheABox.max.y) < eps ||
            Math.abs(vPos.z - nicheABox.min.z) < eps ||
            Math.abs(vPos.z - nicheABox.max.z) < eps;
          if (!onBoundary) continue;
          vNorm.fromBufferAttribute(nrm, i).applyMatrix3(normalMat).normalize();
          const toCenter = nicheCenterA.clone().sub(vPos);
          expect(vNorm.dot(toCenter), "concave_niche cavity normal faces outward!").toBeGreaterThan(0);
          checkedCavityVerts++;
        }
      }
    });
    expect(checkedCavityVerts).toBeGreaterThanOrEqual(12);
  });

  it("stages MaterialLibrary floor warm-up cleanly for zero-jitter elevator pre-baking", () => {
    const lib = new MaterialLibrary(undefined, 1024);
    const initial = lib.getWarmupStatus();
    expect(initial.resolution).toBe(1024);
    expect(initial.backend).toBe("cpu");
    expect(initial.ready).toBe(false);
    expect(initial.completed).toBe(0);
    expect(initial.total).toBeGreaterThanOrEqual(5);

    // Step 1 task per elevator frame
    expect(lib.stepFloorWarmup(1)).toBe(false);
    expect(lib.getWarmupStatus().completed).toBe(1);

    // Barrier flush completes all remaining floor materials synchronously
    lib.ensureFloorReady();
    const afterReady = lib.getWarmupStatus();
    expect(afterReady.ready).toBe(true);
    expect(afterReady.completed).toBe(afterReady.total);

    // Re-calling prepareFloor(1) is a no-op; prepareFloor(2) queues Floor 2 assets cleanly
    lib.prepareFloor(1);
    expect(lib.getWarmupStatus().ready).toBe(true);
    lib.prepareFloor(2);
    expect(lib.getWarmupStatus().ready).toBe(false);
    expect(lib.getWarmupStatus().floorIndex).toBe(2);
    lib.ensureFloorReady();
    expect(lib.getWarmupStatus().ready).toBe(true);
    lib.dispose();
  });

  it("supports arbitrary play-space rotationYaw across coordinates, Rapier colliders, wall sliding, and oriented auto-fit", async () => {
    const yaw = (37 * Math.PI) / 180;
    const fit = fitPlayAreaManualGrid(6, 6, 0.5, 0.75, -0.4, yaw);
    const dir = new DungeonDirector(fit, 42);
    expect(dir.transform.rotationYaw).toBeCloseTo(yaw, 6);

    // 1. Exact round-trip gridToWorld <-> worldToTile across all tiles at arbitrary yaw
    for (let gx = 0; gx < 6; gx++) {
      for (let gy = 0; gy < 6; gy++) {
        const w = gridToWorld([gx, gy], dir.transform, 0);
        const back = worldToTile(w, dir.transform);
        expect(back?.tile).toEqual([gx, gy]);
        expect(back?.localOffsetX).toBeCloseTo(0, 6);
        expect(back?.localOffsetY).toBeCloseTo(0, 6);
      }
    }

    // 2. Rotated Rapier wall collider stops the swinging lantern accurately at 37°
    const physics = await PhysicsWorld.create();
    const sound = createMockSound();
    const mats = new MaterialLibrary(undefined,128);
    const rotCell = {
      tile: [2, 2] as [number, number],
      isFloor: true,
      isBlocked: false,
      virtualNodeId: 10,
      kind: "corridor" as const,
      roomId: null,
      walls: { N: false, E: true, S: false, W: false },
    };
    const built = buildTileAssembly(
      {
        cell: rotCell,
        virtualCoord: [2, 2],
        backboneIndex: 2,
        doorwayArches: [],
      },
      42,
      dir.transform,
      mats
    );
    expect(built.group.rotation.y).toBeCloseTo(yaw, 6);
    physics.setTileColliders("2,2", buildTileColliders(rotCell, dir.transform));

    const tileCenter = gridToWorld([2, 2], dir.transform, 1.15);
    const { east } = gridBasisXZ(dir.transform);
    const lantern = new LanternRig(
      physics,
      sound,
      new THREE.MeshStandardMaterial(),
      new THREE.MeshStandardMaterial(),
      0.5
    );
    lantern.teleport(tileCenter);
    // Push lantern 0.45 m along the rotated grid-East direction straight through the East wall
    const pushTarget = new THREE.Vector3(
      tileCenter.x + east.x * 0.45,
      1.15,
      tileCenter.z + east.z * 0.45
    );
    for (let f = 0; f < 45; f++) {
      lantern.updateTarget(pushTarget, 1 / 90, false);
      physics.step(1 / 90);
      lantern.syncVisual(true);
    }
    const finalPos = lantern.getWorldPosition();
    const finalLocalEast =
      (finalPos.x - tileCenter.x) * east.x + (finalPos.z - tileCenter.z) * east.z;
    // Must stop strictly before the inner East wall face at +0.25 m
    expect(finalLocalEast).toBeLessThan(0.23);
    expect(sound.playLanternClank).toHaveBeenCalled();

    // 3. Rotated Desktop wall-sliding glides along rotated walls without getting stuck
    const startId = dir.startNodeId;
    const vis = dir.getVisibleWorld(startId);
    const startCell = vis.cells.find((c) => c.virtualNodeId === startId)!;
    const startW = gridToWorld(startCell.tile, dir.transform, 0);
    if (startCell.walls.W) {
      // Pushing diagonally into the rotated West wall + North should slide smoothly along North!
      const { north } = gridBasisXZ(dir.transform);
      const slid = slideDesktopPosition(
        dir,
        startId,
        startW.x,
        startW.z,
        startW.x - east.x * 0.35 + north.x * 0.12,
        startW.z - east.z * 0.35 + north.z * 0.12
      );
      const slidSample = worldToTile(new THREE.Vector3(slid.x, 0, slid.z), dir.transform);
      expect(slidSample).not.toBeNull();
      expect(slidSample!.localOffsetX).toBeGreaterThan(-0.35);
    }

    // 4. Oriented auto-fit recovers rotated Guardian polygon orientation & full 6x6 tile count
    const roomYaw = (32 * Math.PI) / 180;
    const hw = 1.62;
    const hh = 1.62;
    const rotatedPoly: [number, number][] = [
      [-hw, hh],
      [hw, hh],
      [hw, -hh],
      [-hw, -hh],
    ].map(([lx, lz]) => {
      const r = rotateLocalXZ(lx!, lz!, roomYaw);
      return [0.4 + r.x, -0.3 + r.z];
    });
    const autoFit = fitPlayAreaFromPolygon(rotatedPoly, 0.5);
    const walkable = autoFit.mask.width * autoFit.mask.height - autoFit.mask.blocked.length;
    expect(walkable).toBe(36);
    expect(Math.abs(autoFit.originOffsetX - 0.4)).toBeLessThan(0.05);
    expect(Math.abs(autoFit.originOffsetZ - -0.3)).toBeLessThan(0.05);
    // Recovered yaw equals roomYaw modulo 90 degrees
    const angleMod90 = Math.abs(((autoFit.rotationYaw - roomYaw) % (Math.PI / 2) + Math.PI / 2) % (Math.PI / 2));
    expect(Math.min(angleMod90, Math.PI / 2 - angleMod90)).toBeLessThan(0.03);
  });

  it("fits legacy sub-50 cm tile requests at the supported minimum", () => {
    expect(fitPlayAreaManualGrid(4, 4, 0.45).tileSize).toBe(0.5);
    expect(fitPlayAreaFromPolygon([[0,0],[3,0],[3,3],[0,3]], 0.45).tileSize).toBe(0.5);
  });

  it("manages 3-tier PlaySpace persistence (WebXR Persistent Anchor -> Boundary Fingerprint -> Dimensions) and handle math", async () => {
    // Simple in-memory Storage mock
    const backing = new Map<string, string>();
    const mockStorage = {
      get length() {
        return backing.size;
      },
      clear: () => backing.clear(),
      getItem: (k: string) => backing.get(k) ?? null,
      key: (i: number) => [...backing.keys()][i] ?? null,
      removeItem: (k: string) => backing.delete(k),
      setItem: (k: string, v: string) => backing.set(k, v),
    } as unknown as Storage;

    // Mock persistent anchor service tracking created & deleted UUIDs
    let seq = 0;
    const createdHandles: string[] = [];
    const deletedHandles: string[] = [];
    const restoredHandles: string[] = [];
    const mockAnchorSvc: IXrAnchorService = {
      isSupported: () => true,
      isPersistentSupported: () => true,
      hasActiveAnchor: () => createdHandles.length > 0,
      restorePersistentAnchor: async (uuid: string) => {
        restoredHandles.push(uuid);
        return createdHandles.includes(uuid) && !deletedHandles.includes(uuid);
      },
      createPersistentAnchor: async () => {
        const id = `anchor-${++seq}`;
        createdHandles.push(id);
        return id;
      },
      deletePersistentAnchor: async (uuid: string) => {
        deletedHandles.push(uuid);
      },
      clearActiveAnchor: () => {},
      tickFrame: () => null,
    };

    const roomAPoly: [number, number][] = [
      [-1.7, 1.7],
      [1.7, 1.7],
      [1.7, -1.7],
      [-1.7, -1.7],
    ];
    const roomAJittered: [number, number][] = [
      [-1.71, 1.69],
      [1.71, 1.71],
      [1.69, -1.71],
      [-1.69, -1.69],
    ];
    const roomBPoly: [number, number][] = [
      [-2.3, 1.4],
      [2.3, 1.4],
      [2.3, -1.4],
      [-2.3, -1.4],
    ];
    expect(
      areBoundarySignaturesSameRoom(
        computeBoundarySignature(roomAPoly),
        computeBoundarySignature(roomAJittered)
      )
    ).toBe(true);
    expect(
      areBoundarySignaturesSameRoom(
        computeBoundarySignature(roomAPoly),
        computeBoundarySignature(roomBPoly)
      )
    ).toBe(false);

    // Tier 1: Save with persistent anchor, re-save deletes old anchor handle, fresh manager restores it
    const mgr1 = new PlaySpaceManager(mockAnchorSvc, mockStorage);
    await mgr1.initializeFromBoundary(roomAPoly);
    mgr1.adjustGridSize(1, 0);
    mgr1.setPose(0.25, -0.15, 0.4);
    expect(await mgr1.persistCurrent()).toBe("persistent_anchor");
    expect(createdHandles).toEqual(["anchor-1"]);

    mgr1.setPose(0.35, -0.25, 0.5);
    expect(await mgr1.persistCurrent()).toBe("persistent_anchor");
    expect(createdHandles).toEqual(["anchor-1", "anchor-2"]);
    expect(deletedHandles).toEqual(["anchor-1"]);

    const mgr2 = new PlaySpaceManager(mockAnchorSvc, mockStorage);
    await mgr2.initializeFromBoundary(null);
    expect(restoredHandles).toContain("anchor-2");
    expect(mgr2.getState().tier).toBe("persistent_anchor");
    const trackedPose: AnchorPose = { x: 0.35, z: -0.25, yaw: 0.5 };
    expect(mgr2.applyTrackedAnchorPose(trackedPose)).toBe(true);
    expect(mgr2.getState().originOffsetX).toBeCloseTo(0.35, 5);
    expect(mgr2.getState().rotationYaw).toBeCloseTo(0.5, 5);

    // Tier 2: Without persistent anchor support, same room restores saved pose; different room auto-refits
    const noPersistSvc: IXrAnchorService = { ...mockAnchorSvc, isPersistentSupported: () => false };
    const mgrRoomA = new PlaySpaceManager(noPersistSvc, mockStorage);
    await mgrRoomA.initializeFromBoundary(roomAJittered);
    expect(mgrRoomA.getState().tier).toBe("boundary_saved");
    expect(mgrRoomA.getState().originOffsetX).toBeCloseTo(0.35, 5);

    const mgrRoomB = new PlaySpaceManager(noPersistSvc, mockStorage);
    await mgrRoomB.initializeFromBoundary(roomBPoly);
    expect(mgrRoomB.getState().tier).toBe("boundary_auto");

    // Tier 3: local-floor without bounds restores saved WxD & tileSize centered at (0,0,0)
    const mgrLocal = new PlaySpaceManager(noPersistSvc, mockStorage);
    await mgrLocal.initializeFromBoundary(null);
    expect(mgrLocal.getState().tier).toBe("saved_dimensions");
    expect(mgrLocal.getState().originOffsetX).toBe(0);
    expect(mgrLocal.getState().originOffsetZ).toBe(0);
    expect(mgrLocal.getState().rotationYaw).toBe(0);

    // VR-first architectural invariant: WebXrRuntime never exposes emulator warp/teleport hooks,
    // and simulated room polygons feed the exact same PlaySpaceManager boundary pipeline.
    const webXrRt = new WebXrRuntime(
      { anchorService: mockAnchorSvc } as unknown as XrInput,
      new THREE.PerspectiveCamera()
    );
    expect(webXrRt.isEmulator).toBe(false);
    expect(webXrRt.supportsEmulatorTesting()).toBe(false);
    expect("emulatorWarpTo" in webXrRt).toBe(false);

    const simPoly = buildSimulatedRoomPolygon(DESKTOP_ROOM_PRESETS[3]!);
    expect(simPoly.length).toBe(6); // L-shaped room polygon
    const simMgr = new PlaySpaceManager(noPersistSvc, null);
    const simFit = await simMgr.initializeFromBoundary(simPoly);
    expect(simFit.mask.blocked.length).toBeGreaterThan(0);

    // Handle drag math & magnetic snap checks
    const near90 = applyMagneticAngleSnap((87 * Math.PI) / 180);
    expect(near90.snapped).toBe(true);
    expect(near90.yaw).toBeCloseTo(Math.PI / 2, 5);
    const free25 = applyMagneticAngleSnap((25 * Math.PI) / 180);
    expect(free25.snapped).toBe(false);
    expect(free25.yaw).toBeCloseTo((25 * Math.PI) / 180, 5);

    const moved = computeDragMove(1.2, -0.8, 0.2, -0.3);
    expect(moved.x).toBeCloseTo(1.0, 5);
    expect(moved.z).toBeCloseTo(-0.5, 5);

    const rotated = computeDragRotate(1.0, 0.0, 0.0, 0.0, 0.0);
    expect(rotated.snapped).toBe(true);
    expect(rotated.yaw).toBeCloseTo(Math.PI / 2, 5);

    // Triple-tap hidden version stamp trigger
    const tapper = new MultiTapTrigger(3, 1500);
    expect(tapper.recordTap(100)).toBe(false);
    expect(tapper.recordTap(400)).toBe(false);
    expect(tapper.recordTap(2500)).toBe(false); // first two expired!
    expect(tapper.recordTap(2800)).toBe(false);
    expect(tapper.recordTap(3100)).toBe(true); // 3 rapid taps trigger cleanly
  });
});
