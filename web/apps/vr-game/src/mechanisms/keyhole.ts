import { MathUtils, Vector3 } from "three";
import type { Contact, Gesture, Mechanism } from "./mechanism.js";

/**
 * A key slides into its lock along z and then turns. `out` and `way` are metres from the plate to the middle of its bow,
 * `home` is the progress at which it is all the way in.
 */
export const KEYHOLE = { out: 0.121, way: 0.045, home: 0.3, turn: Math.PI / 2, snap: 0.8 } as const;
const { out, way, home, turn, snap } = KEYHOLE;

/** From the plate to the middle of the bow. */
export const bowAt = (progress: number) => out - way * Math.min(1, progress / home);
/** How far the key has turned, from 0 to 1. */
export const keyTurn = (progress: number) => Math.max(0, (progress - home) / (1 - home));

/**
 * Push the key in, turn the wrist to the right and the bolt jumps back. Let go too early and its spring turns the key
 * back. Progress is 0 only while there is no key. Before it has turned, the key comes out again.
 */
export const keyhole: Mechanism = {
  latch: 0.9,
  requiresGrip: true,
  idle(old, dt, _blocked, motion, sound) {
    if (old <= home) return old;
    motion.speed += dt * 14;
    const next = Math.max(home, old - motion.speed * dt);
    if (next === home) sound.playContact("iron", 0.3);
    return next;
  },
  begin(start): Gesture | undefined {
    const { x, y, z } = start.point;
    if (!start.progress || start.progress === 1) return;
    if (!start.desktop && (Math.hypot(x, y) > 0.06 || Math.abs(z - bowAt(start.progress)) > 0.06)) return;
    // The hand keeps its place on the key.
    const lead = z - bowAt(start.progress);
    let turned = keyTurn(start.progress) * turn, bow = bowAt(start.progress), first = true;
    return {
      step(c: Contact) {
        if (!c.gripDown) return;
        const { progress: old, sound, pulse, dt } = c;
        if (first) {
          first = false;
          sound.playContact("iron", 0.35);
          pulse(0.3, 18);
        }
        if (old === 1) return 1;
        if (old < home || (turned <= 0.02 && old === home)) {
          const wanted = c.desktop ? 0 : c.point.z - lead;
          if (wanted > out + 0.02) {
            sound.playContact("scrape", 0.3);
            c.extract("iron_key", out - 0.05);
            return 0;
          }
          bow = MathUtils.clamp(wanted, Math.max(out - way, bow - dt * 0.5), Math.min(out, bow + dt * 0.5));
          const next = Math.max(0.02, (out - bow) / way * home);
          if (next > home - 0.002) {
            if (old < home) {
              sound.playContact("iron", 0.6);
              pulse(0.55, 28);
              return home;
            }
          } else {
            if (Math.floor(next * 20) !== Math.floor(old * 20)) {
              sound.playContact("scrape", 0.22);
              pulse(0.2, 12);
            }
            return next;
          }
        }
        turned = MathUtils.clamp(turned + (c.desktop ? dt * 1.6 : -c.twist), -0.35, turn);
        const share = Math.max(0, turned / turn), before = keyTurn(old);
        // The spring of the bolt is past its dead point and does the rest.
        if (share >= snap) return 1;
        if (Math.floor(share * 6) !== Math.floor(before * 6)) {
          sound.playContact("iron", 0.2 + 0.25 * share);
          pulse(0.2 + 0.4 * share, 16);
        }
        return home + share * (1 - home);
      },
      gripPoint: () => new Vector3(0, 0, bow),
    };
  },
};
