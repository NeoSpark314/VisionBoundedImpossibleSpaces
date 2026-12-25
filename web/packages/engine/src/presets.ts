import { makeRectMask } from "./grid.js";
import { SpaceSession } from "./session.js";
import type { Tile } from "./types.js";

/** Canonical Part I-3 walks mirrored from `src/core/examples.py`. */
export const G3_PERIMETER_CCW: readonly Tile[] = [
  [0, 0], [1, 0], [2, 0], [2, 1],
  [2, 2], [1, 2], [0, 2], [0, 1],
];

export const G4_FIG8_ALPHA: readonly Tile[] = G3_PERIMETER_CCW;

export const G4_FIG8_BETA: readonly Tile[] = [
  [0, 0], [1, 0], [2, 0], [3, 0], [3, 1],
  [3, 2], [2, 2], [1, 2], [0, 2], [0, 1],
];

export const G5_ZERO_WINDING_CYCLE: readonly Tile[] = [
  [0, 1], [0, 0], [1, 0], [2, 0],
  [2, 1], [2, 2], [3, 2], [4, 2],
  [4, 1], [4, 0], [3, 0], [2, 0],
  [2, 1], [2, 2], [1, 2], [0, 2],
];

export interface ExplorerPreset {
  readonly id: string;
  readonly label: string;
  readonly paperRef: string;
  readonly summary: string;
  readonly build: (seed?: number) => SpaceSession;
}

export const EXPLORER_PRESETS: readonly ExplorerPreset[] = [
  {
    id: "g5-floorplan",
    label: "Part III: Rooms & Spurs (5×5)",
    paperRef: "Part III, §4.3",
    summary: "Cable-safe G_5^(4) run: 2×2 start room, pass-through room, grafted dead-end spurs, and BFS-steered 2×2 final chamber.",
    build: (seed = 7) => {
      const s = new SpaceSession({
        playArea: makeRectMask(5, 5),
        maxWinding: 4,
        straightness: 0.2,
        revisitAvoidance: 12,
        seed,
      });
      s.startInRoom({ width: 2, height: 2 });
      s.advanceFrontier(10);
      s.requestPassThroughRoom({ width: 2, height: 2 });
      s.advanceFrontier(10);
      s.steerToFinalRoom({ width: 2, height: 2 });
      s.attachDeadEndSpurs(4, 3, 2);
      return s;
    },
  },
  {
    id: "g4-fig8",
    label: "Part I: G4 Figure-Eight",
    paperRef: "Part I, Theorem 3.11",
    summary: "Minimal dynamic grid (4×4): concatenating the 8-cycle α and 10-cycle β reconfigures tiles (2,1) and (3,0) outside view.",
    build: () => {
      const walk = [...G4_FIG8_ALPHA, ...G4_FIG8_BETA, ...G4_FIG8_ALPHA, ...G4_FIG8_ALPHA.slice(0, 3)];
      return SpaceSession.fromFixedWalk(makeRectMask(4, 4), walk);
    },
  },
  {
    id: "g5-sloop",
    label: "Part II: G5 Zero-Winding S-Loop",
    paperRef: "Part II, Theorem 2.6",
    summary: "Shortest zero-winding periodic cycle on G_5 (16 steps, net winding W = 0, |W(t)| ≤ 2) proving cable-twist-free corridors.",
    build: () => {
      const walk = [...G5_ZERO_WINDING_CYCLE, ...G5_ZERO_WINDING_CYCLE, ...G5_ZERO_WINDING_CYCLE.slice(0, 3)];
      return SpaceSession.fromFixedWalk(makeRectMask(5, 5), walk);
    },
  },
  {
    id: "g8x7-large",
    label: "Large Play Area (8×7) + 3×3 Rooms",
    paperRef: "Parts II–III Scaling",
    summary: "Dynamic solver on an 8×7 room with revisit repulsion (α = 20), 3×3 start/pass-through/final chambers, and grafted spurs.",
    build: (seed = 11) => {
      const s = new SpaceSession({
        playArea: makeRectMask(8, 7),
        maxWinding: 4,
        straightness: 0.3,
        revisitAvoidance: 20,
        seed,
      });
      s.startInRoom({ width: 3, height: 3 });
      s.advanceFrontier(14);
      s.requestPassThroughRoom({ width: 3, height: 3 });
      s.advanceFrontier(14);
      s.steerToFinalRoom({ width: 3, height: 3 });
      s.attachDeadEndSpurs(5, 4, 2);
      return s;
    },
  },
  {
    id: "l-shape-masked",
    label: "Non-Rectangular L-Shaped Room (6×6)",
    paperRef: "Arbitrary Walkable Mask",
    summary: "6×6 play area with a 2×2 furniture obstacle blocked in the top-right corner, solved dynamically with bounded winding.",
    build: (seed = 19) => {
      const blocked: Tile[] = [[4, 4], [5, 4], [4, 5], [5, 5]];
      const s = new SpaceSession({
        playArea: makeRectMask(6, 6, blocked),
        maxWinding: 4,
        straightness: 0.1,
        revisitAvoidance: 15,
        seed,
      });
      s.startInRoom({ width: 2, height: 2 });
      s.advanceFrontier(22);
      s.steerToFinalRoom({ width: 2, height: 2 });
      s.attachDeadEndSpurs(4, 3, 2);
      return s;
    },
  },
];
