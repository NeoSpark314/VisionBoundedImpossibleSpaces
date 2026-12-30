import { describe, expect, it } from "vitest";
import { Matrix4, Quaternion, Vector3 } from "three";
import { XrGpuTimer } from "./xrGpuTimer.js";
import { replayDisplay, replayTransform, summarize, type Sample } from "./xrMetrics.js";

describe("Quest benchmark", () => {
  it("only removes the comfort screen on explicit unattended starts", () => {
    expect(replayDisplay(true)).toBe("masked");
    expect(replayDisplay(true, "unmasked")).toBe("masked");
    expect(replayDisplay(false)).toBe("masked");
    expect(replayDisplay(false, "masked")).toBe("masked");
    expect(replayDisplay(false, "unmasked")).toBe("unmasked");
  });

  it("measures callback cadence and counts multiple missed slots per stall", () => {
    const samples = [10, 10, 30, 10].map((intervalMs, frame) => ({
      frame, intervalMs, clipSeconds: frame / 72, node: 1,
      simulationMs: 1, submitMs: 3, draws: 20, triangles: 500,
    }));
    const result = summarize(samples, 100);
    expect(result.fps).toBeCloseTo(1000 / 15);
    expect(result.intervalMs.p95).toBe(30);
    expect(result.estimatedMissedSlots).toBe(2);
    expect(result.worst[0]?.frame).toBe(2);
    expect(samples[0]?.frame).toBe(0);
    expect(() => summarize([], 72)).toThrow();
    expect(() => summarize([{ ...samples[0]!, intervalMs: 0 }], 72)).toThrow();
  });

  it("attributes delayed WebGL timings to their own frame and discards disjoint or pending results", () => {
    let ready = false, disjoint = false, deleted = 0;
    const gl = {
      getExtension: () => ({ TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 }),
      createQuery: () => ({}), beginQuery() {}, endQuery() {},
      getParameter: () => disjoint, QUERY_RESULT_AVAILABLE: 3, QUERY_RESULT: 4,
      getQueryParameter: (_query: unknown, key: number) => key === 3 ? ready : 8_100_000,
      deleteQuery: () => deleted++,
    } as unknown as WebGL2RenderingContext;
    const timer = new XrGpuTimer(gl, 1);
    const samples: Sample[] = [1, 2, 3, 4].map(frame => ({
      frame, clipSeconds: frame / 90, node: 1, intervalMs: 11,
      simulationMs: 1, submitMs: 3, draws: 20, triangles: 500,
    }));
    for (const sample of samples) {
      ready = sample.frame >= 3;
      disjoint = sample.frame === 4;
      timer.poll();
      timer.begin(sample);
      timer.end();
    }
    timer.dispose();
    expect(deleted).toBe(3);
    expect(timer.report()).toMatchObject({ issued: 3, disjoint: 1 });
    expect(samples.map(s => s.gpuMs)).toEqual([8.1, undefined, undefined, undefined]);
    expect(summarize(samples, 90).gpuMs).toMatchObject({ count: 1, coverage: .25, p95: 8.1 });
    const unsupported = new XrGpuTimer({ getExtension: () => null } as unknown as WebGL2RenderingContext, 10);
    unsupported.begin(samples[1]!);
    expect(unsupported.report()).toMatchObject({ issued: 0, status: "unavailable" });
  });

  it("cancels the live head pose while retaining both eye offsets in recorded space", () => {
    const viewer = new Matrix4().makeRotationY(.8).setPosition(1, 1.6, 2);
    const head = new Vector3(3, 1.7, -4);
    const rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -.6);
    const transform = replayTransform(head, rotation, new Float32Array(viewer.elements));
    for (const x of [-.032, .032]) {
      const actual = new Vector3(x, 0, 0).applyMatrix4(viewer).applyMatrix4(transform);
      const expected = new Vector3(x, 0, 0).applyQuaternion(rotation).add(head);
      expect(actual.distanceTo(expected)).toBeLessThan(1e-6);
    }
  });
});
