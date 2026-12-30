import { Matrix4, Quaternion, Vector3 } from "three";

// A manual click always gets the comfort screen. The helper supplies a
// one-click override instead of leaving an unsafe setting in the URL.
export function replayDisplay(trustedClick: boolean, remoteDisplay?: string) {
  return !trustedClick && remoteDisplay === "unmasked" ? "unmasked" : "masked";
}

export interface Sample {
  frame: number;
  clipSeconds: number;
  node: number;
  intervalMs: number;
  simulationMs: number;
  submitMs: number;
  gpuMs?: number;
  draws: number;
  triangles: number;
}

// Preserve each real eye's offset and projection relative to the viewer.
// This transform belongs only to the test camera, never the tracked game rig.
export function replayTransform(position: Vector3, orientation: Quaternion, viewer: Float32Array) {
  return new Matrix4().compose(position, orientation.clone().normalize(), new Vector3(1, 1, 1))
    .multiply(new Matrix4().fromArray(viewer).invert());
}

function distribution(values: number[]) {
  values.sort((a, b) => a - b);
  const at = (p: number) => values[Math.ceil(p * values.length) - 1]!;
  return {
    mean: values.reduce((a, b) => a + b, 0) / values.length,
    p50: at(.5), p95: at(.95), p99: at(.99), max: at(1),
  };
}

export function summarize(samples: Sample[], hz: number) {
  if (!samples.length || !(hz > 0) || samples.some(s => !(s.intervalMs > 0))) {
    throw new Error("Missing or invalid XR timing");
  }
  const gpu = samples.flatMap(s => s.gpuMs === undefined ? [] : [s.gpuMs]);
  const budgetMs = 1000 / hz;
  const intervalMs = distribution(samples.map(s => s.intervalMs));
  return {
    frames: samples.length, budgetMs, fps: 1000 / intervalMs.mean, intervalMs,
    estimatedMissedSlots: samples.reduce((n, s) => n + Math.max(0, Math.round(s.intervalMs / budgetMs) - 1), 0),
    gpuMs: gpu.length ? { ...distribution(gpu), count: gpu.length, coverage: gpu.length / samples.length } : null,
    simulationMs: distribution(samples.map(s => s.simulationMs)),
    submitMs: distribution(samples.map(s => s.submitMs)),
    draws: distribution(samples.map(s => s.draws)),
    triangles: distribution(samples.map(s => s.triangles)),
    worst: [...samples].sort((a, b) => b.intervalMs - a.intervalMs).slice(0, 10),
  };
}
