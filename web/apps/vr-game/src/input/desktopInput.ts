import * as THREE from "three";
import type { FrameInput, HandState } from "../core/types.js";

export type DesktopFrameInput = FrameInput;

/**
 * Full Desktop test & debug controller:
 * - WASD / Arrows: smooth room-scale walking at comfortable pace (1.15 m/s)
 * - Mouse look (Pointer Lock on click in dungeon, or right-drag in lobby)
 * - Mouse Wheel or Q/E: extend/retract left-hand lantern reach (great for testing wall clanks!)
 * - Mouse cursor ray (unlocked) or center crosshair ray (locked) interacts with 3D SpatialPanel
 */
export class DesktopInput {
  readonly playerRig = new THREE.Group();
  readonly camera: THREE.PerspectiveCamera;

  private carryLeft = false;
  private previousLeft = false;
  private readonly keys = new Set<string>();
  private readonly ndcMouse = new THREE.Vector2(0, 0);
  private readonly raycaster = new THREE.Raycaster();
  private yaw = 0;
  private pitch = 0;
  private eyeHeight = 1.62;
  private lanternReach = 0.22;
  private lateralOffset = 0.095; // scaled to tileSize so lantern clears narrow 45-50cm corridor walls
  private leftDown = false;
  private pendingClick = false;
  private pendingRelease = false;
  private pointerLocked = false;
  private suppressNextUnlockCb = false;
  private rightDragging = false;
  private prevEmulatedGrip = false;
  private prevEmulatedHandPos: THREE.Vector3 | null = null;
  private readonly emulatedHandVel = new THREE.Vector3();
  private onTogglePause: (() => void) | null = null;
  private onToggleMinimap: (() => void) | null = null;
  private onToggleInspectorLight: (() => void) | null = null;
  private onToggleDebug: (() => void) | null = null;
  private onPointerLockExit: (() => void) | null = null;
  private onBookmark: (() => void) | null = null;

  constructor(camera: THREE.PerspectiveCamera, domElement: HTMLElement) {
    this.camera = camera;
    this.playerRig.position.set(0, 0, 0.45);
    this.camera.position.set(0, this.eyeHeight, 0);
    this.playerRig.add(this.camera);

    window.addEventListener("keydown", (e) => {
      this.keys.add(e.code);
      if (e.code === "KeyV" && !e.repeat) this.carryLeft = !this.carryLeft;
      if (e.code === "KeyM" || e.code === "Tab") {
        e.preventDefault();
        this.onTogglePause?.();
      }
      if (e.code === "KeyG") {
        this.onToggleMinimap?.();
      }
      if (e.code === "KeyL") {
        this.onToggleInspectorLight?.();
      }
      if (e.code === "F2" || e.code === "Backquote") {
        e.preventDefault();
        this.onToggleDebug?.();
      }
      if (e.code === "KeyB" && !e.repeat) {
        this.onBookmark?.();
      }
    });

    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
    });

    document.addEventListener("pointerlockchange", () => {
      const wasLocked = this.pointerLocked;
      this.pointerLocked = document.pointerLockElement === domElement;
      if (wasLocked && !this.pointerLocked) {
        if (this.suppressNextUnlockCb) {
          this.suppressNextUnlockCb = false;
        } else {
          this.onPointerLockExit?.();
        }
      }
    });

    domElement.addEventListener("mousemove", (e) => {
      const rect = domElement.getBoundingClientRect();
      this.ndcMouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.ndcMouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (this.pointerLocked || this.rightDragging) {
        const sens = 0.0022;
        this.yaw -= e.movementX * sens;
        this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch - e.movementY * sens));
      }
    });

    domElement.addEventListener("mousedown", (e) => {
      if (e.button === 2) {
        this.rightDragging = true;
      } else if (e.button === 0) {
        this.leftDown = true;
        this.pendingClick = true;
      }
    });

    window.addEventListener("mouseup", (e) => {
      if (e.button === 2) this.rightDragging = false;
      if (e.button === 0 && this.leftDown) {
        this.leftDown = false;
        this.pendingRelease = true;
      }
    });

    domElement.addEventListener("contextmenu", (e) => e.preventDefault());

    domElement.addEventListener(
      "wheel",
      (e) => {
        this.lanternReach = Math.max(0.1, Math.min(0.48, this.lanternReach - e.deltaY * 0.0004));
      },
      { passive: true }
    );
  }

  setCallbacks(
    onTogglePause: () => void,
    onToggleMinimap: () => void,
    onToggleInspectorLight?: () => void,
    onPointerLockExit?: () => void,
    onToggleDebug?: () => void,
    onBookmark?: () => void
  ): void {
    this.onTogglePause = onTogglePause;
    this.onToggleMinimap = onToggleMinimap;
    this.onToggleInspectorLight = onToggleInspectorLight ?? null;
    this.onPointerLockExit = onPointerLockExit ?? null;
    this.onToggleDebug = onToggleDebug ?? null;
    this.onBookmark = onBookmark ?? null;
  }

  /** Scale lateral lantern offset to tileSize so walking centered never scrapes narrow corridor walls. */
  setTileSize(tileSize: number): void {
    this.lateralOffset = Math.min(0.13, Math.max(0.075, tileSize * 0.19));
  }

  resetLampGrip() { this.carryLeft = this.previousLeft = false; }

  getLateralOffset(): number {
    return this.lateralOffset;
  }

  requestPointerLock(domElement: HTMLElement): void {
    if (!this.pointerLocked && domElement.requestPointerLock) {
      // Debug skip can enter before any user gesture. The next canvas click retries.
      if (navigator.userActivation && !navigator.userActivation.isActive) return;
      void domElement.requestPointerLock()?.catch(() => {
        // Embedded browsers can decline pointer lock. Right-drag and F remain usable.
      });
    }
  }

  exitPointerLock(): void {
    if (this.pointerLocked && document.exitPointerLock) {
      this.suppressNextUnlockCb = true;
      document.exitPointerLock();
    }
  }

  isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  setPositionAndLookAt(x: number, z: number, targetX: number, targetZ: number, pitch = -.05): void {
    this.playerRig.position.set(x, 0, z);
    this.yaw = Math.atan2(-(targetX - x), -(targetZ - z));
    this.pitch = pitch;
  }

  setPositionXZ(x: number, z: number): void {
    this.playerRig.position.set(x, 0, z);
  }

  /** Reset playerRig to the exact WebXR tracking origin (0, 0, 0) when entering immersive VR/AR. */
  resetForXr(): void {
    this.playerRig.position.set(0, 0, 0);
    this.playerRig.rotation.set(0, 0, 0);
  }

  isWallClipModifierHeld(): boolean {
    return this.keys.has("AltLeft") || this.keys.has("AltRight");
  }

  update(
    dt: number,
    allowMove: boolean,
    constrainMove?: (fromX: number, fromZ: number, toX: number, toZ: number) => { x: number; z: number }
  ): DesktopFrameInput {
    // Apply yaw/pitch
    this.camera.rotation.order = "YXZ";
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;

    // Lantern reach via Q/E
    if (this.keys.has("KeyE")) this.lanternReach = Math.min(0.48, this.lanternReach + dt * 0.4);
    if (this.keys.has("KeyQ")) this.lanternReach = Math.max(0.1, this.lanternReach - dt * 0.4);

    if (allowMove) {
      const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const move = new THREE.Vector3();

      if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) move.add(forward);
      if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) move.sub(forward);
      if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) move.add(right);
      if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) move.sub(right);

      if (move.lengthSq() > 0) {
        const speed = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") ? 1.65 : 1.05;
        move.normalize().multiplyScalar(speed * dt);
        const fromX = this.playerRig.position.x;
        const fromZ = this.playerRig.position.z;
        const toX = fromX + move.x;
        const toZ = fromZ + move.z;
        if (constrainMove && !this.isWallClipModifierHeld()) {
          const next = constrainMove(fromX, fromZ, toX, toZ);
          this.playerRig.position.x = next.x;
          this.playerRig.position.z = next.z;
        } else {
          this.playerRig.position.x = toX;
          this.playerRig.position.z = toZ;
        }
      }
    }

    const headPos = new THREE.Vector3();
    this.camera.getWorldPosition(headPos);

    // Left-hand lantern offset relative to heading; gently pull closer when walking backwards
    // so activeNodeId follows smoothly without leaving the head pinned against an invisible rear seam
    const walkingBackward =
      (this.keys.has("KeyS") || this.keys.has("ArrowDown")) &&
      !(this.keys.has("KeyW") || this.keys.has("ArrowUp"));
    const effectiveReach = walkingBackward ? Math.min(this.lanternReach, 0.04) : this.lanternReach;

    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const left = new THREE.Vector3(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    const lanternTargetPos = headPos
      .clone()
      .addScaledVector(fwd, effectiveReach)
      .addScaledVector(left, this.lateralOffset);
    lanternTargetPos.y = Math.max(0.75, headPos.y - 0.36);

    // Raycast from mouse cursor (unlocked) or screen center (pointer-locked)
    const ndc = this.pointerLocked ? new THREE.Vector2(0, 0) : this.ndcMouse;
    this.raycaster.setFromCamera(ndc, this.camera);

    const uiTriggerPressed = this.pendingClick;
    const uiTriggerReleased = this.pendingRelease;
    this.pendingClick = false;
    this.pendingRelease = false;

    // Synthesize unified VR right-hand state for Desktop VR Test Emulator:
    // Hold Right-Click (when pointer-locked) or KeyF to Grip / Grab / Force-Pull;
    // Left-Click while holding triggers a clean forward throw along camera aim.
    const camQuat = this.camera.getWorldQuaternion(new THREE.Quaternion());
    const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camQuat).normalize();
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camQuat).normalize();
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camQuat).normalize();
    const rightHandPos = headPos
      .clone()
      .addScaledVector(camFwd, 0.42)
      .addScaledVector(camRight, 0.14)
      .addScaledVector(camUp, -0.14);

    const safeDt = Math.max(0.004, Math.min(0.1, dt));
    if (this.prevEmulatedHandPos) {
      const inst = rightHandPos.clone().sub(this.prevEmulatedHandPos).divideScalar(safeDt);
      if (inst.length() > 10) inst.setLength(10);
      this.emulatedHandVel.lerp(inst, 0.45);
    }
    this.prevEmulatedHandPos = rightHandPos.clone();

    const emulatedGrip = (this.pointerLocked && this.rightDragging) || this.keys.has("KeyF");
    const gripPressed = emulatedGrip && !this.prevEmulatedGrip;
    const gripReleased = !emulatedGrip && this.prevEmulatedGrip;
    this.prevEmulatedGrip = emulatedGrip;

    const rightHand: HandState = {
      source: 'desktop',
      pos: rightHandPos,
      quat: camQuat,
      aimDir: camFwd,
      linearVel: this.emulatedHandVel.clone(),
      gripDown: emulatedGrip,
      gripPressed,
      gripReleased,
      triggerDown: this.leftDown,
      triggerPressed: uiTriggerPressed,
      triggerReleased: uiTriggerReleased,
    };

    const leftHand: HandState = {
      source: 'desktop',
      pos: lanternTargetPos.clone(),
      quat: camQuat.clone(),
      aimDir: camFwd.clone(),
      linearVel: new THREE.Vector3(),
      gripDown: this.carryLeft,
      gripPressed: this.carryLeft && !this.previousLeft,
      gripReleased: !this.carryLeft && this.previousLeft,
      triggerDown: false,
      triggerPressed: false,
      triggerReleased: false,
    };

    this.previousLeft = this.carryLeft;
    return {
      headPos,
      headQuat: camQuat.clone(),
      lanternTargetPos,
      leftHandPos: null,
      rightHandPos: null,
      leftHand,
      rightHand,
      uiRaycaster: this.raycaster,
      uiTriggerDown: this.leftDown,
      uiTriggerPressed,
      uiTriggerReleased,
      stickX: 0,
      stickY: 0,
    };
  }
}
