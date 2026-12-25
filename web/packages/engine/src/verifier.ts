import { d1, dInf, inGrid, tileEq, tileKey, turnOfTriple } from "./grid.js";
import type { FloorPlanGraph, Tile, TileKey, VerificationResult, VisibilityMode } from "./types.js";

/** Compute the physical visibility set V_x around vertex x of a floor plan. */
export function floorPlanVisibleSet(
  fp: FloorPlanGraph,
  adj: readonly (readonly number[])[],
  x: number,
  mode: VisibilityMode = "box"
): Set<TileKey> {
  const px = fp.pos[x]!;
  const vis = new Set<TileKey>();
  const [vx, vy] = px;

  if (mode === "plus") {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (Math.abs(dx) + Math.abs(dy) <= 1) {
          const p: Tile = [vx + dx, vy + dy];
          if (inGrid(fp.width, fp.height, p)) vis.add(tileKey(p));
        }
      }
    }
    return vis;
  }

  if (mode === "box") {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const p: Tile = [vx + dx, vy + dy];
        if (inGrid(fp.width, fp.height, p)) vis.add(tileKey(p));
      }
    }
    return vis;
  }

  // mode === "occ": B_1(px, 1) plus diagonal corners adjacent to at least one H-neighbor of x
  const nbrTiles = new Set<TileKey>();
  for (const nb of adj[x]!) {
    nbrTiles.add(tileKey(fp.pos[nb]!));
  }
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const p: Tile = [vx + dx, vy + dy];
      if (!inGrid(fp.width, fp.height, p)) continue;
      if (Math.abs(dx) + Math.abs(dy) <= 1) {
        vis.add(tileKey(p));
      } else {
        const q1 = tileKey([vx + dx, vy]);
        const q2 = tileKey([vx, vy + dy]);
        if (nbrTiles.has(q1) || nbrTiles.has(q2)) vis.add(tileKey(p));
      }
    }
  }
  return vis;
}

/** Build adjacency list for a FloorPlanGraph. */
export function floorPlanAdjacency(fp: FloorPlanGraph): number[][] {
  const adj: number[][] = Array.from({ length: fp.pos.length }, () => []);
  for (const [u, v] of fp.edges) {
    adj[u]!.push(v);
    adj[v]!.push(u);
  }
  return adj;
}

/** Compute visible connected component I_x in H around vertex x. */
export function visibleComponent(
  fp: FloorPlanGraph,
  adj: readonly (readonly number[])[],
  x: number,
  vis: ReadonlySet<TileKey>
): number[] {
  const seen = new Set<number>([x]);
  const queue: number[] = [x];
  for (let head = 0; head < queue.length; head++) {
    const u = queue[head]!;
    for (const v of adj[u]!) {
      if (!seen.has(v) && vis.has(tileKey(fp.pos[v]!))) {
        seen.add(v);
        queue.push(v);
      }
    }
  }
  return queue;
}

/**
 * Exact intrinsic realizability checker for arbitrary floor-plan immersions (Paper 3 Def 2.2 / Thm 2.3):
 * Checks (F0) bounds & unit steps, (F1) local injectivity on I_x, (C2) local inducedness on I_x,
 * and (C3) edge-wise overlap consistency F_x ∩ V_y = F_y ∩ V_x.
 */
export function checkFloorPlan(
  fp: FloorPlanGraph,
  mode: VisibilityMode = "box"
): VerificationResult {
  const nVerts = fp.pos.length;
  for (let i = 0; i < nVerts; i++) {
    const p = fp.pos[i]!;
    if (!inGrid(fp.width, fp.height, p)) {
      return { valid: false, mode, reason: `Vertex ${i} out of bounds at (${p[0]},${p[1]})` };
    }
  }

  const edgeSet = new Set<string>();
  const adj = floorPlanAdjacency(fp);
  for (const [u, v] of fp.edges) {
    if (u === v) {
      return { valid: false, mode, reason: `Self-loop at vertex ${u}` };
    }
    if (d1(fp.pos[u]!, fp.pos[v]!) !== 1) {
      return { valid: false, mode, reason: `Edge (${u},${v}) does not have Manhattan length 1` };
    }
    const a = Math.min(u, v);
    const b = Math.max(u, v);
    edgeSet.add(`${a}:${b}`);
  }

  const visSets: Set<TileKey>[] = [];
  const floorSets: Set<TileKey>[] = [];

  for (let x = 0; x < nVerts; x++) {
    const vis = floorPlanVisibleSet(fp, adj, x, mode);
    const comp = visibleComponent(fp, adj, x, vis);
    visSets.push(vis);

    // (F1) Local injectivity on I_x
    const tileOwner = new Map<TileKey, number>();
    const floors = new Set<TileKey>();
    for (const u of comp) {
      const k = tileKey(fp.pos[u]!);
      if (tileOwner.has(k)) {
        return {
          valid: false,
          mode,
          reason: `(F1) collision at vertex ${x}: nodes ${tileOwner.get(k)} and ${u} share tile ${k}`,
        };
      }
      tileOwner.set(k, u);
      floors.add(k);
    }
    floorSets.push(floors);

    // (C2) Local inducedness on I_x
    for (let i = 0; i < comp.length; i++) {
      const u = comp[i]!;
      for (let j = i + 1; j < comp.length; j++) {
        const v = comp[j]!;
        if (d1(fp.pos[u]!, fp.pos[v]!) === 1) {
          const a = Math.min(u, v);
          const b = Math.max(u, v);
          if (!edgeSet.has(`${a}:${b}`)) {
            return {
              valid: false,
              mode,
              reason: `(C2) local inducedness violated at vertex ${x}: nodes ${u} and ${v} are adjacent without an edge`,
            };
          }
        }
      }
    }
  }

  // (C3) Edge-wise overlap consistency
  for (const [x, y] of fp.edges) {
    const vx = visSets[x]!;
    const vy = visSets[y]!;
    const fx = floorSets[x]!;
    const fy = floorSets[y]!;
    for (const t of vx) {
      if (vy.has(t) && fx.has(t) !== fy.has(t)) {
        return {
          valid: false,
          mode,
          reason: `(C3) overlap mismatch across edge (${x},${y}) at tile ${t}`,
        };
      }
    }
  }

  return { valid: true, mode, reason: "ok" };
}

/**
 * O(1) incremental local realizability verifier for appending nodes/edges to an already-valid
 * floor-plan graph.
 *
 * By triangle inequality on d_inf, any vertex x whose visible connected component I_x
 * touches an affected vertex a satisfies d_inf(pos[x], pos[a]) <= 1, and every vertex u on
 * the path from a to x inside I_x satisfies d_inf(pos[u], pos[a]) <= 2. Thus BFS from
 * `affectedNodes` within Chebyshev radius 2 captures every vertex whose I_x or incident (C3)
 * overlap could have changed, giving exact parity with global `checkFloorPlan` in O(1) time.
 */
export function checkFloorPlanLocal(
  width: number,
  height: number,
  pos: readonly Tile[],
  adj: readonly (readonly number[])[],
  edgeSet: ReadonlySet<string>,
  affectedNodes: readonly number[],
  mode: VisibilityMode = "box"
): VerificationResult {
  if (affectedNodes.length === 0) return { valid: true, mode, reason: "ok" };

  // Validate (F0) on affected nodes and their incident edges
  const affectedTiles: Tile[] = [];
  for (const u of affectedNodes) {
    const pu = pos[u]!;
    if (!inGrid(width, height, pu)) {
      return { valid: false, mode, reason: `Vertex ${u} out of bounds at (${pu[0]},${pu[1]})` };
    }
    affectedTiles.push(pu);
    for (const v of adj[u]!) {
      if (u === v) {
        return { valid: false, mode, reason: `Self-loop at vertex ${u}` };
      }
      if (d1(pu, pos[v]!) !== 1) {
        return { valid: false, mode, reason: `Edge (${u},${v}) does not have Manhattan length 1` };
      }
    }
  }

  const nearAffected = (t: Tile): boolean => {
    for (const a of affectedTiles) {
      if (dInf(t, a) <= 2) return true;
    }
    return false;
  };

  // Collect all vertices reachable within Chebyshev distance <= 2 of affected tiles
  const scope = new Set<number>();
  const queue: number[] = [];
  for (const u of affectedNodes) {
    if (!scope.has(u)) {
      scope.add(u);
      queue.push(u);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const u = queue[head]!;
    for (const v of adj[u]!) {
      if (!scope.has(v) && nearAffected(pos[v]!)) {
        scope.add(v);
        queue.push(v);
      }
    }
  }

  const fpView: FloorPlanGraph = { width, height, pos, edges: [] };
  const visCache = new Map<number, Set<TileKey>>();
  const floorCache = new Map<number, Set<TileKey>>();

  const computeVisAndFloors = (x: number): { vis: Set<TileKey>; floors: Set<TileKey>; comp: number[] } => {
    const vis = floorPlanVisibleSet(fpView, adj, x, mode);
    const comp = visibleComponent(fpView, adj, x, vis);
    const floors = new Set<TileKey>();
    for (const u of comp) floors.add(tileKey(pos[u]!));
    visCache.set(x, vis);
    floorCache.set(x, floors);
    return { vis, floors, comp };
  };

  // Check (F1) local injectivity and (C2) local inducedness on every vertex in scope
  for (const x of scope) {
    const { comp } = computeVisAndFloors(x);
    const tileOwner = new Map<TileKey, number>();
    for (const u of comp) {
      const k = tileKey(pos[u]!);
      if (tileOwner.has(k)) {
        return {
          valid: false,
          mode,
          reason: `(F1) collision at vertex ${x}: nodes ${tileOwner.get(k)} and ${u} share tile ${k}`,
        };
      }
      tileOwner.set(k, u);
    }

    for (let i = 0; i < comp.length; i++) {
      const u = comp[i]!;
      for (let j = i + 1; j < comp.length; j++) {
        const v = comp[j]!;
        if (d1(pos[u]!, pos[v]!) === 1) {
          const a = Math.min(u, v);
          const b = Math.max(u, v);
          if (!edgeSet.has(`${a}:${b}`)) {
            return {
              valid: false,
              mode,
              reason: `(C2) local inducedness violated at vertex ${x}: nodes ${u} and ${v} are adjacent without an edge`,
            };
          }
        }
      }
    }
  }

  // Check (C3) edge-wise overlap consistency on every edge incident to scope
  const checkedEdges = new Set<string>();
  for (const x of scope) {
    const vx = visCache.get(x)!;
    const fx = floorCache.get(x)!;
    for (const y of adj[x]!) {
      const ek = `${Math.min(x, y)}:${Math.max(x, y)}`;
      if (checkedEdges.has(ek)) continue;
      checkedEdges.add(ek);

      if (!visCache.has(y)) computeVisAndFloors(y);
      const vy = visCache.get(y)!;
      const fy = floorCache.get(y)!;
      for (const t of vx) {
        if (vy.has(t) && fx.has(t) !== fy.has(t)) {
          return {
            valid: false,
            mode,
            reason: `(C3) overlap mismatch across edge (${x},${y}) at tile ${t}`,
          };
        }
      }
    }
  }

  return { valid: true, mode, reason: "ok" };
}

/** Exact realizability checker for a corridor walk (Paper 1 Def 2.5 / Thm 2.8). */
export function checkWalk(
  walk: readonly Tile[],
  width: number,
  height: number,
  mode: VisibilityMode = "box"
): VerificationResult {
  if (walk.length === 0) {
    return { valid: false, mode, reason: "Empty walk" };
  }
  const edges: [number, number][] = [];
  for (let i = 0; i < walk.length - 1; i++) {
    if (d1(walk[i]!, walk[i + 1]!) !== 1) {
      return { valid: false, mode, reason: `Step ${i} -> ${i + 1} is not orthogonal unit length` };
    }
    if (i > 0 && tileEq(walk[i - 1]!, walk[i + 1]!)) {
      return { valid: false, mode, reason: `Immediate backtrack at step ${i}` };
    }
    edges.push([i, i + 1]);
  }
  return checkFloorPlan({ width, height, pos: walk, edges }, mode);
}

/** Compute cumulative winding trajectory W(0), ..., W(L-1) for a corridor walk. */
export function windingTrajectory(walk: readonly Tile[]): number[] {
  if (walk.length === 0) return [];
  const out: number[] = [0];
  let acc = 0;
  for (let t = 1; t < walk.length - 1; t++) {
    acc += turnOfTriple(walk[t - 1]!, walk[t]!, walk[t + 1]!);
    out.push(acc);
  }
  return out;
}

/** Compute minimum physical tile revisit gap along a walk (null if no tile revisited). */
export function minRevisitGap(walk: readonly Tile[]): number | null {
  const last = new Map<TileKey, number>();
  let best: number | null = null;
  for (let t = 0; t < walk.length; t++) {
    const k = tileKey(walk[t]!);
    const prev = last.get(k);
    if (prev !== undefined) {
      const gap = t - prev;
      if (best === null || gap < best) best = gap;
    }
    last.set(k, t);
  }
  return best;
}

/** Check if two tiles are within Chebyshev distance 1. */
export function inBoxRadius1(center: Tile, target: Tile): boolean {
  return dInf(center, target) <= 1;
}
