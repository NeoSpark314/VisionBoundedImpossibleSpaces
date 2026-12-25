import { buildWalkableSet, DIRS, d1, tileEq, tileKey, turnOfTriple } from "./grid.js";
import type { Tile, TurnDir, WalkableMask } from "./types.js";

export type SnippetState = readonly [Tile, Tile, Tile];

export interface AutomatonGraph {
  readonly mask: WalkableMask;
  readonly walkable: ReadonlySet<string>;
  readonly states: readonly SnippetState[];
  readonly stateIndex: ReadonlyMap<string, number>;
  readonly adj: readonly (readonly number[])[];
  readonly turns: readonly TurnDir[];
  readonly numEdges: number;
}

export function snippetKey(s: SnippetState): string {
  return `${s[0][0]},${s[0][1]};${s[1][0]},${s[1][1]};${s[2][0]},${s[2][1]}`;
}

/**
 * Build the exact order-3 r=1 no-3-step-U-turn automaton G_mask on any walkable tile mask.
 * Matches `src/core/automaton.py:build_transition_graph` identically on rectangular grids
 * and generalizes transparently to L-shaped / obstacle-masked play areas.
 */
export function buildAutomaton(mask: WalkableMask): AutomatonGraph {
  const walkable = buildWalkableSet(mask);
  const walkableTiles: Tile[] = [];
  for (let x = 0; x < mask.width; x++) {
    for (let y = 0; y < mask.height; y++) {
      if (walkable.has(`${x},${y}`)) walkableTiles.push([x, y]);
    }
  }

  const states: SnippetState[] = [];
  const stateIndex = new Map<string, number>();
  const turns: TurnDir[] = [];

  for (const u of walkableTiles) {
    for (const [dx1, dy1] of DIRS) {
      const v: Tile = [u[0] + dx1, u[1] + dy1];
      if (!walkable.has(tileKey(v))) continue;
      for (const [dx2, dy2] of DIRS) {
        const w: Tile = [v[0] + dx2, v[1] + dy2];
        if (!walkable.has(tileKey(w)) || tileEq(w, u)) continue;
        const st: SnippetState = [u, v, w];
        stateIndex.set(snippetKey(st), states.length);
        states.push(st);
        turns.push(turnOfTriple(u, v, w));
      }
    }
  }

  const adj: number[][] = Array.from({ length: states.length }, () => []);
  let numEdges = 0;

  for (let i = 0; i < states.length; i++) {
    const [u, v, w] = states[i]!;
    const nbrs = adj[i]!;
    for (const [dx, dy] of DIRS) {
      const x: Tile = [w[0] + dx, w[1] + dy];
      if (!walkable.has(tileKey(x)) || tileEq(x, v)) continue;
      // Paper 1 Corollary 3.5: d_1(u, x) > 1 (no 3-step U-turn)
      if (d1(u, x) > 1) {
        const j = stateIndex.get(snippetKey([v, w, x]));
        if (j !== undefined) {
          nbrs.push(j);
          numEdges++;
        }
      }
    }
  }

  return { mask, walkable, states, stateIndex, adj, turns, numEdges };
}

/**
 * Iterative Tarjan SCC algorithm returning all nontrivial SCCs (size > 1 or self-loop),
 * sorted by descending size. Works cleanly on graphs of arbitrary size without stack overflow.
 */
export function nontrivialSccs(adj: readonly (readonly number[])[]): number[][] {
  const n = adj.length;
  const index = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const onStack = new Uint8Array(n);
  const stack: number[] = [];
  const callNode: number[] = [];
  const callPos: number[] = [];
  const result: number[][] = [];
  let currentIndex = 0;

  for (let start = 0; start < n; start++) {
    if (index[start] !== -1) continue;
    callNode.push(start);
    callPos.push(0);
    index[start] = low[start] = currentIndex++;
    stack.push(start);
    onStack[start] = 1;

    while (callNode.length > 0) {
      const top = callNode.length - 1;
      const v = callNode[top]!;
      const pos = callPos[top]!;
      const nbrs = adj[v]!;

      if (pos < nbrs.length) {
        callPos[top] = pos + 1;
        const w = nbrs[pos]!;
        if (index[w] === -1) {
          index[w] = low[w] = currentIndex++;
          stack.push(w);
          onStack[w] = 1;
          callNode.push(w);
          callPos.push(0);
        } else if (onStack[w] === 1 && index[w]! < low[v]!) {
          low[v] = index[w]!;
        }
      } else {
        callNode.pop();
        callPos.pop();
        if (low[v] === index[v]) {
          const comp: number[] = [];
          while (true) {
            const x = stack.pop()!;
            onStack[x] = 0;
            comp.push(x);
            if (x === v) break;
          }
          if (comp.length > 1 || (comp.length === 1 && adj[comp[0]!]!.includes(comp[0]!))) {
            result.push(comp);
          }
        }
        if (callNode.length > 0) {
          const parent = callNode[callNode.length - 1]!;
          if (low[v]! < low[parent]!) low[parent] = low[v]!;
        }
      }
    }
  }

  result.sort((a, b) => b.length - a.length);
  return result;
}
