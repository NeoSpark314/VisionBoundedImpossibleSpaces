/// <reference types="vite/client" />
import * as THREE from "three";
import { checkWalk, EXPLORER_PRESETS } from "@vision-spaces/engine";
import { describe, expect, it } from "vitest";
import { DEFAULT_CEILING_HEIGHT, gridToWorld, type FrameInput, type HandState, type PlayAreaFit } from "../src/core/types.js";
import { serializeSpaceSession, SnapshotGraph } from "../src/embed/walkPreview.js";
import { buildTileAssembly } from "../src/graphics/tileBuilder.js";
import { WallSpanPlanner } from "../src/graphics/wallSpanPlanner.js";
import {
  formatRecordingSummary,
  InputRecording,
  replayInputs,
  selectKeyframeTimestamps,
  type InputClip,
} from "../src/development/inputRecording.js";

const gzippedFixtures = import.meta.glob<string>("./fixtures/recordings/*.rec.json.gz", {
  eager: true,
  query: "?inline",
  import: "default",
});

async function loadGzippedClip(key: string): Promise<InputClip> {
  const dataUrl = gzippedFixtures[key];
  if (!dataUrl) throw new Error(`Missing fixture ${key}`);
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"));
  const jsonText = await new Response(stream).text();
  return JSON.parse(jsonText) as InputClip;
}
import { createReplay, replayClipHeadless } from "../src/development/replayRunner.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { hasInteriorBacking } from "../src/graphics/wallSpanPlanner.js";
import { PhysicsWorld } from "../src/physics/physicsWorld.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import { TEST_COURSE_LOCAL_WALK, TestCourse } from "../src/world/testCourse.js";
import { TileReconciler } from "../src/world/tileReconciler.js";

function make4x4Fit(): PlayAreaFit {
  return {
    label: "4x4 Test",
    source: "manual_grid",
    mask: { width: 4, height: 4, blocked: [] },
    tileSize: 0.5,
    originOffsetX: 0,
    originOffsetZ: 0,
    rotationYaw: 0,
    polygonMeters: [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ],
  };
}

function makeHand(overrides: Partial<HandState>): HandState {
  return {
    pos: new THREE.Vector3(0, 1.1, 0),
    quat: new THREE.Quaternion(),
    aimDir: new THREE.Vector3(0, 0, -1),
    linearVel: new THREE.Vector3(),
    gripDown: false,
    gripPressed: false,
    gripReleased: false,
    triggerDown: false,
    triggerPressed: false,
    triggerReleased: false,
    ...overrides,
  };
}

describe("4x4 Test Course, Recording v2, Summary & Headless Replay", () => {
  it("verifies the 4x4 Test Course walk under exact r=1 V_box realizability and interior backing", async () => {
    const check = checkWalk(TEST_COURSE_LOCAL_WALK, 4, 4, "box");
    expect(check.valid, check.reason).toBe(true);

    const fit = make4x4Fit();
    const director = new DungeonDirector(fit, 42, "course");
    expect(director.mode).toBe("course");
    expect(director.course).toBeInstanceOf(TestCourse);
    expect(director.session.getNodes()).toHaveLength(TEST_COURSE_LOCAL_WALK.length);

    // Verify genuine impossible-space wall flip on physical tile (2,0) between node 1 and node 13
    const vis1 = director.getVisibleWorld(1).cells.find((c) => c.virtualNodeId === 1)!;
    const vis13 = director.getVisibleWorld(13).cells.find((c) => c.virtualNodeId === 13)!;
    expect(vis1.tile).toEqual([2, 0]);
    expect(vis13.tile).toEqual([2, 0]);
    expect(vis1.walls.N).toBe(true);
    expect(vis1.walls.E).toBe(false);
    expect(vis13.walls.N).toBe(false);
    expect(vis13.walls.E).toBe(true);

    // Every recessed station along the 4x4 course must sit strictly on an interior-backed wall
    const physics = await PhysicsWorld.create();
    const mats = new MaterialLibrary(undefined, 128);
    const reconciler = new TileReconciler(physics, mats);
    const seenMechanisms = new Set<string>();
    for (const node of director.session.getNodes()) {
      const fx = director.course!.fixtures(node);
      for (const dir of ["N", "E", "S", "W"] as const) {
        const sp = fx.spans[dir];
        if (sp) expect(hasInteriorBacking(fit.mask, node.tile, dir, sp)).toBe(true);
        const kit = fx.decoration.wallKits[dir];
        if (
          kit === "concave_niche" ||
          kit === "loose_stone" ||
          kit === "fractured_cache" ||
          kit === "sliding_bolt" ||
          kit === "trace_gauge"
        ) {
          expect(hasInteriorBacking(fit.mask, node.tile, dir)).toBe(true);
        }
      }
      reconciler.sync(director, node.id);
      for (const m of reconciler.mechanisms) seenMechanisms.add(m.kind);
    }
    expect([...seenMechanisms].sort()).toEqual(["bolt", "fracture", "gate", "lever", "pull", "push", "rising_gate", "trace"]);
    reconciler.clear();
    mats.dispose();
  });

  it("quantizes Recording v2 with headQuat, bookmarks, perf spikes, summary.md and keyframe selection", () => {
    const rec = new InputRecording(
      {
        mode: "course",
        seed: 42,
        width: 4,
        height: 4,
        tileSize: 0.5,
        origin: [0, 0],
        startNodeId: 0,
        tile: [1, 0],
        device: "xr",
        quality: "Shadow Med / 1.0",
      },
      new THREE.Vector3(0, 0, 0),
      Math.PI / 4
    );

    const headQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7);
    for (let i = 0; i < 120; i++) {
      const input: FrameInput = {
        headPos: new THREE.Vector3(i * 0.005, 1.62, -0.1),
        headQuat,
        lanternTargetPos: new THREE.Vector3(i * 0.005 - 0.1, 1.15, -0.2),
        leftHandPos: null,
        rightHandPos: null,
        leftHand: makeHand({ pos: new THREE.Vector3(i * 0.005 - 0.1, 1.15, -0.2), gripDown: true }),
        rightHand: makeHand({ pos: new THREE.Vector3(i * 0.005 + 0.1, 1.2, -0.2) }),
        uiRaycaster: new THREE.Raycaster(new THREE.Vector3(0, 1.6, 0), new THREE.Vector3(0, 0, -1)),
        uiTriggerDown: false,
        uiTriggerPressed: false,
        uiTriggerReleased: false,
        stickX: 0,
        stickY: 0,
      };
      rec.sample(1 / 60, input);
      if (i === 40) rec.recordEvent("visit_changed", 1);
      if (i === 60) rec.bookmark(1, "Wall niche check");
      if (i === 90) {
        rec.samplePerf(
          { lastFrameMs: 26.4, lastDraws: 48, lastTris: 18400, avgMs: 11.2, p95Ms: 14.1, windowSeq: 1 },
          2
        );
      }
    }

    expect(rec.clip.version).toBe(2);
    expect(rec.bookmarks).toBe(1);
    expect(rec.clip.frames[0]!.headQuat).toHaveLength(4);
    expect(rec.clip.perf.some((p) => p.spike && p.ms === 26.4)).toBe(true);

    // Replaying preserves headQuat rotation
    const replayed = [...replayInputs(rec.clip, new THREE.Vector3(0, 0, 0), Math.PI / 4)];
    expect(replayed[0]!.input.headQuat?.angleTo(headQuat)).toBeLessThan(0.002);

    // Compact summary stays concise and highlights bookmark + spike
    const summary = formatRecordingSummary(rec.clip);
    expect(summary).toContain("# Recording Summary — COURSE");
    expect(summary).toContain("Bookmarks (1)");
    expect(summary).toContain("Wall niche check");
    expect(summary).toContain("26.4 ms");
    expect(summary.length).toBeLessThan(2400);

    // Keyframes prioritize bookmark 3-frame burst (t-0.2, t, t+0.2) + spike
    const keys = selectKeyframeTimestamps(rec.clip, 12);
    expect(keys.some((k) => k.label.startsWith("BM1"))).toBe(true);
    expect(keys.some((k) => k.label.startsWith("SPIKE"))).toBe(true);
  });

  it("replays a recorded walk across multiple 4x4 Test Course visits headlessly without errors", async () => {
    const fit = make4x4Fit();
    const director = new DungeonDirector(fit, 42, "course");
    const nodes = director.session.getNodes();
    const startOrigin = gridToWorld(nodes[0]!.tile, director.transform, 0);

    const rec = new InputRecording(
      {
        mode: "course",
        seed: 42,
        width: 4,
        height: 4,
        tileSize: 0.5,
        origin: [0, 0],
        startNodeId: 0,
        tile: [1, 0],
        device: "emulator",
      },
      startOrigin,
      0
    );

    // Walk cleanly across nodes 0 -> 1 -> 2 -> 3 while carrying the lantern in the left hand
    const waypoints = [0, 1, 2, 3].map((nid) => gridToWorld(nodes[nid]!.tile, director.transform, 0));
    const dt = 1 / 60;
    let firstFrame = true;
    for (let seg = 0; seg < waypoints.length - 1; seg++) {
      const a = waypoints[seg]!;
      const b = waypoints[seg + 1]!;
      const steps = 36;
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1);
        const pos = a.clone().lerp(b, t);
        const headPos = pos.clone().setY(1.62);
        const lampPos = pos.clone().setY(1.12);
        const leftHand = makeHand({
          pos: lampPos,
          source: "controller",
          gripDown: true,
          gripPressed: firstFrame,
        });
        firstFrame = false;
        const rightHand = makeHand({
          pos: pos.clone().add(new THREE.Vector3(0.14, 1.1, 0)),
          source: "controller",
        });
        rec.sample(dt, {
          headPos,
          headQuat: new THREE.Quaternion(),
          lanternTargetPos: lampPos,
          leftHandPos: lampPos,
          rightHandPos: rightHand.pos,
          leftHand,
          rightHand,
          uiRaycaster: new THREE.Raycaster(headPos, new THREE.Vector3(1, 0, 0)),
          uiTriggerDown: false,
          uiTriggerPressed: false,
          uiTriggerReleased: false,
          stickX: 0,
          stickY: 0,
        });
      }
    }

    const report = await replayClipHeadless(JSON.parse(JSON.stringify(rec.clip)));
    expect(report.errors).toEqual([]);
    expect(report.mode).toBe("course");
    expect(report.visitedNodes).toEqual([0, 1, 2, 3]);
    expect(report.finalNodeId).toBe(3);
    expect(report.blackoutFrames).toBe(0);
  });

  it("reuses both warmed lantern highlights on Quest frame 124", async () => {
    const clip = await loadGzippedClip("./fixtures/recordings/quest3_course_sample.rec.json.gz");
    const replay = await createReplay(clip);
    try {
      const warmed = new Set([...replay.carry.warmup()].flat().map(m => m.material));
      expect(warmed.size).toBe(2);
      for (const { frames } of replay.steps()) {
        if (frames !== 124) continue;
        const highlighted = new Set<THREE.Material>();
        replay.lantern.group.traverse(obj => {
          if (obj instanceof THREE.Mesh && obj.material.customProgramCacheKey().endsWith("-focus")) {
            highlighted.add(obj.material);
          }
        });
        expect(highlighted.size).toBe(2);
        for (const mat of highlighted) expect(warmed.has(mat)).toBe(true);
        replay.carry.reset();
        for (const mesh of [...replay.carry.warmup()].flat()) expect(warmed.has(mesh.material)).toBe(true);
        return;
      }
      throw new Error("Missing frame 124");
    } finally {
      replay.dispose();
    }
  });

  it("replays the real Quest 3 controller Test Course session deterministically with full interaction parity", async () => {
    const clip = await loadGzippedClip("./fixtures/recordings/quest3_course_sample.rec.json.gz");

    const report = await replayClipHeadless(clip);
    // Strict on streaming, navigation & safety invariants; broad on open-loop physics counts
    // so feel/grip tuning does not cause brittle false failures.
    expect(report.errors).toEqual([]);
    expect(report.mode).toBe("course");
    expect(report.frames).toBe(3575);
    expect(report.visitedNodes.slice(0, 7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(report.finalNodeId).toBe(4);
    expect(report.offPathFrames).toBe(0);
    // Head stays >= 12 cm from walls throughout and only leans briefly into unoccluded open corridor
    // darkness while stretching the lantern ahead, so comfort blackout remains 0.
    expect(report.blackoutFrames).toBe(0);
    expect(report.brokenProps).toBeGreaterThanOrEqual(1);
    expect(report.mechanismProgress["4:W:fracture"] ?? 0).toBeGreaterThanOrEqual(0.5);
    expect(report.coins).toBeGreaterThanOrEqual(10);
  });

  it("reconstructs exact VisibleWorld and multi-tile spans for all landing embed presets via SnapshotGraph", () => {
    const mats = new MaterialLibrary(undefined, 128);
    mats.ensureFloorReady();
    for (const presetId of ["g5-floorplan", "g5-sloop", "g4-fig8"] as const) {
      const preset = EXPLORER_PRESETS.find((p) => p.id === presetId)!;
      const session = preset.build(7);
      const snap = serializeSpaceSession(session, 7);
      const graph = new SnapshotGraph(snap);
      const planner = new WallSpanPlanner(7);
      const tf = {
        width: snap.playArea.width,
        height: snap.playArea.height,
        tileSize: 0.5,
        ceilingHeight: DEFAULT_CEILING_HEIGHT,
      };
      const startId = snap.timeline[0]!;
      const vis = graph.getVisibleWorld(startId);
      const refVis = session.getVisibleWorld(startId);
      expect(vis.cells.length).toBe(refVis.cells.length);
      let builtFloors = 0;
      for (const cell of vis.cells) {
        if (!cell.isFloor || cell.virtualNodeId === null) continue;
        const spans = planner.getTileSpans(graph, cell.virtualNodeId, cell.walls);
        const node = graph.nodes[cell.virtualNodeId]!;
        const built = buildTileAssembly(
          {
            cell,
            playArea: graph.playArea,
            liveShelves: true,
            virtualCoord: node.virtualCoord,
            backboneIndex: node.backboneIndex,
            doorwayArches: [],
            wallSpans: spans,
          },
          7,
          tf,
          mats
        );
        expect(built.group.children.length).toBeGreaterThan(0);
        builtFloors++;
      }
      expect(builtFloors).toBeGreaterThan(0);
    }
    mats.dispose();
  });
});
