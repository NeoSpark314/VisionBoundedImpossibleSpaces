import { type AutomatonGraph } from "./automaton.js";
import { d1, roomTiles, tileEq, tileKey } from "./grid.js";
import type { BoundedWindingPolicy } from "./markov.js";
import type { FloorPlanGraph, Tile } from "./types.js";
import { checkFloorPlan } from "./verifier.js";

export interface OneExitDoorway {
  readonly origin: Tile;
  readonly rw: number;
  readonly rh: number;
  readonly door: Tile;
  readonly stateIdx: number;
}

export interface PassThroughGadget {
  readonly origin: Tile;
  readonly rw: number;
  readonly rh: number;
  readonly doorIn: Tile;
  readonly stateIn: number;
  readonly doorOut: Tile;
  readonly stateOut: number;
  readonly deltaW: number;
}

export interface RoomAnalysis {
  readonly rw: number;
  readonly rh: number;
  readonly oneExitStarts: readonly OneExitDoorway[];
  readonly oneExitFinals: readonly OneExitDoorway[];
  readonly oneExitRecEntryStates: ReadonlySet<number>;
  readonly passthroughGadgets: readonly PassThroughGadget[];
  readonly maxSteerToFinal: number | null;
  readonly steerDist: ReadonlyMap<number, number>;
  readonly steerNextHop: ReadonlyMap<number, number>;
}

export interface BoundedSteeringTable {
  readonly maxSteer: number | null;
  readonly dist: ReadonlyMap<number, number>;
  readonly nextHop: ReadonlyMap<number, number>;
  readonly targetProdIndices: ReadonlySet<number>;
}

/** Exact Paper 3 Lemma 4.2 local doorway clearance rule: d1(c2, r) > 1 for all r in R. */
export function isDoorwayValidLocal(
  rTiles: readonly Tile[],
  rSet: ReadonlySet<string>,
  door: Tile,
  c1: Tile,
  c2: Tile
): boolean {
  if (!rSet.has(tileKey(door)) || rSet.has(tileKey(c1)) || rSet.has(tileKey(c2))) {
    return false;
  }
  if (d1(door, c1) !== 1 || d1(c1, c2) !== 1 || tileEq(c2, door)) {
    return false;
  }
  for (const r of rTiles) {
    if (d1(c2, r) <= 1) return false;
  }
  return true;
}

/** Minimal signed quarter-turn heading change Delta W(R) in {-1, 0, +1, +2}. */
export function roomHeadingDelta(inFrom: Tile, inTo: Tile, outFrom: Tile, outTo: Tile): number {
  const dx1 = inTo[0] - inFrom[0];
  const dy1 = inTo[1] - inFrom[1];
  const dx2 = outTo[0] - outFrom[0];
  const dy2 = outTo[1] - outFrom[1];
  const cross = dx1 * dy2 - dy1 * dx2;
  const dot = dx1 * dx2 + dy1 * dy2;
  if (dot > 0) return 0;
  if (cross > 0) return 1;
  if (cross < 0) return -1;
  return 2; // 180-degree reversal
}

/** Build a small FloorPlanGraph for a rigid room + attached corridor stubs (for exact validation). */
export function buildRoomFloorPlan(
  width: number,
  height: number,
  origin: Tile,
  rw: number,
  rh: number,
  corridors: readonly (readonly [Tile, readonly Tile[]])[]
): FloorPlanGraph {
  const rTiles = roomTiles(origin, rw, rh);
  const pos: Tile[] = [...rTiles];
  const edges: [number, number][] = [];
  const roomIdx = new Map<string, number>();

  for (let i = 0; i < rTiles.length; i++) {
    roomIdx.set(tileKey(rTiles[i]!), i);
  }
  for (let i = 0; i < rTiles.length; i++) {
    for (let j = i + 1; j < rTiles.length; j++) {
      if (d1(rTiles[i]!, rTiles[j]!) === 1) edges.push([i, j]);
    }
  }

  for (const [door, stub] of corridors) {
    let prev = roomIdx.get(tileKey(door));
    if (prev === undefined) continue;
    for (const tile of stub) {
      const idx = pos.length;
      pos.push(tile);
      edges.push([prev, idx]);
      prev = idx;
    }
  }

  return { width, height, pos, edges };
}

function reachabilitySets(
  graph: AutomatonGraph,
  sccs: readonly (readonly number[])[]
): { anyFromScc: Set<number>; anyToScc: Set<number> } {
  const rev: number[][] = Array.from({ length: graph.states.length }, () => []);
  for (let u = 0; u < graph.adj.length; u++) {
    for (const v of graph.adj[u]!) rev[v]!.push(u);
  }

  const anyFromScc = new Set<number>();
  const anyToScc = new Set<number>();
  const qFrom: number[] = [];
  const qTo: number[] = [];

  for (const comp of sccs) {
    for (const s of comp) {
      if (!anyFromScc.has(s)) {
        anyFromScc.add(s);
        qFrom.push(s);
      }
      if (!anyToScc.has(s)) {
        anyToScc.add(s);
        qTo.push(s);
      }
    }
  }

  for (let h = 0; h < qFrom.length; h++) {
    const u = qFrom[h]!;
    for (const v of graph.adj[u]!) {
      if (!anyFromScc.has(v)) {
        anyFromScc.add(v);
        qFrom.push(v);
      }
    }
  }
  for (let h = 0; h < qTo.length; h++) {
    const u = qTo[h]!;
    for (const p of rev[u]!) {
      if (!anyToScc.has(p)) {
        anyToScc.add(p);
        qTo.push(p);
      }
    }
  }

  return { anyFromScc, anyToScc };
}

/**
 * Exhaustively analyze rigid `rw x rh` rooms on any AutomatonGraph (rectangular or masked).
 * Computes exact 1-exit starts, 1-exit recurrent finals, optional 2-exit pass-through gadgets,
 * and backward-BFS shortest steering paths into 1-exit final rooms.
 */
export function analyzeRooms(
  graph: AutomatonGraph,
  sccs: readonly (readonly number[])[],
  rw: number,
  rh: number,
  includePassthrough = true
): RoomAnalysis {
  const recStates = new Set<number>();
  for (const comp of sccs) for (const s of comp) recStates.add(s);

  const empty: RoomAnalysis = {
    rw,
    rh,
    oneExitStarts: [],
    oneExitFinals: [],
    oneExitRecEntryStates: new Set(),
    passthroughGadgets: [],
    maxSteerToFinal: null,
    steerDist: new Map(),
    steerNextHop: new Map(),
  };
  if (sccs.length === 0 || rw > graph.mask.width || rh > graph.mask.height) {
    return empty;
  }

  const { anyToScc } = reachabilitySets(graph, sccs);
  const oneExitStarts: OneExitDoorway[] = [];
  const oneExitFinals: OneExitDoorway[] = [];
  const oneExitRecEntryStates = new Set<number>();
  const passthroughGadgets: PassThroughGadget[] = [];

  // Pre-index states by their first tile (u) and third tile (w) for O(1) room-perimeter lookup!
  const statesByFirst = new Map<string, number[]>();
  const statesByThird = new Map<string, number[]>();
  for (let i = 0; i < graph.states.length; i++) {
    const [u, , w] = graph.states[i]!;
    const ku = tileKey(u);
    const kw = tileKey(w);
    let lu = statesByFirst.get(ku);
    if (!lu) {
      lu = [];
      statesByFirst.set(ku, lu);
    }
    lu.push(i);
    let lw = statesByThird.get(kw);
    if (!lw) {
      lw = [];
      statesByThird.set(kw, lw);
    }
    lw.push(i);
  }

  for (let ox = 0; ox <= graph.mask.width - rw; ox++) {
    for (let oy = 0; oy <= graph.mask.height - rh; oy++) {
      const origin: Tile = [ox, oy];
      const rTiles = roomTiles(origin, rw, rh);
      if (!rTiles.every((t) => graph.walkable.has(tileKey(t)))) continue;
      const rSet = new Set(rTiles.map(tileKey));

      const validOuts: number[] = [];
      const validInsRec: number[] = [];

      for (const door of rTiles) {
        const kd = tileKey(door);
        const outs = statesByFirst.get(kd);
        if (outs) {
          for (const sIdx of outs) {
            if (!anyToScc.has(sIdx)) continue;
            const [u, v, w] = graph.states[sIdx]!;
            if (isDoorwayValidLocal(rTiles, rSet, u, v, w)) {
              validOuts.push(sIdx);
              oneExitStarts.push({ origin, rw, rh, door: u, stateIdx: sIdx });
            }
          }
        }

        const ins = statesByThird.get(kd);
        if (ins) {
          for (const sIdx of ins) {
            if (!recStates.has(sIdx)) continue;
            const [u, v, w] = graph.states[sIdx]!;
            if (isDoorwayValidLocal(rTiles, rSet, w, v, u)) {
              validInsRec.push(sIdx);
              oneExitRecEntryStates.add(sIdx);
              oneExitFinals.push({ origin, rw, rh, door: w, stateIdx: sIdx });
            }
          }
        }
      }

      if (includePassthrough && validInsRec.length > 0 && validOuts.length > 0) {
        for (const sIn of validInsRec) {
          const [ui, vi, wi] = graph.states[sIn]!;
          for (const sOut of validOuts) {
            const [uo, vo, wo] = graph.states[sOut]!;
            if (tileEq(wi, uo)) continue;
            // Fast necessary screen before exact checkFloorPlan
            if (tileEq(vi, vo) || d1(vi, vo) <= 1) continue;
            const fp = buildRoomFloorPlan(graph.mask.width, graph.mask.height, origin, rw, rh, [
              [wi, [vi, ui]],
              [uo, [vo, wo]],
            ]);
            if (checkFloorPlan(fp, "box").valid) {
              passthroughGadgets.push({
                origin,
                rw,
                rh,
                doorIn: wi,
                stateIn: sIn,
                doorOut: uo,
                stateOut: sOut,
                deltaW: roomHeadingDelta(vi, wi, uo, vo),
              });
            }
          }
        }
      }
    }
  }

  // Backward BFS on recurrent SCC states to reach any 1-exit final room
  const steerDist = new Map<number, number>();
  const steerNextHop = new Map<number, number>();
  let maxSteerToFinal: number | null = null;

  if (oneExitRecEntryStates.size > 0) {
    const revRec: number[][] = Array.from({ length: graph.states.length }, () => []);
    for (const u of recStates) {
      for (const v of graph.adj[u]!) {
        if (recStates.has(v)) revRec[v]!.push(u);
      }
    }
    const queue: number[] = [];
    for (const t of oneExitRecEntryStates) {
      steerDist.set(t, 0);
      queue.push(t);
    }
    for (let h = 0; h < queue.length; h++) {
      const u = queue[h]!;
      const du = steerDist.get(u)!;
      for (const p of revRec[u]!) {
        if (!steerDist.has(p)) {
          steerDist.set(p, du + 1);
          steerNextHop.set(p, u);
          queue.push(p);
        }
      }
    }
    if (steerDist.size === recStates.size) {
      let mx = 0;
      for (const d of steerDist.values()) if (d > mx) mx = d;
      maxSteerToFinal = mx;
    } else {
      maxSteerToFinal = -1;
    }
  }

  return {
    rw,
    rh,
    oneExitStarts,
    oneExitFinals,
    oneExitRecEntryStates,
    passthroughGadgets,
    maxSteerToFinal,
    steerDist,
    steerNextHop,
  };
}

/**
 * Exact backward BFS inside a winding-bounded product SCC G_mask^{(wMax)}
 * to steer from any state into a target set of base states (e.g. 1-exit final rooms).
 */
export function computeBoundedSteering(
  bw: BoundedWindingPolicy,
  targetBaseStates: ReadonlySet<number>
): BoundedSteeringTable {
  const k = bw.prodStates.length;
  const rev: number[][] = Array.from({ length: k }, () => []);
  for (let i = 0; i < k; i++) {
    for (const j of bw.nbrs[i]!) rev[j]!.push(i);
  }

  const targets = new Set<number>();
  const dist = new Map<number, number>();
  const nextHop = new Map<number, number>();
  const queue: number[] = [];

  for (let i = 0; i < k; i++) {
    const [baseState] = bw.prodStates[i]!;
    if (targetBaseStates.has(baseState)) {
      targets.add(i);
      dist.set(i, 0);
      queue.push(i);
    }
  }

  for (let h = 0; h < queue.length; h++) {
    const u = queue[h]!;
    const du = dist.get(u)!;
    for (const p of rev[u]!) {
      if (!dist.has(p)) {
        dist.set(p, du + 1);
        nextHop.set(p, u);
        queue.push(p);
      }
    }
  }

  let maxSteer: number | null = null;
  if (targets.size > 0) {
    if (dist.size === k) {
      let mx = 0;
      for (const d of dist.values()) if (d > mx) mx = d;
      maxSteer = mx;
    } else {
      maxSteer = -1;
    }
  }

  return { maxSteer, dist, nextHop, targetProdIndices: targets };
}
