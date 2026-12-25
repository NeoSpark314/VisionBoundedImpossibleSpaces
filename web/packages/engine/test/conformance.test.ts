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
  checkWalk,
  computeBoundedSteering,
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
});
