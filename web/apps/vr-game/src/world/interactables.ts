import * as THREE from "three";
import type { IInteractable } from "../core/types.js";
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
  // Hand approaching from above (+y) down into the button cap
  if (localHandPos.y > touchTopMargin || localHandPos.y < -0.09) return 0;
  return Math.max(0, Math.min(1, (touchTopMargin - localHandPos.y) / pressSpan));
}

/**
 * Reusable physically-grounded 3D push button primitive designed for both the Lobby Lift
 * Pedestal and future in-dungeon puzzle mechanisms (switches, altar seals, gate releases).
 *
 * Supports two unified activation modes:
 * 1. **Direct VR Hand Push**: Reaching either physical controller down onto the glowing brass
 *    plunger smoothly depresses it in real time and latches with haptic + mechanical click at 75% travel.
 * 2. **Far-Field Pointer / Mouse Click**: Registered with `PointerInteractionRouter`, animating
 *    a crisp spring-loaded press when clicked with VR laser or Desktop mouse.
 */
export class DiegeticPushButton implements IInteractable {
  readonly id: string;
  readonly label: string;
  readonly mesh = new THREE.Group();

  private readonly plungerGroup = new THREE.Group();
  private readonly bezelMat: THREE.MeshStandardMaterial;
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
    const fog = !(opts.unFogged ?? true);

    this.mesh.name = `diegetic_button_${opts.id}`;

    this.bezelMat = new THREE.MeshStandardMaterial({
      color: THEME.hex.brass,
      metalness: 0.78,
      roughness: 0.32,
      fog,
    });

    this.capMat = new THREE.MeshStandardMaterial({
      color: THEME.hex.brassBright,
      metalness: 0.55,
      roughness: 0.28,
      emissive: new THREE.Color(THEME.hex.amberWarm),
      emissiveIntensity: 0.08,
      fog,
    });

    this.runeRingMat = new THREE.MeshBasicMaterial({
      color: THEME.hex.amberGlow,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
      fog: false,
    });

    // Recessed octagonal brass housing bezel
    const bezel = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 1.24, radius * 1.32, 0.024, 8),
      this.bezelMat
    );
    bezel.position.y = -0.012;
    this.mesh.add(bezel);

    // Dark recessed well inside bezel
    const wellMat = new THREE.MeshStandardMaterial({
      color: THEME.hex.ironDark,
      metalness: 0.5,
      roughness: 0.75,
      fog,
    });
    const well = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 1.06, radius * 1.06, 0.014, 16),
      wellMat
    );
    well.position.y = -0.005;
    this.mesh.add(well);

    // Moving brass & glowing amber plunger cap (sits proud by travelMeters when unpressed)
    const capBody = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.94, radius, this.travelMeters + 0.012, 16),
      this.capMat
    );
    capBody.position.y = (this.travelMeters + 0.012) * 0.5 - 0.006;
    this.plungerGroup.add(capBody);

    // Engraved glowing rune ring atop the plunger cap
    const runeRing = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.56, radius * 0.74, 24),
      this.runeRingMat
    );
    runeRing.rotation.x = -Math.PI / 2;
    runeRing.position.y = this.travelMeters + 0.007;
    this.plungerGroup.add(runeRing);

    // Subtle downward descent triangle emblem inlaid at center of cap
    const glyphGeo = new THREE.CircleGeometry(radius * 0.34, 3);
    glyphGeo.rotateX(-Math.PI / 2);
    glyphGeo.rotateY(Math.PI);
    const glyph = new THREE.Mesh(glyphGeo, this.runeRingMat);
    glyph.position.y = this.travelMeters + 0.0075;
    this.plungerGroup.add(glyph);

    this.mesh.add(this.plungerGroup);

    // Generous invisible collider sphere/cylinder for comfortable laser aiming
    const hitMat = new THREE.MeshBasicMaterial({ visible: false, fog: false });
    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 1.65, radius * 1.65, 0.09, 12),
      hitMat
    );
    hitMesh.position.y = 0.02;
    this.mesh.add(hitMesh);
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

  // --- IInteractable (VR laser & Desktop mouse) ---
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

  /**
   * Update button animation & check direct physical VR hand proximity pushing.
   * Call once per frame while the button's host prop is visible.
   */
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
      // Smooth spring return when released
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
    this.capMat.color.setHex(this.hovered || this.pressedDepth > 0.2 ? THEME.hex.handleActive : THEME.hex.brassBright);
    this.capMat.emissiveIntensity = 0.28 + pulse * 0.22 + hoverBoost + pressBoost;
    this.runeRingMat.opacity = Math.min(1, 0.58 + pulse * 0.28 + hoverBoost + pressBoost);
  }
}
