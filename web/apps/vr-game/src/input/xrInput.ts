import { JointHand, palmNormal } from "./jointHand.js";
import * as THREE from "three";
import type { FrameInput, HandState } from "../core/types.js";
import { WebXrAnchorService, type AnchorPose } from "./xrAnchorProvider.js";

export type XrFrameInput = FrameInput;

/** Quest Browser already supplies a good hand-tracking target ray. */
const IS_QUEST_BROWSER = typeof navigator !== "undefined" && /OculusBrowser/i.test(navigator.userAgent);

// Temporary A/B switch for headset testing on the development server.
const PALM_PULL = import.meta.env.DEV && typeof location !== "undefined" &&
  new URLSearchParams(location.search).get("pull") === "palm";

function shoulderRay(origin: THREE.Vector3, left: boolean, head: THREE.Vector3, rotation: THREE.Quaternion) {
  const yaw = new THREE.Euler().setFromQuaternion(rotation, "YXZ").y;
  const shoulder = new THREE.Vector3(left ? -.17 : .17, -.2, .02)
    .applyQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)).add(head);
  const dir = origin.clone().sub(shoulder);
  return dir.lengthSq() > 1e-6 ? dir.normalize() : undefined;
}

class HandTracker {
  readonly joints = new JointHand();
  private prevPos: THREE.Vector3 | null = null;
  private readonly vel = new THREE.Vector3();
  private readonly instVel = new THREE.Vector3();
  private readonly emptyVel = new THREE.Vector3();
  private squeezeEventDown = false;
  private prevGripDown = false;
  private triggerEventDown = false;
  private prevTriggerDown = false;

  setSqueeze(down: boolean): void {
    this.squeezeEventDown = down;
  }

  setTrigger(down: boolean): void {
    this.triggerEventDown = down;
  }

  /** The browser may drop a tracked hand as soon as the cameras lose it. What it holds waits for it to come back. */
  reset(keepFist = false): void {
    if (!keepFist) this.joints.reset();
    this.prevPos = null;
    this.vel.set(0, 0, 0);
    this.squeezeEventDown = false;
    this.prevGripDown = false;
    this.triggerEventDown = false;
    this.prevTriggerDown = false;
  }

  sample(
    ctrl: THREE.XRTargetRaySpace | null,
    grip: THREE.XRGripSpace | undefined,
    src: XRInputSource | null,
    dt: number,
    space?: THREE.XRHandSpace
  ): HandState {
    const state = src?.hand ? this.joints.sample(space, src.handedness === "left" ? "left" : "right", dt)
      : src ? undefined : this.joints.missing(dt);
    if (state) return state;
    if (!ctrl?.visible || !src || src.hand) {
      this.prevGripDown = this.prevTriggerDown = false;
      this.prevPos = null;
      this.vel.set(0, 0, 0);
      return {
        pos: null,
        quat: null,
        aimDir: null,
        linearVel: this.emptyVel,
        gripDown: false,
        gripPressed: false,
        gripReleased: false,
        triggerDown: false,
        triggerPressed: false,
        triggerReleased: false,
      };
    }

    const pose = grip?.visible ? grip : ctrl;
    const pos = pose.getWorldPosition(new THREE.Vector3());
    const rawQuat = pose.getWorldQuaternion(new THREE.Quaternion());
    ctrl.updateWorldMatrix(true, false);
    const aimDir = new THREE.Vector3(0, 0, -1).transformDirection(ctrl.matrixWorld);

    // Align physical controller gripSpace to the anatomical Glove/JointHand frame:
    // -Z follows the controller's hardware-calibrated pointing axis (targetRaySpace aimDir,
    // removing Quest Touch Plus's ~45° upward gripSpace tilt) while +X keeps gripSpace's
    // palm/back-of-hand roll. Tracked hands (JointHand) return above and are unaffected.
    const zAxis = aimDir.clone().negate();
    const xAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(rawQuat);
    xAxis.addScaledVector(zAxis, -xAxis.dot(zAxis));
    const quat = rawQuat.clone();
    if (xAxis.lengthSq() > 1e-4) {
      xAxis.normalize();
      const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();
      quat.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
    }

    const safeDt = Math.max(0.004, Math.min(0.1, dt));
    if (this.prevPos) {
      this.instVel.subVectors(pos, this.prevPos).divideScalar(safeDt);
      if (this.instVel.length() > 12) this.instVel.setLength(12);
      this.vel.lerp(this.instVel, 0.48);
    } else {
      this.vel.set(0, 0, 0);
    }
    if (!this.prevPos) this.prevPos = pos.clone();
    else this.prevPos.copy(pos);

    const gp = src?.gamepad;
    const trigBtn = gp?.buttons?.[0];
    const gripBtn = gp?.buttons?.[1];
    const gripVal = Math.max(this.squeezeEventDown ? 1 : 0, gripBtn?.value ?? 0, gripBtn?.pressed ? 1 : 0);
    const trigVal = Math.max(this.triggerEventDown ? 1 : 0, trigBtn?.value ?? 0, trigBtn?.pressed ? 1 : 0);
    // A tired fist still holds. Only an opening hand lets go.
    const analogGrip = gripVal > (this.prevGripDown ? 0.3 : 0.55) || Boolean(gripBtn?.pressed);
    const analogTrig = trigVal > 0.55 || Boolean(trigBtn?.pressed);
    const gripDown = this.squeezeEventDown || analogGrip;
    const triggerDown = this.triggerEventDown || analogTrig;

    const gripPressed = gripDown && !this.prevGripDown;
    const gripReleased = !gripDown && this.prevGripDown;
    const triggerPressed = triggerDown && !this.prevTriggerDown;
    const triggerReleased = !triggerDown && this.prevTriggerDown;
    this.prevGripDown = gripDown;
    this.prevTriggerDown = triggerDown;

    // Independent per-finger controller curls (xr-standard: buttons[0]=trigger, [1]=grip, [3..5]=thumb).
    // Lifting off the trigger or squeezing grip without trigger extends the index finger to point.
    const trigTouched = Boolean(trigBtn?.touched || trigVal > 0.05);
    const thumbTouched = Boolean(
      gp?.buttons?.[3]?.touched || gp?.buttons?.[3]?.pressed ||
      gp?.buttons?.[4]?.touched || gp?.buttons?.[4]?.pressed ||
      gp?.buttons?.[5]?.touched || gp?.buttons?.[5]?.pressed
    );
    const thumbPressed = Boolean(gp?.buttons?.[3]?.pressed || gp?.buttons?.[4]?.pressed || gp?.buttons?.[5]?.pressed);
    const thumbCurl = thumbPressed ? 0.85 : thumbTouched ? 0.62 : gripVal > 0.25 ? 0.48 * gripVal : 0.14;
    const indexCurl = trigVal > 0.05
      ? 0.24 + 0.7 * trigVal
      : trigBtn
        ? (trigTouched ? 0.22 : 0)
        : (gripVal > 0.25 ? 0 : 0.14);
    const fistCurl = 0.14 + 0.8 * gripVal;
    const curls: readonly [number, number, number, number, number] = [
      thumbCurl,
      indexCurl,
      fistCurl,
      fistCurl,
      fistCurl,
    ];
    // When pointing with an extended index finger, expose the glove fingertip for direct wall touch/tracing.
    const indexTip = indexCurl <= 0.1
      ? new THREE.Vector3(0, 0.031, -0.107).applyQuaternion(quat).add(pos)
      : undefined;

    return {
      pos,
      quat,
      aimDir,
      source: 'controller',
      curls,
      indexTip,
      pullDir: PALM_PULL ? palmNormal(src.handedness === "left" ? "left" : "right", quat) : aimDir.clone(),
      linearVel: this.vel.clone(),
      gripDown,
      gripPressed,
      gripReleased,
      triggerDown,
      triggerPressed,
      triggerReleased,
    };
  }
}

/**
 * WebXR controller, tracking-boundary & persistent-anchor manager:
 * - Supports `immersive-ar` passthrough (preferred) with automatic fallback to `immersive-vr`
 * - Requests optional `anchors` feature for Tier 1 persistent room anchoring (`anchorService`)
 * - Reads `XRBoundedReferenceSpace.boundsGeometry` for real room-scale floor discretization
 * - Each side independently supplies grip poses or tracked joints and target-ray pickup aim
 * - Right target ray supplies UI selection via pinch or trigger, continuous drag and thumbstick
 *   fine-nudge, and subtle tactile haptics for Lobby handles & SpatialPanels
 */
export class XrInput {
  readonly pointerLine: THREE.Line;
  readonly anchorService = new WebXrAnchorService();

  private readonly renderer: THREE.WebGLRenderer;
  private readonly raycaster = new THREE.Raycaster();
  private readonly tempMatrix = new THREE.Matrix4();
  private readonly hands = new Map<THREE.XRTargetRaySpace | null, THREE.XRHandSpace>();
  private menuHold = 0;
  private readonly grips = new Map<THREE.XRTargetRaySpace | null, THREE.XRGripSpace>();
  private leftController: THREE.XRTargetRaySpace | null = null;
  private rightController: THREE.XRTargetRaySpace | null = null;
  private leftInputSource: XRInputSource | null = null;
  private rightInputSource: XRInputSource | null = null;
  private readonly leftTracker = new HandTracker();
  private readonly rightTracker = new HandTracker();
  private triggerDown = false;
  private pendingSelect = false;
  private pendingRelease = false;
  private lastMenuPressed = false;
  private lastBookmarkPressed = false;
  private isArPassthrough = false;
  private onTogglePause: (() => void) | null = null;
  private onRecenter: (() => void) | null = null;
  private onBookmark: (() => void) | null = null;

  constructor(renderer: THREE.WebGLRenderer, rigParent: THREE.Object3D) {
    this.renderer = renderer;

    // Warm antique-brass laser pointer line attached dynamically to the right controller
    // fog:false & depthTest:false ensure crisp visibility in dark corridors and over menus
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -2.6),
    ]);
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xecc97e,
      fog: false,
      depthTest: false,
      depthWrite: false,
    });
    this.pointerLine = new THREE.Line(lineGeo, lineMat);
    this.pointerLine.renderOrder = 994;
    this.pointerLine.visible = false;

    for (const idx of [0, 1]) {
      const ctrl = renderer.xr.getController(idx);
      const grip = renderer.xr.getControllerGrip(idx);
      this.grips.set(ctrl, grip);
      const hand = renderer.xr.getHand(idx);
      this.hands.set(ctrl,hand);
      rigParent.add(ctrl, grip, hand);

      ctrl.addEventListener("connected", (event) => {
        const src = (event as unknown as { data: XRInputSource }).data;
        if (src.handedness === "left") {
          this.leftTracker.reset(!!src.hand);
          this.leftController = ctrl;
          this.leftInputSource = src;
        } else {
          this.rightTracker.reset(!!src.hand);
          if (this.triggerDown) this.pendingRelease = true;
          this.triggerDown = this.pendingSelect = false;
          this.rightController = ctrl;
          this.rightInputSource = src;
          ctrl.add(this.pointerLine);
        }
      });

      ctrl.addEventListener("disconnected", () => {
        if (this.leftController === ctrl) {
          this.leftTracker.reset(!!this.leftInputSource?.hand);
          this.leftController = null;
          this.leftInputSource = null;
        }
        if (this.rightController === ctrl) {
          this.pendingSelect = false;
          ctrl.remove(this.pointerLine);
          this.rightTracker.reset(!!this.rightInputSource?.hand);
          this.rightController = null;
          this.rightInputSource = null;
          if (this.triggerDown) {
            this.triggerDown = false;
            this.pendingRelease = true;
          }
        }
      });

      ctrl.addEventListener("selectstart", () => {
        if ((ctrl === this.leftController ? this.leftInputSource : this.rightInputSource)?.hand) return;
        if (ctrl === this.leftController) {
          this.leftTracker.setTrigger(true);
        }
        if (ctrl === this.rightController || this.rightController === null) {
          this.rightTracker.setTrigger(true);
          this.triggerDown = true;
          this.pendingSelect = true;
        }
      });

      ctrl.addEventListener("selectend", () => {
        if ((ctrl === this.leftController ? this.leftInputSource : this.rightInputSource)?.hand) return;
        if (ctrl === this.leftController) {
          this.leftTracker.setTrigger(false);
        }
        if (ctrl === this.rightController || this.rightController === null) {
          this.rightTracker.setTrigger(false);
          if (this.triggerDown) {
            this.triggerDown = false;
            this.pendingRelease = true;
          }
        }
      });

      ctrl.addEventListener("squeezestart", () => {
        if (ctrl === this.leftController) this.leftTracker.setSqueeze(true);
        if (ctrl === this.rightController) this.rightTracker.setSqueeze(true);
      });

      ctrl.addEventListener("squeezeend", () => {
        if (ctrl === this.leftController) this.leftTracker.setSqueeze(false);
        if (ctrl === this.rightController) this.rightTracker.setSqueeze(false);
      });
    }
  }

  setPauseCallback(cb: () => void): void {
    this.onTogglePause = cb;
  }

  setRecenterCallback(cb: () => void): void {
    this.onRecenter = cb;
  }

  setBookmarkCallback(cb: () => void): void {
    this.onBookmark = cb;
  }

  /** Return current XR head world position and flattened forward vector. */
  getHeadPose(): { pos: THREE.Vector3; forwardXZ: THREE.Vector3 } {
    const xrCam = this.renderer.xr.getCamera();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    xrCam.getWorldPosition(pos);
    xrCam.getWorldQuaternion(quat);
    const forwardXZ = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);
    forwardXZ.y = 0;
    if (forwardXZ.lengthSq() < 1e-4) forwardXZ.set(0, 0, -1);
    forwardXZ.normalize();
    return { pos, forwardXZ };
  }

  getIsArPassthrough(): boolean {
    return this.isArPassthrough;
  }

  /** Request immediately in the click gesture. Capability checks run on the title screen. */
  async startSession(chosenMode: "immersive-ar" | "immersive-vr") {
    const xr = navigator.xr;
    if (!xr) throw new Error("WebXR is not available in this browser.");
    const session = await xr.requestSession(chosenMode, {
      optionalFeatures: ["anchors", "bounded-floor", "local-floor", "hand-tracking"],
    });
    try {
      return await this.attachSession(session, chosenMode === "immersive-ar");
    } catch (error) {
      await session.end().catch(() => {});
      throw error;
    }
  }

  private async attachSession(session: XRSession, passthrough: boolean) {

    // Prefer bounded-floor so we can read real tracking bounds
    // (three.js requests the space asynchronously inside setSession, so probe it
    // here: Vision Pro rejects unsupported spaces with "Operation not supported".)
    let spaceType: "bounded-floor" | "local-floor" | "local" = "local";
    for (const candidate of ["bounded-floor", "local-floor", "local"] as const) {
      try {
        await session.requestReferenceSpace(candidate);
        spaceType = candidate;
        break;
      } catch {
        /* try next */
      }
    }
    this.renderer.xr.setReferenceSpaceType(spaceType);
    await this.renderer.xr.setSession(session);
    if (this.renderer.xr.getSession() !== session) throw new DOMException("Session ended", "AbortError");
    this.isArPassthrough = passthrough;
    this.anchorService.attachSession(session);

    const refSpace = this.renderer.xr.getReferenceSpace();
    if (refSpace) {
      refSpace.addEventListener("reset", () => {
        this.onRecenter?.();
      });
    }

    const polygon = this.readBoundaryPolygon();
    return { mode: this.isArPassthrough ? "ar" : "vr", polygon };
  }

  onSessionEnded(): void {
    this.isArPassthrough = false;
    this.anchorService.detachSession();
    this.pointerLine.removeFromParent();
    this.leftController = this.rightController = null;
    this.leftInputSource = this.rightInputSource = null;
    this.menuHold = 0;
    this.lastMenuPressed = false;
    this.lastBookmarkPressed = false;
    this.leftTracker.reset();
    this.rightTracker.reset();
    this.triggerDown = false;
    this.pendingSelect = false;
    this.pendingRelease = false;
  }

  /** Poll active persistent anchor pose on the current XRFrame. */
  tickAnchor(xrFrame: XRFrame | null): AnchorPose | null {
    const refSpace = this.renderer.xr.getReferenceSpace();
    return this.anchorService.tickFrame(xrFrame, refSpace);
  }

  /** Read `XRBoundedReferenceSpace.boundsGeometry` if provided by the headset runtime. */
  readBoundaryPolygon(): [number, number][] | null {
    const refSpace = this.renderer.xr.getReferenceSpace();
    if (!refSpace || !("boundsGeometry" in refSpace)) return null;
    const geom = (refSpace as XRBoundedReferenceSpace).boundsGeometry;
    if (!geom || geom.length < 3) return null;
    const poly: [number, number][] = [];
    for (const pt of geom) {
      poly.push([pt.x, pt.z]);
    }
    return poly;
  }

  /** Trigger subtle haptic pulse on the left hand when clanking against a wall. */
  pulseLeftHaptic(strength: number, durationMs = 45): void {
    this.pulseInputSource(this.leftInputSource, strength, durationMs);
  }

  /** Trigger crisp micro-haptic pulse on right UI pointer hand (hover/snap feedback). */
  pulseRightHaptic(strength: number, durationMs = 24): void {
    this.pulseInputSource(this.rightInputSource, strength, durationMs);
  }

  private pulseInputSource(src: XRInputSource | null, strength: number, durationMs: number): void {
    const gp = src?.gamepad as
      | (Gamepad & { hapticActuators?: Array<{ pulse?: (v: number, ms: number) => Promise<boolean> }> })
      | undefined;
    const act = gp?.hapticActuators?.[0];
    if (act && typeof act.pulse === "function") {
      void act.pulse(Math.min(0.85, Math.max(0.06, strength)), durationMs);
    }
  }

  /** Override only the outgoing pull direction. JointHand retains its anatomical
   * palm normal for pause gestures and tracking-loss recovery. */
  private handPull(hand: HandState, ray: THREE.XRTargetRaySpace | null, left: boolean,
    head: THREE.Vector3, rotation: THREE.Quaternion): HandState {
    if (PALM_PULL || hand.source !== "joints" || !hand.pos) return hand;
    if (ray?.visible) {
      ray.updateWorldMatrix(true, false);
      const dir = new THREE.Vector3(0, 0, -1).transformDirection(ray.matrixWorld);
      if (dir.lengthSq() > .99) return { ...hand, pullDir: dir };
    }
    // A fist can hide the pointer. Aim through the palm anchor, independent of finger curl.
    return { ...hand, pullDir: shoulderRay(hand.pos, left, head, rotation) ?? hand.aimDir?.clone() };
  }

  /**
   * Browsers other than Quest Browser (e.g. visionOS Safari) report a hand target ray that
   * simply extends out of the wrist. Replace it with a shoulder-to-palm ray, which
   * points where the hand points, and align the pointer line with it.
   */
  private applyShoulderRay(hand: HandState, headPos: THREE.Vector3, headQuat: THREE.Quaternion): void {
    const ctrl = this.rightController;
    const line = this.pointerLine;
    if (!ctrl || !this.rightInputSource?.hand || hand.source !== "joints" || IS_QUEST_BROWSER) {
      line.position.set(0, 0, 0);
      line.quaternion.identity();
      return;
    }
    // Palm anchor (wrist-to-knuckle blend) is unaffected by pinching, unlike the fingertips.
    const origin = hand.pos;
    if (!origin) return;
    const dir = shoulderRay(origin, false, headPos, headQuat);
    if (!dir) return;
    this.raycaster.ray.origin.copy(origin);
    this.raycaster.ray.direction.copy(dir);

    ctrl.updateWorldMatrix(true, false);
    const ctrlQuat = ctrl.getWorldQuaternion(new THREE.Quaternion());
    const worldAim = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
    line.position.copy(ctrl.worldToLocal(origin.clone()));
    line.quaternion.copy(ctrlQuat.invert().multiply(worldAim));
  }

  update(camera: THREE.Camera, showPointer: boolean, dt = 1 / 72): XrFrameInput {
    const xrCam = this.renderer.xr.getCamera();
    const headPos = new THREE.Vector3();
    const headQuat = new THREE.Quaternion();
    xrCam.getWorldPosition(headPos);
    xrCam.getWorldQuaternion(headQuat);

    // Check secondary button (B/Y or menu) on left controller to toggle pause SpatialPanel
    const gp = this.leftInputSource?.gamepad;
    const menuDown = Boolean(gp?.buttons?.[4]?.pressed || gp?.buttons?.[5]?.pressed);
    if (menuDown && !this.lastMenuPressed) {
      this.onTogglePause?.();
    }
    this.lastMenuPressed = menuDown;

    // Left thumbstick click (xr-standard buttons[3]) drops a recording bookmark without interrupting grip/trigger
    const bookmarkDown = Boolean(gp?.buttons?.[3]?.pressed);
    if (bookmarkDown && !this.lastBookmarkPressed) {
      this.onBookmark?.();
    }
    this.lastBookmarkPressed = bookmarkDown;

    // Right controller thumbstick axes (standard WebXR xr-standard mapping: axes[2], axes[3])
    const rgp = this.rightInputSource?.gamepad;
    const rawStickX = rgp?.axes && rgp.axes.length >= 4 ? rgp.axes[2]! : rgp?.axes?.[0] ?? 0;
    const rawStickY = rgp?.axes && rgp.axes.length >= 4 ? rgp.axes[3]! : rgp?.axes?.[1] ?? 0;
    const stickX = Math.abs(rawStickX) > 0.16 ? rawStickX : 0;
    const stickY = Math.abs(rawStickY) > 0.16 ? rawStickY : 0;

    // Sample full per-hand pose, aim, throw velocity, grip & trigger states
    const leftHand = this.leftTracker.sample(this.leftController, this.grips.get(this.leftController), this.leftInputSource, dt, this.hands.get(this.leftController));
    const rightHand = this.rightTracker.sample(this.rightController, this.grips.get(this.rightController), this.rightInputSource, dt, this.hands.get(this.rightController));
    if (this.rightInputSource?.hand) {
      const down = this.rightTracker.joints.pinch && !!this.rightController?.visible;
      this.pendingSelect = down && !this.triggerDown;
      this.pendingRelease ||= !down && this.triggerDown;
      this.triggerDown = down;
    }
    if (this.leftTracker.joints.pinch && (leftHand.pullDir?.y ?? 0) > .65) {
      if (this.menuHold < .7 && this.menuHold + dt >= .7) this.onTogglePause?.();
      this.menuHold += dt;
    } else this.menuHold = 0;
    const leftHandPos = leftHand.pos;
    const rightHandPos = rightHand.pos;

    // Compatibility target for FrameInput. The carry system follows the owning grip.
    const lanternTargetPos = new THREE.Vector3();
    if (leftHandPos) {
      lanternTargetPos.copy(leftHandPos);
      // Offset lantern slightly below grip so handle aligns with hand
      lanternTargetPos.y -= 0.08;
    } else {
      const xrQuat = new THREE.Quaternion();
      xrCam.getWorldQuaternion(xrQuat);
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(xrQuat);
      lanternTargetPos.copy(headPos).addScaledVector(fwd, 0.28);
      lanternTargetPos.y -= 0.32;
    }
    void camera;

    // UI pointer ray from right controller (falls back to head gaze)
    this.pointerLine.visible = showPointer && !!this.rightController?.visible;
    const raySource = this.rightController?.visible ? this.rightController : xrCam;
    this.tempMatrix.identity().extractRotation(raySource.matrixWorld);
    this.raycaster.ray.origin.setFromMatrixPosition(raySource.matrixWorld);
    this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(this.tempMatrix);
    this.applyShoulderRay(rightHand, headPos, headQuat);

    const uiTriggerPressed = this.pendingSelect;
    const uiTriggerReleased = this.pendingRelease;
    this.pendingSelect = false;
    this.pendingRelease = false;

    return {
      headPos,
      headQuat,
      lanternTargetPos,
      leftHandPos,
      rightHandPos,
      leftHand: this.handPull(leftHand, this.leftController, true, headPos, headQuat),
      rightHand: this.handPull(rightHand, this.rightController, false, headPos, headQuat),
      uiRaycaster: this.raycaster,
      uiTriggerDown: this.triggerDown,
      uiTriggerPressed,
      uiTriggerReleased,
      stickX,
      stickY,
    };
  }
}
