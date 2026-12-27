import * as THREE from "three";
import type { IInteractable } from "../core/types.js";
import { buildPushButtonProp } from "../generators/props/interactive/pushButton.js";
import type { MaterialLibrary } from "../graphics/materialLibrary.js";
import { THEME } from "../ui/theme.js";

export type HandSide = "left" | "right" | "pointer";

export interface DiegeticButtonCallbacks {
  readonly onActivate: (source: HandSide) => void;
  readonly onHoverTick?: () => void;
  readonly onPhysicalTouch?: (side: "left" | "right", depth01: number) => void;
}

export interface DiegeticButtonOptions {
  readonly id: string;
  readonly label: string;
  /** Radius of the physical brass plunger cap (meters). */
  readonly radius?: number;
  /** Vertical press travel distance in meters (default 1.8 cm). */
  readonly travelMeters?: number;
  /** Whether the button should stay lit/visible through dungeon fog (true for Lobby/diegetic seals). */
  readonly unFogged?: boolean;
}

/**
 * Pure local-space proximity push solver for `DiegeticPushButton`:
 * Given a hand position in button-local coordinates (where the unpressed cap surface sits
 * at `y = 0` and pushes downward toward `-y`), returns normalized press depth `0..1`.
 */
export function computePhysicalButtonDepth(
  localHandPos: THREE.Vector3,
  activationRadius: number,
  touchTopMargin = 0.055,
  pressSpan = 0.045
): number {
  const radial = Math.hypot(localHandPos.x, localHandPos.z);
  if (radial > activationRadius) return 0;
  if (localHandPos.y > touchTopMargin || localHandPos.y < -0.09) return 0;
  return Math.max(0, Math.min(1, (touchTopMargin - localHandPos.y) / pressSpan));
}

/**
 * Reusable physically-grounded push button interaction controller.
 * Delegates 100% of mesh construction to `src/generators/props/interactive/pushButton.ts`
 * and drives vertical travel, armed glow, VR hand proximity pressing, and pointer clicks
 * strictly through the generator's named sockets (`plungerGroup`, `capMat`, `runeRingMat`).
 */
export class DiegeticPushButton implements IInteractable {
  readonly id: string;
  readonly label: string;
  readonly mesh = new THREE.Group();

  private readonly plungerGroup: THREE.Group;
  private readonly capMat: THREE.MeshStandardMaterial;
  private readonly runeRingMat: THREE.MeshBasicMaterial;
  private readonly travelMeters: number;
  private readonly activationRadius: number;

  private callbacks: DiegeticButtonCallbacks | null = null;
  private armed = false;
  private hovered = false;
  private pressedDepth = 0;
  private pointerAnimTimer = 0;
  private latchedByHand = false;
  private pulseTime = 0;

  private readonly tempLocal = new THREE.Vector3();

  constructor(opts: DiegeticButtonOptions) {
    this.id = opts.id;
    this.label = opts.label;
    const radius = opts.radius ?? 0.052;
    this.travelMeters = opts.travelMeters ?? 0.018;
    this.activationRadius = radius + 0.042;
    this.mesh.name = `diegetic_button_${opts.id}`;

    const prop = buildPushButtonProp({} as MaterialLibrary, {
      radius,
      travelMeters: this.travelMeters,
      unFogged: opts.unFogged ?? true,
    });
    this.mesh.add(prop.root);
    this.plungerGroup = prop.sockets.plungerGroup;
    this.capMat = prop.sockets.capMat;
    this.runeRingMat = prop.sockets.runeRingMat;
  }

  setCallbacks(cb: DiegeticButtonCallbacks | null): void {
    this.callbacks = cb;
  }

  setArmed(armed: boolean): void {
    if (this.armed === armed) return;
    this.armed = armed;
    if (!armed) {
      this.latchedByHand = false;
      this.hovered = false;
    }
    this.syncVisuals();
  }

  isArmed(): boolean {
    return this.armed;
  }

  getPressedDepth(): number {
    return this.pressedDepth;
  }

  onHover(hovering: boolean): void {
    if (!this.armed) {
      this.hovered = false;
      this.syncVisuals();
      return;
    }
    if (hovering && !this.hovered) {
      this.callbacks?.onHoverTick?.();
    }
    this.hovered = hovering;
    this.syncVisuals();
  }

  onActivate(): void {
    if (!this.armed) return;
    this.pointerAnimTimer = 0.24;
    this.pressedDepth = 1.0;
    this.syncVisuals();
    this.callbacks?.onActivate("pointer");
  }

  update(
    dt: number,
    leftHandPos: THREE.Vector3 | null,
    rightHandPos: THREE.Vector3 | null
  ): void {
    this.pulseTime += dt;

    if (this.pointerAnimTimer > 0) {
      this.pointerAnimTimer = Math.max(0, this.pointerAnimTimer - dt);
      this.pressedDepth = Math.sin((this.pointerAnimTimer / 0.24) * Math.PI);
      this.syncVisuals();
      return;
    }

    let handDepth = 0;
    let touchingSide: "left" | "right" | null = null;

    if (this.armed && (leftHandPos || rightHandPos)) {
      this.mesh.updateMatrixWorld(true);
      const hands: readonly (readonly ["left" | "right", THREE.Vector3 | null])[] = [
        ["right", rightHandPos],
        ["left", leftHandPos],
      ];
      for (const [side, worldPos] of hands) {
        if (!worldPos) continue;
        this.tempLocal.copy(worldPos);
        this.mesh.worldToLocal(this.tempLocal);
        const d = computePhysicalButtonDepth(this.tempLocal, this.activationRadius);
        if (d > handDepth) {
          handDepth = d;
          touchingSide = side;
        }
      }
    }

    if (handDepth > 0.05 && touchingSide) {
      this.pressedDepth = handDepth;
      this.callbacks?.onPhysicalTouch?.(touchingSide, handDepth);
      if (handDepth >= 0.72 && !this.latchedByHand) {
        this.latchedByHand = true;
        this.callbacks?.onActivate(touchingSide);
      }
    } else {
      this.pressedDepth += (0 - this.pressedDepth) * Math.min(1, dt * 16);
      if (this.pressedDepth < 0.005) this.pressedDepth = 0;
      if (handDepth < 0.25) {
        this.latchedByHand = false;
      }
    }

    this.syncVisuals();
  }

  private syncVisuals(): void {
    this.plungerGroup.position.y = -this.pressedDepth * this.travelMeters;

    if (!this.armed) {
      this.capMat.color.setHex(0x6b583d);
      this.capMat.emissiveIntensity = 0.02;
      this.runeRingMat.opacity = 0.14;
      return;
    }

    const pulse = 0.5 + 0.5 * Math.sin(this.pulseTime * 3.4);
    const hoverBoost = this.hovered ? 0.35 : 0;
    const pressBoost = this.pressedDepth * 0.55;
    this.capMat.color.setHex(
      this.hovered || this.pressedDepth > 0.2 ? THEME.hex.handleActive : THEME.hex.brassBright
    );
    this.capMat.emissiveIntensity = 0.28 + pulse * 0.22 + hoverBoost + pressBoost;
    this.runeRingMat.opacity = Math.min(1, 0.58 + pulse * 0.28 + hoverBoost + pressBoost);
  }
}
