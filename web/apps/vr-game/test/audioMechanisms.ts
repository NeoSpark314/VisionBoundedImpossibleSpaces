import { scale } from "../src/mechanisms/works.js";
import { Vector3 } from "three";
import type { SoundEngine } from "../src/audio/soundEngine.js";
import type { Contact, Gesture, Mechanism } from "../src/mechanisms/mechanism.js";
import { fracture } from "../src/mechanisms/fracture.js";
import { balcony_door, pull } from "../src/mechanisms/controls.js";
import { lid } from "../src/mechanisms/chest.js";
import { trace, TRACE_DRAWER_START } from "../src/mechanisms/trace.js";

type Schedule = (time: number, play: () => void) => void;

const actions = { scale, fracture, lid, balcony_door, pull, trace };
type Action = keyof typeof actions;

/** Drive real gesture and return logic on the offline audio clock, without physics or secondary prop collisions. */
function audition(kind: Action, dur: number, heldFrames: number) {
  return { dur, run(sound: SoundEngine, _strength: number, _pan: number, at: Schedule) {
    const part: Mechanism = actions[kind];
    const c: Contact = {
      sound, point: new Vector3(), progress: kind === "trace" ? TRACE_DRAWER_START : 0,
      dt: 1 / 72, desktop: true, gripPressed: true, gripDown: true, triggerDown: true, triggerPressed: true,
      normalSpeed: -1, twist: 0, blocked: false, load: 0,
      pulse() {}, afterClick() {}, extract() {},
    };
    if (kind === "fracture") {
      c.progress = fracture.begin!(c) as number;
      at(0.8, () => fracture.begin!(c));
      return;
    }
    const motion = { speed: 0, grace: 0.15 };
    let travel: ReturnType<SoundEngine["startTravel"]>;
    let gesture: Gesture | undefined;
    if (kind === "trace") sound.playContact("stone", 0.62);
    else gesture = part.begin!(c) as Gesture;
    for (let frame = 1; frame <= heldFrames + 72; frame++) at(frame * c.dt, () => {
      const old = c.progress;
      if (frame <= heldFrames) c.progress = gesture!.step(c) ?? old;
      else if (old > 0 && old < 1) c.progress = part.idle!(old, c.dt, false, motion, sound);
      if (part.travel && c.progress > 0 && c.progress < 1 && old !== c.progress) {
        travel ??= sound.startTravel({ x: 0, y: 1, z: 0 }, part.travel);
        travel?.update((c.progress - old) / (c.dt * (1 - (part.travelStart ?? 0))), c.progress);
      } else {
        travel?.stop();
        travel = undefined;
      }
      if (c.progress === 1 && old < 1 && part.latch) sound.playLatch(part.latch);
    });
  } };
}

export const mechanismCues = {
  basket: audition("scale", 3.5, 105),
  crack_cache: audition("fracture", 2.2, 0),
  chest_drop: audition("lid", 2.6, 62),
  oak_shutter: audition("balcony_door", 2.1, 17),
  loose_brick: audition("pull", 1.8, 41),
  stone_drawer: audition("trace", 1.6, 0),
};
