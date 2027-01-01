import { MathUtils, Vector3 } from "three";
import { giveAt } from "./slackChain.js";
import type { Contact, Gesture, Mechanism, Motion } from "./mechanism.js";

/** Measures shared by the machines of The Works and the hands that run them. Metres in the frame of each root. */
export const HOIST = { chain: 1.8, strand: 0.085, depth: -0.06, low: -0.5, high: 0.4, wheel: 0.47, sill: -0.56, teeth: 18 } as const;
export const CRANK = { turns: 3, radius: 0.105, start: -Math.PI / 2, teeth: 24, pinion: 8 } as const;
/** `full` stays below the sum of both iron weights, so they always suffice. A `hand` alone cannot open the gate. */
export const SCALE = { full: 6.6, hand: 4, travel: 0.32, clicks: 12, width: 0.122, back: -0.192, front: -0.012, rim: 0.055 } as const;

const clamp = (n: number) => MathUtils.clamp(n, 0, 1);

/**
 * One loaded tooth after the other. The load sticks, gathers speed and trails behind the hand, which is what
 * makes it heavy. `owed` is how far the hand is ahead, in the unit of `travel`.
 */
export class Haul {
  owed = 0;
  private speed = 0;

  constructor(private readonly travel: number, private readonly teeth: number, private readonly limit: number,
    private readonly knock: (c: Contact, strength: number, tooth: number) => void) {}

  step(c: Contact) {
    const top = (c.progress < 0.02 ? 0.25 : 1) * this.limit * (c.helper ? 1.7 : 1);
    const wanted = MathUtils.clamp(this.owed * 14, -top, top);
    // A catch takes the load at once when the hand stops, so only getting faster takes time.
    this.speed = Math.abs(wanted) < Math.abs(this.speed) || wanted * this.speed < 0 ? wanted
      : this.speed + (wanted - this.speed) * Math.min(1, c.dt * 9);
    const moved = this.speed * c.dt;
    this.owed -= moved;
    let next = clamp(c.progress + moved / this.travel);
    if (c.progress === 1 || (next < c.progress && c.blocked)) next = c.progress;
    if (next > 0.995) next = 1;
    if (next === c.progress) return next;
    if (next < 1 && Math.floor(next * this.teeth) !== Math.floor(c.progress * this.teeth)) {
      const tooth = Math.floor(Math.max(next, c.progress) * this.teeth);
      this.knock(c, 0.34 + 0.2 * Math.min(1, Math.abs(this.speed) / this.limit), tooth);
      c.pulse(0.34, 16);
    }
    return next;
  }
}

/**
 * Nobody holds the load, so the gate falls and drives the machine backwards. It stops on whatever is under it. The
 * clank at the end comes from the gate. Ticks are few, because all of this takes less than a second.
 */
export function runBack(old: number, dt: number, blocked: boolean, motion: Motion, sound: Contact["sound"]) {
  if (blocked) {
    if (motion.speed > 0.4) sound.playContact("iron", 0.5);
    motion.speed = 0;
    return old;
  }
  motion.speed = Math.min(2.2, motion.speed + dt * 3.4);
  const next = Math.max(0, old - motion.speed * dt);
  if (Math.floor(old * 8) !== Math.floor(next * 8)) sound.playContact("ratchet", 0.25 + motion.speed * 0.15);
  return next;
}

interface Fist { readonly way: 1 | -1; y: number; owed: number; atEnd: boolean; x: number; z: number }

/**
 * One closed chain over a wheel, with the gate on it. Down on the right and up on the left are the same pull, and
 * each works the other way round too. The chain goes where the fists on it go. Without a fist the gate runs back
 * down, so one hand has to hold while the other takes the next grip. Only a fully raised gate locks. A fist stops
 * where the strand runs onto the wheel, and where it leaves the sill, because no chain goes past there.
 */
export const hoist: Mechanism = {
  latch: 1,
  requiresGrip: true,
  twoHanded: true,
  through: 0.14,
  stir: 0.015,
  maxHoldRadius: 0.95,
  idle: runBack,
  begin(start): Gesture | undefined {
    const onStrand = (y: number) => MathUtils.clamp(y, HOIST.low, HOIST.high);
    const take = ({ x, y, z }: Vector3): Fist => ({ way: x < 0 ? -1 : 1, y: onStrand(y), owed: 0, atEnd: onStrand(y) !== y, x, z });
    const { x, y } = start.point;
    if (Math.abs(Math.abs(x) - HOIST.strand) > 0.075 || y < HOIST.low || y > HOIST.high + 0.06) return;
    const own = take(start.point);
    let other: Fist | undefined;
    const haul = new Haul(HOIST.chain, HOIST.teeth, 0.7, (c, strength) => {
      c.sound.playContact("ratchet", strength);
      c.sound.playContact("wood", strength * 0.5, 0, 0.03);
    });
    start.sound.playContact("iron", 0.3);
    // The weight of the gate drops into the hand.
    start.pulse(start.progress ? 0.5 : 0.24, 24);
    const track = (fist: Fist, { x, y: hand, z }: Vector3, { sound, pulse }: Contact) => {
      fist.x = x;
      fist.z = z;
      const y = onStrand(hand), atEnd = y !== hand;
      if (atEnd && !fist.atEnd) {
        sound.playContact(y > 0 ? "wood" : "iron", 0.5);
        pulse(0.5, 26);
      }
      // A hand that trembles at the end does not knock again and again.
      if (atEnd || (hand > HOIST.low + 0.02 && hand < HOIST.high - 0.02)) fist.atEnd = atEnd;
      // More than this and the chain slips through the fist.
      fist.owed = MathUtils.clamp(fist.owed + fist.way * (fist.y - y), -0.14, 0.14);
      fist.y = y;
    };
    return {
      step(c) {
        if (!c.gripDown) return;
        if (c.desktop) own.owed = 0.05;
        else track(own, c.point, c);
        if (!c.helper) other = undefined;
        else if (other) track(other, c.helper, c);
        else other = take(c.helper);
        // Two fists on one chain share it. One that only holds keeps the other from getting far.
        const before = haul.owed = other ? (own.owed + other.owed) / 2 : own.owed;
        const next = haul.step(c), moved = before - haul.owed;
        own.owed -= moved;
        if (other) other.owed -= moved;
        return next;
      },
      // The fist stays on its link, and the link trails behind the hand. Sideways the chain gives a little.
      gripPoint(helper) {
        // A hand that just closed has its own place at once, even before the first step with it.
        const fist = helper ? other ?? take(helper) : own, y = onStrand(fist.y + fist.way * fist.owed);
        const give = giveAt(Math.min(HOIST.wheel - y, y - HOIST.sill)), x = fist.way * HOIST.strand;
        return new Vector3(MathUtils.clamp(fist.x, x - give, x + give), y, MathUtils.clamp(fist.z, HOIST.depth - give, HOIST.depth + give));
      },
    };
  },
};

const atHandle = ({ point, grip }: Contact) => !!grip && Math.hypot(point.x - grip.x, point.y - grip.y) < 0.08;
const turnedBy = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * The same crank while the gear behind it is missing. It spins lightly and moves nothing. Progress is its place within
 * one turn and never reaches 1. Once a gear slides on, the crank settles tooth in gap.
 */
export const free_crank: Mechanism = {
  requiresGrip: true,
  idle(old, dt, _blocked, motion, sound) {
    if (motion.locked) {
      const gap = Math.round(old * CRANK.pinion) / CRANK.pinion;
      return Math.abs(gap - old) < 0.001 ? gap % 1 : old + (gap - old) * Math.min(1, dt * 25);
    }
    if (Math.abs(motion.speed) < 0.03) return old;
    motion.speed *= Math.exp(-2.6 * dt);
    return spun(old, motion.speed * dt, sound);
  },
  begin(start): Gesture | undefined {
    if (!atHandle(start)) return;
    let angle = Math.atan2(start.point.y, start.point.x), speed = 0;
    start.sound.playGrabPop(true);
    start.pulse(0.2, 16);
    return {
      get speed() { return speed; },
      step(c) {
        if (!c.gripDown) return;
        let by = c.desktop ? c.dt * 0.9 : 0;
        if (!c.desktop && Math.hypot(c.point.x, c.point.y) > 0.035) {
          const now = Math.atan2(c.point.y, c.point.x);
          by = -turnedBy(angle, now) / (2 * Math.PI);
          angle = now;
        }
        speed += (MathUtils.clamp(by / c.dt, -2.5, 2.5) - speed) * Math.min(1, c.dt * 20);
        const next = spun(c.progress, by, c.sound);
        if (Math.floor(next * CRANK.pinion) !== Math.floor(c.progress * CRANK.pinion)) c.pulse(0.1, 8);
        return next;
      },
    };
  },
};

/** Turn on within one round, with a light tick for every tooth that meets nothing. */
function spun(old: number, by: number, sound: Contact["sound"]) {
  const next = Math.min(0.9999, (((old + by) % 1) + 1) % 1);
  if (Math.floor(next * CRANK.pinion) !== Math.floor(old * CRANK.pinion)) sound.playContact("wood", 0.1 + Math.min(0.12, Math.abs(by) * 4));
  return next;
}

/** Hand crank of the gear train. It turns both ways and locks at the end. Let go before that and the gate whirls it back. */
export const gear_crank: Mechanism = {
  travel: "axle",
  latch: 1,
  stir: 0.012,
  requiresGrip: true,
  idle: runBack,
  begin(start): Gesture | undefined {
    if (start.progress === 1 || !atHandle(start)) return;
    const haul = new Haul(2 * Math.PI * CRANK.turns, CRANK.teeth, 6.5, (c, strength, tooth) => {
      // The pinion bears harder once per revolution. The pawl seats after the oak tooth.
      const accent = tooth % CRANK.pinion === 0;
      const wear = 0.5 + 0.5 * Math.sin(tooth * 2.4 + Math.sin(tooth * 1.36));
      const winding = tooth > c.progress * CRANK.teeth;
      const stress = accent ? 1 : 0.27 + 0.64 * wear;
      c.sound.playImpact("wood", "wood", strength * stress, { massA: 1.2 + 2.6 * wear });
      // Loose teeth rub past the pawl. On reversal it slides on the back of the tooth.
      if (!winding || (!accent && wear < 0.35)) {
        c.sound.playContact("scrape", strength * 0.65, 0, 0.012);
      } else {
        c.sound.playContact("ratchet", strength * (accent ? 0.94 : 0.76 - 0.5 * wear), 0, 0.012 + 0.056 * wear);
      }
    });
    let angle = Math.atan2(start.point.y, start.point.x);
    start.sound.playGrabPop(true);
    start.pulse(0.24, 18);
    return {
      step(c) {
        if (!c.gripDown) return;
        if (c.desktop) haul.owed = 0.35;
        // Near the axle the angle says nothing.
        else if (Math.hypot(c.point.x, c.point.y) > 0.035) {
          const now = Math.atan2(c.point.y, c.point.x);
          // A hand that is ahead stays ahead, so the handle still comes to it when it waits.
          haul.owed = MathUtils.clamp(haul.owed - turnedBy(angle, now), -2.5, 2.5);
          angle = now;
        }
        return haul.step(c);
      },
    };
  },
};

/** Bare axle. The world seats a matching part on it, which then slides home. Until the machine has turned it comes off again. */
export const axle: Mechanism = {
  latch: 0.6,
  requiresGrip: true,
  begin(c) {
    if (c.progress !== 1 || Math.hypot(c.point.x, c.point.y) > 0.11) return;
    c.sound.playContact("wood", 0.5);
    c.extract("oak_gear", 0.07);
    return 0;
  },
  idle: (old, dt) => Math.min(1, old + dt * 6),
};

/** Move the basket toward the place where `kg` is in balance. Only `weight`, which lies in it, can lock it at the bottom. */
function sink(old: number, dt: number, kg: number, weight: number, blocked: boolean, motion: Motion, sound: Contact["sound"]) {
  const target = clamp(kg / SCALE.full);
  if (Math.abs(target - old) < 0.002 && Math.abs(motion.speed) < 0.01) return old;
  motion.speed += ((target - old) * 10 - motion.speed * 4.5) * dt;
  const next = clamp(old + motion.speed * dt);
  if (blocked && next < old) {
    motion.speed = 0;
    return old;
  }
  if (weight >= SCALE.full && next > 0.985) return 1;
  const tooth = Math.floor(next * SCALE.clicks);
  if (Math.floor(old * SCALE.clicks) !== tooth) {
    const speed = Math.min(1, Math.abs(motion.speed));
    const force = (next > old ? 0.19 : 0.12) + 0.31 * speed;
    sound.playChainClank(force * 1.4, 0, false, next > old && tooth % 4 === 1 ? "tug" : "rattle");
    if (tooth % 3 === 0) sound.playImpact("wood", "wood", force * 0.72, { massA: 4, delay: 0.037 });
  }
  return Math.min(next, 0.985);
}

/** Half the thickness of a hand, and how far it has to press before it gives all its strength. */
const PALM_HALF = 0.03, PRESS = 0.06;

/**
 * Basket on a chain. It sinks with the weight that lies in it, and a catch holds it at the bottom. A hand can push
 * down its floor or pull down its rim, but it comes up again as soon as the hand lets go.
 */
export const scale: Mechanism = {
  latch: 1,
  stir: 0.09,
  through: 0.26,
  maxHoldRadius: 0.6,
  idle: (old, dt, blocked, motion, sound) => sink(old, dt, motion.load ?? 0, motion.load ?? 0, blocked, motion, sound),
  begin(start): Gesture | undefined {
    const { x, y, z } = start.point, { width, back, front, rim } = SCALE;
    const floor = -SCALE.travel * start.progress;
    if (start.progress === 1) return;
    const up = y - floor, atRim = Math.abs(z - front) < 0.05 && up > -0.06 && up < rim + 0.05;
    const gripped = start.gripPressed && (start.desktop || atRim);
    const inside = z < front && z > back - 0.02 && up < PALM_HALF && up > -0.03;
    if (Math.abs(x) > width + 0.02 || !(gripped || (inside && !start.desktop && !start.gripPressed))) return;
    // Where the hand sits on the basket. From here on it can only press.
    const seat = gripped ? MathUtils.clamp(up, 0, rim) : PALM_HALF, hand = start.point.clone(), motion: Motion = { grace: 0, speed: 0 };
    let pressed = 0, pan = floor;
    if (gripped) start.sound.playChainClank(0.5, 0, false, "grab");
    start.pulse(0.22, 18);
    return {
      step(c) {
        // An open hand may still close around a weight.
        if (gripped ? !c.gripDown : c.gripPressed) return;
        hand.copy(c.point);
        const depth = c.desktop ? PRESS : seat - SCALE.travel * c.progress - c.point.y;
        if (!gripped && (depth < -0.02 || Math.abs(c.point.x) > width + 0.04 || c.point.z > front + 0.03)) return;
        const force = clamp(depth / PRESS);
        if (Math.floor(force * 4) > Math.floor(pressed * 4)) c.pulse(0.15 + 0.35 * force, 18);
        pressed = force;
        const next = sink(c.progress, c.dt, c.load + force * SCALE.hand, c.load, c.blocked, motion, c.sound);
        pan = -SCALE.travel * next;
        if (Math.floor(next * SCALE.clicks) !== Math.floor(c.progress * SCALE.clicks)) c.pulse(0.3, 16);
        return next;
      },
      gripPoint: () => new Vector3(MathUtils.clamp(hand.x, -width, width), pan + seat, gripped ? front : hand.z),
    };
  },
};
