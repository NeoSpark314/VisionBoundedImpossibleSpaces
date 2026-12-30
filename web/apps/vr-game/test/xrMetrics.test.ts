import { describe, expect, it } from "vitest";
import { Matrix4, Quaternion, Vector3 } from "three";
import { replayTransform, summarize } from "./xrMetrics.js";

describe("Quest benchmark", () => {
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
