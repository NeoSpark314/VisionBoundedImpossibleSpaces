import * as THREE from "three";
import { afterAll, expect, it } from "vitest";
import { listWallKits } from "../src/generators/core/registry.js";
import type { MechanismPart } from "../src/generators/core/types.js";
import { MaterialLibrary } from "../src/graphics/materialLibrary.js";
import { mechanisms, type MechanismKind } from "../src/mechanisms/registry.js";
import { STROKES } from "./perf/handwork.js";
import { place, WALKS } from "./playHarness.js";

const mats = new MaterialLibrary(undefined, 64);
afterAll(() => mats.dispose());

/**
 * Plays every mechanism of the game with simulated hands, good and bad ones, and checks the numbers that a player
 * notices. A new kind needs its entry in `STROKES` and is then covered. It cannot judge feel, weight, looks or sound.
 */
const HANDS: Record<string, { off: (t: number) => readonly [number, number, number]; dark?: boolean }> = {
  exact: { off: () => [0, 0, 0] },
  // Nobody sees the axle they turn, and nobody holds still.
  clumsy: { off: t => [0.016 * Math.sin(2.1 * t), 0.014 * Math.sin(3.3 * t), 0.02 * Math.sin(1.3 * t)] },
  // A real hand meets no wall. The lantern stands somewhere else.
  "deep in the dark": { off: t => [0, 0, -0.07 * Math.abs(Math.sin(1.7 * t))], dark: true },
};
/** How far one hand alone gets with parts that need more than that. Everything else has to reach its end. */
const PARTLY: Partial<Record<MechanismKind, number>> = { hoist: 0.12, scale: 0.2, lid: 0.8 };
/** These leave the hand before the end of their way, because they snap or come off. */
const SNAPS: ReadonlySet<MechanismKind> = new Set(["clamp", "pull"]);
/** How much further than the hand the glove may move in one frame, in metres. A glide stays below it. */
const JUMP = 0.05;

/** A hand that points at `part` and is turned around the way it points. */
const facing = ({ root }: MechanismPart, turn: number) => root.getWorldQuaternion(new THREE.Quaternion()).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), turn));

type Place = Awaited<ReturnType<typeof place>>;

/** Everything that is wrong with `part` in the hands called `name`. */
function play(w: Place, part: MechanismPart, name: string) {
  const stroke = STROKES[part.kind]!, { off, dark } = HANDS[name]!, wrong = new Set<string>(), { mechanismProgress: progress } = w.director;
  const held = !!stroke.grip, rest = w.center().clone().setY(1.1), last = { hand: rest.clone(), glove: new THREE.Vector3() };
  let best = 0, old = 0, was = false, gripped = -1, sensed = { ...w.sensed }, worked = false;
  for (let i = 0; i < 40; i++) w.frame({}, { open: { right: rest } });
  progress.delete(part.key);
  // What the last play took out of it.
  for (const item of [...w.items.byId.values()]) if (item.id.startsWith(part.key)) w.items.remove(item);
  for (const need of part.needs ?? []) progress.set(need, 1);
  if (stroke.from) progress.set(part.key, stroke.from);
  w.frame({}, { open: { right: rest } });
  last.glove.copy(w.glove());
  const frames = Math.round(stroke.seconds * 72), lead = 22;
  for (let i = -lead; i < frames * 1.6; i++) {
    const u = Math.max(0, i / frames), t = Math.max(0, i / 72);
    const closed = i >= 0 && (typeof stroke.grip === "function" ? stroke.grip(u) : held);
    part.root.updateWorldMatrix(true, false);
    const hand = part.root.localToWorld(new THREE.Vector3(...stroke.at(u, part)).add(new THREE.Vector3(...(closed ? off(t) : [0, 0, 0] as const))));
    if (i < 0) hand.lerp(rest, -i / lead);
    if (closed && !was) {
      gripped = i;
      sensed = { ...w.sensed };
    }
    w.frame(closed ? { right: hand } : {}, { dark, open: { right: hand }, quat: facing(part, -(stroke.wrist?.(u) ?? 0)) });
    const now = progress.get(part.key) ?? 0, glove = w.glove();
    if (!Number.isFinite(now) || now < 0 || now > 1) wrong.add(`progress is ${now}`);
    const jump = glove.distanceTo(last.glove) - hand.distanceTo(last.hand);
    if (gripped >= 0 && jump > JUMP) wrong.add(`the glove jumps ${(jump * 100).toFixed(0)} cm at ${now.toFixed(2)}, ${i - gripped} frames after closing`);
    if (closed && i === gripped + 1 && !(w.sensed.sounds > sensed.sounds && w.sensed.pulses > sensed.pulses)) wrong.add("closing the hand is silent or not felt");
    if (held && closed && !w.gripping() && best < 1 && !(SNAPS.has(part.kind) && best > 0.5)) wrong.add(`the grip breaks at ${(100 * now).toFixed(0)} %`);
    worked ||= now > 0;
    best = Math.max(best, now);
    if (now === 1 && old < 1 && w.sensed.sounds === sensed.sounds) wrong.add("it arrives without a sound");
    last.hand.copy(hand);
    last.glove.copy(glove);
    old = now;
    was = closed;
    // Done. What follows only pulls at a finished part.
    if (now === 1 && !held) break;
  }
  const goal = PARTLY[part.kind] ?? 1;
  if (best < goal) wrong.add(`it only gets to ${(100 * best).toFixed(0)} %`);
  return [...wrong];
}

/** What gives away nothing: a locked part has to answer and stay shut. */
function pullLocked(w: Place, part: MechanismPart) {
  const stroke = STROKES[part.kind]!, { mechanismProgress: progress } = w.director, hand = () => part.root.localToWorld(new THREE.Vector3(...stroke.at(0, part)));
  progress.delete(part.key);
  for (const need of part.needs!) progress.delete(need);
  w.frame();
  const { sounds, pulses } = w.sensed;
  for (let i = 0; i < 20; i++) w.frame({ right: hand() });
  const answered = w.sensed.sounds > sounds && w.sensed.pulses > pulses, shut = !progress.get(part.key);
  w.frame();
  return [...(answered ? [] : ["is silent while it is locked"]), ...(shut ? [] : ["moves while it is locked"])];
}

/** A second hand closes a hand's breadth beside the first one and has to be there at once. */
function joinIn(w: Place, part: MechanismPart) {
  const { mechanismProgress: progress } = w.director, [x, y, z] = STROKES[part.kind]!.at(0, part), wrong = new Set<string>();
  const at = (side: number) => part.root.localToWorld(new THREE.Vector3(side * (Math.abs(x) || 0.11), y, z));
  progress.delete(part.key);
  for (const need of part.needs ?? []) progress.set(need, 1);
  const right = at(1), left = at(-1);
  for (let i = 0; i < 40; i++) w.frame({ right }, { open: { left } });
  const last = w.glove("left").clone();
  for (let i = 0; i < 20; i++) {
    w.frame({ right, left });
    if (!w.gripping("left")) wrong.add("it does not take hold");
    // A lid is held by its edge, wherever the fist closes.
    else if (w.gripPoint("left")!.distanceTo(left) > (part.kind === "lid" ? 0.09 : 0.03)) wrong.add("it is shown somewhere else");
    if (w.glove("left").distanceTo(last) > JUMP) wrong.add("the glove jumps");
    last.copy(w.glove("left"));
  }
  for (let i = 0; i < 90; i++) w.frame();
  return [...wrong];
}

/** The lantern goes slowly into every chain, and no chain may be inside it afterwards. */
function pushChains(w: Place, part: MechanismPart) {
  let inside = 0;
  for (const chain of part.chains!) {
    const y = chain.middle;
    for (let i = 0; i < 40; i++) {
      w.lantern.copy(part.root.localToWorld(new THREE.Vector3(chain.x + 0.02, y, chain.z + 0.25 - 0.005 * Math.min(i, 38))));
      w.frame();
    }
    const [x, z] = chain.offset(y);
    inside = Math.max(inside, 0.095 - Math.hypot(x - 0.02, z - 0.06));
  }
  w.lantern.set(0, -9, 0);
  return inside > 0.01 ? [`a chain is ${(inside * 100).toFixed(0)} cm inside the lantern`] : [];
}

it("works every mechanism with good and with bad hands", async () => {
  const wrong: string[] = [], seen = new Set<MechanismKind>();
  let played = 0;
  const all = (w: Place, where: string) => {
    for (const part of w.parts()) {
      if (!STROKES[part.kind]) continue;
      // One winch is made of slices that all stand for the same part.
      const { kind } = part, note = (how: string, list: readonly string[]) => wrong.push(...list.map(what => `${kind} (${where}, ${how}): ${what}`));
      seen.add(kind);
      for (const name of Object.keys(HANDS)) {
        // An open hand only works a surface it can really touch.
        if (!STROKES[kind]!.grip && name !== "exact") continue;
        note(name, play(w, part, name));
        played++;
      }
      if (mechanisms[kind].twoHanded) note("second hand", joinIn(w, part));
      if (part.needs) note("locked", pullLocked(w, part));
      if (part.chains) note("chains", pushChains(w, part));
    }
  };
  for (const { id } of listWallKits()) {
    const w = await place(mats, "works", 1, id);
    all(w, id);
    w.dispose();
  }
  for (const mode of WALKS) {
    const w = await place(mats, mode), known = new Set(seen);
    for (const { id } of w.director.session.getNodes()) {
      w.go(id);
      if (w.parts().some(p => STROKES[p.kind] && !known.has(p.kind))) all(w, `${mode} ${id}`);
    }
    w.dispose();
  }
  expect(wrong.join("\n")).toBe("");
  // A new kind that no wall and no walk shows cannot be tested.
  const missing = (Object.keys(mechanisms) as MechanismKind[]).filter(kind => STROKES[kind] && !seen.has(kind));
  expect(missing).toEqual([]);
  console.log(`hands on: ${seen.size} kinds, ${played} plays, all well`);
}, 120_000);
