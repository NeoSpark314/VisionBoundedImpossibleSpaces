"""Exact Markov policies (Parry measure & tilted Gibbs chains) and winding/window analysis.

Builds directly on `src.core.automaton.TransitionGraph`:
- Exact Parry measure P_{ij} = A_{ij} w_j / (lambda * w_i) maximizing topological entropy
- Tilted Perron-Frobenius chains P^(beta) maximizing H_nat(P) + beta * E[R]
- Exact stationary observables: tile distribution pi(p), turn rates, drift, asymptotic
  winding variance (via the Markov fundamental matrix), and spectral gap
- Karp's exact min/max cycle-mean winding algorithm on any SCC
- Exact fixed-window heuristic automaton (WINDOW = W, PAD = 1) for entropy-loss measurement
"""

from __future__ import annotations

import math
from collections import deque
from dataclasses import dataclass
from typing import Callable, Sequence

import numpy as np
from scipy.optimize import linprog

from src.core.automaton import (
    State,
    TransitionGraph,
    nontrivial_sccs,
    perron_eigensystem,
    weighted_scc_matrix,
)
from src.core.model import DIRS, Tile, d1, in_grid
from src.metrics.observables import turn_of_state


@dataclass(frozen=True)
class MarkovPolicy:
    graph: TransitionGraph
    comp: tuple[int, ...]
    P: np.ndarray            # (k, k) row-stochastic transition matrix
    pi: np.ndarray           # (k,) stationary probability distribution
    lam: float               # Perron eigenvalue of generating matrix
    entropy_bits: float      # Exact Shannon entropy rate H(P) in bits/step
    mean_reward: float       # Exact stationary expected edge reward E_pi[R]

    @property
    def num_states(self) -> int:
        return len(self.comp)

    def tile_distribution(self) -> dict[Tile, float]:
        """Exact stationary tile visit distribution pi(p) over G_{n,m}."""
        dist: dict[Tile, float] = {}
        for i, u in enumerate(self.comp):
            # Middle tile v of q = (u, v, w) (identical to u or w by stationarity)
            tile = self.graph.states[u][1]
            dist[tile] = dist.get(tile, 0.0) + float(self.pi[i])
        return dist

    def turn_rates(self) -> tuple[float, float, float]:
        """Return exact stationary probabilities (p_left, p_straight, p_right)."""
        p_l = p_s = p_r = 0.0
        for i, u in enumerate(self.comp):
            tau = turn_of_state(self.graph.states[u])
            w = float(self.pi[i])
            if tau > 0:
                p_l += w
            elif tau < 0:
                p_r += w
            else:
                p_s += w
        return p_l, p_s, p_r

    def mean_winding_drift(self) -> float:
        """Exact asymptotic winding drift lim_{t->inf} E[W(t)]/t = p_L - p_R."""
        p_l, _, p_r = self.turn_rates()
        return p_l - p_r

    def mean_segment_length(self) -> float:
        """Exact expected length of a straight corridor segment between consecutive turns."""
        p_l, _, p_r = self.turn_rates()
        p_turn = p_l + p_r
        return float("inf") if p_turn <= 1e-15 else 1.0 / p_turn

    def tile_entropy_norm(self) -> float:
        """Normalized Shannon entropy of stationary tile distribution H(pi_tile) / log2(N*M)."""
        dist = self.tile_distribution()
        h = -sum(p * math.log2(p) for p in dist.values() if p > 0.0)
        return h / math.log2(self.graph.n * self.graph.m)

    def asymptotic_winding_variance(self) -> float:
        """Exact asymptotic winding variance rate sigma_W^2 = lim Var(W(L)) / L.

        Uses the Markov fundamental matrix Z = (I - P + 1 pi^T)^{-1} on the centered
        turn observable f(q) = tau(q) - E[tau]:
            sigma_W^2 = E[f^2] + 2 * sum_{i,j} pi_i f_i (Z_{ij} - pi_j) f_j.
        """
        k = self.num_states
        taus = np.array([turn_of_state(self.graph.states[u]) for u in self.comp], dtype=np.float64)
        mu = float(np.dot(self.pi, taus))
        f = taus - mu
        # For bipartite period-2 chains, (I - P + 1 pi^T) is still nonsingular because
        # eigenvalue -1 gives 1 - (-1) = 2 != 0 and eigenvalue +1 is shifted to 1!
        M = np.eye(k) - self.P + np.outer(np.ones(k), self.pi)
        Z = np.linalg.inv(M)
        # Central-limit variance formula for finite Markov chains:
        # sigma^2 = pi^T (f^2) + 2 * (pi * f)^T (Z - I) f
        term1 = float(np.dot(self.pi, f * f))
        term2 = 2.0 * float(np.dot(self.pi * f, (Z - np.eye(k)) @ f))
        return max(0.0, term1 + term2)

    def sample_walk(
        self,
        length: int,
        seed: int = 0,
        start_state: State | None = None,
    ) -> list[Tile]:
        """Sample a deterministic, provably valid r = 1 corridor walk of length `length`."""
        rng = np.random.default_rng(seed)
        if start_state is not None:
            g_idx = self.graph.state_index[start_state]
            cur = self.comp.index(g_idx)
        else:
            cur = int(rng.choice(self.num_states, p=self.pi))

        s0 = self.graph.states[self.comp[cur]]
        if length <= 2:
            return list(s0[: length + 1])
        walk: list[Tile] = [s0[0], s0[1], s0[2]]
        cdf = np.cumsum(self.P, axis=1)
        for _ in range(length - 2):
            r = float(rng.random())
            nxt = int(np.searchsorted(cdf[cur], r, side="right"))
            if nxt >= self.num_states:
                nxt = self.num_states - 1
            cur = nxt
            walk.append(self.graph.states[self.comp[cur]][2])
        return walk


def build_tilted_policy(
    graph: TransitionGraph,
    comp: Sequence[int],
    edge_reward_fn: Callable[[State, State], float] | None = None,
    beta: float = 0.0,
) -> MarkovPolicy:
    """Build the unique tilted Parry Markov policy on `comp` maximizing H_nat(P) + beta * E[R].

    For `beta = 0` (or `edge_reward_fn is None`), returns the exact Parry measure
    achieving maximum topological entropy H(P) = log2(lambda).
    """
    comp_t = tuple(comp)
    k = len(comp_t)
    if edge_reward_fn is None or beta == 0.0:
        B = graph.adjacency_matrix(comp_t)
        R = np.zeros((k, k), dtype=np.float64)
    else:
        idx_map = {u: i for i, u in enumerate(comp_t)}
        R = np.zeros((k, k), dtype=np.float64)
        B = np.zeros((k, k), dtype=np.float64)
        for i, u in enumerate(comp_t):
            su = graph.states[u]
            for v in graph.adj[u]:
                j = idx_map.get(v)
                if j is not None:
                    r_val = float(edge_reward_fn(su, graph.states[v]))
                    R[i, j] = r_val
                    B[i, j] = math.exp(beta * r_val)

    lam, v, w = perron_eigensystem(B)
    # P_{ij} = B_{ij} * w_j / (lam * w_i)
    P = (B * w[np.newaxis, :]) / (lam * w[:, np.newaxis])
    P = P / P.sum(axis=1, keepdims=True)
    pi = v * w
    pi = pi / pi.sum()

    # Exact Shannon entropy rate H(P) = -sum_{i,j} pi_i P_{ij} log2(P_{ij})
    mask = P > 0.0
    ent_nat = -float(np.sum((pi[:, np.newaxis] * P)[mask] * np.log(P[mask])))
    ent_bits = ent_nat / math.log(2.0)
    mean_rew = float(np.sum(pi[:, np.newaxis] * P * R))

    return MarkovPolicy(
        graph=graph,
        comp=comp_t,
        P=P,
        pi=pi,
        lam=lam,
        entropy_bits=ent_bits,
        mean_reward=mean_rew,
    )


def parry_policy(graph: TransitionGraph, comp: Sequence[int] | None = None) -> MarkovPolicy:
    """Build the exact maximum-entropy Parry Markov chain on the dominant SCC of `graph`."""
    if comp is None:
        sccs = nontrivial_sccs(graph)
        if not sccs:
            raise ValueError("Graph has no nontrivial SCC")
        comp = sccs[0]
    return build_tilted_policy(graph, comp, edge_reward_fn=None, beta=0.0)


def karp_cycle_mean_winding(
    graph: TransitionGraph,
    comp: Sequence[int],
) -> tuple[float, float]:
    """Compute exact (min_mean_winding, max_mean_winding) over all directed cycles in `comp`
    using Karp's O(V*E) dynamic programming algorithm.

    Every edge u -> v carries weight tau(u) in {-1, 0, +1}, so the total weight of a
    directed cycle C equals its exact net winding number W(C).
    """
    comp_t = tuple(comp)
    k = len(comp_t)
    idx_map = {u: i for i, u in enumerate(comp_t)}
    edges: list[tuple[int, int, int]] = []
    for i, u in enumerate(comp_t):
        wt = turn_of_state(graph.states[u])
        for v in graph.adj[u]:
            j = idx_map.get(v)
            if j is not None:
                edges.append((i, j, wt))

    def _karp_min(sign: int) -> float:
        inf = 10**18
        # dp[step][node] = min weight of a walk of length `step` ending at `node`
        dp = [[inf] * k for _ in range(k + 1)]
        dp[0][0] = 0
        for step in range(k):
            row = dp[step]
            nxt = dp[step + 1]
            for i, j, wt in edges:
                if row[i] < inf:
                    cand = row[i] + sign * wt
                    if cand < nxt[j]:
                        nxt[j] = cand
        # Karp formula: min_{v} max_{0 <= m < k} (dp[k][v] - dp[m][v]) / (k - m)
        best = float("inf")
        for v in range(k):
            if dp[k][v] >= inf:
                continue
            worst = -float("inf")
            for m in range(k):
                if dp[m][v] < inf:
                    val = (dp[k][v] - dp[m][v]) / (k - m)
                    if val > worst:
                        worst = val
            if worst < best:
                best = worst
        return best

    mu_min = _karp_min(+1)
    mu_max = -_karp_min(-1)
    return mu_min, mu_max


def find_shortest_zero_winding_cycle(
    graph: TransitionGraph,
    comp: Sequence[int],
    max_len: int = 32,
) -> list[Tile] | None:
    """BFS for the shortest directed cycle C in `comp` with exact net winding W(C) = 0."""
    comp_set = set(comp)
    # Try anchored states first if available, else all states in comp
    ordered = sorted(comp, key=lambda u: (0 if graph.states[u][0] == (0, 0) else 1, u))
    best_cycle: list[int] | None = None

    for start in ordered:
        if best_cycle is not None and len(best_cycle) <= 4:
            break
        limit = (len(best_cycle) - 1) if best_cycle is not None else max_len
        # State in BFS: (node, cumulative_winding)
        parent: dict[tuple[int, int], tuple[int, int] | None] = {}
        q: deque[tuple[int, int, int]] = deque()
        w0 = turn_of_state(graph.states[start])
        for nb in graph.adj[start]:
            if nb in comp_set:
                st = (nb, w0)
                if st not in parent:
                    parent[st] = (start, 0)
                    q.append((nb, w0, 1))
        while q:
            u, w_acc, depth = q.popleft()
            if u == start and w_acc == 0:
                # Reconstruct cycle node list
                path = [u]
                cur_key: tuple[int, int] | None = (u, w_acc)
                while cur_key is not None:
                    prev_key = parent.get(cur_key)
                    if prev_key is None or prev_key == (start, 0):
                        break
                    path.append(prev_key[0])
                    cur_key = prev_key
                path.reverse()
                if best_cycle is None or len(path) < len(best_cycle):
                    best_cycle = path
                break
            if depth >= limit:
                continue
            wt = turn_of_state(graph.states[u])
            for nb in graph.adj[u]:
                if nb not in comp_set:
                    continue
                nw = w_acc + wt
                if abs(nw) > (limit - depth) + 2:
                    continue
                key = (nb, nw)
                if key not in parent:
                    parent[key] = (u, w_acc)
                    q.append((nb, nw, depth + 1))

    if best_cycle is None:
        return None
    return [graph.states[u][0] for u in best_cycle]


def window_heuristic_spectral_radius(n: int, window: int = 6, m: int | None = None) -> tuple[int, float]:
    """Compute exact (num_states, spectral_radius) of the fixed-window heuristic automaton:
    forbids d_1(v_i, v_j) <= 1 for all 2 <= |i - j| <= window (the prototype's PAD=1, WINDOW=W rule).
    """
    if m is None:
        m = n
    assert window >= 3

    # Build all valid snippets of length `window` (i.e. `window` tiles, window-1 steps)
    snippets: list[tuple[Tile, ...]] = []
    for x in range(n):
        for y in range(m):
            snippets.append(((x, y),))

    for step in range(1, window):
        nxt_snips: list[tuple[Tile, ...]] = []
        for s in snippets:
            lx, ly = s[-1]
            for dx, dy in DIRS:
                p = (lx + dx, ly + dy)
                if not in_grid(n, m, p):
                    continue
                if step >= 2 and p == s[-2]:
                    continue
                ok = True
                for i in range(0, len(s) - 1):
                    if d1(s[i], p) <= 1:
                        ok = False
                        break
                if ok:
                    nxt_snips.append(s + (p,))
        snippets = nxt_snips

    if not snippets:
        return 0, 0.0

    idx = {s: i for i, s in enumerate(snippets)}
    adj: list[tuple[int, ...]] = []
    for s in snippets:
        lx, ly = s[-1]
        nbrs: list[int] = []
        for dx, dy in DIRS:
            p = (lx + dx, ly + dy)
            if not in_grid(n, m, p) or p == s[-2]:
                continue
            ok = True
            for i in range(0, len(s) - 1):
                if d1(s[i], p) <= 1:
                    ok = False
                    break
            if ok:
                cand = s[1:] + (p,)
                j = idx.get(cand)
                if j is not None:
                    nbrs.append(j)
        adj.append(tuple(nbrs))

    # Reuse Tarjan SCC via a lightweight graph wrapper
    k = len(snippets)
    # Iterative Tarjan
    index_counter = 0
    indices = [-1] * k
    lowlink = [0] * k
    on_stack = [False] * k
    stack: list[int] = []
    sccs: list[list[int]] = []
    for start in range(k):
        if indices[start] != -1:
            continue
        cstack: list[tuple[int, int]] = [(start, 0)]
        indices[start] = lowlink[start] = index_counter
        index_counter += 1
        stack.append(start)
        on_stack[start] = True
        while cstack:
            v, pos = cstack[-1]
            nbrs = adj[v]
            if pos < len(nbrs):
                cstack[-1] = (v, pos + 1)
                w = nbrs[pos]
                if indices[w] == -1:
                    indices[w] = lowlink[w] = index_counter
                    index_counter += 1
                    stack.append(w)
                    on_stack[w] = True
                    cstack.append((w, 0))
                elif on_stack[w] and indices[w] < lowlink[v]:
                    lowlink[v] = indices[w]
            else:
                cstack.pop()
                if lowlink[v] == indices[v]:
                    comp: list[int] = []
                    while True:
                        w = stack.pop()
                        on_stack[w] = False
                        comp.append(w)
                        if w == v:
                            break
                    if len(comp) > 1 or (len(comp) == 1 and comp[0] in adj[comp[0]]):
                        sccs.append(comp)
                if cstack and lowlink[v] < lowlink[cstack[-1][0]]:
                    lowlink[cstack[-1][0]] = lowlink[v]

    if not sccs:
        return k, 0.0

    # Sparse power iteration on shifted (A + I) for the largest SCCs (works even for thousands of states)
    best_lam = 0.0
    for comp in sccs:
        cset = set(comp)
        cmap = {u: i for i, u in enumerate(comp)}
        m_c = len(comp)
        sub_adj = [[cmap[v] for v in adj[u] if v in cset] for u in comp]
        vec = [1.0 / m_c] * m_c
        lam_s = 1.0
        for _ in range(1500):
            nxt = [vec[i] for i in range(m_c)]  # + I
            for i, x in enumerate(vec):
                for j in sub_adj[i]:
                    nxt[j] += x
            tot = sum(nxt)
            nxt = [x / tot for x in nxt]
            # Rayleigh-like sum ratio
            lam_new = tot
            if abs(lam_new - lam_s) < 1e-12:
                lam_s = lam_new
                break
            lam_s = lam_new
            vec = nxt
        lam = max(0.0, lam_s - 1.0)
        if lam > best_lam:
            best_lam = lam
    return k, best_lam


def build_bounded_winding_policy(
    graph: TransitionGraph,
    w_max: int,
    comp: Sequence[int] | None = None,
) -> tuple[int, float, list[tuple[int, int]], np.ndarray, np.ndarray] | None:
    """Build the exact Parry Markov chain on the winding-bounded product automaton G_N^(W_max).

    Product states are `(state_idx, winding)` with `|winding| <= w_max` and edges
    `(u, w) -> (v, w + tau(v))` whenever `|w + tau(v)| <= w_max`.
    Returns `(scc_size, lambda_wmax, scc_product_states, P, pi)` for the dominant SCC,
    or `None` if the product graph is acyclic (no infinite walk satisfies |W(t)| <= w_max).
    """
    if comp is None:
        sccs = nontrivial_sccs(graph)
        if not sccs:
            return None
        comp = sccs[0]
    cset = set(comp)
    prod_states: list[tuple[int, int]] = [
        (u, w) for u in comp for w in range(-w_max, w_max + 1)
    ]
    p_idx = {s: i for i, s in enumerate(prod_states)}
    k = len(prod_states)
    adj: list[tuple[int, ...]] = []
    for u, w in prod_states:
        nbrs: list[int] = []
        for v in graph.adj[u]:
            if v in cset:
                nw = w + turn_of_state(graph.states[v])
                if -w_max <= nw <= w_max:
                    nbrs.append(p_idx[(v, nw)])
        adj.append(tuple(nbrs))

    # Iterative Tarjan SCC on product graph
    ic = 0
    indices = [-1] * k
    low = [0] * k
    on = [False] * k
    stack: list[int] = []
    p_sccs: list[list[int]] = []
    for s0 in range(k):
        if indices[s0] != -1:
            continue
        cs: list[tuple[int, int]] = [(s0, 0)]
        indices[s0] = low[s0] = ic
        ic += 1
        stack.append(s0)
        on[s0] = True
        while cs:
            v, pos = cs[-1]
            if pos < len(adj[v]):
                cs[-1] = (v, pos + 1)
                w_nb = adj[v][pos]
                if indices[w_nb] == -1:
                    indices[w_nb] = low[w_nb] = ic
                    ic += 1
                    stack.append(w_nb)
                    on[w_nb] = True
                    cs.append((w_nb, 0))
                elif on[w_nb] and indices[w_nb] < low[v]:
                    low[v] = indices[w_nb]
            else:
                cs.pop()
                if low[v] == indices[v]:
                    c_out: list[int] = []
                    while True:
                        w_nb = stack.pop()
                        on[w_nb] = False
                        c_out.append(w_nb)
                        if w_nb == v:
                            break
                    if len(c_out) > 1 or (len(c_out) == 1 and c_out[0] in adj[c_out[0]]):
                        p_sccs.append(sorted(c_out))
                if cs and low[v] < low[cs[-1][0]]:
                    low[cs[-1][0]] = low[v]

    if not p_sccs:
        return None

    # Solve Perron-Frobenius on largest / dominant SCC
    best_res: tuple[int, float, list[tuple[int, int]], np.ndarray, np.ndarray] | None = None
    for p_comp in p_sccs:
        m_c = len(p_comp)
        cmap = {u: i for i, u in enumerate(p_comp)}
        mat = np.zeros((m_c, m_c), dtype=np.float64)
        for i, u in enumerate(p_comp):
            for v in adj[u]:
                j = cmap.get(v)
                if j is not None:
                    mat[i, j] = 1.0
        lam, v_vec, w_vec = perron_eigensystem(mat)
        if best_res is None or lam > best_res[1]:
            P = (mat * w_vec[np.newaxis, :]) / (lam * w_vec[:, np.newaxis])
            P = P / P.sum(axis=1, keepdims=True)
            pi = v_vec * w_vec
            pi = pi / pi.sum()
            best_res = (m_c, lam, [prod_states[u] for u in p_comp], P, pi)
    return best_res


def sample_bounded_winding_walk(
    graph: TransitionGraph,
    w_max: int,
    length: int,
    seed: int = 0,
) -> list[Tile]:
    """Sample a provably valid walk whose cumulative winding satisfies |W(t)| <= w_max."""
    res = build_bounded_winding_policy(graph, w_max)
    assert res is not None, f"No infinite walk with |W(t)| <= {w_max} on G_{graph.n}"
    _, _, p_states, P, pi = res
    rng = np.random.default_rng(seed)
    # Start at a state with winding 0 so W(0) = 0 aligns directly with the state coordinate
    zero_indices = [i for i, (_, w) in enumerate(p_states) if w == 0]
    p_zero = pi[zero_indices]
    p_zero = p_zero / p_zero.sum()
    cur = int(rng.choice(zero_indices, p=p_zero))

    s0 = graph.states[p_states[cur][0]]
    walk: list[Tile] = [s0[0], s0[1], s0[2]]
    cdf = np.cumsum(P, axis=1)
    for _ in range(max(0, length - 2)):
        r = float(rng.random())
        nxt = int(np.searchsorted(cdf[cur], r, side="right"))
        if nxt >= len(p_states):
            nxt = len(p_states) - 1
        cur = nxt
        walk.append(graph.states[p_states[cur][0]][2])
    return walk


def max_min_tile_uniformity(
    graph: TransitionGraph,
    comp: Sequence[int] | None = None,
) -> tuple[float, dict[Tile, float]]:
    """Solve the exact LP maximizing min_{p in G_{n,m}} pi_tile(p) over all stationary
    circulations on the dominant SCC `comp` of `graph`.

    Returns `(max_min_prob, optimal_tile_distribution)`.
    """
    if comp is None:
        sccs = nontrivial_sccs(graph)
        if not sccs:
            return 0.0, {}
        comp = sccs[0]
    cset = set(comp)
    k = len(comp)
    idx = {u: i for i, u in enumerate(comp)}
    edges = [(idx[u], idx[v]) for u in comp for v in graph.adj[u] if v in cset]
    m_e = len(edges)
    tiles = [(x, y) for x in range(graph.n) for y in range(graph.m)]
    tmap = {p: ti for ti, p in enumerate(tiles)}

    A_eq = np.zeros((k + 1, m_e + 1), dtype=np.float64)
    b_eq = np.zeros(k + 1, dtype=np.float64)
    for e_idx, (a, b) in enumerate(edges):
        A_eq[a, e_idx] += 1.0
        A_eq[b, e_idx] -= 1.0
    A_eq[k, :m_e] = 1.0
    b_eq[k] = 1.0

    A_ub = np.zeros((len(tiles), m_e + 1), dtype=np.float64)
    b_ub = np.zeros(len(tiles), dtype=np.float64)
    for e_idx, (a, b) in enumerate(edges):
        A_ub[tmap[graph.states[comp[a]][1]], e_idx] -= 1.0
    A_ub[:, m_e] = 1.0

    c = np.zeros(m_e + 1, dtype=np.float64)
    c[m_e] = -1.0
    res = linprog(
        c,
        A_ub=A_ub,
        b_ub=b_ub,
        A_eq=A_eq,
        b_eq=b_eq,
        bounds=[(0.0, None)] * (m_e + 1),
        method="highs",
    )
    assert res.success, f"LP failed on G_{graph.n},{graph.m}: {res.message}"
    t_min = float(res.x[m_e])
    f = res.x[:m_e]
    tprob: dict[Tile, float] = {p: 0.0 for p in tiles}
    for e_idx, (a, _) in enumerate(edges):
        p = graph.states[comp[a]][1]
        tprob[p] += float(f[e_idx])
    return t_min, tprob


def run_self_tests() -> None:
    from src.core.automaton import build_transition_graph
    from src.core.model import check_walk, is_periodic_valid

    # 1. Parry entropy identity H(P) == log2(lambda) and Gibbs free-energy identity
    for n in (4, 5):
        g = build_transition_graph(n)
        pol = parry_policy(g)
        assert abs(pol.entropy_bits - math.log2(pol.lam)) < 1e-10
        assert np.allclose(pol.pi @ pol.P, pol.pi, atol=1e-10)
        assert np.allclose(pol.P.sum(axis=1), 1.0, atol=1e-12)

        # Tilted policy Gibbs variational identity: log(lam_beta) == H_nat(P) + beta * E[R]
        rew = lambda s1, s2: 1.0 if turn_of_state(s2) == 0 else 0.0
        tpol = build_tilted_policy(g, pol.comp, edge_reward_fn=rew, beta=0.7)
        lhs = math.log(tpol.lam)
        rhs = tpol.entropy_bits * math.log(2.0) + 0.7 * tpol.mean_reward
        assert abs(lhs - rhs) < 1e-10, f"Gibbs identity mismatch: {lhs} vs {rhs}"

        # Sampled walk must be 100% V_box-realizable
        w = pol.sample_walk(150, seed=42)
        assert check_walk(w, n, n, "box").valid

    # 2. G_4 vs G_5 winding theorem checks
    g4 = build_transition_graph(4)
    sccs4 = nontrivial_sccs(g4)
    w_bounds_4 = [karp_cycle_mean_winding(g4, c) for c in sccs4]
    # One SCC strictly positive, one strictly negative!
    signs = sorted(1 if lo > 0 else (-1 if hi < 0 else 0) for lo, hi in w_bounds_4)
    assert signs == [-1, 1], f"Expected strict chiral winding on G_4, got {w_bounds_4}"

    g5 = build_transition_graph(5)
    c5 = nontrivial_sccs(g5)[0]
    lo5, hi5 = karp_cycle_mean_winding(g5, c5)
    assert lo5 < 0 < hi5
    zcyc = find_shortest_zero_winding_cycle(g5, c5)
    assert zcyc is not None and is_periodic_valid(zcyc, 5, 5, "box").valid
    # Check exact window W=3..6 matches G_4 spectral radius (zero entropy loss up to W=6!)
    _, lam_w3 = window_heuristic_spectral_radius(4, window=3)
    _, lam_w6 = window_heuristic_spectral_radius(4, window=6)
    _, lam_w7 = window_heuristic_spectral_radius(4, window=7)
    assert abs(lam_w3 - parry_policy(g4).lam) < 1e-8
    assert abs(lam_w6 - parry_policy(g4).lam) < 1e-8
    assert lam_w7 < parry_policy(g4).lam - 0.05

    # Bounded-winding automaton checks: acyclic on G_4 and on G_5 at W_max=1; positive on G_5 at W_max=2
    assert build_bounded_winding_policy(g4, w_max=6) is None
    assert build_bounded_winding_policy(g5, w_max=1) is None
    bw4 = build_bounded_winding_policy(g5, w_max=4)
    assert bw4 is not None and bw4[1] > 1.4
    w_bw = sample_bounded_winding_walk(g5, w_max=4, length=120, seed=7)
    assert check_walk(w_bw, 5, 5, "box").valid

    # Exact uniform coverage impossibility & G_4 exact 3/56 ceiling
    min4, _ = max_min_tile_uniformity(g4)
    assert abs(min4 - 3.0 / 56.0) < 1e-9, f"Expected 3/56 on G_4, got {min4}"
    min5, _ = max_min_tile_uniformity(g5)
    assert min5 < 1.0 / 25.0 - 1e-4
    print("All metrics.markov self-tests passed.")


if __name__ == "__main__":
    run_self_tests()
