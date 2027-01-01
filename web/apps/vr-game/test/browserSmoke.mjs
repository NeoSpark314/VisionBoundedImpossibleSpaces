// Loaded only by runBrowser.mjs. Use the actual Vite entry, UI, WebGL and game loop.
const scenario = new URLSearchParams(location.search).get("smoke");
const boot = document.querySelector("#boot-overlay");
const primary = document.querySelector("#btn-enter-vr");
const fallback = document.querySelector("#vr-fallback");
const info = document.querySelector("#entry-info");
const ready = () => !boot.hidden && boot.classList.contains("ready") && !primary.disabled;
const report = data => fetch("/__browser_result", { method: "POST", body: JSON.stringify(data) });
const assert = (ok, message) => { if (!ok) throw new Error(message); };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(check, description) {
  const end = performance.now() + 30000;
  while (!check()) {
    if (performance.now() > end) throw new Error(description + " / " + info.textContent);
    await delay(25);
  }
}

function checkTitleFrames(entry) {
  // Exercise the real frame gate with a deterministic clock and a counting renderer.
  const lift = entry.lift;
  const motion = lift.reduced;
  let draws = 0;
  const counter = { render() { draws++; } };
  const time = performance.now();
  lift.reduced = { matches: false };
  lift.resize();
  for (let ms = 0; ms < 12000; ms += 10) lift.render(counter, time + ms, true);
  assert(draws > 200 && draws <= 330, "Unexpected title frame count " + draws);
  const idle = draws;
  for (let ms = 12000; ms < 13000; ms += 10) lift.render(counter, time + ms, true);
  assert(draws - idle >= 12 && draws - idle <= 15, "Idle frame cap");
  const beforeReduced = draws;
  lift.reduced.matches = true;
  lift.render(counter, time + 13100, true);
  lift.render(counter, time + 13200, true);
  assert(draws === beforeReduced + 1, "Reduced motion should settle");
  lift.resize();
  lift.render(counter, time + 13300, true);
  assert(draws === beforeReduced + 2, "Reduced motion resize");
  lift.reduced = motion;
  lift.resize();

  Object.defineProperty(document, "hidden", { configurable: true, value: true });
  const render = lift.render;
  lift.render = () => { throw new Error("Drew hidden title"); };
  assert(entry.tick(time, null), "Hidden title should still own the frame");
  delete document.hidden;
  lift.render = render;
}

async function run() {
  const { GameApp } = await import("../src/core/gameApp.ts");
  const { defaultPlaySpaceStorage, savePlaySpaceStorage } = await import("../src/core/playSpaceStorage.ts");
  const requests = [];
  let app, session, resolveRestore, refuse = false;
  const releases = [];
  if (scenario === "xr") {
    savePlaySpaceStorage({ ...defaultPlaySpaceStorage(),
      persistentAnchor: { uuid: "saved", width: 4, height: 4, tileSize: .55 } });
  }
  Object.defineProperty(navigator, "xr", { value: {
    addEventListener() {},
    isSessionSupported: async () => scenario === "xr",
    async requestSession(mode) {
      requests.push(mode);
      if (refuse) {
        refuse = false;
        throw new DOMException("Refused", "NotSupportedError");
      }
      if (requests.length === 1) throw new DOMException("Denied", "NotAllowedError");
      return Object.assign(new EventTarget(), {
        requestReferenceSpace: async () => new EventTarget(),
        deletePersistentAnchor: async () => {},
        restorePersistentAnchor: async () => requests.length === 3
          ? new Promise(resolve => { resolveRestore = resolve; })
          : { anchorSpace: {}, delete() {} },
        async end() {
          session = null;
          app.services.renderer.xr.dispatchEvent({ type: "sessionend" });
        },
      });
    },
  } });
  if (scenario === "webgl") {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      return type.startsWith("webgl") ? null : getContext.call(this, type, ...args);
    };
  }
  const create = GameApp.create.bind(GameApp);
  GameApp.create = async (...args) => {
    if (scenario === "startup") throw new Error("Simulated initialization failure");
    app = await create(...args);
    return app;
  };
  await import("../src/main.ts");
  if (scenario === "webgl" || scenario === "startup") {
    await waitFor(() => !document.querySelector("#retry").hidden, "reload action");
    assert(info.textContent.includes(scenario === "webgl" ? "WebGL 2" : "finish loading"), info.textContent);
    assert(primary.hidden && fallback.hidden, "Unexpected entry after boot failure");
    return scenario + " error and reload";
  }
  await waitFor(() => app, "game initialization");
  const { renderer, getRuntime, playSpace } = app.services;
  if (scenario === "shortcut") {
    await waitFor(() => boot.hidden && app.currentPhase === "dungeon", "course shortcut");
    return "desktop course shortcut";
  }
  await waitFor(ready, "welcome");
  assert(document.querySelector("code").textContent.includes(document.documentElement.dataset.build), "Build stamp");
  if (scenario === "desktop") {
    checkTitleFrames(app.entry);
    assert(primary.hidden && document.querySelector("#desktop-option button").offsetWidth, "Desktop choice");
    document.querySelector("#desktop-option button").click();
    await waitFor(() => boot.hidden && !document.querySelector("#hud-overlay").hidden, "desktop HUD");
    assert(app.currentPhase === "lobby" && getRuntime().isEmulator, "Desktop lobby");
    return "title frame limits, hidden tab, reduced motion and desktop emulator";
  }

  // Substitute only the device-facing session binding. Keep XrInput and anchor restoration live.
  renderer.xr.setSession = async value => { session = value; };
  renderer.xr.getSession = () => session;
  assert(primary.offsetWidth && primary.textContent.includes("Enter VR") && fallback.hidden, "XR button");
  function watchLift() {
    const lift = app.entry.lift;
    const released = [];
    for (const resource of [lift.dust.mesh, lift.dust.mesh.geometry, lift.texture, lift.glow]) {
      resource.addEventListener("dispose", () => released.push(resource));
    }
    releases.push(released);
  }
  async function checkViewSwitch() {
    let permitted = false;
    Object.defineProperty(navigator, "userActivation", { value: { get isActive() { return permitted; } } });
    const { lobby } = app.services, draw = lobby.menuPanel.setContent;
    let menu;
    lobby.menuPanel.setContent = function(content) { menu = content; draw.call(this, content); };
    app.lobbyCtrl.rebuild("", true);
    // Press the button in the menu as the player finds it, without drawing it again first. The browser reports the gesture when the trigger is released.
    const press = () => {
      const button = menu.buttons.find(b => b.id === "switch_view");
      assert(button, "No way to switch the view");
      button.onClick();
      session.dispatchEvent(new Event("select"));
    };
    const before = session, count = requests.length;
    press();
    assert(session === before && requests.length === count && menu.lines.some(l => l.includes("Try again")), "Switch without a gesture");
    permitted = true;
    press();
    assert(!boot.hidden && info.textContent.includes("Switching to VR") && app.entry.tick(0, null), "Notice while switching");
    await waitFor(() => boot.hidden, "switch to VR");
    assert(requests.at(-1) === "immersive-vr" && !getRuntime().isPassthrough() && app.currentPhase === "lobby", "VR lobby");
    press();
    await waitFor(() => boot.hidden && getRuntime().isPassthrough(), "switch back to passthrough");
    refuse = true;
    press();
    await waitFor(ready, "title after a failed switch");
    assert(info.textContent.includes("passthrough") && !session, "Failed switch keeps the old choice");
    watchLift();
    primary.click();
    await waitFor(() => boot.hidden && getRuntime().isPassthrough(), "entry after a failed switch");
    press();
    await waitFor(() => boot.hidden && !getRuntime().isPassthrough(), "VR again");
    lobby.menuPanel.setContent = draw;
  }
  watchLift();
  primary.click();
  primary.click();
  await waitFor(() => ready() && !fallback.hidden, "denial and VR fallback");
  assert(requests.length === 1 && requests[0] === "immersive-ar", "Duplicate or wrong request");
  assert(document.querySelector("#entry-error").textContent.includes("Allow immersive"), "Permission message");
  fallback.click();
  await waitFor(() => boot.hidden, "VR entry");
  assert(requests[1] === "immersive-vr" && !getRuntime().isPassthrough(), "VR fallback");
  await session.end();
  await waitFor(ready, "first exit");
  assert(fallback.hidden, "Stale fallback");

  watchLift();
  primary.click();
  await waitFor(() => resolveRestore, "anchor restore started");
  await session.end();
  await waitFor(ready, "interrupted entry");
  watchLift();
  primary.click();
  await waitFor(() => boot.hidden, "passthrough retry");
  assert(getRuntime().isPassthrough() && app.currentPhase === "lobby", "Passthrough lobby");
  const state = playSpace.getState();
  playSpace.setPose(.2, .3, .4);
  let discarded = false;
  resolveRestore({ anchorSpace: {}, delete() { discarded = true; } });
  await waitFor(() => discarded, "stale anchor cleanup");
  assert(state.originOffsetX === .2 && boot.hidden, "Late restore modified the new session");
  await checkViewSwitch();
  await session.end();
  await waitFor(ready, "last exit");
  assert(releases.every(list => list.length === 4 && new Set(list).size === 4), "Lift disposal");
  assert(info.textContent.includes("Starts in VR") && primary.offsetWidth, "Remembered VR");
  return "XR retry, fallback, view switch, repeated exit, interrupted restore and resource disposal";
}

window.addEventListener("error", event => report({ error: event.message }));
window.addEventListener("unhandledrejection", event => report({ error: String(event.reason) }));
run().then(passed => report({ passed }), error => report({ error: error.stack }));
