import * as THREE from "three";
import type { SoundEngine } from "../audio/soundEngine.js";
import { gridToWorld, type PlayAreaFit } from "../core/types.js";
import { GeometryWarmup } from "../graphics/geometryWarmup.js";
import { LightingRig } from "../graphics/lighting.js";
import { MaterialLibrary } from "../graphics/materialLibrary.js";
import { LanternRig } from "../physics/lanternRig.js";
import { PhysicsWorld } from "../physics/physicsWorld.js";
import { DungeonDirector } from "../world/dungeonDirector.js";
import { LanternCarry } from "../world/lanternCarry.js";
import { ProgressionGuard } from "../world/progressionGuard.js";
import { TileReconciler } from "../world/tileReconciler.js";
import { WorldPropManager } from "../world/worldPropManager.js";
import {
  replayInputs,
  selectKeyframeTimestamps,
  type InputClip,
  type KeyframeTarget,
} from "./inputRecording.js";

export interface ReplayReport {
  readonly frames: number;
  readonly duration: number;
  readonly mode: string;
  readonly startNodeId: number;
  readonly finalNodeId: number;
  readonly visitedNodes: readonly number[];
  readonly coins: number;
  readonly brokenProps: number;
  readonly offPathFrames: number;
  readonly blackoutFrames: number;
  readonly mechanismProgress: Readonly<Record<string, number>>;
  readonly extraGpuBuffers: number;
  readonly errors: readonly string[];
}

export interface VisualReplayOptions {
  readonly renderer: THREE.WebGLRenderer;
  readonly cameraMode?: "pov" | "third";
  readonly studioLight?: boolean;
  readonly showPhysics?: boolean;
  readonly textureSize?: number;
  /** Render a single full-res frame at this timestamp (seconds) instead of a contact sheet. */
  readonly inspectTime?: number;
  readonly maxKeyframes?: number;
  readonly onProgress?: (fraction: number, t: number) => void;
}

export interface VisualReplayResult {
  readonly report: ReplayReport;
  readonly canvas: HTMLCanvasElement;
  readonly keyframes: readonly KeyframeTarget[];
}

function createSilentSound(): SoundEngine {
  const noop = () => {};
  const silentScrape = () => ({ setIntensity: noop, stop: noop });
  return {
    unlock: noop,
    setListener: noop,
    setDungeonAmbience: noop,
    playUiHover: noop,
    playUiClick: noop,
    playHandleSnap: noop,
    playDebugToggle: noop,
    playPedestalPress: noop,
    playElevatorDescent: noop,
    playLanternClank: noop,
    playCoinPling: noop,
    playCeramicShatter: noop,
    playGlassPop: noop,
    playLiquidSlosh: noop,
    playBoneClatter: noop,
    playContact: noop,
    playImpact: noop,
    playChainClank: noop,
    playGrabPop: noop,
    startScrape: silentScrape,
  } as unknown as SoundEngine;
}

/** Reconstruct a clean deterministic PlayAreaFit that hosts `clip.fixture` identically. */
export function buildReplayFit(clip: InputClip): PlayAreaFit {
  const f = clip.fixture;
  const width = f.mode === "lab" ? f.width + 2 : Math.max(4, f.width);
  const height = f.mode === "lab" ? f.height + 2 : Math.max(4, f.height);
  const hw = (width * f.tileSize) / 2;
  const hh = (height * f.tileSize) / 2;
  return {
    label: `Replay ${f.mode} ${width}x${height}`,
    source: "manual_grid",
    mask: { width, height, blocked: [] },
    tileSize: f.tileSize,
    originOffsetX: 0,
    originOffsetZ: 0,
    rotationYaw: 0,
    polygonMeters: [
      [-hw, hh],
      [hw, hh],
      [hw, -hh],
      [-hw, -hh],
    ],
  };
}

/**
 * Deterministic headless replay for Vitest regression suites (zero WebGL required).
 * Steps the exact same simulation loop as live VR/Desktop play and verifies state invariants.
 */
export async function replayClipHeadless(clip: InputClip): Promise<ReplayReport> {
  const physics = await PhysicsWorld.create();
  const mats = new MaterialLibrary(undefined, 128);
  const sound = createSilentSound();
  const fit = buildReplayFit(clip);
  const director = new DungeonDirector(fit, clip.fixture.seed, clip.fixture.mode);
  const reconciler = new TileReconciler(physics, mats);
  const props = new WorldPropManager(physics, mats, sound, reconciler.root);
  const lantern = new LanternRig(physics, sound, mats.brass, mats.lanternGlass, fit.tileSize);
  const carry = new LanternCarry(lantern, physics);
  const guard = new ProgressionGuard();

  const startNodeId = director.session.getNodes()[clip.fixture.startNodeId]
    ? clip.fixture.startNodeId
    : director.startNodeId;
  const startNode = director.session.getNodes()[startNodeId]!;
  const startOrigin = gridToWorld(startNode.tile, director.transform, 0);

  guard.reset(startNodeId, fit.tileSize);
  carry.reset(startOrigin);
  const initLantern = clip.fixture.initialLanternPos
    ? startOrigin.clone().add(new THREE.Vector3(...clip.fixture.initialLanternPos))
    : startOrigin.clone().setY(1.12);
  lantern.teleport(initLantern);
  reconciler.sync(director, startNodeId);
  props.sync(
    director,
    startNodeId,
    (nid) => reconciler.getTileMountAnchors(nid),
    (nid) => reconciler.getSuspension(nid)
  );

  const visited = new Set<number>([startNodeId]);
  const noopHaptics = { pulseLeftHaptic: () => {}, pulseRightHaptic: () => {} };
  const errors: string[] = [];
  let frames = 0;
  let duration = 0;
  let offPathFrames = 0;
  let blackoutFrames = 0;

  try {
    for (const { dt, input } of replayInputs(clip, startOrigin, 0)) {
      frames++;
      duration += dt;
      carry.update(dt, input, (side) => props.busy(side), () => {}, props.hooks());
      physics.step(dt);
      lantern.syncVisual(!!carry.owner);
      const lanternPos = lantern.getWorldPosition();
      const guardRes = guard.update(
        director,
        input.headPos,
        lanternPos,
        dt,
        carry.owner === "left" ? input.leftHandPos : carry.owner === "right" ? input.rightHandPos : null,
        !!carry.owner,
        reconciler.alcoves
      );
      if (guardRes.activeNodeChanged) {
        visited.add(guardRes.activeNodeId);
        reconciler.sync(director, guardRes.activeNodeId);
        props.sync(
          director,
          guardRes.activeNodeId,
          (nid) => reconciler.getTileMountAnchors(nid),
          (nid) => reconciler.getSuspension(nid)
        );
      }
      const curNode = director.session.getNodes()[guardRes.activeNodeId];
      if (curNode) {
        const anchor = gridToWorld(curNode.tile, director.transform, 0);
        mats.setLanternFogPosition(lanternPos, anchor, director.transform.tileSize * 0.54);
      } else {
        mats.setLanternFogPosition(lanternPos);
      }
      if (guardRes.lanternOffPath) offPathFrames++;
      if (guardRes.headOutOfBounds) blackoutFrames++;

      const fwd = input.headQuat
        ? new THREE.Vector3(0, 0, -1).applyQuaternion(input.headQuat)
        : input.uiRaycaster.ray.direction;
      props.update(
        dt,
        input,
        lanternPos,
        director,
        noopHaptics,
        false,
        guardRes.activeNodeId,
        reconciler.mechanisms,
        fwd,
        carry.reserved,
        carry.owner ? lantern.getGripPosition() : undefined
      );
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  let brokenProps = 0;
  for (const nid of visited) {
    brokenProps += Object.keys(director.getNodeState(nid).brokenIds).length;
  }
  const mechanismProgress: Record<string, number> = {};
  for (const [k, v] of director.wallProgress) {
    mechanismProgress[k] = Math.round(v * 1000) / 1000;
  }

  const report: ReplayReport = {
    frames,
    duration: Math.round(duration * 1000) / 1000,
    mode: director.mode,
    startNodeId,
    finalNodeId: guard.getActiveNodeId(),
    visitedNodes: [...visited],
    coins: props.getTotalCoins(),
    brokenProps,
    offPathFrames,
    blackoutFrames,
    mechanismProgress,
    extraGpuBuffers: 0,
    errors,
  };

  props.dispose();
  reconciler.clear();
  mats.dispose();
  return report;
}

/**
 * Deterministic visual replay for `test/replay.html`:
 * Renders either a single labeled 4x3 Contact-Sheet PNG of high-signal timestamps
 * (bookmarks, perf spikes, key events) or a single full-res inspection frame at `inspectTime`.
 */
export async function replayClipVisual(
  clip: InputClip,
  options: VisualReplayOptions
): Promise<VisualReplayResult> {
  const {
    renderer,
    cameraMode = "pov",
    studioLight = false,
    showPhysics = false,
    textureSize = 512,
    inspectTime,
    maxKeyframes = 12,
    onProgress,
  } = options;

  const gl = renderer.getContext();
  let bufferAllocCount = 0;
  const origBufferData = gl.bufferData.bind(gl) as (...args: unknown[]) => void;
  gl.bufferData = ((...args: unknown[]) => {
    bufferAllocCount++;
    return origBufferData(...args);
  }) as typeof gl.bufferData;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(72, 16 / 9, 0.05, 40);
  const physics = await PhysicsWorld.create();
  const sound = createSilentSound();
  const mats = new MaterialLibrary(renderer, textureSize);
  mats.ensureFloorReady();
  const lighting = new LightingRig(scene, renderer);
  const fit = buildReplayFit(clip);
  const director = new DungeonDirector(fit, clip.fixture.seed, clip.fixture.mode);
  const reconciler = new TileReconciler(physics, mats);
  const props = new WorldPropManager(physics, mats, sound, reconciler.root);
  const lantern = new LanternRig(physics, sound, mats.brass, mats.lanternGlass, fit.tileSize);
  const carry = new LanternCarry(lantern, physics);
  const guard = new ProgressionGuard();

  scene.add(reconciler.root, props.root, lantern.group, lantern.handLagGroup, guard.beaconGroup);
  if (showPhysics) props.inspect(true);

  const startNodeId = director.session.getNodes()[clip.fixture.startNodeId]
    ? clip.fixture.startNodeId
    : director.startNodeId;
  const startNode = director.session.getNodes()[startNodeId]!;
  const startOrigin = gridToWorld(startNode.tile, director.transform, 0);

  // Warmup props and tiles identically to DescentController so we detect cold GPU allocations
  const warmup = new GeometryWarmup(renderer);
  for (const batch of props.warmup()) warmup.draw(batch);
  reconciler.queueNearby(director, startNodeId, undefined, 24);
  while (reconciler.stepWarmup((g) => warmup.draw([g]))) {
    // warm all reachable tiles
  }
  warmup.dispose();

  guard.reset(startNodeId, fit.tileSize);
  carry.reset(startOrigin);
  const initLantern = clip.fixture.initialLanternPos
    ? startOrigin.clone().add(new THREE.Vector3(...clip.fixture.initialLanternPos))
    : startOrigin.clone().setY(1.12);
  lantern.teleport(initLantern);
  reconciler.sync(director, startNodeId);
  props.sync(
    director,
    startNodeId,
    (nid) => reconciler.getTileMountAnchors(nid),
    (nid) => reconciler.getSuspension(nid)
  );
  lighting.applyDungeonMode(fit.tileSize, studioLight);

  const totalDuration = clip.frames.reduce((acc, f) => acc + f.dt, 0);
  const isSingleFrame = inspectTime !== undefined;
  const keyframes: KeyframeTarget[] = isSingleFrame
    ? [{ t: Math.max(0, Math.min(totalDuration, inspectTime)), label: `T=${inspectTime.toFixed(2)}s`, reason: "inspect" }]
    : selectKeyframeTimestamps(clip, maxKeyframes);

  const tileW = isSingleFrame ? 1280 : 480;
  const tileH = isSingleFrame ? 720 : 270;
  const cols = isSingleFrame ? 1 : Math.min(4, Math.max(1, keyframes.length));
  const rows = isSingleFrame ? 1 : Math.max(1, Math.ceil(keyframes.length / cols));

  renderer.setSize(tileW, tileH, false);
  camera.aspect = tileW / tileH;
  camera.updateProjectionMatrix();

  const outCanvas = document.createElement("canvas");
  outCanvas.width = cols * tileW;
  outCanvas.height = rows * tileH;
  const ctx = outCanvas.getContext("2d")!;
  ctx.fillStyle = "#0b0c10";
  ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);

  // Render first frame before counting extra GPU buffers
  const buffersAfterWarmup = bufferAllocCount;
  const visited = new Set<number>([startNodeId]);
  const noopHaptics = { pulseLeftHaptic: () => {}, pulseRightHaptic: () => {} };
  const errors: string[] = [];
  let frames = 0;
  let elapsed = 0;
  let offPathFrames = 0;
  let blackoutFrames = 0;
  let nextKeyIdx = 0;

  const stampFrame = (slotIdx: number, target: KeyframeTarget, nodeId: number) => {
    renderer.render(scene, camera);
    const col = slotIdx % cols;
    const row = Math.floor(slotIdx / cols);
    const ox = col * tileW;
    const oy = row * tileH;
    ctx.drawImage(renderer.domElement, ox, oy, tileW, tileH);

    // Subtle crisp dark caption ribbon at top of each tile
    const barH = isSingleFrame ? 34 : 24;
    ctx.fillStyle = "rgba(10, 12, 18, 0.78)";
    ctx.fillRect(ox, oy, tileW, barH);
    ctx.strokeStyle = target.label.startsWith("BM") ? "#f0c264" : "rgba(255,255,255,0.18)";
    ctx.lineWidth = target.label.startsWith("BM") ? 2 : 1;
    ctx.strokeRect(ox + 0.5, oy + 0.5, tileW - 1, tileH - 1);

    ctx.fillStyle = target.label.startsWith("BM") ? "#ffd67a" : "#e8ecf2";
    ctx.font = isSingleFrame ? "600 15px monospace" : "600 12px monospace";
    ctx.fillText(
      `${target.t.toFixed(2)}s · ${target.label} · Node #${nodeId} · ${cameraMode.toUpperCase()}${showPhysics ? " · PHYS" : ""}`,
      ox + 8,
      oy + (isSingleFrame ? 22 : 16)
    );
  };

  try {
    for (const { dt, input } of replayInputs(clip, startOrigin, 0)) {
      frames++;
      elapsed += dt;
      mats.setFogTime(elapsed);
      carry.update(dt, input, (side) => props.busy(side), () => {}, props.hooks());
      physics.step(dt);
      lantern.syncVisual(!!carry.owner);
      const lanternPos = lantern.getWorldPosition();
      const guardRes = guard.update(
        director,
        input.headPos,
        lanternPos,
        dt,
        carry.owner === "left" ? input.leftHandPos : carry.owner === "right" ? input.rightHandPos : null,
        !!carry.owner,
        reconciler.alcoves
      );
      if (guardRes.activeNodeChanged) {
        visited.add(guardRes.activeNodeId);
        reconciler.sync(director, guardRes.activeNodeId);
        props.sync(
          director,
          guardRes.activeNodeId,
          (nid) => reconciler.getTileMountAnchors(nid),
          (nid) => reconciler.getSuspension(nid)
        );
      }
      const curNode = director.session.getNodes()[guardRes.activeNodeId];
      if (curNode) {
        const anchor = gridToWorld(curNode.tile, director.transform, 0);
        mats.setLanternFogPosition(lanternPos, anchor, director.transform.tileSize * 0.54);
      } else {
        mats.setLanternFogPosition(lanternPos);
      }
      if (guardRes.lanternOffPath) offPathFrames++;
      if (guardRes.headOutOfBounds) blackoutFrames++;

      const headFwd = input.headQuat
        ? new THREE.Vector3(0, 0, -1).applyQuaternion(input.headQuat).normalize()
        : input.uiRaycaster.ray.direction.clone().normalize();
      props.update(
        dt,
        input,
        lanternPos,
        director,
        noopHaptics,
        false,
        guardRes.activeNodeId,
        reconciler.mechanisms,
        headFwd,
        carry.reserved,
        carry.owner ? lantern.getGripPosition() : undefined
      );

      if (nextKeyIdx < keyframes.length && elapsed + 1e-4 >= keyframes[nextKeyIdx]!.t) {
        if (cameraMode === "pov") {
          camera.position.copy(input.headPos);
          if (input.headQuat) camera.quaternion.copy(input.headQuat);
          else camera.lookAt(input.headPos.clone().add(headFwd));
        } else {
          // 3rd-person over-the-shoulder diagnostic view looking toward hands + lantern
          const back = headFwd.clone().setY(0);
          if (back.lengthSq() < 1e-4) back.set(0, 0, -1);
          back.normalize();
          camera.position.copy(input.headPos).addScaledVector(back, -0.78).add(new THREE.Vector3(0.24, 0.36, 0));
          const focus = lanternPos.clone().lerp(input.headPos, 0.35);
          camera.lookAt(focus);
        }
        while (nextKeyIdx < keyframes.length && elapsed + 1e-4 >= keyframes[nextKeyIdx]!.t) {
          stampFrame(nextKeyIdx, keyframes[nextKeyIdx]!, guardRes.activeNodeId);
          nextKeyIdx++;
        }
        if (isSingleFrame && nextKeyIdx >= keyframes.length) break;
      }

      if (frames % 30 === 0) {
        onProgress?.(Math.min(1, elapsed / Math.max(0.01, totalDuration)), elapsed);
      }
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  gl.bufferData = origBufferData;

  let brokenProps = 0;
  for (const nid of visited) {
    brokenProps += Object.keys(director.getNodeState(nid).brokenIds).length;
  }
  const mechanismProgress: Record<string, number> = {};
  for (const [k, v] of director.wallProgress) {
    mechanismProgress[k] = Math.round(v * 1000) / 1000;
  }

  const report: ReplayReport = {
    frames,
    duration: Math.round(elapsed * 1000) / 1000,
    mode: director.mode,
    startNodeId,
    finalNodeId: guard.getActiveNodeId(),
    visitedNodes: [...visited],
    coins: props.getTotalCoins(),
    brokenProps,
    offPathFrames,
    blackoutFrames,
    mechanismProgress,
    extraGpuBuffers: Math.max(0, bufferAllocCount - buffersAfterWarmup),
    errors,
  };

  props.dispose();
  reconciler.clear();
  mats.dispose();

  return { report, canvas: outCanvas, keyframes };
}
