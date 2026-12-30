import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { isDeepStrictEqual } from "node:util";

const paths = process.argv.slice(2);
if (!paths.length) throw new Error("Pass one or more recordings/*.benchmark.json paths");
let baseline;
const rows = paths.map(path => {
  const run = JSON.parse(readFileSync(path, "utf8"));
  const { version, clip, createdAt, fixture, hz, warmup, shadow, strength, textureSize,
    foveation, buffer, views, userAgent, replay, samples, summary } = run;
  const settings = { version, clip, createdAt, fixture, hz, warmup, shadow, strength,
    textureSize, foveation, buffer, views, userAgent };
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
  return {
    file: basename(path), hz, shadow, fps: ms(summary.fps),
    p95: ms(summary.intervalMs.p95), p99: ms(summary.intervalMs.p99),
    missedSlots: summary.estimatedMissedSlots, firstMs: ms(samples[0].intervalMs),
    laterMaxMs: worst && ms(worst.intervalMs), laterFrame: worst?.frame,
    simulationP95: ms(summary.simulationMs.p95), submitP95: ms(summary.submitMs.p95),
  };
});
console.table(rows);
