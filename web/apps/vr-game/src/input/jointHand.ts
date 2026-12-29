import { Matrix4, Quaternion, Vector3 } from "three";
import type { XRHandSpace } from "three";
import type { HandSide, HandState } from "../core/types.js";

export function palmNormal(side: HandSide, rotation: Quaternion) {
  return new Vector3(side === "left" ? 1 : -1, 0, 0).applyQuaternion(rotation);
}

const names = ["wrist", "index-finger-phalanx-proximal", "middle-finger-phalanx-proximal",
  "pinky-finger-phalanx-proximal", "thumb-tip", "index-finger-tip", "middle-finger-tip",
  "ring-finger-tip", "pinky-finger-tip"] as const;

/** A pinch is a UI action only. Closing the other fingers operates the physical grip. */
export class JointHand {
  private points = names.map(() => new Vector3());
  private last?: HandState;
  private gap = 0;
  pinch = false;

  reset() {
    this.last = undefined;
    this.gap = 0;
    this.pinch = false;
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
    const gripDown = (curls[2]+curls[3]+curls[4])/3 > (prev?.gripDown ? .38 : .68);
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

  private missing(dt: number) {
    if (this.last && (this.gap += dt) < .1)
      return { ...this.last, gripPressed:false, gripReleased:false, linearVel:new Vector3() };
    this.reset();
    return undefined;
  }
}
