import { expect, it } from "vitest";
import { Group, type XRHandSpace } from "three";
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
  return {visible:true, joints} as unknown as XRHandSpace;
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
