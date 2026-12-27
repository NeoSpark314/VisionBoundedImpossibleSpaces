import * as THREE from "three";
import type { FrameInput } from "../core/types.js";
import { WebXrAnchorService, type AnchorPose } from "./xrAnchorProvider.js";

export type XrFrameInput = FrameInput;

/**
 * WebXR controller, tracking-boundary & persistent-anchor manager:
 * - Supports `immersive-ar` passthrough (preferred) with automatic fallback to `immersive-vr`
 * - Requests optional `anchors` feature for Tier 1 persistent room anchoring (`anchorService`)
 * - Reads `XRBoundedReferenceSpace.boundsGeometry` for real room-scale floor discretization
 * - Left controller drives the physical lantern (+ haptics on wall clank)
 * - Right controller provides a clean brass laser pointer, continuous trigger drag, thumbstick
 *   fine-nudge, and subtle tactile haptics for Lobby handles & SpatialPanels
 */
export class XrInput {
  readonly pointerLine: THREE.Line;
  readonly anchorService = new WebXrAnchorService();

  private readonly renderer: THREE.WebGLRenderer;
  private readonly raycaster = new THREE.Raycaster();
  private readonly tempMatrix = new THREE.Matrix4();
  private leftController: THREE.XRTargetRaySpace | null = null;
  private rightController: THREE.XRTargetRaySpace | null = null;
  private leftInputSource: XRInputSource | null = null;
  private rightInputSource: XRInputSource | null = null;
  private triggerDown = false;
  private pendingSelect = false;
  private pendingRelease = false;
  private lastMenuPressed = false;
  private isArPassthrough = false;
  private onTogglePause: (() => void) | null = null;
  private onRecenter: (() => void) | null = null;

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
      rigParent.add(ctrl);

      ctrl.addEventListener("connected", (event) => {
        const src = (event as unknown as { data: XRInputSource }).data;
        if (src.handedness === "left") {
          this.leftController = ctrl;
          this.leftInputSource = src;
        } else {
          this.rightController = ctrl;
          this.rightInputSource = src;
          ctrl.add(this.pointerLine);
        }
      });

      ctrl.addEventListener("disconnected", () => {
        if (this.leftController === ctrl) {
          this.leftController = null;
          this.leftInputSource = null;
        }
        if (this.rightController === ctrl) {
          ctrl.remove(this.pointerLine);
          this.rightController = null;
          this.rightInputSource = null;
          if (this.triggerDown) {
            this.triggerDown = false;
            this.pendingRelease = true;
          }
        }
      });

      ctrl.addEventListener("selectstart", () => {
        if (ctrl === this.rightController || this.rightController === null) {
          this.triggerDown = true;
          this.pendingSelect = true;
        }
      });

      ctrl.addEventListener("selectend", () => {
        if (ctrl === this.rightController || this.rightController === null) {
          if (this.triggerDown) {
            this.triggerDown = false;
            this.pendingRelease = true;
          }
        }
      });
    }
  }

  setPauseCallback(cb: () => void): void {
    this.onTogglePause = cb;
  }

  setRecenterCallback(cb: () => void): void {
    this.onRecenter = cb;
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

  /** Check WebXR support and start either `immersive-ar` passthrough or `immersive-vr`. */
  async startSession(preferPassthrough = true): Promise<{ mode: "ar" | "vr"; polygon: [number, number][] | null }> {
    const xr = navigator.xr;
    if (!xr) throw new Error("WebXR is not available in this browser.");

    let chosenMode: "immersive-ar" | "immersive-vr" = "immersive-vr";
    if (preferPassthrough && (await xr.isSessionSupported("immersive-ar"))) {
      chosenMode = "immersive-ar";
    } else if (await xr.isSessionSupported("immersive-vr")) {
      chosenMode = "immersive-vr";
    } else {
      throw new Error("No immersive WebXR session mode supported on this device.");
    }

    const session = await xr.requestSession(chosenMode, {
      optionalFeatures: ["anchors", "bounded-floor", "local-floor", "hand-tracking"],
    });
    this.isArPassthrough = chosenMode === "immersive-ar";

    // Prefer bounded-floor so we can read real tracking bounds
    try {
      this.renderer.xr.setReferenceSpaceType("bounded-floor");
    } catch {
      this.renderer.xr.setReferenceSpaceType("local-floor");
    }
    await this.renderer.xr.setSession(session);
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
    this.anchorService.detachSession();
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

  /** Trigger subtle haptic pulse on left lantern hand when clanking against a wall. */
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

  update(camera: THREE.Camera, showPointer: boolean): XrFrameInput {
    const xrCam = this.renderer.xr.getCamera();
    const headPos = new THREE.Vector3();
    xrCam.getWorldPosition(headPos);

    // Check secondary button (B/Y or menu) on left controller to toggle pause SpatialPanel
    const gp = this.leftInputSource?.gamepad;
    const menuDown = Boolean(gp?.buttons?.[4]?.pressed || gp?.buttons?.[5]?.pressed);
    if (menuDown && !this.lastMenuPressed) {
      this.onTogglePause?.();
    }
    this.lastMenuPressed = menuDown;

    // Right controller thumbstick axes (standard WebXR xr-standard mapping: axes[2], axes[3])
    const rgp = this.rightInputSource?.gamepad;
    const rawStickX = rgp?.axes && rgp.axes.length >= 4 ? rgp.axes[2]! : rgp?.axes?.[0] ?? 0;
    const rawStickY = rgp?.axes && rgp.axes.length >= 4 ? rgp.axes[3]! : rgp?.axes?.[1] ?? 0;
    const stickX = Math.abs(rawStickX) > 0.16 ? rawStickX : 0;
    const stickY = Math.abs(rawStickY) > 0.16 ? rawStickY : 0;

    // Track live world positions of both VR controllers for direct physical touch interactables
    const leftHandPos = this.leftController
      ? this.leftController.getWorldPosition(new THREE.Vector3())
      : null;
    const rightHandPos = this.rightController
      ? this.rightController.getWorldPosition(new THREE.Vector3())
      : null;

    // Lantern follows left controller (falls back to chest-left offset if controller not yet tracked)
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
    this.pointerLine.visible = showPointer && this.rightController !== null;
    const raySource = this.rightController ?? xrCam;
    this.tempMatrix.identity().extractRotation(raySource.matrixWorld);
    this.raycaster.ray.origin.setFromMatrixPosition(raySource.matrixWorld);
    this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(this.tempMatrix);

    const uiTriggerPressed = this.pendingSelect;
    const uiTriggerReleased = this.pendingRelease;
    this.pendingSelect = false;
    this.pendingRelease = false;

    return {
      headPos,
      lanternTargetPos,
      leftHandPos,
      rightHandPos,
      uiRaycaster: this.raycaster,
      uiTriggerDown: this.triggerDown,
      uiTriggerPressed,
      uiTriggerReleased,
      stickX,
      stickY,
    };
  }
}
