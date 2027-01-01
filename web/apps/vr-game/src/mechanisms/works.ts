import { MathUtils, Vector3 } from "three";
import type { Contact, Gesture, Mechanism } from "./mechanism.js";

/** Measures shared by the machines of The Works and the hands that run them. Metres in the frame of each root. */
export const HOIST = { chain: 1.8, strand: 0.06, depth: -0.06, low: -0.5, high: 0.52, teeth: 18 } as const;
export const CRANK = { turns: 3, radius: 0.105, start: -Math.PI / 2, teeth: 24 } as const;
/** `full` stays below the sum of both iron weights, so they always suffice. */
export const SCALE = { full: 6.6, travel: 0.32, clicks: 12 } as const;

const clamp = (n: number) => MathUtils.clamp(n, 0, 1);

function thud({ sound, pulse, afterClick }: Contact) {
  sound.playContact("wood", 0.95);
  sound.playContact("iron", 0.8, 0, 0.055);
  pulse(0.9, 45);
  afterClick();
}

/**
 * One loaded tooth after the other. The load sticks, gathers speed and trails behind the hand, which is what
 * makes it heavy. `owed` is how far the hand is ahead, in the unit of `travel`.
 */
class Haul {
  owed = 0;
  private speed = 0;

  constructor(private readonly travel: number, private readonly teeth: number, private readonly limit: number,
    private readonly knock: (c: Contact, strength: number) => void) {}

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
    if (next === 1) thud(c);
    else if (Math.floor(next * this.teeth) !== Math.floor(c.progress * this.teeth)) {
      this.knock(c, 0.34 + 0.2 * Math.min(1, Math.abs(this.speed) / this.limit));
      c.pulse(0.34, 16);
    }
    return next;
  }
}

/** A closed chain. The right strand raises the load and the left one lowers it. Hands may take turns or pull together. */
export const hoist: Mechanism = {
  requiresGrip: true,
  twoHanded: true,
  through: 0.14,
  maxHoldRadius: 0.95,
  gripAt: (_, p) => new Vector3(p.x < 0 ? -HOIST.strand : HOIST.strand, MathUtils.clamp(p.y, HOIST.low, HOIST.high), HOIST.depth),
  begin(start): Gesture | undefined {
    const { x, y } = start.point;
    if (Math.abs(x) > HOIST.strand + 0.06 || y < HOIST.low || y > HOIST.high + 0.06) return;
    const way = x < 0 ? -1 : 1;
    let last = y, slack = 0;
    const haul = new Haul(HOIST.chain, HOIST.teeth, 0.7, (c, strength) => {
      c.sound.playContact("iron", strength);
      c.sound.playContact("wood", strength * 0.5, 0, 0.03);
    });
    start.sound.playContact("iron", 0.3);
    start.pulse(0.24, 18);
    return {
      step(c) {
        // The links run into the floor of the niche, and so would the hand.
        if (!c.gripDown || c.point.y < HOIST.low) return;
        let down = c.desktop ? c.dt * 0.5 : last - c.point.y;
        last = c.point.y;
        // Going up, the hand first slides along a hanging chain.
        slack = MathUtils.clamp(slack - down, 0, 0.03);
        if (slack > 0) down = Math.min(0, down);
        if (down > 0) haul.owed += way * down;
        else haul.owed = 0;
        // More than this and the chain slips through the fist.
        if (Math.abs(haul.owed) > 0.14) haul.owed = way * 0.14;
        return haul.step(c);
      },
    };
  },
};

/** Hand crank of the gear train. It turns both ways, stays where it is left and locks at the end. */
export const gear_crank: Mechanism = {
  requiresGrip: true,
  begin(start): Gesture | undefined {
    const handle = CRANK.start - 2 * Math.PI * CRANK.turns * start.progress;
    if (start.progress === 1 || Math.hypot(start.point.x - CRANK.radius * Math.cos(handle),
      start.point.y - CRANK.radius * Math.sin(handle)) > 0.08) return;
    const haul = new Haul(2 * Math.PI * CRANK.turns, CRANK.teeth, 6.5, (c, strength) => {
      c.sound.playContact("wood", strength);
      c.sound.playContact("scrape", strength * 0.4, 0, 0.02);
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
          const now = Math.atan2(c.point.y, c.point.x), turned = now - angle;
          haul.owed = MathUtils.clamp(haul.owed - Math.atan2(Math.sin(turned), Math.cos(turned)), -0.7, 0.7);
          angle = now;
        }
        return haul.step(c);
      },
    };
  },
};

/** Bare axle. The world seats a matching part on it, which then slides home. Until the machine has turned it comes off again. */
export const axle: Mechanism = {
  requiresGrip: true,
  begin(c) {
    if (c.progress !== 1 || Math.hypot(c.point.x, c.point.y) > 0.11) return;
    c.sound.playContact("wood", 0.5);
    c.extract("oak_gear", 0.07);
    return 0;
  },
  idle(old, dt, _blocked, _motion, sound) {
    const next = Math.min(1, old + dt * 6);
    if (next === 1) {
      sound.playContact("wood", 1);
      sound.playContact("iron", 0.7, 0, 0.04);
    }
    return next;
  },
};

/** Basket on a chain. It sinks with the weight that lies in it, and a catch holds it at the bottom. */
export const scale: Mechanism = {
  idle(old, dt, blocked, motion, sound) {
    const target = clamp((motion.load ?? 0) / SCALE.full);
    if (Math.abs(target - old) < 0.002 && Math.abs(motion.speed) < 0.01) return old;
    motion.speed += ((target - old) * 10 - motion.speed * 4.5) * dt;
    const next = clamp(old + motion.speed * dt);
    if (blocked && next < old) {
      motion.speed = 0;
      return old;
    }
    if (target === 1 && next > 0.985) {
      sound.playContact("iron", 1);
      sound.playContact("wood", 0.9, 0, 0.05);
      return 1;
    }
    if (Math.floor(old * SCALE.clicks) !== Math.floor(next * SCALE.clicks)) {
      sound.playContact("iron", 0.45);
      sound.playContact("wood", 0.25, 0, 0.04);
    }
    return Math.min(next, 0.985);
  },
};

/** Gate on the far end of a machine. It has no will of its own and only answers where it stands. */
export const driven_gate: Mechanism = {
  twoSided: true,
  follow(before, now, sound) {
    if (now === 1) {
      sound.playContact("iron", 0.95, 0, 0.09);
      sound.playContact("wood", 0.9, 0, 0.14);
    } else if (Math.floor(before * 9) !== Math.floor(now * 9)) {
      sound.playContact("iron", 0.5, 0, 0.06);
      sound.playContact("scrape", 0.4, 0, 0.1);
    }
  },
};
