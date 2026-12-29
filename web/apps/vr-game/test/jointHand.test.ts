import { expect, it } from "vitest";
import { XrInput } from "../src/input/xrInput.js";
import { Group, PerspectiveCamera, type WebGLRenderer, type XRHandSpace } from "three";
import { JointHand } from "../src/input/jointHand.js";

function sampleHand() {
  const joints: Record<string, Group> = {};
  function joint(name: string,y: number,z: number) {
    const obj = joints[name] = new Group();
    obj.position.set(0,y,z);
  }
  joint("wrist",0,0);
  joint("thumb-tip",.06,-.07);
  ["index","middle","ring","pinky"].forEach((name,i) => {
    joint(name+"-finger-phalanx-proximal",.02*(1-i),-.09);
    joint(name+"-finger-tip",.02*(1-i),-.16);
  });
  return Object.assign(new Group(),{ joints }) as unknown as XRHandSpace;
}

it("separates palm aim, UI pinch and physical grip through occlusion", () => {
  const hand = new JointHand();
  const space = sampleHand();
  const read = () => hand.sample(space,"right",.02)!;
  expect(read().pullDir?.x).toBeCloseTo(-1);
  expect(new JointHand().sample(space,"left",.01)?.pullDir?.x).toBeCloseTo(1);
  space.joints["thumb-tip"]!.position.copy(space.joints["index-finger-tip"]!.position);
  expect(read().triggerPressed).toBe(false);
  expect(hand.pinch).toBe(true);
  for (const name of ["middle-finger-tip","ring-finger-tip","pinky-finger-tip"] as const)
    space.joints[name]!.position.set(.02,0,-.06);
  expect(read().gripPressed).toBe(true);
  expect(hand.pinch).toBe(false);
  space.visible = false;
  expect(read().gripPressed).toBe(false);
  expect(read().gripDown).toBe(true);
  space.visible = true;
  expect(read().linearVel.length()).toBe(0);
  space.visible = false;
  expect(hand.sample(space,"right",.12)).toBeUndefined();
});

it("routes a WebXR pinch only to UI and switches back to physical controllers cleanly", () => {
  const rays = [new Group(), new Group()];
  const camera = new PerspectiveCamera();
  const spaces = [sampleHand(),sampleHand()];
  const renderer = { xr:{
    getController:(i:number) => rays[i], getControllerGrip:() => new Group(),
    getHand:(i:number) => spaces[i], getCamera:() => camera,
  }} as unknown as WebGLRenderer;
  const xr = new XrInput(renderer,new Group());
  const right = rays[1]!;
  const fire = (type:string,data?:unknown) => right.dispatchEvent({type,data} as never);
  fire("connected",{handedness:"right",hand:{}});
  const read = () => xr.update(camera,false,.016);
  expect(read().rightHand?.source).toBe("joints");
  fire("selectstart");
  expect(read().uiTriggerPressed).toBe(false);
  const joints = spaces[1]!.joints;
  joints["thumb-tip"]!.position.copy(joints["index-finger-tip"]!.position);
  const down = read();
  expect(down.uiTriggerPressed).toBe(true);
  expect(down.rightHand?.triggerPressed).toBe(false);
  expect(read().uiTriggerPressed).toBe(false);
  expect(xr.pointerLine.visible).toBe(false);
  fire("disconnected");
  expect(read().uiTriggerReleased).toBe(true);
  fire("connected",{handedness:"right"});
  fire("squeezestart");
  const ctrl = read();
  expect(ctrl.rightHand?.gripPressed).toBe(true);
  expect(ctrl.rightHand?.pullDir?.x).toBe(-1);
  expect(ctrl.rightHand?.aimDir?.z).toBe(-1);
  xr.onSessionEnded();
  expect(read().rightHand?.pos).toBeNull();
});

it("points the index finger independently on controllers via grip and capacitive trigger touch", () => {
  const rays = [new Group(), new Group()];
  const camera = new PerspectiveCamera();
  const spaces = [sampleHand(), sampleHand()];
  const renderer = { xr: {
    getController: (i: number) => rays[i], getControllerGrip: () => new Group(),
    getHand: (i: number) => spaces[i], getCamera: () => camera,
  } } as unknown as WebGLRenderer;
  const xr = new XrInput(renderer, new Group());
  const right = rays[1]!;
  const buttons = [
    { pressed: false, touched: false, value: 0 }, // trigger (index)
    { pressed: false, touched: false, value: 0 }, // grip (middle/ring/pinky)
    { pressed: false, touched: false, value: 0 },
    { pressed: false, touched: false, value: 0 }, // thumbstick
  ];
  right.dispatchEvent({ type: "connected", data: { handedness: "right", gamepad: { buttons, axes: [0, 0, 0, 0] } } } as never);
  const read = () => xr.update(camera, false, .016).rightHand!;

  // Squeezing grip while index finger is off the trigger produces a clean point + fingertip position.
  buttons[1]!.value = 1;
  buttons[1]!.pressed = true;
  let hand = read();
  expect(hand.curls?.[1]).toBe(0);
  expect(hand.curls?.[2]).toBeGreaterThan(0.9);
  expect(hand.curls?.[4]).toBeGreaterThan(0.9);
  expect(hand.indexTip).toBeDefined();
  expect(hand.indexTip!.z).toBeLessThan(hand.pos!.z - 0.09);

  // Resting index finger lightly on the trigger relaxes the point; squeezing trigger curls it into a fist.
  buttons[0]!.touched = true;
  hand = read();
  expect(hand.curls?.[1]).toBeCloseTo(0.22);
  expect(hand.indexTip).toBeUndefined();

  buttons[0]!.value = 1;
  buttons[0]!.pressed = true;
  hand = read();
  expect(hand.curls?.[1]).toBeGreaterThan(0.9);
  expect(hand.indexTip).toBeUndefined();
});
