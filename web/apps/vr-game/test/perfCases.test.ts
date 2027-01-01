import { SoundEngine } from "../src/audio/soundEngine.js";
import { Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { buildSimulatedRoomPolygon } from "../src/input/xrRuntime.js";
import { fitPlayAreaFromPolygon, fitPlayAreaManualGrid } from "../src/core/playArea.js";
import { DEFAULT_TILE_SIZE } from "../src/core/types.js";
import { createReplay } from "../src/development/replayRunner.js";
import { listPropGenerators } from "../src/generators/core/registry.js";
import { gateKey } from "../src/generators/walls/passageGate.js";
import { listItemBehaviors } from "../src/generators/props/items.js";
import { DungeonDirector } from "../src/world/dungeonDirector.js";
import { HAND_CASES, MODEL_CASES, PLACEMENT_CASES, replayCases, SETTLE } from "./perf/cases.js";
import { EXPEDITION_CASES, EXPEDITION_ROOM, EXPEDITION_SEED, FLOORS_WALKED, goalOf, openGate, route } from "./perf/expedition.js";
import { replayDisplay, replayTransform, summarizeFrames } from "./perf/metrics.js";

const cases = replayCases(), ids = [...cases.map(c => c.id), ...EXPEDITION_CASES];

describe("Quest performance cases", () => {
  it("measures every model. Give a new one a case and add it to MODEL_CASES in test/perf/cases.ts", () => {
    const items = new Set(listItemBehaviors().map(b => b.model.id));
    const missing = listPropGenerators().map(p => p.id).filter(id => !items.has(id) && !(id in MODEL_CASES));
    expect(missing).toEqual([]);
    for (const id of [...Object.values(MODEL_CASES).filter(id => id !== null), ...Object.values(PLACEMENT_CASES), ...Object.values(HAND_CASES).filter(id => id !== null), ...cases.flatMap(c => c.plain ?? [])]) expect(ids).toContain(id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("updates the listener from the recorded head before playing each frame's cues", async () => {
    const test = cases.find(c => c.id === "moment/audio")!;
    const sound = new SoundEngine();
    let updates = 0, frames = 0;
    const head = new Vector3(), forward = new Vector3();
    sound.setListener = (pos, dir) => {
      updates++;
      head.copy(pos);
      forward.copy(dir);
    };
    const replay = await createReplay(await test.load(), {
      sound,
      act(_, { input }) {
        expect(updates).toBe(++frames);
        expect(head).toEqual(input.headPos);
        expect(forward.distanceTo(new Vector3(0, 0, -1).applyQuaternion(input.headQuat!))).toBeLessThan(1e-6);
      },
    }, { fixed: test.room! });
    try {
      for (const _ of replay.steps()) if (frames === 5) break;
      expect(frames).toBe(5);
    } finally { replay.dispose(); }
  });

  it("keeps the gate in every case that has one", () => {
    const fit = fitPlayAreaManualGrid(6, 6, DEFAULT_TILE_SIZE);
    for (const { id, room } of cases) {
      if (room?.plan.gateNode === undefined) continue;
      const director = new DungeonDirector(fit, 42, "course", { fixed: room });
      expect(director.isEdgeBlocked(room.plan.gateNode - 1, room.plan.gateNode), id).toBe(true);
    }
  });

  it.each(cases.filter(c => c.room))("$id plays without a headset", async test => {
    const sound = new SoundEngine();
    let located = 0;
    sound.playContact = (_kind, _strength, _pan, _delay, pos) => {
      if (pos && Number.isFinite(pos.x + pos.y + pos.z)) located++;
    };
    const replay = await createReplay(await test.load(), { act: test.act, sound }, { fixed: test.room! });
    try {
      const worked = new Set<string>();
      let highest = 0;
      for (const _ of replay.steps()) {
        if (!test.id.startsWith("hand/")) continue;
        if (replay.props.busy("right")) worked.add("busy");
        for (const [key, progress] of Object.entries(replay.report().mechanismProgress)) {
          highest = Math.max(highest, progress);
          if (progress === 1) worked.add(key);
        }
      }
      const { duration, offPathFrames, brokenProps, mechanismProgress } = replay.report();
      expect(duration).toBeGreaterThan(SETTLE + 4);
      expect(offPathFrames).toBe(0);
      expect(replay.carry.owner).toBe("left");
      const broken = { "moment/potions_on_one_wall": 3, "moment/shattering_urns": 2, "moment/breaking_crates": 2 }[test.id] ?? 0;
      expect(brokenProps).toBe(broken);
      if (test.id.startsWith("hand/")) {
        expect(worked).toContain("busy");
        // One hand alone moves these, but cannot finish them.
        if (["hand/hoist", "hand/basket"].includes(test.id)) expect(highest).toBeGreaterThan(0.15);
        else for (const key of Object.keys(mechanismProgress)) expect(worked).toContain(key);
      }
      if (["hand/chest", "hand/winch", "hand/push_stone", "hand/bolt"].includes(test.id)) {
        expect(located).toBeGreaterThan(0);
      }
      if (test.id === "hand/chalk") expect((replay.props as unknown as { chalk: { vertexCount: number } }).chalk.vertexCount).toBeGreaterThan(3000);
      if (test.id === "hand/chest") expect(mechanismProgress["chest:1:lid"]).toBe(1);
      if (test.id === "hand/push_stone") expect(mechanismProgress[gateKey(1)]).toBeGreaterThan(0.5);
    } finally { replay.dispose(); }
  });

  it("walks past every kind of big object on the way through the expedition", () => {
    let director = new DungeonDirector(fitPlayAreaFromPolygon(buildSimulatedRoomPolygon(EXPEDITION_ROOM), DEFAULT_TILE_SIZE), EXPEDITION_SEED);
    const seen = new Set<string>(), machines = new Set<string>();
    for (let floor = 1; floor <= FLOORS_WALKED; floor++) {
      let at = director.startNodeId;
      for (let steps = 0; steps < 200; steps++) {
        director.ensureFrontierAhead(at);
        for (const id of [at, ...director.session.getNeighbors(at)]) {
          const placement = director.placements.at(id);
          if (placement) seen.add(placement.kind);
          if (placement?.kind === "gate_stone" && placement.gate.machine) machines.add(placement.gate.machine.kit);
        }
        const next = route(director, at, goalOf(director))[1];
        if (next === undefined) break;
        const gate = director.placements.gateAt(at);
        if (director.isEdgeBlocked(at, next)) openGate(director, gate!.stoneNode);
        at = next;
      }
      expect(director.getDepthLiftBrakePlacement()?.nodeId).toBe(at);
      if (floor < FLOORS_WALKED) director = director.createNextFloor(at);
    }
    expect([...seen].sort()).toEqual(Object.keys(PLACEMENT_CASES).sort());
    expect([...machines]).toEqual(expect.arrayContaining(["chain_hoist", "weigh_basket", "gear_machine"]));
  });
});

describe("Quest performance page", () => {
  it("shows the moving camera only when the runner asks for it", () => {
    expect(replayDisplay()).toBe("masked");
    expect(replayDisplay("masked")).toBe("masked");
    expect(replayDisplay("unmasked")).toBe("unmasked");
  });

  it("counts every refresh that a long frame missed", () => {
    const frame = (intervalMs: number, cpuMs: number) => ({ intervalMs, cpuMs, draws: 20, triangles: 500 });
    expect(summarizeFrames([frame(10, 1), frame(10, 2), frame(30, 9), frame(10, 2)], 100))
      .toEqual({ frames: 4, cpuP50: 2, cpuP95: 9, draws: 20, triangles: 500, missedSlots: 2, worstMs: 30, lateFrames: [{ frame: 2, ms: 30, cpuMs: 9 }] });
  });

  it("cancels the live head pose and keeps the offset of both eyes", () => {
    const viewer = new Matrix4().makeRotationY(.8).setPosition(1, 1.6, 2);
    const head = new Vector3(3, 1.7, -4), rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -.6);
    const transform = replayTransform(head, rotation, new Float32Array(viewer.elements));
    for (const x of [-.032, .032]) {
      const actual = new Vector3(x, 0, 0).applyMatrix4(viewer).applyMatrix4(transform);
      expect(actual.distanceTo(new Vector3(x, 0, 0).applyQuaternion(rotation).add(head))).toBeLessThan(1e-6);
    }
  });
});
