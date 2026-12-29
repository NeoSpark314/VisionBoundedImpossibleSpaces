import { MathUtils, Vector3 } from "three";
import type { Contact, Gesture, Mechanism } from "./mechanism.js";

const clamp = (n: number) => MathUtils.clamp(n, 0, 1);

/** Mechanical detents and reverse hysteresis shared by the winch and slide. */
function drag(start: Contact, move: (c: Contact) => number, surface: "iron" | "scrape", pull = false): Gesture {
  start.sound.playGrabPop(true);
  start.pulse(.24, 18);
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
      if ((next === 0 && old > 0) || Math.floor(old * 10) !== Math.floor(next * 10)) {
        if (next === 1 || next === 0) {
          sound.playContact("wood", .85);
          sound.playContact("iron", .55, 0, .055);
          pulse(.7, 31);
          c.afterClick();
        } else {
          sound.playContact(surface, .27);
          pulse(.21, 12);
        }
      }
      if (pull && next === 1) c.extract();
      return next;
    },
  };
}

function spring(bistable = false): NonNullable<Mechanism["idle"]> {
  return (old, dt, blocked, motion, sound) => {
    if ((motion.grace -= dt) > 0) return old;
    motion.speed += (1.12 - motion.speed) * Math.min(1, dt * 4);
    const open = bistable && old >= .5;
    if (!open && blocked) return old;
    const next = clamp(old + (open ? 1 : -1) * dt * motion.speed);
    if (next === 0 || next === 1) sound.playContact("wood", .56);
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
  idle: spring(),
  begin(c) {
    if (c.gripPressed && Math.abs(Math.hypot(c.point.x, c.point.y) - .122) <= .069)
      return swung(c, -2 * Math.PI, true);
  },
};

export const lever: Mechanism = {
  idle: spring(),
  begin(c) {
    const a = Math.PI / 2 - .72 + c.progress * 1.44;
    if (c.gripPressed && Math.hypot(c.point.x - .136*Math.cos(a), c.point.y - .136*Math.sin(a)) <= .09)
      return swung(c, 1.44);
  },
};

function inOpening(p: Vector3, top: number) {
  return Math.abs(p.x) < .14 && p.z > -.14 && p.z < .06 && p.y > -.14 && p.y < top;
}

export const gate: Mechanism = {
  blocks: p => inOpening(p, .25),
  idle: spring(),
};

export const bolt: Mechanism = {
  blocks: (p, ownHand) => !ownHand && inOpening(p, .064),
  idle: spring(true),
  begin(c) {
    const offset = c.point.y - .155 * c.progress;
    if (c.gripPressed && Math.abs(c.point.x) <= .086 && Math.abs(offset) <= .067)
      return drag(c, frame => (frame.point.y - offset) / .155, "scrape");
  },
};

export const pull: Mechanism = {
  hollow: true,
  idle: (old, dt) => Math.max(0, old - dt * 3),
  begin(c) {
    const {x,y,z} = c.point;
    if (!c.gripPressed || c.progress === 1 || Math.abs(x) > .115 || Math.abs(y) > .1 || z > .11) return;
    return drag(c, frame => {
      const t = frame.desktop ? frame.progress + frame.dt * 1.8 : (frame.point.z - z) / .12;
      return t >= .95 ? 1 : t;
    }, "iron", true);
  },
};
