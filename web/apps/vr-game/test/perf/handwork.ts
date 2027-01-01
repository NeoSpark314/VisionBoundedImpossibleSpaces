import * as THREE from "three";
import type { FrameInput } from "../../src/core/types.js";
import type { MechanismPart } from "../../src/generators/core/types.js";
import { CLAMP_SWING, LID_SWING } from "../../src/mechanisms/chest.js";
import { bowAt, KEYHOLE } from "../../src/mechanisms/keyhole.js";
import { MAW } from "../../src/mechanisms/maw.js";
import { CRANK, HOIST } from "../../src/mechanisms/works.js";
import type { MechanismKind } from "../../src/mechanisms/registry.js";

type Local = readonly [number, number, number];

/** How a hand works one kind of part. Places are in the frame of the part, +z towards the player. */
interface Stroke {
  readonly seconds: number;
  /** `u` runs from 0 to 1. */
  readonly at: (u: number, part: MechanismPart) => Local;
  /** Turn of the wrist to the right, in radians. */
  readonly wrist?: (u: number) => number;
  /** Progress before the hand comes, for parts that need something put in first. */
  readonly from?: number;
  /** Without it the open hand only touches. */
  readonly grip?: boolean | ((u: number) => boolean);
}

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const around = (radius: number, from: number, by: number, z: number) => (u: number): Local =>
  [radius * Math.cos(from + by * u), radius * Math.sin(from + by * u), z];
const hinged = (radius: number, from: number, by: number) => (u: number): Local =>
  [0, radius * Math.cos(from + by * u), radius * Math.sin(from + by * u)];

/** One hand movement for every kind of moving part. A new kind does not compile without its entry. */
export const STROKES: Record<MechanismKind, Stroke | null> = {
  bolt: { seconds: 0.8, grip: true, at: u => [0, 0.165 * u, 0.023] },
  lever: { seconds: 0.9, grip: true, at: around(0.136, Math.PI / 2 - 0.72, 1.5, 0.02) },
  crank: { seconds: 2, grip: true, at: around(0.122, 0, -2.05 * Math.PI, 0.02) },
  pull: { seconds: 0.7, grip: true, at: u => [0, 0, lerp(0.02, 0.16, u)] },
  push: { seconds: 1.2, at: u => [0, 0, lerp(0.11, 0.03, u)] },
  // Two punches, because each breaks one half.
  fracture: { seconds: 1.2, at: u => [0, 0, lerp(0.28, 0, Math.max(0, 1 - Math.abs((u * 2) % 1 - 0.6) * 3))] },
  trace: { seconds: 4, at: (u, { tracePuzzle }) => {
    const { canonicalTrail: trail, vertices } = tracePuzzle!, place = Math.min(u * (trail.length - 1), trail.length - 1.001);
    const i = Math.floor(place), a = vertices[trail[i]!]!, b = vertices[trail[i + 1]!]!;
    return [lerp(a[0], b[0], place - i), lerp(a[1], b[1], place - i), 0.02];
  } },
  brake: { seconds: 0.8, grip: true, at: u => [0, -0.19 * u, 0.02] },
  balcony_door: { seconds: 1, grip: true, at: u => [0, -0.12 + 0.36 * u, 0.04] },
  clamp: { seconds: 0.9, grip: true, at: hinged(0.071, Math.PI / 4, 0.85 * CLAMP_SWING) },
  lid: { seconds: 2.6, grip: true, at: u => hinged(0.352, Math.PI / 2 - 0.068, -0.85 * LID_SWING)(u) },
  // Six pulls. The other hand has the lantern, so the gate runs back while this one goes up again.
  hoist: { seconds: 7, grip: u => (u * 6) % 1 < 0.7 && u < 1, at: u => {
    const v = (u * 6) % 1;
    return [HOIST.strand, v < 0.7 ? lerp(0.3, -0.15, v / 0.7) : lerp(-0.15, 0.3, (v - 0.7) / 0.3), HOIST.depth];
  } },
  gear_crank: { seconds: 6, grip: true, at: around(CRANK.radius, CRANK.start, -2.1 * Math.PI * CRANK.turns, -0.02) },
  scale: { seconds: 3, at: u => [0.04, lerp(0.08, -0.3, u), -0.1] },
  maw: { seconds: 1.6, grip: true, at: u => [0, 0, lerp(MAW.back, MAW.back + MAW.way + 0.02, u)] },
  keyhole: { seconds: 2, grip: true, from: 0.02, at: u => [0, 0, lerp(bowAt(0.02), bowAt(KEYHOLE.home) - 0.01, Math.min(1, u * 2.5))],
    wrist: u => 1.5 * Math.max(0, u * 1.8 - 0.8) },
  // These only follow another part.
  gate: null,
  rising_gate: null,
  free_crank: null,
  gaze: null,
  axle: null,
};

const REACH = 0.45, REST = 0.35;

/** Replaces the scripted right hand and the view while it works the parts one after the other. */
export class HandWork {
  private readonly last = new THREE.Vector3();
  private readonly gaze = new THREE.Quaternion();
  private started = false;
  private gripped = false;

  constructor(private readonly kinds: readonly MechanismKind[], private readonly from: number) {}

  static seconds(kinds: readonly MechanismKind[]) {
    return kinds.reduce((sum, kind) => sum + REACH + STROKES[kind]!.seconds + REST, 0);
  }

  play(elapsed: number, dt: number, input: FrameInput, mechanisms: readonly MechanismPart[]) {
    const hand = input.rightHand!, pos = hand.pos!, rest = pos.clone();
    let grip = false, t = elapsed - this.from, target: THREE.Vector3 | undefined;
    const used = new Map<MechanismKind, number>();
    for (const kind of this.kinds) {
      const stroke = STROKES[kind]!, nth = used.get(kind) ?? 0;
      used.set(kind, nth + 1);
      const whole = REACH + stroke.seconds + REST, part = mechanisms.filter(p => p.kind === kind)[nth];
      if (t < whole && part) {
        part.root.updateWorldMatrix(true, false);
        const place = (u: number) => part.root.localToWorld(new THREE.Vector3(...stroke.at(u, part)));
        target = part.root.getWorldPosition(new THREE.Vector3());
        if (t < 0) break;
        const u = (t - REACH) / stroke.seconds;
        if (u < 0) pos.lerp(place(0), 1 + u * stroke.seconds / REACH);
        else if (u <= 1) pos.copy(place(u));
        else pos.copy(place(1)).lerp(rest, (t - REACH - stroke.seconds) / REST);
        grip = u >= 0 && u <= 1 && (typeof stroke.grip === "function" ? stroke.grip(u) : !!stroke.grip);
        break;
      }
      t -= whole;
    }
    const speed = this.started ? pos.clone().sub(this.last).divideScalar(dt) : new THREE.Vector3();
    Object.assign(hand, { linearVel: speed, gripDown: grip, gripPressed: grip && !this.gripped, gripReleased: !grip && this.gripped });
    this.last.copy(pos);
    this.gripped = grip;
    if (!this.started) this.gaze.copy(input.headQuat!);
    this.started = true;
    if (target) this.gaze.slerp(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(input.headPos, target, THREE.Object3D.DEFAULT_UP)), 0.05);
    input.headQuat!.copy(this.gaze);
  }
}
