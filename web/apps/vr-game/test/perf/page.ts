import * as THREE from "three";
import { SoundEngine } from "../../src/audio/soundEngine.js";
import { GameApp } from "../../src/core/gameApp.js";
import { createReplay } from "../../src/development/replayRunner.js";
import { AmbientDust, AmbientWaterDrips } from "../../src/graphics/atmosphere.js";
import { RenderQuality } from "../../src/graphics/renderQuality.js";
import { findCase, HZ, SETTLE, type PerfCase } from "./cases.js";
import { buildsTiles, continues, EXPEDITION_CASES, ExpeditionPlayer, loadsShaders } from "./expedition.js";
import { findTry, patchShaders } from "./tries.js";
import { closeUpFrom } from "../../src/graphics/materialLibrary.js";
import { FirstUse, replayDisplay, replayTransform, summarizeFrames, type FrameSample, type Visit } from "./metrics.js";

/** One page load runs one batch in one immersive session. */
interface Plan { readonly kind: "replays" | "expedition"; readonly cases: readonly string[]; readonly live: boolean; readonly desktop: boolean }

const status = document.querySelector("pre")!, button = document.querySelector("button")!;
const params = new URLSearchParams(location.search);
const attempt = findTry(params.get("try") ?? "again");
for (const [key, value] of Object.entries(attempt.params ?? {})) params.set(key, value);
const quality = new RenderQuality(params);

const post = async (type: string, data: object = {}) => {
  const response = await fetch("/__perf/event" + location.search, { method: "POST", body: JSON.stringify({ type, ...data }) });
  if (!response.ok) throw new Error("The runner is gone");
};
const say = (text: string) => { status.textContent = text; };
async function fail(error: unknown) {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  say(message);
  await post("failed", { message }).catch(() => {});
}

const renderer = new THREE.WebGLRenderer({ antialias: attempt.antialias ?? true, alpha: true, stencil: true });
const checkShaders = patchShaders(renderer.getContext() as WebGL2RenderingContext, attempt);
renderer.xr.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.type = attempt.shadowType ?? THREE.PCFShadowMap;
renderer.xr.setFramebufferScaleFactor(attempt.scale ?? 1);
renderer.info.autoReset = false;
const firstUse = new FirstUse(() => renderer.info.programs ?? [], renderer.getContext() as WebGL2RenderingContext);

/** Real sounds, because creating them takes time too. */
const sound = new SoundEngine();

/** 2.5 seconds after settling, when thrown potions have hit the wall and the gate is halfway up. */
const SHOT_FRAME = 225;

/** Holds the camera, so that a scripted head can look around while the real one lies still on the table. */
const pivot = new THREE.Group();
pivot.matrixAutoUpdate = false;
function pointCamera(camera: THREE.PerspectiveCamera, pos: THREE.Vector3, quat: THREE.Quaternion, viewer?: Float32Array) {
  if (camera.parent !== pivot) pivot.add(camera);
  pivot.matrixWorld.copy(viewer ? replayTransform(pos, quat, viewer) : new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(1, 1, 1)));
  if (viewer) return;
  camera.position.set(0, 0, 0);
  camera.quaternion.identity();
  camera.updateMatrix();
  camera.matrixWorld.copy(pivot.matrixWorld);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
}

/** On the computer, one picture per case shows whether it still looks at the right thing. */
class ContactSheet {
  private readonly shots: { id: string; image: HTMLCanvasElement }[] = [];

  /** Few pictures are shown large enough to compare details. */
  constructor(private readonly size: number, private readonly columns: number) {}

  add(id: string) {
    const image = document.createElement("canvas");
    image.width = image.height = this.size;
    image.getContext("2d")!.drawImage(renderer.domElement, 0, 0, this.size, this.size);
    this.shots.push({ id, image });
  }

  async save(name: string) {
    const { size, columns } = this, sheet = document.createElement("canvas"), context = sheet.getContext("2d")!;
    sheet.width = columns * (size + 4);
    sheet.height = Math.ceil(this.shots.length / columns) * (size + 20);
    context.fillStyle = "#e2eced";
    context.font = "12px system-ui";
    for (const [i, { id, image }] of this.shots.entries()) {
      const x = i % columns * (size + 4), y = Math.floor(i / columns) * (size + 20);
      context.drawImage(image, x, y);
      context.fillText(id, x + 2, y + size + 13, size);
    }
    await fetch("/__dev/recordings/sheet", { method: "POST", body: JSON.stringify({ name, pngDataUrl: sheet.toDataURL("image/png") }) });
  }
}
let sheet: ContactSheet | undefined;

/** Collects the frames of one case and turns them into what the runner needs. */
class Recorder {
  private samples: FrameSample[] = [];
  private last?: FrameSample;
  private lastNow = 0;
  private readonly from = Date.now();
  private measuredFrom = 0;
  private settling: number;

  /** A `fresh` scene uploads itself with its first picture, which is loading and not play. */
  constructor(readonly id: string, private readonly fresh: boolean, private readonly plain?: string) {
    this.settling = continues(id) ? 0 : SETTLE * HZ;
    firstUse.mark();
  }

  /** `work` simulates and draws one frame. */
  frame(now: number, work: () => void) {
    if (this.last) this.last.intervalMs = now - this.lastNow;
    this.lastNow = now;
    const start = performance.now();
    work();
    if (this.fresh && !this.last) firstUse.mark();
    const { calls, triangles } = renderer.info.render;
    const sample = { intervalMs: 1000 / HZ, cpuMs: performance.now() - start, draws: calls, triangles };
    firstUse.look();
    this.last = sample;
    if (this.settling-- > 0) return;
    this.measuredFrom ||= Date.now();
    this.samples.push(sample);
    if (this.samples.length === SHOT_FRAME) sheet?.add(this.id);
  }

  finish(errors: string[] = []): Visit {
    const to = Date.now(), { programs, buffers } = firstUse.report();
    return { id: this.id, plain: this.plain, from: this.from, measuredFrom: this.measuredFrom || to, to, errors,
      programs: loadsShaders(this.id) ? [] : programs, buffers: buildsTiles(this.id) ? 0 : buffers, ...summarizeFrames(this.samples, HZ) };
  }
}

type Draw = (now: number, viewer?: Float32Array) => void;
/** A stage draws one frame per call and returns false when it is over. */
type Stage = Draw extends (...args: infer A) => void ? (...args: A) => boolean : never;

async function replayStage(cases: readonly PerfCase[]): Promise<Stage> {
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 180);
  sound.unlock();
  let index = 0, loading = false;
  let current: { replay: Awaited<ReturnType<typeof createReplay>>; frames: Iterator<unknown>; draw: Draw; recorder?: Recorder; test: PerfCase } | undefined;

  async function load(test: PerfCase) {
    renderer.shadowMap.enabled = quality.size > 0;
    const { room } = test, clip = await test.load();
    const replay = await createReplay(clip, { renderer, sound, textureSize: 1024, closeUp: closeUpFrom(params), act: (elapsed, world) => {
      // A closed balcony door hides the view, which is the expensive part.
      for (const part of world.mechanisms) if (part.kind === "balcony_door" && !test.id.startsWith("hand/")) world.director.mechanismProgress.set(part.key, 1);
      test.audio?.(elapsed, sound);
      test.act?.(elapsed, world);
    } }, room && { fixed: room });
    quality.apply(replay.lantern.light);
    const dust = new AmbientDust(replay.mats), drips = new AmbientWaterDrips(replay.mats);
    replay.scene.add(dust.mesh, drips.mesh);
    const steps = replay.steps();
    let step: IteratorResult<{ dt: number; input: { headPos: THREE.Vector3; headQuat?: THREE.Quaternion }; lanternPos: THREE.Vector3 }>;
    const frames = { next: () => {
      step = steps.next();
      if (!step.done) {
        const { dt, lanternPos } = step.value;
        dust.update(dt, lanternPos, "dungeon", clip.fixture.tileSize, lanternPos);
        drips.update(dt, replay.reconciler.dripSites, true, lanternPos, clip.fixture.tileSize);
      }
      return step;
    } };
    const draw: Draw = (_now, viewer) => {
      if (step.done) return;
      const { input } = step.value;
      pointCamera(camera, input.headPos, input.headQuat!, viewer);
      renderer.info.reset();
      renderer.render(attempt.empty ? blank : replay.scene, camera);
    };
    return { replay, frames, draw, test };
  }

  const blank = new THREE.Scene();
  current = await load(cases[0]!);
  return (now, viewer) => {
    if (!current) {
      if (index >= cases.length) return false;
      if (!loading) {
        loading = true;
        const test = cases[index]!;
        load(test).then(ready => { current = ready; }, async error => {
          index++;
          await post("visit", { visit: new Recorder(test.id, true, test.plain).finish([String(error)]) });
        }).catch(fail).finally(() => { loading = false; });
      }
      renderer.render(blank, camera);
      return true;
    }
    const { test, replay, frames, draw } = current;
    const recorder = current.recorder ??= new Recorder(test.id, true, test.plain);
    let over = false;
    const errors: string[] = [];
    try {
      recorder.frame(now, () => { over = !!frames.next().done; draw(now, viewer); });
    } catch (error) { errors.push(String(error)); }
    if (over || errors.length) {
      const visit = recorder.finish(errors);
      say(`${index + 1}/${cases.length} ${test.id}`);
      void post("visit", { visit }).catch(fail);
      if (test.audio) sound.setDungeonAmbience(0);
      replay.dispose();
      current = undefined;
      index++;
    }
    return true;
  };
}

async function expeditionStage(passthrough: boolean): Promise<Stage> {
  // The game remembers the room and settings. Forget them after the run, so each one starts the same.
  const kept = new Map<string, string>();
  Object.defineProperty(window, "localStorage", { value: {
    getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); },
    removeItem: (key: string) => { kept.delete(key); },
  } });
  const player = new ExpeditionPlayer(passthrough);
  const app = await GameApp.create(document.querySelector("#boot-overlay")!, document.querySelector("#hud-overlay")!, { renderer, runtime: player });
  renderer.setAnimationLoop(null);
  player.attach(app);
  const { camera } = app.services;
  let clock = performance.now(), recorder: Recorder | undefined;
  return (now, viewer) => {
    recorder ??= new Recorder(player.segment, player.segment === EXPEDITION_CASES[0]);
    pointCamera(camera, player.headPos, player.headQuat, viewer);
    // The game gets a perfect clock, so slow frames make a run longer but never different.
    recorder.frame(now, () => app.tick(clock += 1000 / HZ, null));
    if (!player.done && player.segment === recorder.id) return true;
    const visit = recorder.finish();
    recorder = undefined;
    say(visit.id);
    void post("visit", { visit }).catch(fail);
    return !player.done;
  };
}

/** Drawn over everything for a person who wears the headset, so recorded head motion cannot make them sick. */
function calmScreen() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(70, 1, 0.05, 180), viewer = new THREE.Group();
  viewer.matrixAutoUpdate = false;
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshBasicMaterial({ color: 0x1c2832, depthTest: false, depthWrite: false }));
  quad.position.z = -2;
  quad.frustumCulled = false;
  viewer.add(quad);
  scene.add(viewer);
  return (matrix: Float32Array) => {
    viewer.matrix.fromArray(matrix);
    viewer.matrixWorldNeedsUpdate = true;
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = true;
  };
}

async function runImmersive(stage: Stage, session: XRSession, display: "masked" | "unmasked") {
  const mask = display === "masked" ? calmScreen() : undefined;
  await new Promise<void>((resolve, reject) => {
    // The headset needs a few seconds to reach the fixed clock speed.
    let over = false, started = false, warm = 4 * HZ;
    const stop = (error?: unknown) => {
      if (over) return;
      over = true;
      clearTimeout(watchdog);
      renderer.setAnimationLoop(null);
      void session.end().catch(() => {});
      if (error) reject(error);
      else resolve();
    };
    const watchdog = setTimeout(() => stop("The immersive session never delivered steady stereo frames: " + status.textContent), 25000);
    session.addEventListener("end", () => stop("The immersive session ended early."));
    session.addEventListener("visibilitychange", () => { if (started && session.visibilityState !== "visible") stop("The page lost the display."); });
    // Some runtimes only change the rate once the layer submits frames, so ask first and check later.
    if (session.frameRate !== HZ) void session.updateTargetFrameRate(HZ).catch(stop);
    renderer.setAnimationLoop((now, frame) => {
      if (!frame || over) return;
      try {
        const pose = frame.getViewerPose(renderer.xr.getReferenceSpace()!);
        if (!pose || pose.views.length !== 2 || session.visibilityState !== "visible") {
          if (started) throw new Error("Stereo tracking was interrupted.");
          say(`Waiting for tracking: ${session.visibilityState}, ${pose?.views.length ?? 0} views`);
          return;
        }
        if (warm > 0) {
          warm--;
          renderer.clear();
          return;
        }
        if (!started) {
          if (session.frameRate !== HZ) throw new Error("Unexpected refresh rate: " + session.frameRate);
          started = true;
          clearTimeout(watchdog);
        }
        if (!stage(now, pose.transform.matrix)) return stop();
        mask?.(pose.transform.matrix);
      } catch (error) { stop(error); }
    });
  });
}

/** As fast as the computer can, also in a hidden tab. */
async function runOnDesktop(stage: Stage) {
  const { port1, port2 } = new MessageChannel();
  await new Promise<void>((resolve, reject) => {
    port1.onmessage = () => {
      try {
        if (stage(performance.now())) port2.postMessage(0);
        else resolve();
      } catch (error) { reject(error); }
    };
    port2.postMessage(0);
  });
}

async function prepare() {
  const plan: Plan = await (await fetch("/__perf/plan" + location.search)).json();
  // Players get passthrough, which limits the headset's clocks. Real play has to be measured with it.
  const mode: XRSessionMode = (plan.live || plan.kind === "expedition") && await navigator.xr?.isSessionSupported("immersive-ar") ? "immersive-ar" : "immersive-vr";
  if (plan.desktop) {
    renderer.setPixelRatio(1);
    renderer.setSize(800, 800);
    document.body.append(renderer.domElement);
    sheet = plan.cases.length > 6 ? new ContactSheet(200, 9) : new ContactSheet(800, 2);
  } else if (!await navigator.xr?.isSessionSupported(mode)) throw new Error("This browser has no immersive mode");
  const stage = plan.kind === "expedition" ? await expeditionStage(mode === "immersive-ar" && !plan.desktop) : await replayStage(plan.cases.map(findCase));

  const start = async (remote?: string) => {
    button.disabled = true;
    if (plan.kind === "replays") sound.unlock();
    try {
      if (plan.desktop) await runOnDesktop(stage);
      else {
        const session = await navigator.xr!.requestSession(mode, { requiredFeatures: ["local-floor"] });
        renderer.xr.setReferenceSpaceType("local-floor");
        await renderer.xr.setSession(session);
        await runImmersive(stage, session, replayDisplay(remote));
      }
      checkShaders();
      await sheet?.save(`perf_${plan.kind}${params.has("try") ? "_" + params.get("try")!.replace(/\W/g, "_") : ""}`);
      say("Done");
      await post("done");
    } catch (error) { await fail(error); }
  };
  button.onclick = () => void start();
  Object.assign(window, { startPerformanceRun: start });
  say("Ready");
  button.disabled = false;
  await post("ready", { userAgent: navigator.userAgent });
  if (plan.desktop) await start();
}

void prepare().catch(fail);
