// Node 22+. `npm run quest` for help. Works with the headset alone, no other tool has to be running.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createServer } from "vite";
import { Headset, PINNED } from "./headset.mjs";
import { planPass, summarize, toBaseline, toMarkdown } from "./report.mjs";
import { readWindows } from "./vrApi.mjs";

const PORT = 5175;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const RECORDINGS = join(ROOT, "recordings");
const BASELINE = join(ROOT, "test/perf/baseline.json");
const STATE = join(RECORDINGS, "quest-settings-to-restore.json");
const HELP = `npm run quest -- <what> [options]

  quick             heavy moments, every interaction by hand and the recorded walk, about 4 minutes
  new               whatever has no baseline yet, such as an object you just added
  objects           every wall, floor, ceiling, item and big object, about 6 minutes
  expedition        lobby, lifts and two floors through the real game, about 4 minutes
  <case> ...        single cases or groups, such as wall/winch_gate, hand or walk
  list              names of all cases
  tries             what --try can take out of the picture
  check             look at the headset without changing anything
  restore           put back headset settings after a run that was cut off

  --passes N        play every case N times and average (default 1)
  --live            add a pass as players get it, with passthrough and the headset's own clock speeds.
                    With --passes 0 only that one
  --try A,B+C       play the cases again for each name, with something taken out of the picture.
                    \`tries\` lists the names. Over plain then shows the change
  --save-baseline   keep the result as the baseline for later runs
  --worn            show a calm screen, for a person who wears the headset
  --shadow N        shadow quality 0, 256, 512 or 1024 (default 512)
  --textures NAME   stone and iron textures normal or high (default normal)
  --desktop         run in a browser on this computer, without GPU times. Prints the address to open`;

const say = text => console.log(text);

/** Serves the game plus a small mailbox through which the page reports. Files that change do not reload the page. */
async function serve() {
  const listeners = new Set(), plans = new Map();
  const mailbox = { name: "quest-performance", configureServer(server) {
    server.middlewares.use("/__perf", async (req, res) => {
      const url = new URL(req.url, "http://localhost"), key = url.searchParams.get("batch");
      const answer = (code, body) => { res.statusCode = code; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body)); };
      if (!plans.has(key)) return answer(404, { error: "Unknown batch" });
      if (url.pathname === "/plan") return answer(200, plans.get(key));
      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const event = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        for (const listener of [...listeners]) listener(key, event);
        answer(200, {});
      } catch { answer(400, { error: "Bad event" }); }
    });
  } };
  const server = await createServer({ root: ROOT, configFile: join(ROOT, "vite.config.ts"), logLevel: "error", plugins: [mailbox],
    server: { host: "127.0.0.1", port: PORT, strictPort: true, https: undefined, hmr: false, watch: null } });
  await server.listen();
  return { server, plans, listeners };
}

/** Follows one batch from page load to the end. */
function follow(listeners, key, onVisit) {
  let waiting, settled = [];
  const events = [];
  const listener = (batch, event) => {
    if (batch !== key) return;
    if (event.type === "visit") onVisit(event.visit);
    events.push(event);
    settled = settled.filter(check => !check());
  };
  listeners.add(listener);
  return {
    until: (type, ms) => new Promise((resolve, reject) => {
      const check = () => {
        const event = events.find(e => e.type === type || e.type === "failed");
        if (!event) return false;
        clearTimeout(waiting);
        if (event.type === "failed") reject(new Error("The page stopped: " + event.message));
        else resolve(event);
        return true;
      };
      waiting = setTimeout(() => reject(new Error(`The page did not report "${type}" in time.`)), ms);
      if (!check()) settled.push(check);
    }),
    stop: () => { clearTimeout(waiting); listeners.delete(listener); },
  };
}

/** Just enough DevTools to open pages and press start. Closed again before anything is measured. */
class Tab {
  constructor(port, base) { this.host = "127.0.0.1:" + port; this.base = base; }

  async pages() {
    const reply = await fetch(`http://${this.host}/json/list`, { signal: AbortSignal.timeout(5000) });
    return (await reply.json()).filter(t => t.type === "page" && t.url.startsWith(this.base));
  }

  async find() {
    for (let i = 0; i < 20; i++) {
      const pages = await this.pages().catch(() => []);
      if (pages.length > 1) throw new Error("Close the extra test tabs in Quest Browser. Only one may be open.");
      if (pages.length === 1) return pages[0];
      await sleep(1000);
    }
    throw new Error("Quest Browser did not open the test page. Put the headset on and look for a question from the browser or the boundary.");
  }

  async send(method, params) {
    const address = new URL((await this.find()).webSocketDebuggerUrl);
    if (address.protocol !== "ws:" || address.host !== this.host) throw new Error("Unexpected DevTools address");
    const socket = new WebSocket(address);
    try {
      const reply = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Quest Browser did not answer")), 8000);
        socket.onerror = () => reject(new Error("DevTools connection failed"));
        socket.onopen = () => socket.send(JSON.stringify({ id: 1, method, params }));
        socket.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id === 1) { clearTimeout(timer); resolve(m); } };
      });
      if (reply.error) throw new Error(reply.error.message);
      if (reply.result?.exceptionDetails) throw new Error(reply.result.exceptionDetails.text);
    } finally { socket.close(); }
  }

  async close() {
    for (const { id } of await this.pages().catch(() => [])) await fetch(`http://${this.host}/json/close/${id}`).catch(() => {});
  }
}

const select = (all, wanted) => {
  const chosen = all.filter(id => wanted.some(w => id === w || id.startsWith(w + "/")));
  const unknown = wanted.filter(w => !all.some(id => id === w || id.startsWith(w + "/")) && !/^recorded\/[\w.-]+\.rec\.json$/.test(w));
  if (unknown.length) throw new Error(`No case is called ${unknown.join(", ")}. See \`npm run quest -- list\`.`);
  return [...new Set([...chosen, ...wanted.filter(w => /^recorded\/[\w.-]+\.rec\.json$/.test(w))])];
};

function git(...args) {
  try { return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", windowsHide: true }).trim(); }
  catch { return ""; }
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    passes: { type: "string" }, live: { type: "boolean" }, "save-baseline": { type: "boolean" },
    worn: { type: "boolean" }, shadow: { type: "string", default: "512" }, textures: { type: "string", default: "normal" }, desktop: { type: "boolean" }, try: { type: "string" } } });
  if (!positionals.length) return say(HELP);
  const [what] = positionals;
  mkdirSync(RECORDINGS, { recursive: true });
  const connect = () => Headset.connect({ stateFile: STATE });

  if (what === "restore") return say(await (await connect()).restore() ? "The headset has its own settings back." : "Nothing to restore.");
  if (what === "check") {
    const { problems, ...state } = await (await connect()).preflight();
    say(state);
    return say(problems.length ? problems.join("\n") : "Ready to run.");
  }

  const { server, plans, listeners } = await serve();
  const stop = new AbortController();
  const interrupt = () => stop.abort(new Error("Stopped."));
  process.once("SIGINT", interrupt);
  process.once("SIGTERM", interrupt);
  const stopped = new Promise((_, reject) => stop.signal.addEventListener("abort", () => reject(stop.signal.reason)));
  stopped.catch(() => {});
  const orStop = promise => { stop.signal.throwIfAborted(); return Promise.race([promise, stopped]); };
  let headset, log, tab, heat;
  try {
    const { catalogue, replayCases, HZ } = await server.ssrLoadModule("/test/perf/cases.ts");
    const stored = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : undefined;
    const { EXPEDITION_CASES } = await server.ssrLoadModule("/test/perf/expedition.ts");
    const replays = replayCases(), names = replays.map(c => c.id), all = [...names, ...EXPEDITION_CASES];
    const { TRIES, findTry } = await server.ssrLoadModule("/test/perf/tries.ts");
    if (what === "tries") return say(Object.entries(TRIES).map(([name, { about }]) => `${name.padEnd(14)}${about}`).join("\n"));
    const tries = values.try?.split(",") ?? [];
    tries.forEach(findTry);
    if (tries.length && (values.live || values["save-baseline"])) throw new Error("--try only works with fixed clocks and without a new baseline");
    if (what === "list") return say(all.join("\n"));
    let chosen = positionals.flatMap(name => name === "quick" ? select(all, ["moment", "hand", "recorded"])
      : name === "new" ? names.filter(id => stored?.cases[id]?.gpuMs == null)
      : name === "objects" ? catalogue().map(c => c.id) : name === "expedition" ? EXPEDITION_CASES : select(all, [name]));
    if (!chosen.length) return say("Everything has a baseline.");
    // Costs are read against the plain passage, so it always comes along.
    const plain = new Set(replays.filter(c => chosen.includes(c.id)).map(c => c.plain).filter(Boolean));
    chosen = [...new Set([...plain, ...chosen])];
    const inReplays = chosen.filter(id => !EXPEDITION_CASES.includes(id)), expedition = chosen.length > inReplays.length;
    if (tries.length && expedition) throw new Error("--try needs replayed cases, such as plain/wall or walk");
    const passes = values.desktop ? 1 : Number(values.passes ?? 1);
    if (!Number.isInteger(passes) || passes < (values.live ? 0 : 1)) throw new Error("--passes needs a whole number, and 0 only works with --live");
    if (!["0", "256", "512", "1024"].includes(values.shadow)) throw new Error("--shadow needs 0, 256, 512 or 1024");
    if (!["normal", "high"].includes(values.textures)) throw new Error("--textures needs normal or high");
    const commit = git("rev-parse", "--short", "HEAD"), dirty = git("status", "--porcelain", "--", ":/", ":(exclude)test/perf/baseline.json") !== "";
    if (values["save-baseline"]) {
      if (values.desktop) throw new Error("A baseline needs the headset");
      if (dirty) throw new Error("Commit your changes first, so the baseline belongs to a known version");
    }

    const runId = randomUUID(), base = `http://127.0.0.1:${PORT}/test/perf/index.html`;
    const batches = [];
    const add = (pass, live) => {
      if (inReplays.length) batches.push({ pass, live, kind: "replays", cases: live ? inReplays.filter(id => /^(moment|hand|recorded)\//.test(id) || inReplays.length < 8) : planPass(inReplays, pass) });
      if (expedition) batches.push({ pass, live, kind: "expedition", cases: EXPEDITION_CASES });
    };
    for (let pass = 1; pass <= passes; pass++) add(pass, false);
    if (!values.desktop && values.live) add(passes + 1, true);
    for (const name of tries) batches.push({ pass: 1, live: false, kind: "replays", cases: inReplays, try: name });
    const runs = batches.filter(b => b.cases.length);
    runs.forEach((batch, i) => {
      batch.key = `${runId}-${i}`;
      batch.url = `${base}?batch=${batch.key}&shadow=${values.shadow}&textures=${values.textures}${batch.try ? "&try=" + encodeURIComponent(batch.try) : ""}`;
      plans.set(batch.key, { kind: batch.kind, cases: batch.cases, live: batch.live, desktop: !!values.desktop });
    });

    let facts = [];
    if (!values.desktop) {
      headset = await connect();
      if (await headset.restore()) say("Restored the settings that an earlier run had left behind.");
      const state = await headset.preflight();
      if (state.problems.length) throw new Error(state.problems.join("\n"));
      say(`${state.model}, battery ${state.battery}%, ${state.celsius} °C, browser ${state.browser}`);
      facts.push(`Quest Browser ${state.browser}, battery ${state.battery}%, ${state.celsius} °C at the start`);
      if (!values.worn) say("Leave the headset off your head, still, and with its cameras free.");
      await headset.map(PORT);
      await headset.hold(values.worn);
      heat = setInterval(() => void headset.tooHot().then(hot => {
        if (hot) stop.abort(Object.assign(new Error("Stopped, because the headset got too hot. Let it cool down first."), { hot: true }));
      }, () => {}), 20000);
    }

    const visits = [], liveVisits = [];
    let userAgent = "";
    for (const [i, batch] of runs.entries()) {
      say(`\nPart ${i + 1} of ${runs.length}: ${batch.kind}, ${batch.cases.length} cases${batch.try ? `, ${batch.try}: ${findTry(batch.try).about}` : ""}${batch.live ? ", at the headset's own clock speeds" : ""}`);
      if (batch.live) await headset.release();
      const page = follow(listeners, batch.key, visit => {
        // An expedition always plays through, but only the chosen parts count.
        if (!chosen.includes(visit.id)) return;
        if (batch.try) visit = { ...visit, id: `${visit.id} [${batch.try}]`, plain: visit.id };
        (batch.live ? liveVisits : visits).push(visit);
        say(`  ${visit.id}  CPU ${visit.cpuP50.toFixed(1)} ms, ${visit.missedSlots} late of ${visit.frames}${visit.errors.length ? "  FAILED: " + visit.errors.join("; ") : ""}`);
      });
      try {
        if (values.desktop) say(`Open ${batch.url}`);
        else if (!tab) {
          await headset.open(batch.url);
          tab = new Tab(await headset.mapDevTools(), base);
          await orStop(tab.find());
          log = await headset.log();
        } else await tab.send("Page.navigate", { url: batch.url });
        ({ userAgent } = await orStop(page.until("ready", values.desktop ? 900000 : 90000)));
        if (!values.desktop) await tab.send("Runtime.evaluate", { userGesture: true,
          expression: `void startPerformanceRun(${JSON.stringify(values.worn ? "masked" : "unmasked")})` });
        await orStop(page.until("done", 60000 + (batch.kind === "expedition" ? 600000 : batch.cases.length * 60000)));
        if (log?.ended) throw new Error("The headset stopped sending its log. Check the cable.");
      } catch (error) {
        if (!error.hot || !(visits.length + liveVisits.length)) throw error;
        // What was measured until now is still good.
        facts.push(`**${error.message}** ${chosen.filter(id => ![...visits, ...liveVisits].some(v => v.id === id)).length} cases are missing${tries.length ? ", and things to try may be" : ""}`);
        break;
      } finally { page.stop(); }
    }

    await sleep(values.desktop ? 0 : 1500); // The last reading arrives a moment later.
    const windows = log ? readWindows(log.lines(), log.pid, HZ) : [];
    if (log && !windows.length) throw new Error("The headset's log has no GPU times for the browser.");
    const summary = summarize(visits, windows, PINNED.gpuMHz);
    const live = liveVisits.length ? summarize(liveVisits, windows, null) : undefined;
    const baseline = !values.desktop && stored?.shadow === values.shadow && stored.textures === values.textures ? stored : undefined;
    const now = new Date(), date = now.toISOString().slice(0, 10);
    facts = [`${commit}${dirty ? " with local changes" : ""}, ${passes} ${passes === 1 ? "pass" : "passes"}, shadows ${values.shadow}, ${values.textures} textures`, ...facts];
    if (baseline) facts.push(`Compared with the baseline of ${baseline.date}`);
    else if (stored && !values.desktop) facts.push(`Not compared, because the baseline used shadows ${stored.shadow} and ${stored.textures} textures`);
    const report = toMarkdown({ title: `${values.desktop ? "Desktop" : "Quest"} performance, ${now.toISOString().slice(0, 16).replace("T", " ")} UTC`, hz: HZ, facts, summary, baseline, live });
    const file = join(RECORDINGS, `${now.toISOString().replace(/[-:]/g, "").slice(0, 15)}_${values.desktop ? "desktop" : "quest"}.perf`);
    writeFileSync(file + ".md", report);
    writeFileSync(file + ".json", JSON.stringify({ userAgent, summary, live, visits, liveVisits, windows }));
    say(`\n${report}\nSaved ${file}.md`);
    if (values["save-baseline"]) {
      const old = baseline?.gpuMHz === summary.gpuMHz ? baseline.cases : {}, next = toBaseline(summary, 
        { browser: userAgent.match(/OculusBrowser\/([\d.]+)/)?.[1] ?? "", shadow: values.shadow, textures: values.textures, commit, date });
      writeFileSync(BASELINE, JSON.stringify({ ...next, cases: { ...old, ...next.cases } }, null, 1) + "\n");
      say("Saved the baseline. Commit test/perf/baseline.json to keep it.");
    }
    if (visits.some(v => v.errors.length)) process.exitCode = 1;
  } finally {
    clearInterval(heat);
    log?.stop();
    if (headset) {
      await tab?.close();
      await headset.unmap();
      if (await headset.restore().catch(error => { console.error(error.message); process.exitCode = 1; })) say("The headset has its own settings back.");
    }
    await server.close();
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
}

await main().then(() => process.exit(), error => { console.error("\n" + error.message); process.exit(1); });
