// Everything that touches the Quest over USB. Each change is written down before it is made,
// so a run that dies halfway can still be undone by the next one.
import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

export const BROWSER = "com.oculus.browser";
const BUNDLED_ADB = "C:\\Program Files\\Meta VR Developer Hub\\resources\\bin\\adb.exe";

/** Battery degrees. Play adds 2 to 3 a minute, and cooling takes about four times as long. */
export const START_BELOW = 39, STOP_AT = 45;

/** GPU level 4 is the highest one without charging boost or traded CPU time. */
export const PINNED = { cpuLevel: 4, gpuLevel: 4, gpuMHz: 545 };

/** What each property goes back to when the headset had no value for it. */
const UNSET = {
  "debug.crcs.disable_charging_boost": "0",
  "debug.oculus.cpuLevel": "-1",
  "debug.oculus.gpuLevel": "-1",
  "debug.oculus.foveation.dynamic": "",
};
const STEADY = {
  "debug.crcs.disable_charging_boost": "1",
  "debug.oculus.cpuLevel": String(PINNED.cpuLevel),
  "debug.oculus.gpuLevel": String(PINNED.gpuLevel),
  "debug.oculus.foveation.dynamic": "0",
};
/** Like play on battery: no USB boost, and the runtime chooses the clocks. */
const LIVE = { ...STEADY, "debug.oculus.cpuLevel": "-1", "debug.oculus.gpuLevel": "-1" };

const execute = promisify(execFile);
const run = async (file, args) =>
  (await execute(file, args, { encoding: "utf8", timeout: 20000, windowsHide: true })).stdout;

export function findAdb(env = process.env) {
  return env.HZDB_ADB_PATH || (existsSync(BUNDLED_ADB) ? BUNDLED_ADB : "adb");
}

export class Headset {
  /** `exec` runs a program and returns its output. Tests pass a stand-in. */
  constructor({ adb = findAdb(), serial, id = serial, stateFile, exec = run }) {
    Object.assign(this, { adb, serial, id, stateFile, exec });
    this.metavr = join(dirname(adb), "metavr.exe");
    this.mappings = [];
  }

  static async connect({ stateFile, adb = findAdb(), exec = run, wanted = process.env.ANDROID_SERIAL }) {
    const rows = (await exec(adb, ["devices"])).split(/\r?\n/).slice(1)
      .map(line => line.trim().split(/\s+/)).filter(row => row.length === 2 && (!wanted || row[0] === wanted));
    if (rows.some(([, state]) => state === "unauthorized"))
      throw new Error("The headset has not allowed USB debugging yet. Put it on and accept the prompt.");
    const ready = rows.filter(([, state]) => state === "device");
    if (!ready.length) throw new Error("No headset found. Connect the Quest by USB and switch it on.");
    // One headset shows up twice while it is connected by cable and over Wi-Fi. The cable wins.
    const found = await Promise.all(ready.map(async ([serial]) =>
      ({ serial, id: (await exec(adb, ["-s", serial, "shell", "getprop ro.serialno"])).trim() || serial })));
    if (new Set(found.map(f => f.id)).size > 1) throw new Error("Several devices are connected. Set ANDROID_SERIAL to choose one.");
    return new Headset({ adb, exec, stateFile, ...found.find(f => !f.serial.includes(":")) ?? found[0] });
  }

  /** Needs the cable once. Lasts until the headset restarts or `wifiOff`. Returns the address. */
  async wifiOn() {
    const ip = (await this.shell("ip -o -4 addr show wlan0")).match(/inet ([\d.]+)/)?.[1];
    if (!ip) throw new Error("The headset is not in a Wi-Fi network.");
    const address = ip + ":5555";
    if (!this.serial.includes(":")) await this.command("tcpip", "5555");
    for (let i = 0; i < 10; i++) {
      if (/connected to/.test(await this.exec(this.adb, ["connect", address]).catch(() => ""))) return address;
      await new Promise(next => setTimeout(next, 1000));
    }
    throw new Error("The headset does not answer over Wi-Fi. Is the computer in the same network?");
  }

  /** Closes the port in the home network again. */
  async wifiOff() {
    await this.command("usb");
    await this.exec(this.adb, ["disconnect"]);
  }

  command(...args) { return this.exec(this.adb, ["-s", this.serial, ...args]); }
  shell(line) { return this.command("shell", line); }
  /** `sensor` is "proximity", which wakes and sleeps the headset, or "boundary", whose dialogs can block a session. */
  sensor(name, action) { return this.exec(this.metavr, ["--device", this.serial, "device", name, action]); }
  async isOff(name) { return /disabled|\boff\b|false/i.test(await this.sensor(name, "status")); }

  /** Read-only. `problems` are reasons not to start. */
  async preflight() {
    const [battery, thermal, version, model] = await Promise.all([
      this.shell("dumpsys battery"), this.shell("dumpsys thermalservice"),
      this.shell(`dumpsys package ${BROWSER}`), this.shell("getprop ro.product.model"),
    ]);
    const number = (text, pattern) => { const m = text.match(pattern); return m ? Number(m[1]) : null; };
    const state = {
      model: model.trim(),
      battery: number(battery, /^\s*level: (\d+)/m),
      celsius: number(battery, /^\s*temperature: (\d+)/m),
      thermal: number(thermal, /Thermal Status: (\d+)/),
      browser: version.match(/versionName=(\S+)/)?.[1] ?? null,
    };
    if (state.celsius !== null) state.celsius /= 10;
    const problems = [];
    if (!state.browser) problems.push("Quest Browser is not installed.");
    if (state.battery !== null && state.battery < 25) problems.push(`Battery is at ${state.battery}%. Charge it to at least 25%.`);
    if (state.thermal > 0 || state.celsius >= START_BELOW)
      problems.push(`The headset is warm (${state.celsius} °C). Let it sleep until it is below ${START_BELOW} °C, about two minutes per degree.`);
    return { ...state, problems };
  }

  /** For checks during a run. */
  async tooHot() {
    const celsius = Number((await this.shell("dumpsys battery")).match(/^\s*temperature: (\d+)/m)?.[1]) / 10;
    return celsius >= STOP_AT;
  }

  async properties(names = Object.keys(UNSET)) {
    return Object.fromEntries(await Promise.all(names.map(async name => [name, (await this.shell(`getprop ${name}`)).trim()])));
  }

  async setProperties(values) {
    for (const [name, value] of Object.entries(values)) await this.shell(`setprop ${name} '${value}'`);
    const now = await this.properties(Object.keys(values));
    const wrong = Object.entries(values).filter(([name, value]) => now[name] !== value).map(([name]) => name);
    if (wrong.length) throw new Error("The headset refused these settings: " + wrong.join(", "));
  }

  /**
   * Remember the current settings, then hold clocks and foveation still and keep the headset awake.
   * The boundary only pauses while nobody wears the headset.
   */
  async hold(worn = false) {
    if (existsSync(this.stateFile)) throw new Error("Settings of an earlier run were never restored");
    const switchOff = [];
    for (const name of worn ? ["proximity"] : ["proximity", "boundary"]) if (!await this.isOff(name)) switchOff.push(name);
    writeFileSync(this.stateFile, JSON.stringify({ serial: this.id, properties: await this.properties(), switchedOff: switchOff }), { flag: "wx" });
    await this.setProperties(STEADY);
    for (const name of switchOff) await this.sensor(name, "disable");
    await this.shell("input keyevent KEYCODE_WAKEUP");
  }

  release() { return this.setProperties(LIVE); }

  /** Undo `hold`, also after a crash. Keeps the notes until everything is really back. */
  async restore() {
    if (!existsSync(this.stateFile)) return false;
    const saved = JSON.parse(readFileSync(this.stateFile, "utf8"));
    if (saved.serial !== this.id) throw new Error("Connect the headset that the interrupted run used, to restore its settings");
    const failed = [];
    const properties = Object.fromEntries(Object.entries(saved.properties).map(([name, value]) => [name, value || UNSET[name]]));
    await this.setProperties(properties).catch(error => failed.push(error));
    for (const name of saved.switchedOff) await this.sensor(name, "enable").catch(error => failed.push(error));
    if (failed.length) throw new AggregateError(failed, "Some headset settings are not restored yet. Run `npm run quest -- restore`.");
    rmSync(this.stateFile);
    return true;
  }

  /** Make the computer's `port` reachable on the headset, and the browser's DevTools on the computer. */
  async map(port) {
    await this.command("reverse", "--no-rebind", `tcp:${port}`, `tcp:${port}`);
    this.mappings.push(["reverse", "--remove", `tcp:${port}`]);
  }

  async mapDevTools() {
    const port = (await this.command("forward", "tcp:0", "localabstract:chrome_devtools_remote")).trim();
    if (!/^\d+$/.test(port)) throw new Error("Could not reach Quest Browser's DevTools");
    this.mappings.push(["forward", "--remove", `tcp:${port}`]);
    return Number(port);
  }

  async unmap() {
    for (const mapping of this.mappings.splice(0)) await this.command(...mapping).catch(() => {});
  }

  open(url) { return this.shell(`am start -a android.intent.action.VIEW -d '${url}' ${BROWSER}`); }

  /** Stream Quest's once-a-second performance log of the browser. */
  async log() {
    const pid = Number((await this.shell(`pidof ${BROWSER}`)).trim().split(/\s+/)[0]);
    if (!(pid > 0)) throw new Error("Quest Browser is not running");
    const child = spawn(this.adb, ["-s", this.serial, "logcat", "-T", "1", "-v", "epoch", "-s", "VrApi:I"],
      { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let text = "", ended = false;
    child.on("error", () => { ended = true; });
    child.on("exit", () => { ended = true; });
    child.stdout.setEncoding("utf8").on("data", chunk => { text += chunk; });
    return { pid, lines: () => text.split(/\r?\n/), get ended() { return ended; }, stop: () => child.kill() };
  }
}
