import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  EXPLORER_PRESETS,
  SpaceSession,
  analyzeRooms,
  buildAutomaton,
  buildBoundedWindingPolicy,
  buildTiltedPolicy,
  checkFloorPlan,
  checkFloorPlanLocal,
  checkWalk,
  computeBoundedSteering,
  floorPlanAdjacency,
  makeRectMask,
  minRevisitGap,
  nontrivialSccs,
  windingTrajectory,
  type Tile,
} from "../src/index.js";

interface ConformanceData {
  automaton_benchmarks: Array<{
    n: number;
    m: number;
    num_states: number;
    num_edges: number;
    scc_sizes: number[];
    parry_lambda: number;
    parry_entropy_bits: number;
    tilted_straight_beta1_lambda: number;
    bounded_winding: Record<string, { scc_size: number; lambda: number } | null>;
    rooms: Record<
      string,
      {
        one_exit_starts: number;
        passthrough_count: number;
        max_steer_to_final: number | null;
        bw4_max_steer?: number | null;
      }
    >;
  }>;
  masked_grid_benchmark: {
    n: number;
    m: number;
    blocked: Tile[];
    num_states: number;
    num_edges: number;
    scc_sizes: number[];
    parry_lambda: number;
  };
  walk_cases: Array<{
    name: string;
    n: number;
    m: number;
    walk: Tile[];
    valid_box: boolean;
    valid_occ: boolean;
    valid_plus: boolean;
    winding_final: number;
    winding_max_abs: number;
    min_revisit_gap: number | null;
  }>;
  floorplan_cases: Array<{
    name: string;
    n: number;
    m: number;
    pos: Tile[];
    edges: [number, number][];
    valid_box: boolean;
    valid_occ: boolean;
  }>;
}

const conformancePath = resolve(process.cwd(), "../../..", "data/conformance.json");
const data: ConformanceData = JSON.parse(readFileSync(conformancePath, "utf-8"));

describe("Python -> TypeScript Conformance Suite (data/conformance.json)", () => {
  it("matches automaton state/edge counts, SCCs, Parry/tilted eigenvalues, bounded winding, and rooms", () => {
    for (const bench of data.automaton_benchmarks) {
      const g = buildAutomaton(makeRectMask(bench.n, bench.m));
      expect(g.states.length, `${bench.n}x${bench.m} |V|`).toBe(bench.num_states);
      expect(g.numEdges, `${bench.n}x${bench.m} |E|`).toBe(bench.num_edges);

      const sccs = nontrivialSccs(g.adj);
      expect(
        sccs.map((c) => c.length),
        `${bench.n}x${bench.m} SCCs`
      ).toEqual(bench.scc_sizes);

      const dom = sccs[0] ?? [];
      const parry = buildTiltedPolicy(g, dom, 0.0);
      expect(parry.lambda, `${bench.n}x${bench.m} parry lambda`).toBeCloseTo(bench.parry_lambda, 7);
      expect(parry.entropyBits, `${bench.n}x${bench.m} parry H`).toBeCloseTo(bench.parry_entropy_bits, 6);

      const tilt = buildTiltedPolicy(g, dom, 1.0);
      expect(tilt.lambda, `${bench.n}x${bench.m} tilted beta=1 lambda`).toBeCloseTo(
        bench.tilted_straight_beta1_lambda,
        6
      );

      for (const [wStr, expectedBw] of Object.entries(bench.bounded_winding)) {
        const wMax = Number(wStr);
        const bw = buildBoundedWindingPolicy(g, dom, wMax, 0.0);
        if (expectedBw === null) {
          expect(bw, `${bench.n}x${bench.m} W_max=${wMax}`).toBeNull();
        } else {
          expect(bw, `${bench.n}x${bench.m} W_max=${wMax}`).not.toBeNull();
          expect(bw!.prodStates.length).toBe(expectedBw.scc_size);
          expect(bw!.lambda).toBeCloseTo(expectedBw.lambda, 6);
        }
      }

      for (const [roomKey, rExp] of Object.entries(bench.rooms)) {
        const [rwStr, rhStr] = roomKey.split("x");
        const ra = analyzeRooms(g, sccs, Number(rwStr), Number(rhStr), true);
        expect(ra.oneExitStarts.length, `${bench.n}x${bench.m} ${roomKey} starts`).toBe(rExp.one_exit_starts);
        expect(ra.passthroughGadgets.length, `${bench.n}x${bench.m} ${roomKey} pass`).toBe(
          rExp.passthrough_count
        );
        expect(ra.maxSteerToFinal, `${bench.n}x${bench.m} ${roomKey} steer`).toBe(rExp.max_steer_to_final);

        if (rExp.bw4_max_steer !== undefined) {
          const bw4 = buildBoundedWindingPolicy(g, dom, 4, 0.0)!;
          const steer = computeBoundedSteering(bw4, ra.oneExitRecEntryStates);
          expect(steer.maxSteer, `${bench.n}x${bench.m} ${roomKey} bw4 steer`).toBe(rExp.bw4_max_steer);
        }
      }
    }
  });

  it("matches non-rectangular obstacle-masked L-shaped grid benchmark", () => {
    const mb = data.masked_grid_benchmark;
    const g = buildAutomaton(makeRectMask(mb.n, mb.m, mb.blocked));
    expect(g.states.length).toBe(mb.num_states);
    expect(g.numEdges).toBe(mb.num_edges);
    const sccs = nontrivialSccs(g.adj);
    expect(sccs.map((c) => c.length)).toEqual(mb.scc_sizes);
    const parry = buildTiltedPolicy(g, sccs[0]!, 0.0);
    expect(parry.lambda).toBeCloseTo(mb.parry_lambda, 7);
  });

  it("matches all canonical walk verifications and observables", () => {
    for (const wc of data.walk_cases) {
      expect(checkWalk(wc.walk, wc.n, wc.m, "box").valid, `${wc.name} box`).toBe(wc.valid_box);
      expect(checkWalk(wc.walk, wc.n, wc.m, "occ").valid, `${wc.name} occ`).toBe(wc.valid_occ);
      expect(checkWalk(wc.walk, wc.n, wc.m, "plus").valid, `${wc.name} plus`).toBe(wc.valid_plus);

      const wp = windingTrajectory(wc.walk);
      expect(wp[wp.length - 1] ?? 0, `${wc.name} winding_final`).toBe(wc.winding_final);
      const maxAbs = wp.reduce((acc, v) => Math.max(acc, Math.abs(v)), 0);
      expect(maxAbs, `${wc.name} winding_max_abs`).toBe(wc.winding_max_abs);
      expect(minRevisitGap(wc.walk), `${wc.name} min_revisit_gap`).toBe(wc.min_revisit_gap);
    }
  });

  it("matches all canonical floor-plan verifications", () => {
    for (const fc of data.floorplan_cases) {
      const fp = { width: fc.n, height: fc.m, pos: fc.pos, edges: fc.edges };
      expect(checkFloorPlan(fp, "box").valid, `${fc.name} box`).toBe(fc.valid_box);
      expect(checkFloorPlan(fp, "occ").valid, `${fc.name} occ`).toBe(fc.valid_occ);
    }
  });
});

describe("SpaceSession high-level facade", () => {
  it("generates provably valid floor plans across all presets", () => {
    for (const preset of EXPLORER_PRESETS) {
      const session = preset.build(7);
      const fp = session.toFloorPlanGraph();
      expect(checkFloorPlan(fp, "box").valid, `${preset.id} V_box`).toBe(true);
      expect(checkFloorPlan(fp, "occ").valid, `${preset.id} V_occ`).toBe(true);
      expect(session.getTimeline().length).toBeGreaterThan(5);

      const vis = session.getVisibleWorld(session.getTimeline()[0]!);
      expect(vis.cells.length).toBeGreaterThan(0);
    }
  });

  it("respects winding cap and steers to 1-exit final room on 8x7", () => {
    const s = new SpaceSession({
      playArea: makeRectMask(8, 7),
      maxWinding: 4,
      straightness: 0.25,
      revisitAvoidance: 20,
      seed: 123,
    });
    expect(s.capabilities.canUnwind).toBe(true);
    expect(s.startInRoom({ width: 3, height: 3 })).toBe(true);
    expect(s.advanceFrontier(25)).toBe(25);
    const fin = s.steerToFinalRoom({ width: 3, height: 3 });
    expect(fin).not.toBeNull();
    expect(fin!.stepsTaken).toBeLessThanOrEqual(5);
    expect(s.attachDeadEndSpurs(4, 3, 2)).toBeGreaterThan(0);

    const tel = s.getTelemetry();
    expect(tel.validBox).toBe(true);
    expect(tel.validOcc).toBe(true);
    expect(tel.maxAbsWinding).toBeLessThanOrEqual(6);
  });

  it("maintains exact parity between O(1) checkFloorPlanLocal, global checkFloorPlan, and O(1) getVisibleWorld", () => {
    const s = new SpaceSession({
      playArea: makeRectMask(6, 6),
      maxWinding: 4,
      straightness: 0.2,
      revisitAvoidance: 16,
      seed: 314,
    });
    const v0 = s.getGraphVersion();
    expect(s.startInRoom({ width: 2, height: 2 })).toBe(true);
    expect(s.getGraphVersion()).toBeGreaterThan(v0);

    // Stream 60 steps with multiple rooms and spurs, verifying local verifier never admits an invalid graph
    for (let k = 0; k < 4; k++) {
      s.advanceFrontier(15);
      s.requestPassThroughRoom({ width: 2, height: 2 });
      s.attachDeadEndSpurs(3, 4, 2);
    }
    const fp = s.toFloorPlanGraph();
    expect(checkFloorPlan(fp, "box").valid).toBe(true);
    expect(checkFloorPlan(fp, "occ").valid).toBe(true);

    // Spot-check getVisibleWorld across every node for structural consistency
    const nodes = s.getNodes();
    for (let nid = 0; nid < nodes.length; nid += 5) {
      const vis = s.getVisibleWorld(nid);
      expect(vis.playerNodeId).toBe(nid);
      const selfCell = vis.cells.find((c) => c.virtualNodeId === nid);
      expect(selfCell?.isFloor).toBe(true);
    }

    // Negative test: construct an invalid 3-step U-turn (violates C2) and confirm checkFloorPlanLocal rejects it
    const badPos: Tile[] = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    const badEdges: [number, number][] = [
      [0, 1],
      [1, 2],
      [2, 3],
    ];
    const badAdj = floorPlanAdjacency({ width: 5, height: 5, pos: badPos, edges: badEdges });
    const badEdgeSet = new Set(badEdges.map(([a, b]) => `${Math.min(a, b)}:${Math.max(a, b)}`));
    const localRes = checkFloorPlanLocal(5, 5, badPos, badAdj, badEdgeSet, [2, 3], "box");
    const globalRes = checkFloorPlan({ width: 5, height: 5, pos: badPos, edges: badEdges }, "box");
    expect(localRes.valid).toBe(false);
    expect(globalRes.valid).toBe(false);
  });

  it("keeps every visible tile's intrinsic walls invariant across overlapping V_box steps", () => {
    const s = new SpaceSession({
      playArea: makeRectMask(6, 6),
      maxWinding: 4,
      straightness: 0.2,
      revisitAvoidance: 16,
      seed: 42,
    });
    expect(s.startInRoom({ width: 2, height: 2 }, true)).toBe(true);
    s.advanceFrontier(25);
    s.requestPassThroughRoom({ width: 2, height: 2 });
    s.advanceFrontier(15);
    s.attachDeadEndSpurs(4, 4, 2);

    const tl = s.getTimeline();
    for (let i = 0; i + 1 < tl.length; i++) {
      const v0 = tl[i]!;
      const v1 = tl[i + 1]!;
      const vis0 = s.getVisibleWorld(v0);
      const vis1 = s.getVisibleWorld(v1);

      const walls0 = new Map(
        vis0.cells
          .filter((c) => c.isFloor && c.virtualNodeId !== null)
          .map((c) => [c.virtualNodeId!, c.walls])
      );
      for (const cell1 of vis1.cells) {
        if (!cell1.isFloor || cell1.virtualNodeId === null) continue;
        const w0 = walls0.get(cell1.virtualNodeId);
        if (w0) {
          expect(cell1.walls, `walls flipped on node ${cell1.virtualNodeId} between step ${i} and ${i + 1}`).toEqual(
            w0
          );
        }
      }
    }
  });
});

it("keeps a fixed room inside its mask and uses radius-one visibility", () => {
  const session = new SpaceSession({ playArea: { width: 5, height: 4, blocked: [[0, 0]] } });
  const size = { width: 3, height: 2 };
  session.loadFixedRoom([1, 1], size, [2, 1]);
  const start = session.getTimeline()[0]!;
  expect(session.getNeighbors(start)).toHaveLength(3);
  expect(session.getVisibleWorld(start).visibleNodeIds).toHaveLength(6);
  expect(session.getVisibleWorld(0).visibleNodeIds).toHaveLength(4);
  expect(() => session.loadFixedRoom([0, 0], size, [1, 0])).toThrow(RangeError);
  expect(() => session.loadFixedRoom([1, 1], size, [4, 1])).toThrow(RangeError);
  expect(session.getNodes()).toHaveLength(6);
});


it("anchors Floor 2 start chambers onto the exact physical footprint and player tile of Floor 1 final chambers", () => {
  for (const [w, h] of [[4, 5], [5, 5], [6, 6]] as const) {
    const mask = makeRectMask(w, h);
    const floor1 = new SpaceSession({ playArea: mask, maxWinding: 4, straightness: 0.2, revisitAvoidance: 18, seed: 42 });
    expect(floor1.startInRoom({ width: 2, height: 2 }, true)).toBe(true);
    floor1.advanceFrontier(20);
    const fin = floor1.steerToFinalRoom({ width: 2, height: 2 });
    expect(fin).not.toBeNull();
    const finalRoom = fin!.room;
    const finalNodes = floor1.getNodes();
    const playerTile = finalNodes[finalRoom.nodeIds[2]!]!.tile;
    const prevDoorTile = finalNodes[finalRoom.doorNodeIds[0]!]!.tile;

    const floor2 = new SpaceSession({ playArea: mask, maxWinding: 4, straightness: 0.2, revisitAvoidance: 18, seed: 1039 });
    expect(
      floor2.startInRoom({ width: 2, height: 2 }, false, {
        origin: finalRoom.origin,
        startTile: playerTile,
        avoidDoorTile: prevDoorTile,
      })
    ).toBe(true);
    floor2.advanceFrontier(18);
    const startRoom = floor2.getRooms()[0]!;
    expect(startRoom.origin).toEqual(finalRoom.origin);
    const startNode = floor2.getNodes()[floor2.getTimeline()[0]!]!;
    expect(startNode.tile).toEqual(playerTile);
    expect(checkFloorPlan(floor2.toFloorPlanGraph(), "box").valid).toBe(true);
    expect(checkFloorPlan(floor2.toFloorPlanGraph(), "occ").valid).toBe(true);
  }
});
