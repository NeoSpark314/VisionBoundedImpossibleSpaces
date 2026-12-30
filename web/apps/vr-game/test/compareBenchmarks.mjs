import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { isDeepStrictEqual } from "node:util";

const gpuOnly = process.argv.includes("--gpu");
const paths = process.argv.slice(2).filter(p => p !== "--gpu");
if (!paths.length) throw new Error("Pass one or more recordings/*.benchmark.json paths");
let baseline;
const rows = paths.map(path => {
  const run = JSON.parse(readFileSync(path, "utf8"));
  const { version, clip, createdAt, fixture, hz, warmup, shadow, strength, textureSize,
    foveation, buffer, views, userAgent, replay, samples, summary } = run;
  const display = run.display ?? "masked"; // Older benchmark builds always drew the overlay.
  const settings = { display, version, clip, createdAt, fixture, hz, warmup, shadow, strength,
    textureSize, foveation, buffer, views, userAgent, timer: run.webglTimer?.status };
  if (version !== 1 || samples.length !== replay.frames || samples.length !== summary.frames ||
      !samples.length || replay.errors.length || views !== 2) throw new Error("Incomplete run: " + path);
  // Early headset reports inherited a placeholder zero from the visual replay.
  delete replay.extraGpuBuffers;
  baseline ??= { settings, replay, samples };
  if (!isDeepStrictEqual(settings, baseline.settings)) console.warn("Settings differ:", path);
  if (!isDeepStrictEqual(replay, baseline.replay) || samples.length !== baseline.samples.length ||
      samples.some((s, i) => s.node !== baseline.samples[i].node || s.clipSeconds !== baseline.samples[i].clipSeconds)) {
    console.warn("Replay diverged:", path);
  }
  const rest = samples.slice(1);
  const worst = rest.reduce((a, b) => !a || b.intervalMs > a.intervalMs ? b : a, null);
  const ms = n => Number(n.toFixed(2));
  if (gpuOnly) {
    const gpuPath = path.replace(/\.benchmark\.json$/, ".gpu.json");
    const file = basename(path);
    if (!run.runId || !existsSync(gpuPath)) return { file, display, status: "No VrApi capture" };
    const gpu = JSON.parse(readFileSync(gpuPath, "utf8"));
    if (gpu.runId !== run.runId || gpu.hz !== hz || gpu.startEpochMs !== run.timing.startEpochMs ||
        (gpu.display ?? "masked") !== display) {
      throw new Error("Unmatched GPU report: " + gpuPath);
    }
    const { count, coverage, p50, p95, max, overBudget } = gpu.summary;
    const peak = gpu.windows.reduce((a, b) => !a || b.appMs > a.appMs ? b : a, null);
    return { file, display, hz, budgetMs: ms(1000 / hz), windows: count, coveragePct: ms(coverage * 100),
      p50, p95, max, overBudget, peakFrames: peak && [peak.first, peak.last].join("-"),
      nodes: peak?.nodes.join(","), MHz: peak?.gpuMHz };
  }
  return {
    file: basename(path), display, hz, shadow, fps: ms(summary.fps),
    p95: ms(summary.intervalMs.p95), p99: ms(summary.intervalMs.p99),
    missedSlots: summary.estimatedMissedSlots, firstMs: ms(samples[0].intervalMs),
    laterMaxMs: worst && ms(worst.intervalMs), laterFrame: worst?.frame,
    ...(run.webglTimer ? { webgl: run.webglTimer.status, queries: summary.gpuMs?.count ?? 0,
      webglP95: summary.gpuMs && ms(summary.gpuMs.p95) } : {}),
    simulationP95: ms(summary.simulationMs.p95), submitP95: ms(summary.submitMs.p95),
  };
});
console.table(rows);
