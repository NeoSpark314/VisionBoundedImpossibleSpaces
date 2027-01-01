import { MathUtils, Vector3 } from "three";
import type { Contact, Gesture, Mechanism } from "./mechanism.js";

const clamp = (n: number) => MathUtils.clamp(n, 0, 1);

/** Mechanical detents and reverse hysteresis shared by the winch and slide. */
function drag(start: Contact, move: (c: Contact) => number, surface: "iron" | "scrape" | "stone" | "wood"): Gesture {
  start.sound.playGrabPop(true);
  start.pulse(.24, 18);
  const pull = surface === "stone";
  let reverse = 0;
  return {
    step(c) {
      if (!c.gripDown) return;
      const { progress: old, sound, pulse } = c;
      let next = clamp(move(c));
      if (!pull && old === 1) {
        reverse = surface === "scrape" ? 1 - next : Math.max(0, reverse + 1 - next);
        if (c.blocked) reverse = 0;
        next = reverse < .032 ? 1 : clamp(1 - reverse);
        if (next < 1) reverse = 0;
      }
      if (next < old && c.blocked) next = old;
      if (next > .985) next = 1;
      if (next < .015 && next < old) next = 0;
      if (surface === "wood" && next > 0 && next < 1 && Math.floor(old * 4) !== Math.floor(next * 4))
        sound.playContact("wood", .29);
      if ((next === 0 && old > 0) || Math.floor(old * 10) !== Math.floor(next * 10)) {
        if (next === 1 && !pull) pulse(.5, 24);
        else if (next === 1 || next === 0) {
          if (pull) sound.playImpact("stone", next ? "hollow" : "stone", .65, { massA: 1.8 });
          else {
            if (surface === "wood") sound.playImpact("wood", "wood", .85, { massA: 4 });
            else sound.playContact("wood", .85);
            sound.playContact("iron", .55, 0, .055);
          }
          pulse(.7, 31);
          c.afterClick();
        } else {
          if (surface === "iron" || surface === "scrape") sound.playContact(surface, .27);
          pulse(.21, 12);
        }
      }
      if (pull && next === 1) c.extract("secret_brick", .12);
      return next;
    },
  };
}

function spring(mode: "return" | "bolt" | "shutter" = "return"): NonNullable<Mechanism["idle"]> {
  return (old, dt, blocked, motion, sound) => {
    if ((motion.grace -= dt) > 0) return old;
    motion.speed += (1.12 - motion.speed) * Math.min(1, dt * 4);
    const open = mode !== "return" && old >= .5;
    if (!open && blocked) return old;
    const next = clamp(old + (open ? 1 : -1) * dt * motion.speed);
    if (mode === "shutter") {
      if (next === 0) sound.playImpact("wood", "stone", .78, { massA: 8 });
      else if (next < 1 && Math.floor(old * 4) !== Math.floor(next * 4)) sound.playContact("wood", .25);
    } else if (next === 0) sound.playContact("wood", .56);
    else if (next === 1) return next;
    else if (Math.floor(old * 8) !== Math.floor(next * 8)) sound.playContact("iron", .13 + .22 * next);
    return next;
  };
}

function swung(start: Contact, arc: number, rim = false): Gesture {
  let angle = Math.atan2(start.point.y, start.point.x);
  const gesture = drag(start, ({point, progress}) => {
    if (Math.hypot(point.x, point.y) <= .04) return progress;
    const current = Math.atan2(point.y, point.x);
    const delta = current - angle;
    angle = current;
    return progress + Math.atan2(Math.sin(delta), Math.cos(delta)) / arc;
  }, "iron");
  if (rim) gesture.gripPoint = () => new Vector3(.122*Math.cos(angle), .122*Math.sin(angle), .02);
  return gesture;
}

export const crank: Mechanism = {
  travel: "axle",
  latch: 0.8,
  requiresGrip: true,
  idle: spring(),
  begin(c) {
    if (Math.abs(Math.hypot(c.point.x, c.point.y) - .122) <= .069)
      return swung(c, -2 * Math.PI, true);
  },
};

export const lever: Mechanism = {
  latch: 0.7,
  requiresGrip: true,
  idle: spring(),
  begin(c) {
    const a = Math.PI / 2 - .72 + c.progress * 1.44;
    if (Math.hypot(c.point.x - .136*Math.cos(a), c.point.y - .136*Math.sin(a)) <= .09)
      return swung(c, 1.44);
  },
};

export const gate: Mechanism = {
  travel: "grille",
  idle: spring(),
};

export const bolt: Mechanism = {
  latch: 0.5,
  requiresGrip: true,
  idle: spring("bolt"),
  begin(c) {
    const offset = c.point.y - .155 * c.progress;
    if (Math.abs(c.point.x) <= .086 && Math.abs(offset) <= .067)
      return drag(c, frame => (frame.point.y - offset) / .155, "scrape");
  },
};

export const pull: Mechanism = {
  travel: "brick",
  requiresGrip: true,
  hollow: true,
  idle(old, dt, _blocked, _motion, sound) {
    const next = Math.max(0, old - dt * 3);
    if (!next) sound.playImpact("stone", "stone", 0.53, { massA: 1.8 });
    return next;
  },
  begin(c) {
    const {x,y,z} = c.point;
    if (c.progress === 1 || Math.abs(x) > .115 || Math.abs(y) > .1 || z > .11) return;
    return drag(c, frame => {
      const t = frame.desktop ? frame.progress + frame.dt * 1.8 : (frame.point.z - z) / .12;
      return t >= .95 ? 1 : t;
    }, "stone");
  },
};

/** Vertical pull-down depth-lift winch brake: springs back if let go early, latches cleanly at 1. */
export const brake: Mechanism = {
  latch: 0.8,
  stir: 0.08,
  requiresGrip: true,
  idle: spring(),
  begin(c) {
    const handleY = -0.18 * c.progress;
    if (c.progress >= 1) return;
    if (Math.abs(c.point.x) <= 0.105 && Math.abs(c.point.y - handleY) <= 0.085) {
      const startY = c.point.y + 0.18 * c.progress;
      return drag(
        c,
        (frame) => {
          const t = frame.desktop
            ? frame.progress + frame.dt * 1.45
            : (startY - frame.point.y) / 0.18;
          return t >= 0.96 ? 1 : t;
        },
        "iron"
      );
    }
  },
};

/**
 * Heavy counterweighted oak-and-iron balcony sluice door (bistable, two-sided):
 * - Grab the crossbar or dangling pull-ring at ANY state (closed, partial, or fully open,
 *   from either the corridor or inside the balcony) and lift up to open or pull down to close!
 * - On desktop, holding RMB/F lifts open when `< 0.5` and pulls shut when `>= 0.5`.
 */
export const balcony_door: Mechanism = {
  travel: "shutter",
  latch: 0.8,
  requiresGrip: true,
  twoSided: true,
  maxHoldRadius: 0.9,
  idle: spring("shutter"),
  begin(c) {
    const barY = -0.12 + c.progress * 1.24;
    const ringY = -0.22 + c.progress * 0.76;
    if (
      Math.abs(c.point.x) <= 0.34 &&
      (Math.abs(c.point.y - barY) <= 0.28 || Math.abs(c.point.y - ringY) <= 0.26)
    ) {
      const closingOnDesktop = c.progress >= 0.5;
      const startY = c.point.y - 0.34 * c.progress;
      return drag(
        c,
        (frame) => {
          if (frame.desktop) {
            return frame.progress + (closingOnDesktop ? -1 : 1) * frame.dt * 1.85;
          }
          return (frame.point.y - startY) / 0.34;
        },
        "wood"
      );
    }
  },
};

const STONE_TRAVEL = 0.035, PALM = 0.055;

/** A heavy stone that a palm shoves into the wall. It resists, lags behind the hand and locks with a click. */
export const push: Mechanism = {
  latch: 0.9,
  // A real hand meets no wall, so it may run ahead of the stone.
  through: 0.25,
  idle: (old, dt, _blocked, motion) => (motion.grace -= dt) > 0 ? old : Math.max(0, old - dt * 1.4),
  begin(start) {
    const wanted = (c: Contact) => c.desktop
      ? c.gripDown || c.triggerDown ? 1 : 0
      : (STONE_TRAVEL + PALM - c.point.z) / STONE_TRAVEL;
    const over = (c: Contact, reach: number) => Math.abs(c.point.x) <= reach && Math.abs(c.point.y) <= reach;
    if (start.progress === 1 || !over(start, 0.105) || start.point.z < -0.06 || wanted(start) <= start.progress) return;
    return {
      step(c) {
        const { progress: old, sound, pulse } = c, target = wanted(c);
        if (old === 1 || !over(c, 0.15) || target < old - 0.2) return;
        // It sticks at first, then grinds in.
        const next = Math.min(1, Math.max(old, Math.min(target, old + c.dt * (old < 0.2 ? 0.8 : 2.2))));
        if (Math.floor(old * 7) !== Math.floor(next * 7)) {
          sound.playContact("scrape", 0.34);
          pulse(0.3, 18);
        }
        return next;
      },
    };
  },
};

/** Barred passage gate. Its push stone starts it, then a hidden winch raises it tooth by tooth for good. */
export const rising_gate: Mechanism = {
  travel: "gate",
  latch: 1,
  idle(old, dt, _blocked, motion, sound) {
    // The counterweight takes a moment to fall.
    if (old < 0.02) return old + dt * 0.04;
    motion.speed += (0.36 - motion.speed) * Math.min(1, dt * 3);
    const next = Math.min(1, old + dt * motion.speed);
    if (next < 1 && Math.floor(old * 9) !== Math.floor(next * 9)) {
      sound.playContact("ratchet", 0.5);
      sound.playContact("scrape", 0.4, 0, 0.04);
    }
    return next;
  },
};
