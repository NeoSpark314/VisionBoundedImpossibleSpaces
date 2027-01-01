import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HandState } from "../src/core/types.js";
import { course, grab } from "./courseHarness.js";

const NODE = 15, HOARD = 23, KEY = `chest:${NODE}:`;
type Side = "left" | "right";
let world: Awaited<ReturnType<typeof course>>, head: THREE.Vector3;

beforeEach(async () => {
  world = await course(NODE);
  // The player stands before the chest, in the tile they came from.
  head = world.center.clone().addScaledVector(world.open, 0.5).setY(1.5);
  world.frame(head);
});
afterEach(() => world.dispose());

const progress = (part: string) => world.director.mechanismProgress.get(KEY + part) ?? 0;
/** Chest space to world. The chest faces the open side of its tile. */
const at = (x: number, y: number, z: number) =>
  new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(world.open.x, world.open.z)).add(world.center);

/** Move the hands along their paths (0 to 1) with closed grips, then let go. */
function pull(seconds: number, paths: Partial<Record<Side, (t: number) => THREE.Vector3>>) {
  const frames = Math.round(seconds * 60);
  for (let i = 0; i <= frames; i++) {
    const hands: Partial<Record<"leftHand" | "rightHand", HandState>> = {};
    for (const side of ["left", "right"] as const) if (paths[side]) hands[`${side}Hand`] = grab(paths[side](i / frames), i === 0);
    world.frame(head, hands);
  }
}
const wait = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) world.frame(head); };
const throwClamp = (x: number) => (t: number) => {
  const a = Math.PI / 4 + t * 2.4;
  return at(x, 0.16 + 0.071 * Math.cos(a), 0.171 + 0.071 * Math.sin(a));
};
const heave = (x: number, to = 1.4) => (t: number) => {
  const a = 0.068 + t * to;
  return at(x, 0.242 + 0.352 * Math.sin(a), -0.145 + 0.352 * Math.cos(a));
};
const bothClamps = () => pull(0.7, { left: throwClamp(-0.112), right: throwClamp(0.112) });

it("rattles while a clamp still bites", () => {
  pull(1, { right: heave(0) });
  expect(progress("lid")).toBe(0);
  expect(world.contact).toHaveBeenCalled();
  pull(0.7, { left: throwClamp(-0.112) });
  wait(0.5);
  expect([progress("left"), progress("right")]).toEqual([1, 0]);
  pull(1, { right: heave(0) });
  expect(progress("lid")).toBe(0);
});

it("throws both clamps at once, one per hand, and leaves them open", () => {
  bothClamps();
  wait(0.5);
  expect([progress("left"), progress("right")]).toEqual([1, 1]);
  // Barely moved, a clamp snaps back.
  world.director.mechanismProgress.set(KEY + "left", 0.15);
  wait(0.5);
  expect(progress("left")).toBe(0);
});

it("comes up slowly with one hand and easily with two", () => {
  bothClamps();
  wait(0.5);
  pull(0.8, { right: heave(0, 0.6) });
  const alone = progress("lid");
  expect(alone).toBeGreaterThan(0.1);
  expect(alone).toBeLessThan(0.45);
  // Let go too early and it slams.
  wait(0.8);
  expect(progress("lid")).toBe(0);
  pull(0.8, { left: heave(-0.08), right: heave(0.05) });
  expect(progress("lid")).toBeGreaterThan(0.75);
  wait(1);
  expect(progress("lid")).toBe(1);
  wait(1);
  expect(progress("lid")).toBe(1);
});

it("opens by the light of a lantern held in front of it", () => {
  world.light(at(0, 1, 0.45));
  bothClamps();
  wait(0.5);
  expect([progress("left"), progress("right")]).toEqual([1, 1]);
  pull(0.8, { right: heave(0, 0.6) });
  expect(progress("lid")).toBeGreaterThan(0.1);
});

it("does not slam while the other hand reaches into it", () => {
  bothClamps();
  wait(0.5);
  pull(1.2, { left: heave(-0.05, 0.7) });
  const held = progress("lid");
  expect(held).toBeGreaterThan(0.2);
  const inside = { ...grab(at(0, 0.18, 0), false), gripDown: false };
  for (let i = 0; i < 60; i++) world.frame(head, { rightHand: inside });
  expect(progress("lid")).toBeGreaterThan(held - 0.05);
  wait(1);
  expect(progress("lid")).toBe(0);
});

it("keeps its hoard locked until the lid is up, then hands all of it over", () => {
  const treasure = vi.fn();
  world.director.onTreasure = treasure;
  const scoop = () => {
    for (let i = 0; i < 90; i++) world.frame(head, { rightHand: { ...grab(at(0, 0.34, 0.05), i === 0), aimDir: new THREE.Vector3(0, -1, 0) } });
    wait(0.5);
  };
  expect(world.manager.getActiveCounts().coins).toBe(HOARD);
  scoop();
  expect(world.manager.getActiveCounts().coins).toBe(HOARD);
  for (const part of ["left", "right", "lid"]) world.director.mechanismProgress.set(KEY + part, 1);
  wait(0.1);
  for (let i = 0; i < 6; i++) scoop();
  expect(world.manager.getActiveCounts().coins).toBe(0);
});

it("opens on desktop by aiming at each part and holding the grip", () => {
  const use = (x: number, y: number, z: number, seconds: number) => {
    const aimDir = at(x, y, z).sub(head).normalize();
    for (let i = 0; i < seconds * 60; i++)
      world.frame(head, { rightHand: { ...grab(head.clone().addScaledVector(aimDir, 0.4), i === 0), aimDir } }, true);
    wait(0.8);
  };
  use(0, 0.27, 0.2, 1);
  expect(progress("lid")).toBe(0);
  use(-0.112, 0.21, 0.22, 0.6);
  use(0.112, 0.21, 0.22, 0.6);
  expect([progress("left"), progress("right")]).toEqual([1, 1]);
  use(0, 0.27, 0.2, 2.8);
  expect(progress("lid")).toBe(1);
});
