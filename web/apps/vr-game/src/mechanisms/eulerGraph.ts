export type TraceDifficulty = 1 | 2 | 3;

export interface EulerEdge {
  readonly a: number;
  readonly b: number;
}

export interface EulerPuzzle {
  readonly id: string;
  readonly difficulty: TraceDifficulty;
  /** 2D vertex positions in metres from tablet center, inside `[-0.098, 0.098]^2`. */
  readonly vertices: readonly (readonly [number, number])[];
  /** Simple undirected edges `[a, b]` with `a < b`. */
  readonly edges: readonly EulerEdge[];
  /** Valid starting vertex indices (odd-degree endpoints for open trails; all vertices for circuits). */
  readonly startVertices: readonly number[];
  /** Vertices highlighted with a brass start stud. */
  readonly brassStuds: readonly number[];
  /** Verified Eulerian vertex sequence (`length === edges.length + 1`). */
  readonly canonicalTrail: readonly number[];
  /** Edge index traversed at each step of `canonicalTrail` (`length === edges.length`). */
  readonly canonicalEdges: readonly number[];
  /** True when every vertex has even degree (closed Eulerian circuit). */
  readonly isCircuit: boolean;
}

export interface TraceVisualState {
  readonly usedEdges: ReadonlySet<number>;
  /** Current anchor vertex index from which the live fingertip arc springs. */
  readonly currentVertex: number;
  /** Live fingertip position in mechanism-root local coordinates `(x, y, z)`. */
  readonly tip: readonly [number, number, number];
  /** Tether strain in `[0, 1]` approaching the break/restart threshold. */
  readonly tension: number;
  /** True when the current vertex has no untraversed edges left while edges remain. */
  readonly deadEnd?: boolean;
  /** Nearby untraversed neighbor vertex showing magnetic snap anticipation. */
  readonly magnetVertex?: number | null;
  /** Recently snapped vertex index + decaying flash strength in `[0, 1]`. */
  readonly snapVertex?: number | null;
  readonly snapFlash?: number;
}

/** Fixed 5-vertex M seal preserved for Lab / 4x4 Test Course (`trace_gauge`). */
export const CLASSIC_M_PUZZLE: EulerPuzzle = {
  id: "classic_m",
  difficulty: 1,
  vertices: [
    [-0.094, -0.086],
    [-0.094, 0.086],
    [0, -0.012],
    [0.094, 0.086],
    [0.094, -0.086],
  ],
  edges: [
    { a: 0, b: 1 },
    { a: 1, b: 2 },
    { a: 2, b: 3 },
    { a: 3, b: 4 },
  ],
  startVertices: [0, 1, 2, 3, 4],
  brassStuds: [0, 1, 2, 3, 4],
  canonicalTrail: [0, 1, 2, 3, 4],
  canonicalEdges: [0, 1, 2, 3],
  isCircuit: false,
};

function makeRng(seed: number): () => number {
  let state = (seed | 0) ^ 0x6d2b79f5;
  return () => {
    state = Math.imul(state + 0x6d2b79f5, 1) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Pt = readonly [number, number];

/** Ergonomic 2D node constellations in `[-0.094, 0.094]^2` (vertex spacing >= 0.058 m). */
const CONSTELLATIONS: readonly { readonly name: string; readonly minTier: TraceDifficulty; readonly pts: readonly Pt[] }[] = [
  {
    // Classic Haus-vom-Nikolaus 5-node gable house
    name: "gable",
    minTier: 1,
    pts: [
      [-0.082, -0.088],
      [0.082, -0.088],
      [-0.082, 0.016],
      [0.082, 0.016],
      [0, 0.094],
    ],
  },
  {
    // Wide diamond + center hub (5 nodes)
    name: "diamond",
    minTier: 1,
    pts: [
      [0, -0.094],
      [0.094, 0],
      [0, 0.094],
      [-0.094, 0],
      [0, 0],
    ],
  },
  {
    // Regular pentagon (5 nodes)
    name: "pentagon",
    minTier: 1,
    pts: [0, 1, 2, 3, 4].map((i) => {
      const a = Math.PI / 2 + (i * Math.PI * 2) / 5;
      return [Math.round(Math.cos(a) * 92) / 1000, Math.round(Math.sin(a) * 92) / 1000] as const;
    }),
  },
  {
    // 6-node quarry lantern (elongated hex)
    name: "lantern",
    minTier: 2,
    pts: [
      [0, -0.094],
      [0.086, -0.044],
      [0.086, 0.044],
      [0, 0.094],
      [-0.086, 0.044],
      [-0.086, -0.044],
    ],
  },
  {
    // 6-node crowned vault (gable house + lower keystone)
    name: "vault",
    minTier: 2,
    pts: [
      [0, -0.094],
      [-0.088, -0.036],
      [0.088, -0.036],
      [-0.088, 0.042],
      [0.088, 0.042],
      [0, 0.094],
    ],
  },
  {
    // 7-node quarry compass (hexagon + central hub)
    name: "compass",
    minTier: 3,
    pts: [
      [0, 0],
      ...([0, 1, 2, 3, 4, 5].map((i) => {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        return [Math.round(Math.cos(a) * 92) / 1000, Math.round(Math.sin(a) * 92) / 1000] as const;
      })),
    ],
  },
];

function pointSegDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(ax + t * dx - px, ay + t * dy - py);
}

function edgeAngle(a: Pt, b: Pt): number {
  return Math.atan2(b[1] - a[1], b[0] - a[0]);
}

function minAngleDiff(a: number, b: number): number {
  let d = Math.abs(a - b) % (Math.PI * 2);
  if (d > Math.PI) d = Math.PI * 2 - d;
  return d;
}

function transformPts(pts: readonly Pt[], rng: () => number): Pt[] {
  const flipX = rng() < 0.5 ? -1 : 1;
  const flipY = rng() < 0.5 ? -1 : 1;
  const rotQ = Math.floor(rng() * 4);
  return pts.map(([ox, oy]) => {
    let x = ox * flipX;
    let y = oy * flipY;
    for (let r = 0; r < rotQ; r++) {
      const nx = -y;
      const ny = x;
      x = nx;
      y = ny;
    }
    return [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000] as const;
  });
}

function buildCleanCandidates(pts: readonly Pt[]): number[][] {
  const n = pts.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = pts[i]!;
      const b = pts[j]!;
      let clear = true;
      for (let k = 0; k < n; k++) {
        if (k === i || k === j) continue;
        const p = pts[k]!;
        if (pointSegDist(p[0], p[1], a[0], a[1], b[0], b[1]) < 0.022) {
          clear = false;
          break;
        }
      }
      if (clear) {
        adj[i]!.push(j);
        adj[j]!.push(i);
      }
    }
  }
  return adj;
}

function compileTrail(
  id: string,
  difficulty: TraceDifficulty,
  rawPts: readonly Pt[],
  rawTrail: readonly number[]
): EulerPuzzle | null {
  const usedVertSet = new Set(rawTrail);
  const oldToNew = new Map<number, number>();
  const vertices: Pt[] = [];
  for (let i = 0; i < rawPts.length; i++) {
    if (!usedVertSet.has(i)) continue;
    oldToNew.set(i, vertices.length);
    vertices.push(rawPts[i]!);
  }
  if (vertices.length < 4) return null;

  const edgeKeyMap = new Map<string, number>();
  const edges: EulerEdge[] = [];
  const canonicalTrail: number[] = rawTrail.map((v) => oldToNew.get(v)!);
  const canonicalEdges: number[] = [];

  for (let i = 0; i < canonicalTrail.length - 1; i++) {
    const u = canonicalTrail[i]!;
    const v = canonicalTrail[i + 1]!;
    if (u === v) return null;
    const a = Math.min(u, v);
    const b = Math.max(u, v);
    const key = `${a}:${b}`;
    if (edgeKeyMap.has(key)) return null; // Edge repeated in trail
    const idx = edges.length;
    edgeKeyMap.set(key, idx);
    edges.push({ a, b });
    canonicalEdges.push(idx);
  }

  const deg = new Array<number>(vertices.length).fill(0);
  for (const e of edges) {
    deg[e.a]!++;
    deg[e.b]!++;
  }
  const odd: number[] = [];
  for (let i = 0; i < deg.length; i++) {
    if (deg[i]! % 2 === 1) odd.push(i);
  }
  if (odd.length !== 0 && odd.length !== 2) return null;

  const isCircuit = odd.length === 0;
  // Allow players to begin tracing from any node so Eulerian parity is discovered through play.
  const allVertices = vertices.map((_, i) => i);
  const startVertices = allVertices;
  const brassStuds = allVertices;

  const puzzle: EulerPuzzle = {
    id,
    difficulty,
    vertices,
    edges,
    startVertices,
    brassStuds,
    canonicalTrail,
    canonicalEdges,
    isCircuit,
  };
  return verifyEulerPuzzle(puzzle) ? puzzle : null;
}

/** Deterministic Haus-vom-Nikolaus fallback (5 vertices, 8 edges, 2 odd base endpoints). */
const HAUS_FALLBACK_TRAIL = [0, 2, 4, 3, 2, 1, 0, 3, 1] as const;

/**
 * Deterministically auto-generate a verified Eulerian one-stroke puzzle scaled by difficulty:
 * - Tier 1 (Floor 1): 4–6 edges across 4–5 nodes (quick, intuitive warm-up)
 * - Tier 2 (Floor 2): 7–9 edges across 5–6 nodes (classic Haus-vom-Nikolaus & lantern puzzles)
 * - Tier 3 (Floor 3): 9–12 edges across 6–7 nodes (rich intersecting webs & circuits)
 */
export function generateEulerPuzzle(seed: number, difficulty: TraceDifficulty = 1): EulerPuzzle {
  const rng = makeRng(seed * 73 + difficulty * 997);
  const [minEdges, maxEdges, minVerts] =
    difficulty === 1
      ? [4, 6, 4]
      : difficulty === 2
        ? [7, 9, 5]
        : [9, 12, 6];

  const pool = CONSTELLATIONS.filter((c) => c.minTier <= difficulty);

  // On Tier 2, explicitly surface the beloved classic Haus-vom-Nikolaus (~25% of Floor 2 puzzles)
  if (difficulty === 2 && rng() < 0.25) {
    const pts = transformPts(CONSTELLATIONS[0]!.pts, rng);
    const classic = compileTrail(`euler_t2_gable_${Math.abs(seed)}`, 2, pts, HAUS_FALLBACK_TRAIL);
    if (classic) return classic;
  }

  for (let attempt = 0; attempt < 24; attempt++) {
    const tmpl = pool[Math.floor(rng() * pool.length)]!;
    const pts = transformPts(tmpl.pts, rng);
    const adj = buildCleanCandidates(pts);
    const targetEdges = minEdges + Math.floor(rng() * (maxEdges - minEdges + 1));

    const start = Math.floor(rng() * pts.length);
    const trail: number[] = [start];
    const usedEdgeKeys = new Set<string>();
    const visitedVerts = new Set<number>([start]);
    const usedAngles: number[][] = Array.from({ length: pts.length }, () => []);

    for (let step = 0; step < targetEdges; step++) {
      const cur = trail[trail.length - 1]!;
      const candidates: { next: number; weight: number }[] = [];
      for (const next of adj[cur]!) {
        const key = cur < next ? `${cur}:${next}` : `${next}:${cur}`;
        if (usedEdgeKeys.has(key)) continue;
        // Enforce >= 22° separation between incident edges at both endpoints so VR hubs stay readable
        const angOut = edgeAngle(pts[cur]!, pts[next]!);
        const angIn = edgeAngle(pts[next]!, pts[cur]!);
        const tightOut = usedAngles[cur]!.some((a) => minAngleDiff(a, angOut) < 0.38);
        const tightIn = usedAngles[next]!.some((a) => minAngleDiff(a, angIn) < 0.38);
        if (tightOut || tightIn) continue;

        let weight = 1;
        if (!visitedVerts.has(next)) weight += 3.5; // Span the tablet nicely first
        // Slightly reward closing an Eulerian circuit on the final step for variety
        if (step === targetEdges - 1 && next === start && rng() < 0.35) weight += 4;
        candidates.push({ next, weight });
      }
      if (candidates.length === 0) break;

      const totalW = candidates.reduce((s, c) => s + c.weight, 0);
      let pick = rng() * totalW;
      let chosen = candidates[candidates.length - 1]!.next;
      for (const c of candidates) {
        pick -= c.weight;
        if (pick <= 0) {
          chosen = c.next;
          break;
        }
      }

      const key = cur < chosen ? `${cur}:${chosen}` : `${chosen}:${cur}`;
      usedEdgeKeys.add(key);
      usedAngles[cur]!.push(edgeAngle(pts[cur]!, pts[chosen]!));
      usedAngles[chosen]!.push(edgeAngle(pts[chosen]!, pts[cur]!));
      visitedVerts.add(chosen);
      trail.push(chosen);
    }

    if (usedEdgeKeys.size >= minEdges && visitedVerts.size >= minVerts) {
      const built = compileTrail(
        `euler_t${difficulty}_${tmpl.name}_${Math.abs(seed)}_${attempt}`,
        difficulty,
        pts,
        trail
      );
      if (built) return built;
    }
  }

  // Deterministic guaranteed fallback per tier
  if (difficulty === 1) {
    const pts = transformPts(CONSTELLATIONS[1]!.pts, rng);
    return compileTrail(`euler_t1_fallback_${Math.abs(seed)}`, 1, pts, [0, 1, 2, 3, 0, 4]) ?? CLASSIC_M_PUZZLE;
  }
  const pts = transformPts(CONSTELLATIONS[0]!.pts, rng);
  return compileTrail(`euler_t${difficulty}_fallback_${Math.abs(seed)}`, difficulty, pts, HAUS_FALLBACK_TRAIL) ?? CLASSIC_M_PUZZLE;
}

/** Independent structural & geometric validator for any `EulerPuzzle`. */
export function verifyEulerPuzzle(puzzle: EulerPuzzle): boolean {
  const n = puzzle.vertices.length;
  const m = puzzle.edges.length;
  if (n < 3 || m < 3) return false;
  if (puzzle.canonicalTrail.length !== m + 1 || puzzle.canonicalEdges.length !== m) return false;

  // 1. Bounds & minimum ergonomic vertex spacing (48 mm)
  for (let i = 0; i < n; i++) {
    const [x, y] = puzzle.vertices[i]!;
    if (Math.abs(x) > 0.105 || Math.abs(y) > 0.105) return false;
    for (let j = i + 1; j < n; j++) {
      const [bx, by] = puzzle.vertices[j]!;
      if (Math.hypot(x - bx, y - by) < 0.048) return false;
    }
  }

  // 2. Simple graph, non-collinearity clearance, degrees, and connectivity
  const edgeKeys = new Set<string>();
  const adj: number[][] = Array.from({ length: n }, () => []);
  const deg = new Array<number>(n).fill(0);
  for (const e of puzzle.edges) {
    if (e.a < 0 || e.b < 0 || e.a >= n || e.b >= n || e.a >= e.b) return false;
    const key = `${e.a}:${e.b}`;
    if (edgeKeys.has(key)) return false;
    edgeKeys.add(key);
    adj[e.a]!.push(e.b);
    adj[e.b]!.push(e.a);
    deg[e.a]!++;
    deg[e.b]!++;

    const va = puzzle.vertices[e.a]!;
    const vb = puzzle.vertices[e.b]!;
    for (let k = 0; k < n; k++) {
      if (k === e.a || k === e.b) continue;
      const vk = puzzle.vertices[k]!;
      if (pointSegDist(vk[0], vk[1], va[0], va[1], vb[0], vb[1]) < 0.015) return false;
    }
  }

  // Connectedness BFS
  const seen = new Set<number>([0]);
  const q = [0];
  while (q.length > 0) {
    const u = q.shift()!;
    for (const v of adj[u]!) {
      if (!seen.has(v)) {
        seen.add(v);
        q.push(v);
      }
    }
  }
  if (seen.size !== n) return false;

  // Eulerian degree parity check
  const odd = deg.filter((d) => d % 2 === 1).length;
  if (odd !== 0 && odd !== 2) return false;

  // Verify canonical trail uses every edge exactly once
  const traversed = new Set<number>();
  for (let i = 0; i < m; i++) {
    const ei = puzzle.canonicalEdges[i]!;
    const e = puzzle.edges[ei];
    if (!e || traversed.has(ei)) return false;
    const u = puzzle.canonicalTrail[i]!;
    const v = puzzle.canonicalTrail[i + 1]!;
    if (!((e.a === u && e.b === v) || (e.a === v && e.b === u))) return false;
    traversed.add(ei);
  }
  return traversed.size === m;
}
