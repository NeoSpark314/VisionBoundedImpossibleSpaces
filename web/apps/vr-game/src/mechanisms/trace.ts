import type { Contact, Mechanism } from "./mechanism.js";
import { tracePath } from "./tracePath.js";

const count = tracePath.length - 1;
const tolerance = .028;

function tracing(c: Contact) {
  if (c.desktop) return c.triggerDown;
  // A fingertip can touch directly. A controller needs clearance for its shell.
  return c.point.z >= -.022 && c.point.z <= (c.triggerDown ? .122 : .037);
}

/** Follow the next stroke in order. Never project onto a later segment at a corner. */
function step(c: Contact) {
  if (!tracing(c) || c.progress >= 1) return;
  const {x,y} = c.point;
  const old = c.progress * count;
  const i = Math.floor(old);
  const [ax,ay] = tracePath[i]!;
  const [bx,by] = tracePath[i+1]!;
  const dx = bx-ax, dy = by-ay;
  const u = Math.max(0, Math.min(1, ((x-ax)*dx + (y-ay)*dy)/(dx*dx + dy*dy)));
  if (Math.hypot(ax + u*dx - x, ay + u*dy - y) > tolerance || u - (old-i) > .48) return;
  const corner = Math.hypot(x-bx, y-by) < .018;
  const next = Math.max(old, i + (corner ? 1 : u));
  if (next === count) {
    c.sound.playCoinPling(4);
    c.pulse(.64, 40);
  } else if (corner) {
    c.sound.playContact("iron", .4);
    c.pulse(.32, 18);
  } else if (Math.floor(next*6) > Math.floor(old*6)) {
    c.pulse(.09, 8);
  }
  return next / count;
}

export const trace: Mechanism = {
  fingertip: true,
  begin(c) {
    if (c.progress === 1 || !tracing(c)) return;
    const [x,y] = tracePath[0];
    if (Math.hypot(c.point.x-x, c.point.y-y) > tolerance) return;
    c.pulse(.18, 12);
    const rub = c.sound.startScrape();
    return {
      step(frame) {
        const next = step(frame);
        if (next === 1) rub?.stop();
        else if (next !== undefined) rub?.setIntensity((next-frame.progress) / frame.dt);
        return next;
      },
      end: () => rub?.stop(),
    };
  },
  // Lifting clears an unfinished stroke. A completed seal persists across visits.
  idle: () => 0,
};
