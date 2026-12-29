import * as THREE from "three";
import { DESKTOP_ROOM_PRESETS, type SimulatedRoomPreset } from "../core/playArea.js";
import type { FrameInput } from "../core/types.js";
import { DesktopInput } from "./desktopInput.js";
import { NullXrAnchorService, type AnchorPose, type IXrAnchorService } from "./xrAnchorProvider.js";
import { XrInput } from "./xrInput.js";

export interface RuntimeUpdateContext {
  readonly showUiPointer: boolean;
  /** Whether the emulator should allow WASD locomotion (ignored by real WebXR hardware). */
  readonly allowEmulatorLocomotion: boolean;
  /** Whether we are in active dungeon exploration with no modal open (used by emulator pointer-lock). */
  readonly dungeonExploreActive: boolean;
  /** Optional wall-sliding constraint for Desktop WASD emulation (ignored in real VR). */
  readonly emulatorWallSlide?: (
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number
  ) => { x: number; z: number };
}

export interface RuntimeCallbacks {
  readonly onTogglePause: () => void;
  readonly onToggleMinimap: () => void;
  readonly onToggleInspectorLight: () => void;
  readonly onToggleDebug: () => void;
  readonly onRecenter: () => void;
  readonly onEmulatorPointerLockExit: () => void;
}

/**
 * Single VR-first hardware/runtime abstraction consumed by `GameApp` and all Phase Controllers.
 *
 * Architectural invariant:
 * - Gameplay controllers talk ONLY to `IXrRuntime` and NEVER branch on VR vs. Desktop
 *   or move/teleport the player's physical rig.
 * - Real headsets use `WebXrRuntime` (true room-scale tracking, passthrough, persistent anchors).
 * - Flat-screen development uses `DesktopXrEmulator`, which emulates a WebXR headset,
 *   2 controllers, and a `bounded-floor` room polygon using WASD + Mouse so 100% of
 *   gameplay, UI, and play-space persistence executes the exact same VR codepath.
 */
export interface IXrRuntime {
  /** True only when running inside the Desktop VR Test Emulator (never true in a real XR session). */
  readonly isEmulator: boolean;
  /** True when the active headset session provides live AR passthrough (`immersive-ar`). */
  isPassthrough(): boolean;
  /** True when emulator-only warp/room-switching dev shortcuts are permitted (strictly false in real VR). */
  supportsEmulatorTesting(): boolean;
  /** Anchor service (Tier 1 WebXR Persistent Anchors on supported headsets, NullXrAnchorService on emulator). */
  readonly anchorService: IXrAnchorService;

  getHeadPose(): { pos: THREE.Vector3; forwardXZ: THREE.Vector3 };
  /** Returns the current room tracking boundary polygon (real `boundsGeometry` or emulated room polygon). */
  readBoundaryPolygon(): [number, number][] | null;
  setTileSize(tileSize: number): void;
  pulseLeftHaptic(strength: number, durationMs?: number): void;
  pulseRightHaptic(strength: number, durationMs?: number): void;
  tickAnchor(xrFrame: XRFrame | null): AnchorPose | null;
  update(dt: number, ctx: RuntimeUpdateContext): FrameInput;

  /**
   * Optional emulator-only testing hooks (always `undefined` on `WebXrRuntime`).
   * Used strictly by Dev Drawer testing shortcuts — NEVER by player gameplay paths!
   */
  emulatorWarpTo?(x: number, z: number, lookAtX?: number, lookAtZ?: number, pitch?: number): void;
  emulatorCycleRoomPreset?(): SimulatedRoomPreset;
  emulatorGetRoomPreset?(): SimulatedRoomPreset;
  emulatorSetUiOverlayOpen?(open: boolean): void;
  emulatorIsPointerLocked?(): boolean;
}

/** Real WebXR headset runtime (`immersive-ar` passthrough or `immersive-vr`). */
export class WebXrRuntime implements IXrRuntime {
  readonly isEmulator = false;
  readonly anchorService: IXrAnchorService;

  private readonly xrInput: XrInput;
  private readonly camera: THREE.PerspectiveCamera;

  constructor(xrInput: XrInput, camera: THREE.PerspectiveCamera) {
    this.xrInput = xrInput;
    this.camera = camera;
    this.anchorService = xrInput.anchorService;
  }

  isPassthrough(): boolean {
    return this.xrInput.getIsArPassthrough();
  }

  supportsEmulatorTesting(): boolean {
    return false;
  }

  getHeadPose(): { pos: THREE.Vector3; forwardXZ: THREE.Vector3 } {
    return this.xrInput.getHeadPose();
  }

  readBoundaryPolygon(): [number, number][] | null {
    return this.xrInput.readBoundaryPolygon();
  }

  setTileSize(_tileSize: number): void {
    // Real VR controllers use physical hand positions directly
  }

  pulseLeftHaptic(strength: number, durationMs = 45): void {
    this.xrInput.pulseLeftHaptic(strength, durationMs);
  }

  pulseRightHaptic(strength: number, durationMs = 24): void {
    this.xrInput.pulseRightHaptic(strength, durationMs);
  }

  tickAnchor(xrFrame: XRFrame | null): AnchorPose | null {
    return this.xrInput.tickAnchor(xrFrame);
  }

  update(dt: number, ctx: RuntimeUpdateContext): FrameInput {
    return this.xrInput.update(this.camera, ctx.showUiPointer, dt);
  }
}

/** Build a simulated `XRBoundedReferenceSpace` polygon from a Desktop test room preset. */
export function buildSimulatedRoomPolygon(preset: SimulatedRoomPreset): [number, number][] {
  const hw = preset.widthMeters / 2;
  const hh = preset.heightMeters / 2;
  if (preset.cutoutCornerMeters) {
    const [cw, ch] = preset.cutoutCornerMeters;
    return [
      [-hw, hh],
      [hw, hh],
      [hw, -hh + ch],
      [hw - cw, -hh + ch],
      [hw - cw, -hh],
      [-hw, -hh],
    ];
  }
  return [
    [-hw, hh],
    [hw, hh],
    [hw, -hh],
    [-hw, -hh],
  ];
}

const SIM_PRESET_STORAGE_KEY = "impossible_descent_emulator_room_v1";

/**
 * Desktop VR Test Emulator implementing `IXrRuntime`:
 * Emulates a room-scale VR headset, left lantern hand, right laser controller,
 * and `bounded-floor` room polygon using WASD + Mouse so all game systems run on
 * one unified VR-first codepath.
 */
export class DesktopXrEmulator implements IXrRuntime {
  readonly isEmulator = true;
  readonly anchorService: IXrAnchorService = new NullXrAnchorService();

  private readonly desktopInput: DesktopInput;
  private readonly domElement: HTMLElement;
  private presetIndex = 1; // 3.2 x 3.2 m Living Room default

  constructor(desktopInput: DesktopInput, domElement: HTMLElement) {
    this.desktopInput = desktopInput;
    this.domElement = domElement;
    this.presetIndex = this.loadPresetIndex();
    // Place emulated tester standing comfortably near the south side facing the room center
    this.desktopInput.setPositionAndLookAt(0, 1.05, 0, -0.8);
  }

  isPassthrough(): boolean {
    return false;
  }

  supportsEmulatorTesting(): boolean {
    return true;
  }

  getHeadPose(): { pos: THREE.Vector3; forwardXZ: THREE.Vector3 } {
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    this.desktopInput.camera.getWorldPosition(pos);
    this.desktopInput.camera.getWorldQuaternion(quat);
    const forwardXZ = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
    forwardXZ.y = 0;
    if (forwardXZ.lengthSq() < 1e-4) forwardXZ.set(0, 0, -1);
    forwardXZ.normalize();
    return { pos, forwardXZ };
  }

  readBoundaryPolygon(): [number, number][] {
    return buildSimulatedRoomPolygon(this.emulatorGetRoomPreset());
  }

  setTileSize(tileSize: number): void {
    this.desktopInput.setTileSize(tileSize);
  }

  pulseLeftHaptic(): void {}
  pulseRightHaptic(): void {}

  tickAnchor(): AnchorPose | null {
    return null;
  }

  update(dt: number, ctx: RuntimeUpdateContext): FrameInput {
    const input = this.desktopInput.update(
      dt,
      ctx.allowEmulatorLocomotion,
      ctx.emulatorWallSlide
    );

    // Clicking canvas during active dungeon exploration locks mouse look for WASD testing
    if (
      ctx.dungeonExploreActive &&
      input.uiTriggerPressed &&
      !this.desktopInput.isPointerLocked()
    ) {
      this.desktopInput.requestPointerLock(this.domElement);
    }

    return input;
  }

  emulatorWarpTo(x: number, z: number, lookAtX?: number, lookAtZ?: number, pitch?: number): void {
    if (lookAtX !== undefined && lookAtZ !== undefined) {
      this.desktopInput.setPositionAndLookAt(x, z, lookAtX, lookAtZ, pitch);
    } else {
      this.desktopInput.setPositionXZ(x, z);
    }
  }

  emulatorCycleRoomPreset(): SimulatedRoomPreset {
    this.presetIndex = (this.presetIndex + 1) % DESKTOP_ROOM_PRESETS.length;
    try {
      window.localStorage?.setItem(SIM_PRESET_STORAGE_KEY, String(this.presetIndex));
    } catch {
      // Ignore storage errors
    }
    return this.emulatorGetRoomPreset();
  }

  emulatorGetRoomPreset(): SimulatedRoomPreset {
    return DESKTOP_ROOM_PRESETS[this.presetIndex]!;
  }

  emulatorSetUiOverlayOpen(open: boolean): void {
    if (open) {
      this.desktopInput.exitPointerLock();
    } else {
      this.desktopInput.requestPointerLock(this.domElement);
    }
  }

  emulatorIsPointerLocked(): boolean {
    return this.desktopInput.isPointerLocked();
  }

  private loadPresetIndex(): number {
    try {
      const raw = window.localStorage?.getItem(SIM_PRESET_STORAGE_KEY);
      const n = raw !== null ? Number(raw) : NaN;
      if (Number.isInteger(n) && n >= 0 && n < DESKTOP_ROOM_PRESETS.length) {
        return n;
      }
    } catch {
      // Ignore
    }
    return 1;
  }
}
