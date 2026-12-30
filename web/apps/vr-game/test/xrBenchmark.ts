import * as THREE from "three";
import type { InputClip } from "../src/development/inputRecording.js";
import { createReplay } from "../src/development/replayRunner.js";
import { AmbientDust, AmbientWaterDrips } from "../src/graphics/atmosphere.js";
import { RenderQuality } from "../src/graphics/renderQuality.js";
import { XrGpuTimer } from "./xrGpuTimer.js";
import { replayDisplay, replayTransform, summarize, type Sample } from "./xrMetrics.js";

const status = document.querySelector("pre")!;
const button = document.querySelector("button")!;
const params = new URLSearchParams(location.search);
const clipName = params.get("clip");
const warmup = 90;
const hz = Number(params.get("hz") ?? 90);
const quality = new RenderQuality(params);
const endpoint = "/__dev/recordings";

function done(message: string) {
  status.textContent = message;
  button.textContent = "Prepare another run";
  button.disabled = false;
  button.onclick = () => location.reload();
}

async function loadClip(): Promise<InputClip> {
  const response = await fetch(clipName ? endpoint + "/" + encodeURIComponent(clipName)
    : "./fixtures/recordings/quest3_course_sample.rec.json.gz");
  if (!response.ok || !response.body) throw new Error("Recording unavailable");
  // Some servers already send Content-Encoding: gzip for the fixture.
  const blob = await response.blob();
  const magic = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  const stream = magic[0] === 0x1f && magic[1] === 0x8b
    ? blob.stream().pipeThrough(new DecompressionStream("gzip")) : blob.stream();
  const clip: InputClip = await new Response(stream).json();
  if (!clip.frames?.length || !clip.frames.every(f => f.headQuat && f.dt > 0)
      || !["course", "lab"].includes(clip.fixture.mode)) {
    throw new Error("Choose a Lab or Course recording with head rotations");
  }
  return clip;
}

// Draw last, with depth testing disabled. Keep replay motion out of the headset.
function progressScreen() {
  const scene = new THREE.Scene();
  const progress = { value: 0 };
  const camera = new THREE.PerspectiveCamera(70, 1, .05, 180);
  // A single head-relative plane two metres away. Each eye uses its own
  // asymmetric projection and IPD instead of identical clip-space coordinates.
  const viewer = new THREE.Group();
  viewer.matrixAutoUpdate = false;
  scene.add(viewer);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.ShaderMaterial({
    uniforms: { progress }, depthWrite: false, depthTest: false,
    vertexShader: `varying vec2 p;
      void main() { p = position.xy / 2.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec2 p;
      uniform float progress;
      void main() {
        vec3 color = vec3(.065,.105,.15);
        if (abs(p.y) < .018 && abs(p.x) < .24)
          color = p.x < .48 * progress - .24 ? vec3(.32,.83,.72) : vec3(.32,.4,.45);
        gl_FragColor = vec4(color,1.);
      }`,
  }));
  quad.frustumCulled = false;
  quad.position.z = -2;
  viewer.add(quad);
  return { scene, progress, camera, viewer };
}

async function prepare() {
  const clip = await loadClip();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true });
  renderer.xr.enabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;
  renderer.shadowMap.enabled = quality.size > 0;
  const replay = await createReplay(clip, { renderer, textureSize: 1024 });
  quality.apply(replay.lantern.light);
  const dust = new AmbientDust(replay.mats);
  const drips = new AmbientWaterDrips(replay.mats);
  replay.scene.add(dust.mesh, drips.mesh);
  const camera = new THREE.PerspectiveCamera(70, 1, .05, 180);
  const parent = new THREE.Group();
  parent.matrixAutoUpdate = false;
  parent.add(camera);
  const steps = replay.steps();
  const samples: Sample[] = [];
  if (!await navigator.xr?.isSessionSupported("immersive-vr")) throw new Error("Immersive VR unavailable");
  status.textContent = [clipName ?? "Quest 3 course sample", clip.frames.length + " frames",
    hz + " Hz", quality.label("shadow")].join(" · ");
  button.disabled = false;
  button.onclick = async event => {
    const display = replayDisplay(event.isTrusted, button.dataset.remoteDisplay);
    const mask = display === "masked" ? progressScreen() : null;
    button.disabled = true;
    let session: XRSession | undefined;
    let finished = false;
    let started = false;
    let timer: XrGpuTimer | undefined;
    let watchdog: number | undefined;
    function stop(error?: unknown) {
      if (finished) return;
      finished = true;
      window.clearTimeout(watchdog);
      renderer.setAnimationLoop(null);
      if (session) void session.end().catch(() => {});
      timer?.dispose();
      replay.dispose();
      if (error) done(String(error));
    }
    try {
      status.textContent = "Requesting VR…";
      const xr = session = await navigator.xr!.requestSession("immersive-vr", { requiredFeatures: ["local-floor"] });
      status.textContent = "Connecting XR display…";
      watchdog = window.setTimeout(() => stop("XR startup timed out: " + status.textContent), 20000);
      xr.addEventListener("end", () => stop("Session ended early. Run discarded."));
      xr.addEventListener("visibilitychange", () => {
        if (started && xr.visibilityState !== "visible") stop("Visibility lost. Run discarded.");
      });
      await renderer.xr.setSession(xr);
      if (finished) return;
      if (params.get("gpu") === "1") {
        timer = new XrGpuTimer(renderer.getContext() as WebGL2RenderingContext, 10);
      }
      let remaining = warmup;
      let previous = 0;
      let startEpochMs = 0;
      let firstCallback = 0;
      const startedAt = new Date().toISOString();
      status.textContent = "Waiting for stereo frames at " + xr.frameRate + " Hz";
      // Some runtimes only apply rate changes once the layer submits frames.
      if (xr.frameRate !== hz) void xr.updateTargetFrameRate(hz).catch(stop);
      renderer.setAnimationLoop((now, frame) => {
        if (!frame || finished) return;
        try {
          const pose = frame.getViewerPose(renderer.xr.getReferenceSpace()!);
          if (pose && mask) mask.viewer.matrix.fromArray(pose.transform.matrix);
          if (!pose || pose.views.length !== 2 || xr.visibilityState !== "visible") {
            if (started) throw new Error("Stereo tracking interrupted. Run discarded.");
            status.textContent = "Waiting for tracking: " + xr.visibilityState + ", views " + pose?.views.length;
            if (pose && mask) renderer.render(mask.scene, mask.camera);
            return;
          }
          if (remaining === warmup) status.textContent = "Warming up at " + xr.frameRate + " Hz";
          if (remaining === 0 && xr.frameRate !== hz) throw new Error("Unexpected refresh rate: " + xr.frameRate);
          // Attribute each interval to the work submitted on the preceding callback,
          // including the final frame. Never substitute the recording's dt for real time.
          if (samples.length) samples[samples.length - 1]!.intervalMs = now - previous;
          previous = now;
          timer?.poll();
          if (samples.length === clip.frames.length) {
            const endEpochMs = Date.now();
            const timing = { startEpochMs, endEpochMs, callbackDurationMs: now - firstCallback };
            const size = renderer.getDrawingBufferSize(new THREE.Vector2());
            const summary = summarize(samples, hz);
            const result = {
              version: 1, display, webglTimer: timer?.report(), runId: button.dataset.runId, startedAt, timing, clip: clipName ?? "quest3_course_sample.rec.json.gz",
              createdAt: clip.createdAt, fixture: clip.fixture, userAgent: navigator.userAgent,
              hz, warmup, shadow: quality.size, strength: quality.strength, textureSize: 1024,
              foveation: renderer.xr.getFoveation(), buffer: size.toArray(), views: pose.views.length,
              // Only contact-sheet replay instruments WebGL buffer allocations.
              replay: { ...replay.report(), extraGpuBuffers: null }, summary, samples,
            };
            stop();
            void save(result).catch(done);
            return;
          }

          const t0 = performance.now();
          if (!remaining && !started) {
            startEpochMs = Date.now();
            firstCallback = now;
            started = true;
            window.clearTimeout(watchdog);
            status.textContent = "Measuring " + display + "…";
          }
          const step = remaining ? undefined : steps.next().value;
          if (step) {
            const { dt, input, lanternPos } = step;
            dust.update(dt, lanternPos, "dungeon", clip.fixture.tileSize, lanternPos);
            drips.update(dt, replay.reconciler.dripSites, true, lanternPos, clip.fixture.tileSize);
            parent.matrixWorld.copy(replayTransform(input.headPos, input.headQuat!, pose.transform.matrix));
          } else if (!remaining) throw new Error("Recording ended early");
          const t1 = performance.now();
          const sample = step && { frame: step.frames, clipSeconds: step.elapsed, node: step.nodeId,
            intervalMs: 0, simulationMs: t1 - t0, submitMs: 0, draws: 0, triangles: 0 };
          if (sample) timer?.begin(sample);
          renderer.info.reset();
          renderer.render(replay.scene, camera);
          const { calls, triangles } = renderer.info.render;
          if (mask) {
            mask.progress.value = samples.length / clip.frames.length;
            renderer.autoClear = false;
            renderer.render(mask.scene, mask.camera);
            renderer.autoClear = true;
          }
          if (sample) {
            timer?.end();
            sample.submitMs = performance.now() - t1;
            sample.draws = calls;
            sample.triangles = triangles;
            samples.push(sample);
          } else remaining--;
        } catch (error) { stop(error); }
      });
    } catch (error) { stop(error); }
  };
}

async function save(result: { display: string; summary: ReturnType<typeof summarize> }) {
  const response = await fetch(endpoint + "/benchmark", { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(result) });
  if (!response.ok) throw new Error("Could not save benchmark: " + response.status);
  const { file } = await response.json();
  const { fps, intervalMs, estimatedMissedSlots } = result.summary;
  done(`${result.display} · ${fps.toFixed(2)} fps · p95 ${intervalMs.p95.toFixed(2)} ms · ${estimatedMissedSlots} estimated missed slots\nSaved ${file}`);
}

void prepare().catch(done);
