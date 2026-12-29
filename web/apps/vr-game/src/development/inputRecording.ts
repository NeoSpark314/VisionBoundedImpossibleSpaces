import { Quaternion, Raycaster, Vector3 } from "three";
import type { FrameInput, HandState } from "../core/types.js";

type Point = [number,number,number];
type RecordedHand = Omit<HandState,"pos"|"indexTip"|"quat"|"aimDir"|"pullDir"|"linearVel"> & {
  indexTip?: Point;
  pos: Point | null;
  quat: [number,number,number,number] | null;
  aimDir: Point | null;
  pullDir?: Point;
  linearVel: Point;
};
interface Sample {
  dt: number;
  head: Point;
  lamp: Point;
  left?: RecordedHand;
  right?: RecordedHand;
  direct: [boolean,boolean];
  ray: [Point,Point];
  ui: [boolean,boolean,boolean];
  stick: [number,number];
}

export interface InputClip {
  version: 1;
  fixture: { open: boolean; width: number; height: number; tileSize: number; tile: readonly number[] };
  frames: Sample[];
}

/** Capture gameplay inputs in metres relative to a fixture, without room anchors
 * or camera imagery. Never feed recorded head motion to an immersive session. */
export class InputRecording {
  readonly clip: InputClip;
  seconds = 0;
  get full() { return this.seconds >= 20 || this.clip.frames.length >= 2880; }

  constructor(fixture: InputClip["fixture"], private origin: Vector3, private yaw: number) {
    this.clip = {version:1,fixture,frames:[]};
  }

  sample(dt: number,input: FrameInput) {
    if (this.full) return;
    this.seconds += dt;
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0,1,0),-this.yaw);
    const point = (v:Vector3) => v.clone().sub(this.origin).applyQuaternion(turn).toArray();
    const vector = (v:Vector3) => v.clone().applyQuaternion(turn).toArray();
    const hand = (h?:HandState): RecordedHand | undefined => h && ({
      ...h, indexTip:h.indexTip && point(h.indexTip), pos:h.pos && point(h.pos), quat:h.quat && h.quat.clone().premultiply(turn).toArray(),
      aimDir:h.aimDir && vector(h.aimDir),pullDir:h.pullDir && vector(h.pullDir),linearVel:vector(h.linearVel),
      curls:h.curls && [...h.curls],
    });
    const ray = input.uiRaycaster.ray;
    this.clip.frames.push({
      dt,head:point(input.headPos),lamp:point(input.lanternTargetPos),
      left:hand(input.leftHand),right:hand(input.rightHand),
      direct:[!!input.leftHandPos,!!input.rightHandPos],
      ray:[point(ray.origin),vector(ray.direction)],
      ui:[input.uiTriggerDown,input.uiTriggerPressed,input.uiTriggerReleased],
      stick:[input.stickX,input.stickY],
    });
  }

  download() {
    const link = document.createElement("a");
    link.download = "lab-input-"+Date.now()+".json";
    link.href = URL.createObjectURL(new Blob([JSON.stringify(this.clip)],{type:"application/json"}));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),30000);
  }
}

/** For offline regression tests. Rebase a recorded reach to a second fixture. */
export function* replayInputs(clip: InputClip, origin = new Vector3(), yaw = 0) {
  if (clip.version !== 1) throw new Error("Unsupported input clip");
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0,1,0),yaw);
  const vector = (v:Point) => new Vector3(...v).applyQuaternion(turn);
  const point = (v:Point) => vector(v).add(origin);
  const hand = (h?:RecordedHand): HandState | undefined => h && ({
    ...h, indexTip:h.indexTip && point(h.indexTip), pos:h.pos && point(h.pos), quat:h.quat && new Quaternion(...h.quat).premultiply(turn),
    aimDir:h.aimDir && vector(h.aimDir),pullDir:h.pullDir && vector(h.pullDir),linearVel:vector(h.linearVel),
  });
  for (const f of clip.frames) {
    const leftHand = hand(f.left), rightHand = hand(f.right);
    const input: FrameInput = {
      headPos:point(f.head),lanternTargetPos:point(f.lamp),leftHand,rightHand,
      leftHandPos:f.direct[0] ? leftHand?.pos ?? null : null,
      rightHandPos:f.direct[1] ? rightHand?.pos ?? null : null,
      uiRaycaster:new Raycaster(point(f.ray[0]),vector(f.ray[1])),
      uiTriggerDown:f.ui[0],uiTriggerPressed:f.ui[1],uiTriggerReleased:f.ui[2],
      stickX:f.stick[0],stickY:f.stick[1],
    };
    yield {dt:f.dt,input};
  }
}
