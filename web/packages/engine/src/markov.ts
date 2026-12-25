import { nontrivialSccs, type AutomatonGraph } from "./automaton.js";

export interface SparseMarkovPolicy {
  /** Maps local index 0..k-1 to underlying state index (or product state index). */
  readonly comp: readonly number[];
  /** Local outgoing neighbor indices (0..k-1). */
  readonly nbrs: readonly (readonly number[])[];
  /** Row-stochastic transition probabilities aligned with `nbrs`. */
  readonly probs: readonly (readonly number[])[];
  /** Perron eigenvalue of the generating matrix B. */
  readonly lambda: number;
  /** Exact Shannon entropy rate H(P) in bits/step (for beta = 0, equals log2(lambda)). */
  readonly entropyBits: number;
}

export interface BoundedWindingPolicy {
  readonly wMax: number;
  /** Product states `(baseStateIdx, winding)` in the dominant SCC. */
  readonly prodStates: readonly (readonly [number, number])[];
  /** Local outgoing neighbor indices in `0..prodStates.length-1`. */
  readonly nbrs: readonly (readonly number[])[];
  /** Row-stochastic transition probabilities aligned with `nbrs`. */
  readonly probs: readonly (readonly number[])[];
  readonly lambda: number;
  readonly entropyBits: number;
}

/**
 * Solve exact Perron right eigenvector & tilted Markov transition probabilities
 * on a strongly connected sparse graph using damped power iteration:
 *   w_{t+1} = 0.5 * w_t + 0.5 * B w_t
 * The positive diagonal breaks period-2 bipartiteness cleanly with O(|E|) cost/iter.
 */
export function solveSparsePerronPolicy(
  localNbrs: readonly (readonly number[])[],
  localWeights: readonly (readonly number[])[],
  maxIter = 4000,
  tol = 1e-12
): { lambda: number; probs: number[][]; entropyBits: number } {
  const k = localNbrs.length;
  if (k === 0) return { lambda: 0, probs: [], entropyBits: 0 };

  let w = new Float64Array(k).fill(1.0);
  let wNext = new Float64Array(k);
  let lam = 0;

  // Estimate row-sum upper bound for clean damping scalar alpha = maxRowSum
  let maxRowSum = 1.0;
  for (let i = 0; i < k; i++) {
    let s = 0;
    const ws = localWeights[i]!;
    for (let e = 0; e < ws.length; e++) s += ws[e]!;
    if (s > maxRowSum) maxRowSum = s;
  }
  const shift = maxRowSum;

  for (let it = 0; it < maxIter; it++) {
    let maxVal = 0;
    for (let i = 0; i < k; i++) {
      let acc = shift * w[i]!;
      const ns = localNbrs[i]!;
      const ws = localWeights[i]!;
      for (let e = 0; e < ns.length; e++) {
        acc += ws[e]! * w[ns[e]!]!;
      }
      wNext[i] = acc;
      if (acc > maxVal) maxVal = acc;
    }
    if (maxVal <= 0) break;

    let diff = 0;
    for (let i = 0; i < k; i++) {
      const nv = wNext[i]! / maxVal;
      const d = Math.abs(nv - w[i]!);
      if (d > diff) diff = d;
      w[i] = nv;
    }
    lam = maxVal - shift;
    if (diff < tol) break;
  }

  // Exact tilted transition probabilities P_{ij} = B_{ij} w_j / (lam * w_i)
  const probs: number[][] = Array.from({ length: k }, () => []);
  for (let i = 0; i < k; i++) {
    const ns = localNbrs[i]!;
    const ws = localWeights[i]!;
    const row = probs[i]!;
    let rowSum = 0;
    for (let e = 0; e < ns.length; e++) {
      const val = ws[e]! * w[ns[e]!]!;
      row.push(val);
      rowSum += val;
    }
    if (rowSum > 0) {
      for (let e = 0; e < row.length; e++) row[e] = row[e]! / rowSum;
    }
  }

  // Stationary distribution pi via damped left power iteration for exact entropy rate
  const pi = new Float64Array(k).fill(1.0 / k);
  const piNext = new Float64Array(k);
  for (let it = 0; it < 2000; it++) {
    piNext.fill(0);
    for (let i = 0; i < k; i++) {
      const p = pi[i]!;
      piNext[i] = piNext[i]! + 0.5 * p;
      const ns = localNbrs[i]!;
      const ps = probs[i]!;
      for (let e = 0; e < ns.length; e++) {
        piNext[ns[e]!] = piNext[ns[e]!]! + 0.5 * p * ps[e]!;
      }
    }
    let diff = 0;
    for (let i = 0; i < k; i++) {
      const d = Math.abs(piNext[i]! - pi[i]!);
      if (d > diff) diff = d;
      pi[i] = piNext[i]!;
    }
    if (diff < 1e-11) break;
  }

  let hBits = 0;
  for (let i = 0; i < k; i++) {
    const p = pi[i]!;
    const ps = probs[i]!;
    for (let e = 0; e < ps.length; e++) {
      const pij = ps[e]!;
      if (pij > 1e-15) hBits -= p * pij * Math.log2(pij);
    }
  }

  return { lambda: lam, probs, entropyBits: Math.max(0, hBits) };
}

/**
 * Build the exact Parry (beta = 0) or straightness-tilted (beta != 0) Markov policy
 * on the given SCC `comp` of `graph`. Straightness reward R(u -> v) = 1 if turn(v) == 0 else 0.
 */
export function buildTiltedPolicy(
  graph: AutomatonGraph,
  comp: readonly number[],
  beta = 0.0
): SparseMarkovPolicy {
  const k = comp.length;
  const idxMap = new Map<number, number>();
  for (let i = 0; i < k; i++) idxMap.set(comp[i]!, i);

  const expBeta = Math.exp(beta);
  const localNbrs: number[][] = Array.from({ length: k }, () => []);
  const localWeights: number[][] = Array.from({ length: k }, () => []);

  for (let i = 0; i < k; i++) {
    const u = comp[i]!;
    for (const v of graph.adj[u]!) {
      const j = idxMap.get(v);
      if (j !== undefined) {
        localNbrs[i]!.push(j);
        const w = beta === 0 ? 1.0 : graph.turns[v] === 0 ? expBeta : 1.0;
        localWeights[i]!.push(w);
      }
    }
  }

  const solved = solveSparsePerronPolicy(localNbrs, localWeights);
  return {
    comp,
    nbrs: localNbrs,
    probs: solved.probs,
    lambda: solved.lambda,
    entropyBits: solved.entropyBits,
  };
}

/**
 * Build the exact winding-bounded product automaton G^{(wMax)} on `comp` and solve
 * its dominant SCC with Parry (beta = 0) or straightness-tilted (beta != 0) weights.
 * Returns null if no infinite walk stays within |W(t)| <= wMax (e.g., G_4).
 */
export function buildBoundedWindingPolicy(
  graph: AutomatonGraph,
  comp: readonly number[],
  wMax: number,
  beta = 0.0
): BoundedWindingPolicy | null {
  if (comp.length === 0 || wMax < 1) return null;
  const compSet = new Set(comp);
  const wSpan = 2 * wMax + 1;
  const compPos = new Map<number, number>();
  for (let i = 0; i < comp.length; i++) compPos.set(comp[i]!, i);

  const totalProd = comp.length * wSpan;
  const prodAdj: number[][] = Array.from({ length: totalProd }, () => []);

  for (let ci = 0; ci < comp.length; ci++) {
    const u = comp[ci]!;
    const out = graph.adj[u]!;
    for (let wi = 0; wi < wSpan; wi++) {
      const w = wi - wMax;
      const pIdx = ci * wSpan + wi;
      const nbrs = prodAdj[pIdx]!;
      for (const v of out) {
        if (!compSet.has(v)) continue;
        const nw = w + graph.turns[v]!;
        if (nw >= -wMax && nw <= wMax) {
          const cj = compPos.get(v)!;
          nbrs.push(cj * wSpan + (nw + wMax));
        }
      }
    }
  }

  const sccs = nontrivialSccs(prodAdj);
  if (sccs.length === 0) return null;
  const dom = sccs[0]!;
  const k = dom.length;
  const domMap = new Map<number, number>();
  for (let i = 0; i < k; i++) domMap.set(dom[i]!, i);

  const prodStates: [number, number][] = [];
  const localNbrs: number[][] = Array.from({ length: k }, () => []);
  const localWeights: number[][] = Array.from({ length: k }, () => []);
  const expBeta = Math.exp(beta);

  for (let i = 0; i < k; i++) {
    const pIdx = dom[i]!;
    const ci = Math.floor(pIdx / wSpan);
    const w = (pIdx % wSpan) - wMax;
    prodStates.push([comp[ci]!, w]);

    for (const qIdx of prodAdj[pIdx]!) {
      const j = domMap.get(qIdx);
      if (j !== undefined) {
        const cj = Math.floor(qIdx / wSpan);
        const vState = comp[cj]!;
        localNbrs[i]!.push(j);
        localWeights[i]!.push(beta === 0 ? 1.0 : graph.turns[vState] === 0 ? expBeta : 1.0);
      }
    }
  }

  const solved = solveSparsePerronPolicy(localNbrs, localWeights);
  return {
    wMax,
    prodStates,
    nbrs: localNbrs,
    probs: solved.probs,
    lambda: solved.lambda,
    entropyBits: solved.entropyBits,
  };
}
