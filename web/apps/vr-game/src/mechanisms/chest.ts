import { MathUtils, Vector3 } from "three";
import type { Contact, Mechanism } from "./mechanism.js";

/** Swing of a clamp, from biting the keeper to hanging down. */
export const CLAMP_SWING = 2.7;
/** Swing of the lid, from closed to resting on its stop. */
export const LID_SWING = 1.4;
/** Past this the lid falls open by itself. Below it, it slams shut. */
const LID_BALANCE = 0.72;

const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const everyTenth = (a: number, b: number) => Math.floor(a * 10) !== Math.floor(b * 10);

/** Over-centre clamp on a hinge along x. It sticks, snaps free and drops. Once open it stays open. */
export const clamp: Mechanism = {
  latch: 0.6,
  requiresGrip: true,
  maxHoldRadius: 0.24,
  idle(old, dt, _blocked, motion, sound) {
    motion.speed += dt * 9;
    const next = MathUtils.clamp(old + (old > 0.35 ? 1 : -1) * dt * motion.speed, 0, 1);
    if (next === 0) sound.playContact("iron", 0.4);
    return next;
  },
  begin(start) {
    const angle = (c: Contact) => Math.atan2(c.point.z, c.point.y);
    // The bar sits at 45 degrees while the clamp bites.
    if (start.progress === 1 || Math.abs(start.point.x) > 0.075 ||
        (!start.desktop && Math.abs(Math.hypot(start.point.y, start.point.z) - 0.071) > 0.06)) return;
    let last = angle(start), wanted = start.progress, gripped = false;
    return {
      step(c) {
        if (!c.gripDown) return;
        const { progress: old, sound, pulse } = c;
        if (!gripped) {
          gripped = true;
          sound.playGrabPop(true);
          pulse(0.24, 18);
        }
        if (c.desktop) wanted += c.dt * 2.2;
        else {
          const now = angle(c);
          wanted += angleDelta(now, last) / CLAMP_SWING;
          last = now;
        }
        const next = MathUtils.clamp(wanted, old - c.dt * 4, old + c.dt * (old < 0.12 ? 1.2 : 8));
        if (old < 0.12 && next >= 0.12) {
          sound.playContact("iron", 0.7);
          pulse(0.75, 30);
        } else if (everyTenth(old, next)) pulse(0.18, 10);
        // The arm is past its dead point. Its own weight does the rest.
        return next > 0.7 ? undefined : Math.max(0, next);
      },
    };
  },
};

const GRIP_ANGLE = 0.068, GRIP_RADIUS = 0.352, EDGE_RADIUS = 0.292;

/**
 * Heavy lid hinged along x, with its front edge toward +z. It stays with the hand. Its weight is in the groan of the
 * hinges, in the strain on a single hand and in the way it slams when it is let go too early.
 */
export const lid: Mechanism = {
  requiresGrip: true,
  twoHanded: true,
  maxHoldRadius: 0.75,
  play: 0.014,
  idle(old, dt, blocked, motion, sound) {
    if ((motion.grace -= dt) > 0) return old;
    const opening = old >= LID_BALANCE;
    if (!opening && blocked) return old;
    motion.speed += dt * (opening ? 3.5 : 7);
    const next = MathUtils.clamp(old + (opening ? 1 : -1) * dt * motion.speed, 0, 1);
    if (next === 0 || next === 1) {
      sound.playContact("wood", 0.95);
      sound.playContact("iron", next ? 0.5 : 0.8, 0, 0.04);
    }
    return next;
  },
  gripAt(progress, point) {
    const onHandle = Math.abs(point.x) < 0.075, angle = GRIP_ANGLE + progress * LID_SWING;
    const radius = onHandle ? GRIP_RADIUS : EDGE_RADIUS;
    return new Vector3(MathUtils.clamp(point.x, -0.17, 0.17), radius * Math.sin(angle), radius * Math.cos(angle));
  },
  begin(start) {
    const wanted = (p: Vector3) => (Math.atan2(p.y, p.z) - GRIP_ANGLE) / LID_SWING;
    const grip = lid.gripAt!(start.progress, start.point);
    if (!start.desktop && grip.distanceTo(start.point) > 0.095) return;
    const closing = start.progress >= 0.5;
    let gripped = false;
    return {
      step(c) {
        if (!c.gripDown) return;
        const { progress: old, sound, pulse, helper } = c;
        if (!gripped) {
          gripped = true;
          sound.playGrabPop(true);
          pulse(0.24, 18);
        }
        const target = c.desktop ? closing ? 0 : 1 : helper ? (wanted(c.point) + wanted(helper)) / 2 : wanted(c.point);
        // Fast enough for any real heave. Only a jerk runs ahead of it.
        const lift = c.desktop ? 0.7 : helper ? 7 : 4;
        const next = MathUtils.clamp(MathUtils.clamp(target, old - c.dt * 6, old + c.dt * lift), 0, 1);
        if (next > old && everyTenth(old, next)) {
          const haste = Math.min(1, (next - old) / c.dt / 3);
          sound.playContact("scrape", 0.16 + 0.2 * haste);
          sound.playContact("wood", 0.24 + 0.3 * haste, 0, 0.02);
          // The lower it stands, the more of it hangs in the hand.
          pulse((helper ? 0.2 : 0.42) * (1.2 - 0.6 * old) + 0.15 * haste, helper ? 14 : 26);
        }
        if (next !== old && (next === 0 || next === 1)) {
          sound.playContact("wood", 0.7);
          pulse(0.6, 30);
        }
        return next;
      },
    };
  },
};
