import { CLASSIC_M_PUZZLE, type EulerPuzzle } from "./eulerGraph.js";
import type { Contact, Mechanism } from "./mechanism.js";

/** Progress value at which a trace-with-drawer puzzle latches solved and begins sliding its drawer open. */
export const TRACE_DRAWER_START = 0.85;

const START_TOLERANCE = 0.028;
const EDGE_TOLERANCE = 0.030;
const VERTEX_SNAP = 0.019;

function tracing(c: Contact): boolean {
  if (c.desktop) return c.triggerDown;
  // A fingertip can touch directly. A controller needs clearance for its shell.
  return c.point.z >= -0.022 && c.point.z <= (c.triggerDown ? 0.122 : 0.037);
}

function projectOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { u: number; perp: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return { u: 0, perp: Math.hypot(px - ax, py - ay) };
  const u = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const perp = Math.hypot(ax + u * dx - px, ay + u * dy - py);
  return { u, perp };
}

function incidentUntraversed(
  puzzle: EulerPuzzle,
  vertex: number,
  usedEdges: ReadonlySet<number>
): { edgeIdx: number; other: number }[] {
  const out: { edgeIdx: number; other: number }[] = [];
  for (let i = 0; i < puzzle.edges.length; i++) {
    if (usedEdges.has(i)) continue;
    const e = puzzle.edges[i]!;
    if (e.a === vertex) out.push({ edgeIdx: i, other: e.b });
    else if (e.b === vertex) out.push({ edgeIdx: i, other: e.a });
  }
  return out;
}

export const trace: Mechanism = {
  fingertip: true,
  begin(c) {
    const puzzle = c.tracePuzzle ?? CLASSIC_M_PUZZLE;
    const solveThreshold = c.hasRewardShelf ? TRACE_DRAWER_START : 1;
    if (c.progress >= solveThreshold || !tracing(c)) return;

    let bestStart = -1;
    let bestDist = START_TOLERANCE;
    for (const v of puzzle.startVertices) {
      const [vx, vy] = puzzle.vertices[v]!;
      const d = Math.hypot(c.point.x - vx, c.point.y - vy);
      if (d <= bestDist) {
        bestDist = d;
        bestStart = v;
      }
    }
    if (bestStart < 0) return;

    c.pulse(0.18, 12);
    const rub = c.sound.startScrape();
    const totalEdges = puzzle.edges.length;
    const traceCap = c.hasRewardShelf ? TRACE_DRAWER_START - 0.01 : 0.99;

    let currentVertex = bestStart;
    const usedEdges = new Set<number>();
    let activeEdge: number | null = null;
    let activeFrom = bestStart;
    let activeTo = -1;
    let activeFrac = 0;
    let prevProgress = 0;

    return {
      step(frame) {
        if (!tracing(frame)) return undefined;
        const { x, y } = frame.point;

        if (activeEdge === null) {
          const [cx, cy] = puzzle.vertices[currentVertex]!;
          const distFromHub = Math.hypot(x - cx, y - cy);
          const choices = incidentUntraversed(puzzle, currentVertex, usedEdges);
          if (choices.length === 0) return undefined;

          // Wait smoothly at the current stud until the fingertip enters an untraversed groove
          if (distFromHub < 0.010) {
            frame.setTraceVisual?.({ usedEdges, activeEdge: null, activeFrom: currentVertex, activeFrac: 0 });
            rub?.setIntensity(0);
            return prevProgress;
          }

          let chosenEdge = -1;
          let chosenOther = -1;
          let chosenU = 0;
          let bestPerp = EDGE_TOLERANCE;
          for (const ch of choices) {
            const [ox, oy] = puzzle.vertices[ch.other]!;
            const { u, perp } = projectOnSegment(x, y, cx, cy, ox, oy);
            // Prevent skipping straight across an edge without tracing it
            if (u >= 0.04 && u <= 0.52 && perp < bestPerp) {
              bestPerp = perp;
              chosenEdge = ch.edgeIdx;
              chosenOther = ch.other;
              chosenU = u;
            }
          }

          if (chosenEdge < 0) {
            if (distFromHub <= START_TOLERANCE) {
              frame.setTraceVisual?.({ usedEdges, activeEdge: null, activeFrom: currentVertex, activeFrac: 0 });
              rub?.setIntensity(0);
              return prevProgress;
            }
            return undefined;
          }

          activeEdge = chosenEdge;
          activeFrom = currentVertex;
          activeTo = chosenOther;
          activeFrac = chosenU;
        } else {
          const [ax, ay] = puzzle.vertices[activeFrom]!;
          const [bx, by] = puzzle.vertices[activeTo]!;
          const { u, perp } = projectOnSegment(x, y, ax, ay, bx, by);
          if (perp > EDGE_TOLERANCE || u - activeFrac > 0.52) return undefined;

          // Gentle hub-change grace: if barely started (< 22%) and pulled back to the hub, release branch
          if (activeFrac < 0.22 && u < 0.04) {
            activeEdge = null;
            activeTo = -1;
            activeFrac = 0;
            frame.setTraceVisual?.({ usedEdges, activeEdge: null, activeFrom: currentVertex, activeFrac: 0 });
            rub?.setIntensity(0);
            return prevProgress;
          }

          const oldTick = Math.floor(activeFrac * 6);
          activeFrac = Math.max(activeFrac, u);
          if (Math.floor(activeFrac * 6) > oldTick) frame.pulse(0.09, 8);
        }

        // Check arrival at the target vertex of the active edge
        if (activeEdge !== null) {
          const [bx, by] = puzzle.vertices[activeTo]!;
          const reached = Math.hypot(x - bx, y - by) < VERTEX_SNAP || activeFrac >= 0.96;
          if (reached) {
            usedEdges.add(activeEdge);
            currentVertex = activeTo;
            activeEdge = null;
            activeTo = -1;
            activeFrac = 0;

            if (usedEdges.size === totalEdges) {
              rub?.stop();
              frame.sound.playCoinPling(4);
              if (frame.hasRewardShelf) frame.sound.playContact("stone", 0.62);
              frame.pulse(0.64, 40);
              frame.setTraceVisual?.(null);
              return frame.hasRewardShelf ? TRACE_DRAWER_START : 1;
            }
            frame.sound.playContact("iron", 0.4);
            frame.pulse(0.32, 18);
          }
        }

        frame.setTraceVisual?.({ usedEdges, activeEdge, activeFrom, activeFrac });
        const rawFrac = (usedEdges.size + (activeEdge !== null ? activeFrac : 0)) / totalEdges;
        const next = Math.min(traceCap, rawFrac * traceCap);
        rub?.setIntensity(Math.max(0, next - prevProgress) / Math.max(0.001, frame.dt));
        prevProgress = next;
        return next;
      },
      end() {
        rub?.stop();
      },
    };
  },
  // Lifting early clears an unfinished stroke; once solved with a drawer (`>= 0.85`), smoothly glide drawer to 1.
  idle(old, dt, _blocked, _motion, sound) {
    if (old >= TRACE_DRAWER_START && old < 1) {
      const next = Math.min(1, old + dt * 0.42);
      if (next === 1) {
        sound.playContact("iron", 0.48);
        sound.playContact("stone", 0.52);
      } else if (Math.floor(old * 24) !== Math.floor(next * 24)) {
        sound.playContact("scrape", 0.22);
      }
      return next;
    }
    return old >= 1 ? 1 : 0;
  },
};
