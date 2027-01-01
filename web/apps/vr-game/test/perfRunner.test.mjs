import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Headset } from "./perf/headset.mjs";
import { compare, planPass, summarize, toBaseline, toMarkdown } from "./perf/report.mjs";
import { parseVrApi, readWindows } from "./perf/vrApi.mjs";

const line = (time, ms, mhz = 545, pid = 123) =>
  `   ${time.toFixed(3)} ${pid} 5678 I VrApi   : FPS=89/90,Prd=30ms,Tear=0,Early=0,Stale=1,CPU4/GPU=4/4,1651/${mhz}MHz,TW=0.76ms,App=${ms}ms,CPU&GPU=17ms,GPU%=0.82,CPU%=0.3`;

describe("Quest log", () => {
  it("only reads the browser at the right refresh rate", () => {
    expect(parseVrApi(line(1, 8.3), 123, 90)).toEqual({ end: 1000, fps: 89, appMs: 8.3, warpMs: .76, cpuMHz: 1651, gpuMHz: 545, stale: 1 });
    expect(parseVrApi(line(1, 8), 321, 90)).toBeUndefined();
    expect(parseVrApi(line(1, 8), 123, 72)).toBeUndefined();
    expect(parseVrApi(line(1, 0), 123, 90)).toBeUndefined();
  });

  it("drops readings without a neighbour, because nobody knows what they cover", () => {
    const windows = readWindows([line(1, 50), line(2, 8), line(3, 9), line(6, 40), line(7, 10)], 123, 90);
    expect(windows.map(w => [w.start, w.end, w.appMs])).toEqual([[1000, 2000, 8], [2000, 3000, 9], [6000, 7000, 10]]);
  });
});

/** Ten seconds per visit. `ms` says what each visit costs. */
function session(costs, mhz = () => 545) {
  const visits = [], lines = [];
  costs.forEach(([id, ms, plain = "plain/wall"], i) => {
    const from = i * 10000;
    visits.push({ id, plain, from, measuredFrom: from + 2000, to: from + 10000, frames: 720, cpuP50: 3, cpuP95: 4, draws: 50, triangles: 9000,
      missedSlots: 0, worstMs: 12, programs: [], buffers: 0, errors: [] });
    // The first two seconds are slow on purpose. They must not count.
    for (let s = 1; s <= 10; s++) lines.push(line(i * 10 + s, s <= 2 ? 99 : ms, mhz(i, s)));
  });
  return { visits, windows: readWindows(lines, 123, 90) };
}

describe("Quest report", () => {
  it("shows what a thing costs over the plain passage", () => {
    const { visits, windows } = session([["plain/wall", 6], ["wall/new", 7.5], ["plain/wall", 6.1], ["wall/new", 7.7], ["plain/wall", 6]]);
    const summary = summarize(visits, windows, 545);
    expect(summary).toMatchObject({ gpuMHz: 545, pinned: true, driftMs: 0 });
    expect(summary.cases.find(c => c.id === "wall/new")).toMatchObject({ visits: 2, gpuMs: 7.6, gpuPeak: 7.7, overPlain: 1.57, windows: 16, missed: 1 });
  });

  it("compares one clock only, also when the headset ignored the pin", () => {
    const one = session([["plain/wall", 6]], (_i, s) => s === 5 ? 640 : 545);
    expect(summarize(one.visits, one.windows, 545).cases[0]).toMatchObject({ windows: 7, dropped: 1 });
    const other = session([["plain/wall", 6]], (_i, s) => s === 5 ? 545 : 599);
    expect(summarize(other.visits, other.windows, 545)).toMatchObject({ gpuMHz: 599, pinned: false });
  });

  it("shows real play on its own, with missed frames and the clocks the headset chose", () => {
    const { visits, windows } = session([["walk/floor_1", 8]], () => 456);
    const text = toMarkdown({ title: "T", hz: 90, facts: [], summary: summarize([], windows, 545), live: summarize(visits, windows, null) });
    expect(text).toMatch(/walk\/floor_1 \| 1 \| 8 \| \d+\/456 \|/);
    expect(text).not.toContain("What stands out");
  });

  it("calls a case slower only beyond the noise between runs", () => {
    const measure = ms => { const s = session([["plain/wall", 6], ["wall/a", ms]]); return summarize(s.visits, s.windows, 545); };
    const baseline = toBaseline(measure(7), { browser: "1", shadow: "512", commit: "abc", date: "2026-01-01" });
    expect(baseline.cases["wall/a"]).toMatchObject({ commit: "abc", gpuMs: 7, gpuPeak: 7 });
    const verdict = ms => compare(measure(ms), baseline).find(c => c.id === "wall/a").gpu.verdict;
    expect(verdict(7.2)).toBe("same");
    expect(verdict(7.4)).toBe("slower");
    expect(verdict(6.6)).toBe("faster");
    expect(toMarkdown({ title: "T", hz: 90, facts: [], summary: measure(7.4), baseline })).toContain("wall/a got slower");
    expect(toMarkdown({ title: "T", hz: 90, facts: [], summary: measure(12) })).toContain("wall/a needs more than one frame");
    expect(compare({ ...measure(9), gpuMHz: 599 }, baseline).find(c => c.id === "wall/a").gpu.verdict).toBe("");
  });

  it("plays the plain passage first, and last in a long pass, in a repeatable order", () => {
    const cases = ["plain/wall", ...Array.from({ length: 20 }, (_, i) => "wall/" + i)], order = planPass(cases, 3);
    expect(planPass(cases, 3)).toEqual(order);
    expect(planPass(cases, 4)).not.toEqual(order);
    expect(order.flatMap((id, i) => id === "plain/wall" ? [i] : [])).toEqual([0, 21]);
    expect(planPass(cases.slice(0, 9), 3).filter(id => id === "plain/wall")).toHaveLength(1);
    expect(new Set(order)).toEqual(new Set(cases));
  });
});

describe("Quest settings", () => {
  let folder, stateFile, properties, proximity, boundary, refuse, devices;
  const exec = async (_file, args) => {
    if (args[0] === "devices") return `List of devices attached\n${devices.map(d => d + "\tdevice\n").join("")}\n`;
    if (args.includes("boundary")) {
      const action = args.at(-1);
      if (action !== "status") boundary = action === "enable";
      return boundary ? "Guardian: enabled" : "Guardian: disabled (paused)";
    }
    if (args.includes("proximity")) {
      const action = args.at(-1);
      if (action !== "status") proximity = action === "enable";
      return proximity ? "Proximity sensor: enabled" : "Proximity sensor: disabled";
    }
    const command = args.at(-1), get = command.match(/^getprop (\S+)$/), set = command.match(/^setprop (\S+) '(.*)'$/);
    if (get) return (properties[get[1]] ?? "") + "\n";
    if (set && set[1] !== refuse) properties[set[1]] = set[2];
    return "";
  };
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "quest-"));
    stateFile = join(folder, "state.json");
    properties = { "debug.oculus.gpuLevel": "2" };
    proximity = boundary = true;
    refuse = undefined;
    devices = ["QUEST"];
  });
  afterEach(() => rmSync(folder, { recursive: true }));
  const connect = () => Headset.connect({ stateFile, adb: "adb", exec, wanted: undefined });

  it("holds the clocks still and puts everything back, also from a later run", async () => {
    await (await connect()).hold();
    expect(properties).toMatchObject({ "debug.oculus.gpuLevel": "4", "debug.crcs.disable_charging_boost": "1", "debug.oculus.foveation.dynamic": "0" });
    expect([proximity, boundary]).toEqual([false, false]);
    const later = await connect();
    await expect(later.hold()).rejects.toThrow("never restored");
    expect(await later.restore()).toBe(true);
    expect(properties).toEqual({ "debug.oculus.gpuLevel": "2", "debug.oculus.cpuLevel": "-1", "debug.crcs.disable_charging_boost": "0", "debug.oculus.foveation.dynamic": "" });
    expect([proximity, boundary]).toEqual([true, true]);
    expect(await later.restore()).toBe(false);
  });

  it("leaves off what was off before, and keeps the boundary for somebody who wears the headset", async () => {
    proximity = false;
    const headset = await connect();
    await headset.hold();
    await headset.restore();
    expect([proximity, boundary]).toEqual([false, true]);
    await headset.hold(true);
    expect(boundary).toBe(true);
  });

  it("takes the cable when one headset is also on Wi-Fi, and restores a run over the other connection", async () => {
    properties["ro.serialno"] = "QUEST";
    devices = ["192.168.0.9:5555", "QUEST"];
    const cable = await connect();
    expect(cable.serial).toBe("QUEST");
    await cable.hold();
    devices = ["192.168.0.9:5555"];
    const wifi = await connect();
    expect(wifi.serial).toBe("192.168.0.9:5555");
    expect(await wifi.restore()).toBe(true);
  });

  it("keeps its notes until every setting is really back", async () => {
    const headset = await connect();
    await headset.hold();
    refuse = "debug.oculus.cpuLevel";
    await expect(headset.restore()).rejects.toThrow("not restored yet");
    expect(proximity).toBe(true);
    expect(JSON.parse(readFileSync(stateFile, "utf8")).properties["debug.oculus.gpuLevel"]).toBe("2");
    refuse = undefined;
    await headset.restore();
    expect(existsSync(stateFile)).toBe(false);
  });
});
