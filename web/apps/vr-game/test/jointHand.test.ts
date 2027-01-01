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
  expect(hand.sample(space,"right",.52)).toBeUndefined();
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
  expect(ctrl.rightHand?.pullDir).toEqual(ctrl.rightHand?.aimDir);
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

it("aligns Quest controller glove orientation with targetRaySpace while preserving gripSpace wrist roll", () => {
  const rays = [new Group(), new Group()];
  const grips = [new Group(), new Group()];
  const camera = new PerspectiveCamera();
  const spaces = [sampleHand(), sampleHand()];
  // Simulate Quest 3 Touch Plus: gripSpace pitches +45 deg up and yaws +7 deg relative to level targetRaySpace.
  grips[1]!.rotation.set(Math.PI / 4, -7 * Math.PI / 180, 0, "YXZ");
  grips[1]!.updateMatrixWorld(true);
  rays[1]!.updateMatrixWorld(true);

  const renderer = { xr: {
    getController: (i: number) => rays[i],
    getControllerGrip: (i: number) => grips[i],
    getHand: (i: number) => spaces[i],
    getCamera: () => camera,
  } } as unknown as WebGLRenderer;
  const xr = new XrInput(renderer, new Group());
  rays[1]!.dispatchEvent({
    type: "connected",
    data: { handedness: "right", gamepad: { buttons: [{ pressed: false, touched: false, value: 0 }, { pressed: true, touched: true, value: 1 }], axes: [] } },
  } as never);

  const hand = xr.update(camera, false, 0.016).rightHand!;
  const fingers = new Group().position.set(0, 0, -1).applyQuaternion(hand.quat!);
  const thumbUp = new Group().position.set(0, 1, 0).applyQuaternion(hand.quat!);
  // Glove fingers (-Z) follow the natural pointing ray instead of tilting 45 deg into the ceiling.
  expect(fingers.dot(hand.aimDir!)).toBeCloseTo(1, 5);
  expect(thumbUp.y).toBeGreaterThan(0.99);
  expect(hand.pullDir).toEqual(hand.aimDir);
  expect(hand.indexTip!.z).toBeLessThan(hand.pos!.z - 0.09);
});

/** A hand at 72 frames per second whose three gripping fingers curl as told, from 0 for flat to 1 for a tight fist. */
function gripper() {
  const hand = new JointHand(), space = sampleHand(), dt = 1 / 72, palm = -.09 * .64;
  space.add(...Object.values(space.joints) as Group[]);
  return {
    hand, space,
    curl(...curls: [number, number?, number?]) {
      for (const [i, name] of (["middle-finger-tip", "ring-finger-tip", "pinky-finger-tip"] as const).entries())
        space.joints[name]!.position.set(0, 0, palm - .09 * (1.08 - .64 * (curls[i] ?? curls[0])));
      return hand.sample(space, "right", dt);
    },
    /** Frames until the fist opens, or undefined. */
    until(frames: number, curls: (frame: number) => [number, number?, number?]) {
      for (let i = 1; i <= frames; i++) if (!this.curl(...curls(i))!.gripDown) return i;
      return undefined;
    },
  };
}
const fist = () => {
  const g = gripper();
  expect(g.curl(.9)!.gripPressed).toBe(true);
  return g;
};

it("keeps a fist closed through shaking, guessed and hidden fingers, and while it is only loose", () => {
  let n = 7;
  const noise = () => (n = n * 16807 % 2147483647) / 2147483647;
  // A minute around a handle, with the fingers half open and shaking. A few frames in a row see them anywhere.
  let wild = 0;
  expect(fist().until(72 * 60, () => {
    if (wild-- <= 0 && noise() < .03) wild = 2;
    const at = () => .5 + .3 * (noise() - .5);
    return wild > 0 ? [noise() * .5, at(), noise() * .5] : [at(), at(), at()];
  })).toBeUndefined();
  // One finger stays lost from sight.
  expect(fist().until(200, () => [0, .5, .5])).toBeUndefined();
  // A single flat frame now and then.
  expect(fist().until(200, i => [i % 5 ? .6 : 0])).toBeUndefined();
});

it("lets go at once when the hand opens flat, and shortly after when it opens half", () => {
  const flat = fist();
  expect(flat.until(20, () => [0])! / 72).toBeLessThan(.045);
  expect(flat.curl(0)!.gripReleased).toBe(false);
  // The fingers of a throw need about 60 ms to open.
  expect(fist().until(30, i => [Math.max(0, .9 - i * .2)])! / 72).toBeLessThan(.1);
  const half = fist().until(30, () => [.2])! / 72;
  expect(half).toBeGreaterThan(.1);
  expect(half).toBeLessThan(.15);
  // It closes again only with a real fist.
  const again = fist();
  again.until(20, () => [0]);
  expect(again.curl(.5)!.gripDown).toBe(false);
  expect(again.curl(.8)!.gripPressed).toBe(true);
});

it("waits for a fist that is out of sight, but not for an open hand", () => {
  const g = fist(), { hand, space } = g;
  const lost = (seconds: number) => {
    space.visible = false;
    let state;
    for (let i = 0; i < Math.round(seconds * 72); i++) state = hand.sample(space, "right", 1 / 72);
    space.visible = true;
    return state;
  };
  expect(lost(.4)?.gripDown).toBe(true);
  // Loose fingers and a first bad frame after the gap do not open it.
  expect(g.curl(0)).toMatchObject({ gripDown: true, gripPressed: false });
  expect(g.curl(.45)!.gripDown).toBe(true);
  // After a longer gap the hand is gone, but the fist still counts when it comes back.
  expect(lost(1)).toBeUndefined();
  expect(g.curl(.45)).toMatchObject({ gripDown: true, gripPressed: true });
  expect(lost(3)).toBeUndefined();
  expect(g.curl(.45)!.gripDown).toBe(false);
  expect(lost(.15)).toBeUndefined();
});

it("keeps the fist when the browser drops and returns the tracked hand, and lets go when a controller takes over", () => {
  const rays = [new Group(), new Group()], spaces = [sampleHand(), sampleHand()], camera = new PerspectiveCamera();
  const xr = new XrInput({ xr: {
    getController: (i: number) => rays[i], getControllerGrip: () => new Group(), getHand: (i: number) => spaces[i], getCamera: () => camera,
  } } as unknown as WebGLRenderer, new Group());
  const fire = (type: string, data?: unknown) => rays[1]!.dispatchEvent({ type, data } as never);
  const read = () => xr.update(camera, false, .016).rightHand!;
  for (const name of ["middle-finger-tip", "ring-finger-tip", "pinky-finger-tip"] as const) spaces[1]!.joints[name]!.position.set(.02, 0, -.06);
  fire("connected", { handedness: "right", hand: {} });
  expect(read().gripPressed).toBe(true);
  fire("disconnected");
  for (let i = 0; i < 20; i++) expect(read()).toMatchObject({ gripDown: true, gripReleased: false });
  fire("connected", { handedness: "right", hand: {} });
  expect(read()).toMatchObject({ gripDown: true, gripPressed: false });
  fire("disconnected");
  fire("connected", { handedness: "right" });
  expect(read().gripDown).toBe(false);
});

/** Lose a closed fist for 0.2 s and bring it back 0.3 m to the side and turned. */
function returning(curl: number) {
  const g = fist(), { hand, space } = g, step = (c = curl) => g.curl(c)!;
  const before = g.curl(.9)!;
  space.visible = false;
  for (let i = 0; i < 14; i++) expect(hand.sample(space, "right", 1 / 72)!.pos!.distanceTo(before.pos!)).toBe(0);
  space.visible = true;
  space.position.x = .3;
  space.rotation.z = 1;
  space.updateMatrixWorld(true);
  return { before, step, g, home: new JointHand().sample(space, "right", 1 / 72)! };
}

it("drops what it held where it was when it comes back open somewhere else", () => {
  const { before, step, home } = returning(0);
  let state = step(), frames = 1;
  while (state.gripDown) {
    // No pull toward the new place, and no speed from the jump, until the hand has let go.
    expect(state.pos!.distanceTo(before.pos!)).toBeLessThan(1e-6);
    expect(state.linearVel.length()).toBeLessThan(1e-6);
    state = step();
    frames++;
  }
  expect(state.gripReleased).toBe(true);
  expect(frames / 72).toBeLessThan(.07);
  expect(state.linearVel.length()).toBeLessThan(1e-6);
  for (let i = 0; i < 8; i++) state = step();
  expect(state.pos!.distanceTo(home.pos!)).toBeLessThan(1e-6);
});

it("glides to its new place when it comes back closed, and then follows without delay", () => {
  const { before, step, g, home } = returning(.9);
  const way = before.pos!.distanceTo(home.pos!);
  let state = step(), last = state.pos!.clone();
  expect(last.distanceTo(before.pos!)).toBeLessThan(1e-6);
  expect(state.quat!.angleTo(before.quat!)).toBeLessThan(1e-3);
  for (let i = 0; i < 8; i++) {
    state = step();
    expect(state.pos!.distanceTo(last)).toBeLessThan(way * .25);
    expect(state.linearVel.length()).toBeLessThan(1e-6);
    last = state.pos!.clone();
  }
  expect(state).toMatchObject({ gripDown: true, gripReleased: false });
  expect(last.distanceTo(home.pos!)).toBeLessThan(1e-6);
  expect(state.quat!.angleTo(home.quat!)).toBeLessThan(1e-3);
  g.space.position.x += .02;
  g.space.updateMatrixWorld(true);
  state = step();
  expect(state.pos!.x - last.x).toBeCloseTo(.02, 6);
  expect(state.linearVel.x).toBeGreaterThan(.5);
});

it("stays the same hand while some fingertips are hidden, but needs the joints that place it", () => {
  const g = fist(), { space, hand } = g, before = g.curl(.9)!;
  for (const name of ["thumb-tip", "index-finger-tip", "ring-finger-tip"] as const) space.joints[name]!.visible = false;
  for (let i = 0; i < 100; i++) {
    space.position.x += .002;
    space.updateMatrixWorld(true);
    expect(g.curl(.9)).toMatchObject({ gripDown: true, gripReleased: false });
  }
  const state = g.curl(.9)!;
  expect(state.pos!.x - before.pos!.x).toBeCloseTo(.2, 6);
  expect(state.indexTip!.x - before.indexTip!.x).toBeCloseTo(.2, 6);
  expect(state.curls![3]).toBeCloseTo(before.curls![3], 6);
  // It still opens by the fingers that are seen.
  space.joints["ring-finger-tip"]!.visible = true;
  expect(g.until(20, () => [0])).toBeDefined();
  space.joints.wrist!.visible = false;
  for (let i = 0; i < 10; i++) hand.sample(space, "right", 1 / 72);
  expect(hand.sample(space, "right", 1 / 72)).toBeUndefined();
});

it("aims pulls along each native ray and uses the matching shoulder when the ray disappears", () => {
  const rays = [new Group(), new Group()], spaces = [sampleHand(), sampleHand()];
  const camera = new PerspectiveCamera();
  const xr = new XrInput({ xr: {
    getController: (i: number) => rays[i], getControllerGrip: () => new Group(),
    getHand: (i: number) => spaces[i], getCamera: () => camera,
  }} as unknown as WebGLRenderer, new Group());
  const read = () => xr.update(camera, false, .016);
  let pauses = 0;
  xr.setPauseCallback(() => pauses++);
  for (const [i, ray] of rays.entries()) {
    ray.dispatchEvent({ type: "connected", data: { handedness: i ? "right" : "left", hand: {} } } as never);
    ray.rotation.x = i ? -.6 : 1.2;
  }
  const left = spaces[0]!, joints = left.joints;
  left.add(...Object.values(joints) as Group[]);
  joints["thumb-tip"]!.position.copy(joints["index-finger-tip"]!.position);
  for (let i = 0; i < 50; i++) read();
  const aimed = read();
  expect(aimed.leftHand!.pullDir!.y).toBeCloseTo(Math.sin(1.2));
  expect(aimed.rightHand!.pullDir!.y).toBeCloseTo(Math.sin(-.6));
  expect(pauses).toBe(0);
  // A palm-up pinch pauses even with a horizontal targeting ray.
  rays[0]!.rotation.x = 0;
  left.rotation.z = Math.PI / 2;
  for (let i = 0; i < 50; i++) read();
  expect(pauses).toBe(1);
  for (const ray of rays) ray.visible = false;
  const fallback = read();
  expect(fallback.leftHand!.pullDir!.x).toBeGreaterThan(0);
  expect(fallback.rightHand!.pullDir!.x).toBeLessThan(0);
  expect(fallback.rightHand!.pullDir!.length()).toBeCloseTo(1);
});
