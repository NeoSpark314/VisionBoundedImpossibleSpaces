import { Matrix4, Quaternion, Vector3 } from "three";
import type { XRHandSpace } from "three";
import type { HandSide, HandState } from "../core/types.js";

export function palmNormal(side: HandSide, rotation: Quaternion) {
  return new Vector3(side === "left" ? 1 : -1, 0, 0).applyQuaternion(rotation);
}

const names = ["wrist", "index-finger-phalanx-proximal", "middle-finger-phalanx-proximal",
  "pinky-finger-phalanx-proximal", "thumb-tip", "index-finger-tip", "middle-finger-tip",
  "ring-finger-tip", "pinky-finger-tip"] as const;

/**
 * When a fist closes and opens, as the mean curl of middle, ring and little finger to close and as the curl that two of
 * them fall below to open. Cameras lose fingers behind a palm or a lantern and guess for a few frames, so a fist only
 * opens once it stays open. That takes `settle` seconds for a hand that is just loose and `quick` for one that is flat.
 */
export const FIST = { close: 0.68, open: 0.3, flat: 0.12, settle: 0.12, quick: 0.03 } as const;
/** How long the last pose stands in for a hand out of sight, and how long a fist is remembered after that. */
export const LOST = { open: 0.1, fist: 0.5, forget: 2 } as const;

/** A pinch is a UI action only. Closing the other fingers operates the physical grip. */
export class JointHand {
  private points = names.map(() => new Vector3());
  private last?: HandState;
  private gap = 0;
  private closed = false;
  /** Seconds that the fist has looked open, and seconds that it has looked flat. */
  private loose = 0;
  private flat = 0;
  pinch = false;

  reset() {
    this.last = undefined;
    this.gap = this.loose = this.flat = 0;
    this.closed = this.pinch = false;
  }

  sample(space: XRHandSpace | undefined, side: HandSide, dt: number): HandState | undefined {
    if (!space?.visible || !names.every((name,i) => {
      const joint = space.joints[name];
      return joint?.visible && Number.isFinite(joint.getWorldPosition(this.points[i]!).lengthSq());
    })) return this.missing(dt);
    const [wrist,index,middle,pinky,thumb,tip] = this.points as [Vector3,Vector3,Vector3,Vector3,Vector3,Vector3];
    const z = wrist.clone().sub(middle);
    const size = z.length();
    const x = index.clone().sub(pinky).cross(z);
    if (size < .04 || size > .16 || x.lengthSq() < 1e-7) return this.missing(dt);
    x.normalize();
    z.normalize();
    const y = z.clone().cross(x);
    const quat = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,z));
    const pos = wrist.clone().lerp(middle,.64);
    const curls = this.points.slice(4).map(point =>
      Math.min(1, Math.max(0, (1.08 - point.distanceTo(pos)/size) / .64))
    ) as [number,number,number,number,number];
    const prev = this.last;
    const gripDown = this.closed = this.fist(curls[2],curls[3],curls[4],dt);
    this.pinch = !gripDown && thumb.distanceTo(tip) < size * (this.pinch ? .33 : .21);
    const linearVel = new Vector3();
    if (prev?.pos && !this.gap) {
      linearVel.subVectors(pos,prev.pos).divideScalar(Math.max(.004,dt)).clampLength(0,6)
        .lerp(prev.linearVel,.52);
    }
    this.gap = 0;
    return this.last = {
      source: "joints", indexTip: tip.clone(), pos, quat, curls, linearVel, aimDir: z.negate(), pullDir: palmNormal(side,quat),
      gripDown, gripPressed: gripDown && !prev?.gripDown, gripReleased: !gripDown && !!prev?.gripDown,
      triggerDown:false, triggerPressed:false, triggerReleased:false,
    };
  }

  private fist(a: number, b: number, c: number, dt: number) {
    if (!this.closed) return (a+b+c)/3 > FIST.close;
    // Two of three fingers have to agree, so one that is lost from sight never opens the fist.
    const curl = Math.max(Math.min(a,b),Math.min(Math.max(a,b),c));
    // Time without a view of the hand is no evidence.
    const seen = this.gap ? 0 : dt;
    this.loose = curl < FIST.open ? this.loose + seen : 0;
    this.flat = curl < FIST.flat ? this.flat + seen : 0;
    if (this.loose < FIST.settle && this.flat < FIST.quick) return true;
    this.loose = this.flat = 0;
    return false;
  }

  /** Out of sight. A closed fist keeps its place longer than an open hand, because it usually hides behind what it holds. */
  missing(dt: number): HandState | undefined {
    this.gap += dt;
    if (this.last && this.gap < (this.closed ? LOST.fist : LOST.open))
      return { ...this.last, gripPressed:false, gripReleased:false, linearVel:new Vector3() };
    this.last = undefined;
    this.pinch = false;
    if (this.gap >= LOST.forget) this.reset();
    return undefined;
  }
}
