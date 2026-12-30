import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const directory = fileURLToPath(new URL("../recordings/", import.meta.url));

export function parseVrApi(line, pid, hz) {
  const match = line.match(/^\s*(\d+\.\d+)\s+(\d+)\s+\d+\s+I\s+VrApi\s*:\s*FPS=(\d+)\/(\d+),/);
  if (!match || Number(match[2]) !== pid || Number(match[4]) !== hz) return;
  const app = line.match(/,App=([\d.]+)ms,/);
  if (!(Number(app?.[1]) > 0)) return;
  const field = pattern => {
    const n = Number(line.match(pattern)?.[1]);
    return Number.isFinite(n) ? n : null;
  };
  return {
    endEpochMs: Math.round(Number(match[1]) * 1000), fps: Number(match[3]),
    appMs: Number(app[1]), warpMs: field(/,TW=([\d.]+)ms,/),
    gpuMHz: field(/,\d+\/(\d+)MHz,/), utilization: field(/,GPU%=([\d.]+),/),
    stale: field(/,Stale=(\d+),/),
  };
}

// VrApi publishes roughly once a second. Use consecutive timestamps from
// Quest's wall clock and keep only complete windows inside the replay.
export function gpuReport(run, lines, pid) {
  const { timing, samples, hz, runId } = run;
  const { startEpochMs, endEpochMs, callbackDurationMs } = timing;
  const elapsed = endEpochMs - startEpochMs;
  if (!(elapsed > 0) || !(Math.abs(elapsed - callbackDurationMs) < 100)) {
    throw new Error("Unreliable Quest clock alignment");
  }
  const windows = [];
  let previous, frame = 0, cursor = startEpochMs, coveredMs = 0;
  function advance(until) {
    while (frame < samples.length && cursor < until) cursor += samples[frame++].intervalMs;
  }
  for (const line of lines) {
    const row = parseVrApi(line, pid, hz);
    if (!row) continue;
    const from = previous;
    previous = row.endEpochMs;
    if (from == null || from < startEpochMs || previous > endEpochMs) continue;
    const duration = previous - from;
    if (duration < 750 || duration > 1250) continue;
    advance(from);
    const first = frame;
    advance(previous);
    if (frame === first) continue;
    coveredMs += duration;
    windows.push({ ...row, duration, first: samples[first].frame, last: samples[frame - 1].frame,
      nodes: [...new Set(samples.slice(first, frame).map(s => s.node))] });
  }
  const sorted = windows.map(w => w.appMs).sort((a, b) => a - b);
  const at = p => sorted[Math.ceil(sorted.length * p) - 1] ?? null;
  return { source: "VrApi", display: run.display ?? "masked", runId, hz, startEpochMs, windows, summary: {
    count: windows.length, coverage: coveredMs / elapsed,
    p50: at(.5), p95: at(.95), max: at(1),
    overBudget: windows.filter(w => w.appMs > 1000 / hz).length,
  } };
}

export function startGpuCapture() {
  const adb = process.env.HZDB_ADB_PATH || "adb";
  const serial = process.env.ANDROID_SERIAL;
  const args = serial ? ["-s", serial] : [];
  const pid = Number(execFileSync(adb, [...args, "shell", "pidof", "com.oculus.browser"],
    { encoding: "utf8", timeout: 5000, windowsHide: true }).trim());
  if (!Number.isInteger(pid) || pid <= 0) throw new Error("Quest Browser process unavailable");
  const runId = randomUUID();
  mkdirSync(directory, { recursive: true });
  const prior = new Set(readdirSync(directory));
  const child = spawn(adb, [...args, "logcat", "-T", "1", "-v", "epoch", "--pid=" + pid, "-s", "VrApi:I"],
    { windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
  let log = "", failure;
  child.on("error", err => { failure = err; });
  child.stdout.setEncoding("utf8").on("data", chunk => { log += chunk; });
  return {
    runId,
    stop: () => child.kill(),
    async collect() {
      const deadline = Date.now() + 180000;
      while (Date.now() < deadline) {
        await sleep(1000);
        if (failure) throw failure;
        if (child.exitCode !== null) throw new Error("Quest log stream ended early");
        for (const file of readdirSync(directory)) {
          if (prior.has(file) || !file.endsWith(".benchmark.json")) continue;
          let run;
          try { run = JSON.parse(readFileSync(join(directory, file), "utf8")); }
          catch { continue; } // Vite may still be writing.
          if (run.runId !== runId) { prior.add(file); continue; }
          const report = gpuReport(run, log.split(/\r?\n/), pid);
          const name = file.replace(/\.benchmark\.json$/, ".gpu.json");
          writeFileSync(join(directory, name), JSON.stringify(report), { flag: "wx" });
          console.log(name, report.summary);
          if (!report.windows.length) throw new Error("No matching VrApi GPU samples");
          return;
        }
      }
      throw new Error("No matching report after 180 s. Check the benchmark tab and headset.");
    },
  };
}
