import { within } from "./vrApi.mjs";

export const PLAIN = "plain/";
/** Differences below this are noise, however steady the runs look. */
const FLOOR_MS = 0.15;
const DRIFT_MS = 0.4;
const MIN_WINDOWS = 3;

const sorted = values => [...values].sort((a, b) => a - b);
export const median = values => {
  const s = sorted(values), mid = s.length >> 1;
  return s.length ? (s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2) : null;
};
const spread = values => values.length > 1 ? Math.max(...values) - Math.min(...values) : null;
const round = (n, digits = 2) => n === null || n === undefined ? null : Number(n.toFixed(digits));

function commonClock(windows) {
  const count = new Map();
  for (const { gpuMHz } of windows) if (gpuMHz) count.set(gpuMHz, (count.get(gpuMHz) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/**
 * Turn visits of cases into one row per case. Only readings at one and the same GPU clock are comparable.
 * That is the pinned clock. If the browser ignored the pin, it is the clock seen most often.
 */
export function summarize(visits, windows, pinnedMHz) {
  const placed = visits.map(visit => ({ visit, windows: within(windows, visit.measuredFrom, visit.to) }));
  const all = placed.flatMap(p => p.windows);
  const usual = commonClock(all), atPin = all.filter(w => w.gpuMHz === pinnedMHz).length;
  const pinned = all.length > 0 && atPin >= all.length / 2;
  const gpuMHz = pinned ? pinnedMHz : usual;
  const byId = new Map();
  for (const { visit, windows } of placed) {
    const kept = windows.filter(w => w.gpuMHz === gpuMHz);
    const entry = byId.get(visit.id) ?? { visits: [], gpu: [], windows: 0, dropped: 0 };
    entry.visits.push(visit);
    entry.windows += kept.length;
    entry.dropped += windows.length - kept.length;
    if (kept.length >= MIN_WINDOWS) entry.gpu.push(median(kept.map(w => w.appMs)));
    byId.set(visit.id, entry);
  }
  const plainGpu = new Map([...byId].filter(([id]) => id.startsWith(PLAIN)).map(([id, e]) => [id, median(e.gpu)]));
  const cases = [...byId].map(([id, { visits, gpu, windows, dropped }]) => {
    const over = plainGpu.get(visits[0].plain), of = key => median(visits.map(v => v[key]));
    const gpuMs = median(gpu);
    return {
      id, plain: visits[0].plain, visits: visits.length, windows, dropped,
      gpuMs: round(gpuMs), gpuSpread: round(spread(gpu)),
      overPlain: gpuMs === null || over === null || over === undefined || id.startsWith(PLAIN) ? null : round(gpuMs - over),
      cpuMs: round(of("cpuP50")), cpuSpread: round(spread(visits.map(v => v.cpuP50))), cpuP95: round(of("cpuP95")),
      draws: Math.round(of("draws")), triangles: Math.round(of("triangles")),
      late: visits.reduce((n, v) => n + v.missedSlots, 0), frames: visits.reduce((n, v) => n + v.frames, 0),
      worstMs: round(Math.max(...visits.map(v => v.worstMs))),
      programs: [...new Set(visits.flatMap(v => v.programs))], buffers: Math.max(...visits.map(v => v.buffers)),
      errors: [...new Set(visits.flatMap(v => v.errors))],
    };
  });
  const order = visits.filter(v => v.id.startsWith(PLAIN));
  const drift = Math.max(0, ...[...plainGpu.keys()].map(id => {
    const values = placed.filter(p => p.visit.id === id && order.includes(p.visit))
      .map(p => median(p.windows.filter(w => w.gpuMHz === gpuMHz).map(w => w.appMs))).filter(v => v !== null);
    return values.length > 1 ? Math.abs(values.at(-1) - values[0]) : 0;
  }));
  return { gpuMHz, pinned, driftMs: round(drift), cases };
}

/** Small and free of anything about the device, so it can live in the repository. */
export function toBaseline(summary, { browser, shadow, commit, date }) {
  return { date, browser, shadow, gpuMHz: summary.gpuMHz, cases: Object.fromEntries(summary.cases
    .filter(c => !c.errors.length).sort((a, b) => a.id < b.id ? -1 : 1)
    .map(({ id, gpuMs, gpuSpread, cpuMs, cpuSpread, draws, triangles }) => [id, { commit, gpuMs, gpuSpread, cpuMs, cpuSpread, draws, triangles }])) };
}

/** Slower only counts when it is more than two runs of the same build differ from each other. */
function judge(now, nowSpread, before, beforeSpread) {
  if (now === null || before === null || before === undefined) return { delta: null, verdict: "" };
  const delta = round(now - before);
  if (nowSpread === null || beforeSpread === null) return { delta, verdict: "" };
  const limit = Math.max(FLOOR_MS, nowSpread, beforeSpread);
  return { delta, verdict: delta > limit ? "slower" : delta < -limit ? "faster" : "same" };
}

export function compare(summary, baseline) {
  const comparable = !!baseline && baseline.gpuMHz === summary.gpuMHz;
  return summary.cases.map(row => {
    const old = baseline?.cases[row.id];
    return { ...row, isNew: !!baseline && !old,
      gpu: judge(row.gpuMs, row.gpuSpread, comparable ? old?.gpuMs : null, old?.gpuSpread ?? null),
      cpu: judge(row.cpuMs, row.cpuSpread, old?.cpuMs, old?.cpuSpread ?? null) };
  });
}

const cell = value => value === null || value === undefined || value === "" ? "–" : String(value);
const change = ({ delta, verdict }) => delta === null ? "–" : `${delta > 0 ? "+" : ""}${delta}${verdict && verdict !== "same" ? ` **${verdict}**` : ""}`;

/** `live` is the summary of the pass with the runtime's own clocks. */
export function toMarkdown({ title, hz, facts, summary, baseline, live }) {
  const rows = compare(summary, baseline).sort((a, b) => (b.gpuMs ?? 0) - (a.gpuMs ?? 0) || (b.cpuMs ?? 0) - (a.cpuMs ?? 0));
  const slower = rows.filter(r => r.gpu.verdict === "slower" || r.cpu.verdict === "slower");
  // What the plain passage loads itself is listed once, there, and not again for every case.
  const usual = new Map(rows.filter(r => r.id.startsWith(PLAIN)).map(r => [r.id, r]));
  const firstUse = rows.flatMap(r => {
    const known = r.id.startsWith(PLAIN) ? undefined : usual.get(r.plain);
    const programs = r.programs.filter(name => !known?.programs.includes(name)), buffers = r.buffers - (known?.buffers ?? 0);
    return programs.length || buffers > 0 ? [{ id: r.id, programs, buffers: Math.max(0, buffers) }] : [];
  });
  const failed = rows.filter(r => r.errors.length);
  const thin = summary.gpuMHz ? rows.filter(r => r.gpuMs === null) : [];
  const out = [`# ${title}`, "", ...facts.map(f => `- ${f}`)];
  if (summary.gpuMHz) {
    out.push(`- GPU times at ${summary.gpuMHz} MHz${summary.pinned ? "" : " (the browser did not keep the pinned clock, so other readings were dropped)"}. One frame has ${round(1000 / hz)} ms.`);
    if (summary.driftMs > DRIFT_MS) out.push(`- **The plain passage drifted by ${summary.driftMs} ms during the run.** Repeat it with a cooler headset before trusting small differences.`);
    if (baseline && baseline.gpuMHz !== summary.gpuMHz) out.push(`- The baseline was measured at ${baseline.gpuMHz} MHz, so GPU times are not compared.`);
  }
  out.push("", "## What stands out", "");
  const notes = [
    ...failed.map(r => `**${r.id} failed:** ${r.errors.join("; ")}`),
    ...slower.map(r => `**${r.id} got slower:** GPU ${change(r.gpu)} ms, CPU ${change(r.cpu)} ms`),
    ...firstUse.map(r => `**${r.id} still loads something during play:** ${r.programs.length} shaders, ${r.buffers} buffers${r.programs.length ? ` (${r.programs.join(", ")})` : ""}`),
    ...(thin.length ? [`Too few steady GPU readings for: ${thin.map(r => r.id).join(", ")}`] : []),
    ...(baseline ? [] : ["There is no baseline yet, so nothing is judged slower or faster."]),
  ];
  out.push(...(notes.length ? notes.map(n => `- ${n}`) : ["- Nothing. No case got slower and nothing loads during play."]));
  out.push("", "## Cases", "", "| Case | GPU ms | Over plain | vs. baseline | Spread | CPU ms | CPU p95 | vs. baseline | Late frames | Worst ms | Draws | Triangles |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map(r => `| ${[r.id + (r.isNew ? " (new)" : ""), cell(r.gpuMs), cell(r.overPlain), change(r.gpu), cell(r.gpuSpread), cell(r.cpuMs), cell(r.cpuP95),
      change(r.cpu), `${r.late}/${r.frames}`, cell(r.worstMs), r.draws, r.triangles].join(" | ")} |`));
  if (live) out.push("", `## Real play at ${hz} Hz`, "", "The headset chose its own clocks, without the extra speed it gets from a charger.", "",
    "| Case | Late frames | Share | Worst ms |", "| --- | --- | --- | --- |",
    ...[...live.cases].sort((a, b) => b.late / b.frames - a.late / a.frames)
      .map(r => `| ${r.id} | ${r.late}/${r.frames} | ${(100 * r.late / r.frames).toFixed(2)}% | ${cell(r.worstMs)} |`));
  return out.join("\n") + "\n";
}

/** Shuffle the same way for the same seed, with the plain passages at both ends and in between. */
export function planPass(cases, seed, every = 8) {
  let state = seed >>> 0;
  const random = () => { // mulberry32
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
  const rest = cases.filter(id => !id.startsWith(PLAIN)), plain = cases.filter(id => id.startsWith(PLAIN));
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  const out = [...plain];
  rest.forEach((id, i) => { out.push(id); if ((i + 1) % every === 0 && i + 1 < rest.length) out.push(...plain); });
  return rest.length ? [...out, ...plain] : out;
}
