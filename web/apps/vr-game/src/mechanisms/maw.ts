import { MathUtils, Vector3 } from "three";
import type { Gesture, Mechanism } from "./mechanism.js";
import { Haul, runBack } from "./works.js";

/** Bar in the mouth of a stone face, between its teeth. From its first place to the one where it locks, along z. */
export const MAW = { back: -0.01, way: 0.14, teeth: 7, width: 0.09 } as const;
const placeOf = (progress: number) => MAW.back + MAW.way * progress;

/** A face that only watches. */
export const gaze: Mechanism = {};

/** Reach into the mouth and pull the bar toward you. The load on it pulls it back in until it locks. */
export const maw: Mechanism = {
  latch: 1,
  requiresGrip: true,
  through: 0.3,
  stir: 0.14,
  idle: runBack,
  begin(start): Gesture | undefined {
    const { x, y, z } = start.point, at = placeOf(start.progress);
    if (!start.desktop && (Math.abs(x) > MAW.width + 0.02 || Math.abs(y) > 0.07 || Math.abs(z - at) > 0.07)) return;
    const haul = new Haul(MAW.way, MAW.teeth, 0.3, (c, strength) => {
      c.sound.playContact("iron", strength);
      c.sound.playContact("scrape", strength * 0.6, 0, 0.02);
    });
    let hand = z, side = x, bar = at;
    start.sound.playContact("iron", 0.4);
    start.pulse(0.35, 22);
    return {
      step(c) {
        if (!c.gripDown) return;
        if (c.desktop) haul.owed = 0.03;
        else haul.owed = MathUtils.clamp(haul.owed + c.point.z - hand, -0.06, 0.06);
        hand = c.point.z;
        side = c.point.x;
        const next = haul.step(c);
        bar = placeOf(next);
        return next;
      },
      gripPoint: () => new Vector3(MathUtils.clamp(side, -MAW.width / 2, MAW.width / 2), 0, bar),
    };
  },
};
