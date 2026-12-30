import { CLASSIC_M_PUZZLE, type EulerPuzzle } from "./eulerGraph.js";
import type { Contact, Mechanism } from "./mechanism.js";

/** Progress value at which a trace-with-drawer puzzle latches solved and begins sliding its drawer open. */
export const TRACE_DRAWER_START = 0.85;

/** Generous XY radius around any node to ignite the electric trace arc. */
const START_TOLERANCE = 0.036;
/** Forgiving XY corridor around untraversed edges before breaking the arc to restart. */
const RESTART_XY_THRESHOLD = 0.072;
/** Distance from a dead-end vertex that breaks the stalled arc so the player can restart. */
const DEAD_END_RESTART_DIST = 0.058;
/** Outer radial cutoff from tablet center in local XY (prevents holding arcs far off the slate). */
const TABLET_OUTER_RADIUS = 0.195;
/** Snap radius around an untraversed neighbor node once traced close enough. */
const VERTEX_SNAP = 0.028;
/** Anticipatory magnetic-halo radius around an approaching untraversed neighbor node. */
const MAGNET_RADIUS = 0.045;
/** Maximum single-frame fingertip jump allowed while tracking an edge (blocks 1-frame teleport skips). */
const MAX_SINGLE_FRAME_JUMP = 0.11;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function canEngage(c: Contact): boolean {
  if (c.desktop) return c.triggerDown;
  // Fingertip can touch directly; a controller shell gets extra forward clearance.
  return c.point.z >= -0.038 && c.point.z <= (c.triggerDown ? 0.135 : 0.058);
}

function canHold(c: Contact): boolean {
  if (c.desktop) return c.triggerDown;
  // Meaningful pull-back hysteresis so natural mid-air drift doesn't break the trace,
  // while pulling clearly back off the tablet snaps the arc to restart.
  return c.point.z >= -0.048 && c.point.z <= (c.triggerDown ? 0.21 : 0.128);
}

function projectOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { u: number; perp: number; len: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return { u: 0, perp: Math.hypot(px - ax, py - ay), len: 0 };
  const u = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const perp = Math.hypot(ax + u * dx - px, ay + u * dy - py);
  return { u, perp, len: Math.sqrt(lenSq) };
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
    if (c.progress >= solveThreshold || !canEngage(c)) return;

    // Allow starting from EVERY node in the puzzle
    let bestStart = -1;
    let bestDist = START_TOLERANCE;
    for (let v = 0; v < puzzle.vertices.length; v++) {
      const [vx, vy] = puzzle.vertices[v]!;
      const d = Math.hypot(c.point.x - vx, c.point.y - vy);
      if (d <= bestDist) {
        bestDist = d;
        bestStart = v;
      }
    }
    if (bestStart < 0) return;

    c.pulse(0.24, 16);
    c.sound.playTraceStart();
    const arcCue = c.sound.startElectricArc();
    const totalEdges = puzzle.edges.length;
    const traceCap = c.hasRewardShelf ? TRACE_DRAWER_START - 0.01 : 0.99;

    let currentVertex = bestStart;
    const usedEdges = new Set<number>();
    const trackedU = new Map<number, number>();
    let prevX = c.point.x;
    let prevY = c.point.y;
    let snapVertex: number | null = bestStart;
    let snapFlash = 0.85;
    let buzzTimer = 0;
    let solved = false;

    return {
      step(frame) {
        if (solved) return undefined;
        if (!canHold(frame)) {
          arcCue?.stop();
          frame.sound.playTraceBreak();
          frame.pulse(0.20, 22);
          return undefined;
        }

        const { x, y } = frame.point;
        const stepDist = Math.hypot(x - prevX, y - prevY);
        prevX = x;
        prevY = y;

        // Reject instantaneous 1-frame teleport skips across an entire edge
        if (stepDist > MAX_SINGLE_FRAME_JUMP) {
          arcCue?.stop();
          frame.sound.playTraceBreak();
          frame.pulse(0.18, 18);
          return undefined;
        }

        snapFlash = Math.max(0, snapFlash - frame.dt * 5.2);
        const [cx, cy] = puzzle.vertices[currentVertex]!;
        const distFromHub = Math.hypot(x - cx, y - cy);
        const choices = incidentUntraversed(puzzle, currentVertex, usedEdges);

        // Compute Z pull-back tension toward the break threshold
        let zTension = 0;
        if (!frame.desktop) {
          const zMax = frame.triggerDown ? 0.21 : 0.128;
          const zWarn = frame.triggerDown ? 0.135 : 0.068;
          zTension = clamp((frame.point.z - zWarn) / Math.max(0.01, zMax - zWarn), 0, 1);
        }

        let snapped = false;
        let deadEnd = false;
        let magnetVertex: number | null = null;
        let magnetDist = MAGNET_RADIUS;
        let bestEdgeU = 0;
        let minEdgeDist = distFromHub;

        if (choices.length === 0) {
          // Reached a dead-end vertex with edges still left: keep the stalled arc visible until
          // the player pulls away past the restart threshold.
          deadEnd = true;
          if (distFromHub > DEAD_END_RESTART_DIST || Math.hypot(x, y) > TABLET_OUTER_RADIUS) {
            arcCue?.stop();
            frame.sound.playTraceBreak();
            frame.pulse(0.22, 26);
            return undefined;
          }
        } else {
          // Evaluate every untraversed edge leaving currentVertex without locking onto a brittle rail
          let snapCandidate: { edgeIdx: number; other: number; dist: number } | null = null;
          for (const ch of choices) {
            const [ox, oy] = puzzle.vertices[ch.other]!;
            const { u, perp, len } = projectOnSegment(x, y, cx, cy, ox, oy);
            if (perp < minEdgeDist) minEdgeDist = perp;

            const prevU = trackedU.get(ch.edgeIdx) ?? 0;
            const maxStepU = Math.max(0.55, 0.058 / Math.max(0.03, len));
            if (perp <= RESTART_XY_THRESHOLD && u <= prevU + maxStepU) {
              const updatedU = Math.max(prevU, u);
              trackedU.set(ch.edgeIdx, updatedU);
            }

            const progU = trackedU.get(ch.edgeIdx) ?? 0;
            const distToOther = Math.hypot(x - ox, y - oy);
            const tracedEnough = progU >= 0.35 || len <= 0.055;

            if (tracedEnough && (distToOther <= VERTEX_SNAP || (u >= 0.92 && perp <= 0.036))) {
              if (!snapCandidate || distToOther < snapCandidate.dist) {
                snapCandidate = { edgeIdx: ch.edgeIdx, other: ch.other, dist: distToOther };
              }
            } else if (tracedEnough && distToOther < magnetDist) {
              magnetDist = distToOther;
              magnetVertex = ch.other;
            }

            if (perp <= RESTART_XY_THRESHOLD && u > bestEdgeU && progU > 0.04) {
              bestEdgeU = Math.min(progU, u);
            }
          }

          if (snapCandidate) {
            usedEdges.add(snapCandidate.edgeIdx);
            currentVertex = snapCandidate.other;
            trackedU.clear();
            snapVertex = snapCandidate.other;
            snapFlash = 1;
            snapped = true;
            magnetVertex = null;
            bestEdgeU = 0;

            if (usedEdges.size === totalEdges) {
              solved = true;
              arcCue?.stop();
              frame.sound.playTraceSolve();
              frame.sound.playCoinPling(4);
              if (frame.hasRewardShelf) frame.sound.playContact("stone", 0.62);
              frame.pulse(0.64, 40);
              frame.afterClick();
              frame.setTraceVisual?.(null);
              return frame.hasRewardShelf ? TRACE_DRAWER_START : 1;
            }

            frame.sound.playTraceNodeSnap(usedEdges.size, totalEdges);
            frame.pulse(0.38, 22);
          } else if (minEdgeDist > RESTART_XY_THRESHOLD || Math.hypot(x, y) > TABLET_OUTER_RADIUS) {
            arcCue?.stop();
            frame.sound.playTraceBreak();
            frame.pulse(0.22, 26);
            return undefined;
          }
        }

        // Compute normalized tether strain in [0, 1] for visual + audio + haptic feedback
        const xyTension = deadEnd
          ? Math.max(0.62, clamp(distFromHub / DEAD_END_RESTART_DIST, 0, 1))
          : clamp((minEdgeDist - 0.032) / (RESTART_XY_THRESHOLD - 0.032), 0, 1);
        const tension = Math.max(xyTension, zTension);

        const tipZ = frame.desktop ? 0.008 : clamp(frame.point.z, 0.008, 0.095);
        frame.setTraceVisual?.({
          usedEdges,
          currentVertex,
          tip: [clamp(x, -0.17, 0.17), clamp(y, -0.17, 0.17), tipZ],
          tension,
          deadEnd,
          magnetVertex,
          snapVertex,
          snapFlash,
        });

        const rawFrac = (usedEdges.size + bestEdgeU) / totalEdges;
        const next = Math.min(traceCap, rawFrac * traceCap);

        // Modulate live electric arc sound & controller micro-haptic buzz
        const fingerSpeed = clamp(stepDist / Math.max(0.004, frame.dt) / 0.45, 0, 1);
        arcCue?.setState(fingerSpeed, usedEdges.size / totalEdges, tension);

        buzzTimer += frame.dt;
        if (!snapped) {
          const interval =
            tension > 0.55 ? 0.052 : magnetVertex !== null ? 0.034 : fingerSpeed > 0.12 ? 0.044 : 0.11;
          if (buzzTimer >= interval) {
            buzzTimer = 0;
            if (tension > 0.55) {
              frame.pulse(0.14 + 0.16 * tension, 15);
            } else if (magnetVertex !== null) {
              frame.pulse(0.14, 10);
            } else if (fingerSpeed > 0.12) {
              frame.pulse(0.07 + 0.08 * fingerSpeed, 10);
            } else {
              frame.pulse(0.06, 8);
            }
          }
        } else {
          buzzTimer = 0;
        }

        return next;
      },
      end() {
        arcCue?.stop();
      },
    };
  },
  // Breaking early clears an unfinished stroke; once solved with a drawer (`>= 0.85`), smoothly glide drawer to 1.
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
