import { describe, expect, it } from "vitest";
import { gpuReport, parseVrApi } from "./questGpu.mjs";

const line = (time, ms) => `   ${time}.000 123 5678 I VrApi   : FPS=89/90,Stale=1,CPU4/GPU=4/4,1651/640MHz,TW=0.76ms,App=${ms}ms,CPU&GPU=17ms,GPU%=0.82,CPU%=0.3`;
const run = {
  runId: "example", hz: 90,
  timing: { startEpochMs: 1500, endEpochMs: 6500, callbackDurationMs: 5000 },
  samples: Array.from({ length: 500 }, (_, i) => ({ frame: i + 1, intervalMs: 10, node: Math.floor(i / 100) })),
};

describe("Quest runtime GPU timing", () => {
  it("only accepts application timing for the target process and rate", () => {
    expect(parseVrApi(line(1, 8.3), 123, 90)).toMatchObject({
      appMs: 8.3, gpuMHz: 640, warpMs: .76, stale: 1, utilization: .82,
    });
    expect(parseVrApi(line(1, 8), 321, 90)).toBeUndefined();
    expect(parseVrApi(line(1, 8), 123, 72)).toBeUndefined();
    expect(parseVrApi(line(1, 0), 123, 90)).toBeUndefined();
    expect(parseVrApi(line(1, 8).replace("App=", "Other="), 123, 90)).toBeUndefined();
  });

  it("excludes partial windows and gaps and maps the remaining windows to replay frames", () => {
    const report = gpuReport(run, [line(1, 50), line(2, 20), line(3, 8), line(5, 9), line(6, 12), line(7, 42)], 123);
    expect(report.display).toBe("masked");
    expect(gpuReport({ ...run, display: "unmasked" }, [], 123).display).toBe("unmasked");
    expect(report.summary).toEqual({ count: 2, coverage: .4, p50: 8, p95: 12, max: 12, overBudget: 1 });
    expect(report.windows[0]).toMatchObject({ first: 51, last: 150, nodes: [0, 1] });
    expect(report.windows[1]).toMatchObject({ first: 351, last: 450 });
    expect(gpuReport(run, [], 123).summary.p95).toBeNull();
    expect(() => gpuReport({ ...run, timing: { ...run.timing, endEpochMs: 9000 } }, [], 123)).toThrow();
  });
});
