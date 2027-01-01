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
/** Seconds that a hand takes from where it was lost to where it comes back. */
const GLIDE = 0.1;
/** The first joints of `names` place the hand. The others only bend the fingers. */
const PALM = 4;

/** A pinch is a UI action only. Closing the other fingers operates the physical grip. */
export class JointHand {
  private points = names.map(() => new Vector3());
  private last?: HandState;
  /** Where the hand really was, and where its fingertips were seen last as part of it. */
  private real = new Vector3();
  private tips?: Vector3[];
  /** Way back to the place where it was lost, which fades within `left` seconds. */
  private back = { at: new Vector3(), turn: new Quaternion(), left: 0 };
  private gap = 0;
  private closed = false;
  /** Seconds that the fist has looked open, and seconds that it has looked flat. */
  private loose = 0;
  private flat = 0;
  /** The fist looks open but may still be closed. */
  private doubt = false;
  pinch = false;

  reset() {
    this.last = this.tips = undefined;
    this.back.left = 0;
    this.gap = this.loose = this.flat = 0;
    this.closed = this.pinch = false;
  }

  sample(space: XRHandSpace | undefined, side: HandSide, dt: number): HandState | undefined {
    if (!space?.visible) return this.missing(dt);
    const seen = names.map((name,i) => {
      const joint = space.joints[name];
      return !!joint?.visible && Number.isFinite(joint.getWorldPosition(this.points[i]!).lengthSq());
    });
    if (!seen.every((there,i) => there || (i >= PALM && this.tips))) return this.missing(dt);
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
    // A hidden fingertip stays bent as it was. It is no reason to lose the whole hand.
    const points = this.points.slice(PALM), inverse = quat.clone().invert();
    for (const [i,point] of points.entries())
      if (!seen[i+PALM]) point.copy(this.tips![i]!).applyQuaternion(quat).add(pos);
    this.tips = points.map(point => point.clone().sub(pos).applyQuaternion(inverse));
    const curls = points.map(point =>
      Math.min(1, Math.max(0, (1.08 - point.distanceTo(pos)/size) / .64))
    ) as [number,number,number,number,number];
    const prev = this.last;
    const gripDown = this.closed = this.fist(curls[2],curls[3],curls[4],dt);
    this.pinch = !gripDown && thumb.distanceTo(tip) < size * (this.pinch ? .33 : .21);
    const linearVel = new Vector3();
    if (prev?.pos && !this.gap) {
      linearVel.subVectors(pos,this.real).divideScalar(Math.max(.004,dt)).clampLength(0,6)
        .lerp(prev.linearVel,.52);
    }
    this.real.copy(pos);
    const indexTip = tip.clone();
    if (prev?.pos && prev.quat) this.glide(prev.pos,prev.quat,pos,quat,indexTip,dt);
    this.gap = 0;
    return this.last = {
      source: "joints", indexTip, pos, quat, curls, linearVel, aimDir: new Vector3(0,0,-1).applyQuaternion(quat), pullDir: palmNormal(side,quat),
      gripDown, gripPressed: gripDown && !prev?.gripDown, gripReleased: !gripDown && !!prev?.gripDown,
      triggerDown:false, triggerPressed:false, triggerReleased:false,
    };
  }

  /**
   * After a gap the hand moves from its last place to the new one instead of jumping there. It waits while the fist may
   * be opening, so what it held drops where it was and is never flung after the hand.
   */
  private glide(from: Vector3, turn: Quaternion, pos: Vector3, quat: Quaternion, tip: Vector3, dt: number) {
    const { back } = this;
    if (!this.gap && back.left <= 0) return;
    const wait = this.gap > 0 || this.doubt;
    if (wait) {
      back.at.subVectors(from,pos);
      back.turn.copy(quat).invert().premultiply(turn);
      back.left = GLIDE;
    } else back.left = Math.max(0,back.left-dt);
    const u = back.left/GLIDE, share = u*u*(3-2*u);
    tip.sub(pos);
    pos.addScaledVector(back.at,share);
    const shift = new Quaternion().slerp(back.turn,share);
    quat.premultiply(shift);
    tip.applyQuaternion(shift).add(pos);
  }

  private fist(a: number, b: number, c: number, dt: number) {
    this.doubt = false;
    if (!this.closed) return (a+b+c)/3 > FIST.close;
    // Two of three fingers have to agree, so one that is lost from sight never opens the fist.
    const curl = Math.max(Math.min(a,b),Math.min(Math.max(a,b),c));
    this.doubt = curl < FIST.open;
    // Time without a view of the hand is no evidence.
    const seen = this.gap ? 0 : dt;
    this.loose = curl < FIST.open ? this.loose + seen : 0;
    this.flat = curl < FIST.flat ? this.flat + seen : 0;
    if (this.loose < FIST.settle && this.flat < FIST.quick) return true;
    this.loose = this.flat = 0;
    this.doubt = false;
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
