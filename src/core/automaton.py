"""Finite-state automaton (transition graph G_{N,M}) and transfer matrix A_N for r = 1.

By Lemma 3.4 and Corollary 3.5 (No-U-Turn Characterization), a corridor walk
gamma = (v_0, ..., v_L) in G_{N,M} is V_box-realizable (equivalently V_occ-realizable)
if and only if it satisfies (W1), (W2), and has no 3-step U-turn:
    d_1(v_k, v_{k+3}) > 1   for all 0 <= k <= L - 3.

Also provides NumPy-backed Perron-Frobenius eigensystem solvers (left/right eigenvectors
on any irreducible SCC, unweighted or edge-weighted) used by Paper 2 (`src/metrics/`).
"""

from __future__ import annotations

import math
from collections import deque
from dataclasses import dataclass
from typing import Callable, Sequence

import numpy as np

from src.core.model import DIRS, Tile, check_walk, d1, in_grid, is_periodic_valid
from src.core.search import enumerate_anchored

State = tuple[Tile, Tile, Tile]


@dataclass(frozen=True)
class TransitionGraph:
    n: int
    m: int
    states: tuple[State, ...]
    state_index: dict[State, int]
    adj: tuple[tuple[int, ...], ...]

    @property
    def num_states(self) -> int:
        return len(self.states)

    @property
    def num_edges(self) -> int:
        return sum(len(nbrs) for nbrs in self.adj)

    def anchored_indices(self) -> list[int]:
        return [i for i, s in enumerate(self.states) if s[0] == (0, 0)]

    def adjacency_matrix(self, comp: Sequence[int] | None = None) -> np.ndarray:
        """Return dense float64 adjacency matrix on all states or on a subset `comp`."""
        nodes = list(range(self.num_states)) if comp is None else list(comp)
        idx_map = {u: i for i, u in enumerate(nodes)}
        k = len(nodes)
        mat = np.zeros((k, k), dtype=np.float64)
        for i, u in enumerate(nodes):
            for v in self.adj[u]:
                j = idx_map.get(v)
                if j is not None:
                    mat[i, j] = 1.0
        return mat


def build_transition_graph(n: int, m: int | None = None) -> TransitionGraph:
    """Build the exact transition graph G_{n,m} on valid 3-tile corridor snippets."""
    if m is None:
        m = n
    states: list[State] = []
    for x in range(n):
        for y in range(m):
            u = (x, y)
            for dx1, dy1 in DIRS:
                v = (x + dx1, y + dy1)
                if not in_grid(n, m, v):
                    continue
                for dx2, dy2 in DIRS:
                    w = (v[0] + dx2, v[1] + dy2)
                    if not in_grid(n, m, w) or w == u:
                        continue
                    states.append((u, v, w))

    state_index = {s: i for i, s in enumerate(states)}
    adj_lists: list[tuple[int, ...]] = []
    for u, v, w in states:
        nbrs: list[int] = []
        for dx, dy in DIRS:
            z = (w[0] + dx, w[1] + dy)
            if not in_grid(n, m, z) or z == v or d1(u, z) <= 1:
                continue
            nbrs.append(state_index[(v, w, z)])
        adj_lists.append(tuple(nbrs))

    return TransitionGraph(
        n=n,
        m=m,
        states=tuple(states),
        state_index=state_index,
        adj=tuple(adj_lists),
    )


def count_anchored_walks(graph: TransitionGraph, max_len: int) -> list[int]:
    """Compute exact |W_{V_box}(N, L)| for L = 0..max_len via transfer matrix A_N."""
    if max_len < 0:
        return []
    counts = [1]
    if max_len == 0:
        return counts
    deg0 = sum(1 for dx, dy in DIRS if in_grid(graph.n, graph.m, (dx, dy)))
    counts.append(deg0)
    if max_len == 1:
        return counts

    vec = [0] * graph.num_states
    for idx in graph.anchored_indices():
        vec[idx] = 1
    counts.append(sum(vec))

    for _ in range(3, max_len + 1):
        nxt = [0] * graph.num_states
        for i, c in enumerate(vec):
            if c:
                for j in graph.adj[i]:
                    nxt[j] += c
        vec = nxt
        counts.append(sum(vec))
    return counts


def tarjan_scc(graph: TransitionGraph) -> list[list[int]]:
    """Return all strongly connected components of `graph` via iterative Tarjan's algorithm."""
    n = graph.num_states
    index_counter = 0
    indices = [-1] * n
    lowlink = [0] * n
    on_stack = [False] * n
    stack: list[int] = []
    sccs: list[list[int]] = []

    for start in range(n):
        if indices[start] != -1:
            continue
        call_stack: list[tuple[int, int]] = [(start, 0)]
        indices[start] = lowlink[start] = index_counter
        index_counter += 1
        stack.append(start)
        on_stack[start] = True

        while call_stack:
            v, edge_pos = call_stack[-1]
            nbrs = graph.adj[v]
            if edge_pos < len(nbrs):
                call_stack[-1] = (v, edge_pos + 1)
                w = nbrs[edge_pos]
                if indices[w] == -1:
                    indices[w] = lowlink[w] = index_counter
                    index_counter += 1
                    stack.append(w)
                    on_stack[w] = True
                    call_stack.append((w, 0))
                elif on_stack[w]:
                    if indices[w] < lowlink[v]:
                        lowlink[v] = indices[w]
            else:
                call_stack.pop()
                if lowlink[v] == indices[v]:
                    comp: list[int] = []
                    while True:
                        w = stack.pop()
                        on_stack[w] = False
                        comp.append(w)
                        if w == v:
                            break
                    sccs.append(comp)
                if call_stack:
                    parent = call_stack[-1][0]
                    if lowlink[v] < lowlink[parent]:
                        lowlink[parent] = lowlink[v]
    return sccs


def nontrivial_sccs(graph: TransitionGraph) -> list[list[int]]:
    """Return SCCs containing at least one directed edge, sorted largest-first."""
    res: list[list[int]] = []
    for comp in tarjan_scc(graph):
        if len(comp) > 1 or (len(comp) == 1 and comp[0] in graph.adj[comp[0]]):
            res.append(sorted(comp))
    res.sort(key=lambda c: (-len(c), c[0]))
    return res


def scc_period(graph: TransitionGraph, comp: Sequence[int]) -> int:
    """Compute the index of imprimitivity (period) of a strongly connected component."""
    comp_set = set(comp)
    start = comp[0]
    dist = {start: 0}
    q = deque([start])
    g = 0
    while q:
        u = q.popleft()
        for v in graph.adj[u]:
            if v not in comp_set:
                continue
            if v not in dist:
                dist[v] = dist[u] + 1
                q.append(v)
            else:
                g = math.gcd(g, abs(dist[u] + 1 - dist[v]))
    return g


def perron_eigensystem(
    mat: np.ndarray,
    tol: float = 1e-13,
    max_iters: int = 10_000,
) -> tuple[float, np.ndarray, np.ndarray]:
    """Compute the Perron-Frobenius eigenvalue and positive left/right eigenvectors of an
    irreducible non-negative matrix `mat` (normalized so v^T w = 1 and sum(w) = 1).

    Uses damped shift `mat + I` (which has strictly positive real dominant eigenvalue
    lambda + 1 with the exact same left/right eigenvectors, avoiding bipartite +/-lambda
    oscillation cleanly for any period p >= 1).
    """
    m = mat.shape[0]
    if m == 0:
        raise ValueError("Empty matrix")
    shifted = mat + np.eye(m, dtype=np.float64)

    # Right eigenvector: shifted @ w = (lam + 1) * w
    w = np.full(m, 1.0 / m, dtype=np.float64)
    lam_shift = 1.0
    for _ in range(max_iters):
        w_next = shifted @ w
        s = float(w_next.sum())
        if s <= 0.0:
            return 0.0, np.zeros(m), np.zeros(m)
        w_next /= s
        lam_next = float((shifted @ w_next).sum())
        if np.max(np.abs(w_next - w)) < tol and abs(lam_next - lam_shift) < tol:
            w = w_next
            lam_shift = lam_next
            break
        w = w_next
        lam_shift = lam_next

    # Left eigenvector: v^T @ shifted = (lam + 1) * v^T
    v = np.full(m, 1.0 / m, dtype=np.float64)
    shifted_t = shifted.T
    for _ in range(max_iters):
        v_next = shifted_t @ v
        s = float(v_next.sum())
        if s <= 0.0:
            return 0.0, np.zeros(m), np.zeros(m)
        v_next /= s
        if np.max(np.abs(v_next - v)) < tol:
            v = v_next
            break
        v = v_next

    lam = max(0.0, lam_shift - 1.0)
    # Normalize so v^T w = 1 (making pi = v * w a probability distribution)
    dot = float(np.dot(v, w))
    if dot > 0.0:
        v = v / dot
    return lam, v, w


def weighted_scc_matrix(
    graph: TransitionGraph,
    comp: Sequence[int],
    weight_fn: Callable[[State, State], float],
) -> np.ndarray:
    """Build dense weighted transition matrix M_{ij} = weight_fn(state_i, state_j) on `comp`."""
    idx_map = {u: i for i, u in enumerate(comp)}
    k = len(comp)
    mat = np.zeros((k, k), dtype=np.float64)
    for i, u in enumerate(comp):
        su = graph.states[u]
        for v in graph.adj[u]:
            j = idx_map.get(v)
            if j is not None:
                mat[i, j] = float(weight_fn(su, graph.states[v]))
    return mat


def spectral_radius(graph: TransitionGraph) -> float:
    """Compute the spectral radius lambda_N = rho(A_N) across all nontrivial SCCs."""
    nt = nontrivial_sccs(graph)
    if not nt:
        return 0.0
    best = 0.0
    for comp in nt:
        mat = graph.adjacency_matrix(comp)
        lam, _, _ = perron_eigensystem(mat)
        if lam > best:
            best = lam
    return best


def _shortest_return_via(
    graph: TransitionGraph,
    comp_set: set[int],
    start: int,
    first_step: int,
) -> list[int] | None:
    """BFS for the shortest first-return cycle start -> first_step -> ... -> start."""
    if first_step == start:
        return [start]
    parent: dict[int, int] = {first_step: start}
    q = deque([first_step])
    while q:
        u = q.popleft()
        for v in graph.adj[u]:
            if v == start:
                path = [u]
                cur = u
                while cur != start:
                    cur = parent[cur]
                    path.append(cur)
                path.reverse()
                return path
            if v in comp_set and v not in parent:
                parent[v] = u
                q.append(v)
    return None


def find_minimal_figure_eight(
    graph: TransitionGraph,
    preferred_start: State | None = None,
) -> tuple[State, list[Tile], list[Tile]] | None:
    """Find a minimal figure-eight (two distinct first-return cycles sharing a state)."""
    nt = nontrivial_sccs(graph)
    best: tuple[int, int, State, list[Tile], list[Tile]] | None = None

    for comp in nt:
        comp_set = set(comp)
        if preferred_start is not None:
            idx = graph.state_index.get(preferred_start)
            candidates = [idx] if idx is not None and idx in comp_set else []
        else:
            candidates = comp

        for st in candidates:
            nbrs = [v for v in graph.adj[st] if v in comp_set]
            if len(nbrs) < 2:
                continue
            cycles: list[list[int]] = []
            for nb in nbrs:
                cyc = _shortest_return_via(graph, comp_set, st, nb)
                if cyc is not None:
                    cycles.append(cyc)
            if len(cycles) >= 2:
                cycles.sort(key=len)
                c1, c2 = cycles[0], cycles[1]
                score = len(c1) + len(c2)
                tie = 0 if graph.states[st][0] == (0, 0) else 1
                key = (score, tie)
                if best is None or key < (best[0], best[1]):
                    t1 = [graph.states[i][0] for i in c1]
                    t2 = [graph.states[i][0] for i in c2]
                    best = (score, tie, graph.states[st], t1, t2)

    if best is None:
        return None
    return best[2], best[3], best[4]


def run_self_tests() -> None:
    """Cross-check transfer-matrix counts against brute-force search and verify G_4 figure-eight."""
    for n, max_l in ((2, 6), (3, 10), (4, 10)):
        g = build_transition_graph(n)
        tm_counts = count_anchored_walks(g, max_l)
        bf_box = enumerate_anchored(n, max_l, "box")
        bf_occ = enumerate_anchored(n, max_l, "occ")
        for L in range(max_l + 1):
            assert tm_counts[L] == len(bf_box[L]) == len(bf_occ[L]), (
                f"Count mismatch on G_{n}, L={L}: "
                f"TM={tm_counts[L]}, box={len(bf_box[L])}, occ={len(bf_occ[L])}"
            )

    g2 = build_transition_graph(2)
    assert g2.num_states == 8 and g2.num_edges == 0
    assert nontrivial_sccs(g2) == []
    assert count_anchored_walks(g2, 8) == [1, 2, 2, 0, 0, 0, 0, 0, 0]

    g3 = build_transition_graph(3)
    sccs3 = nontrivial_sccs(g3)
    assert [len(c) for c in sccs3] == [8, 8]
    counts3 = count_anchored_walks(g3, 20)
    assert counts3[:6] == [1, 2, 4, 6, 8, 2]
    assert all(c == 2 for c in counts3[5:])

    g4 = build_transition_graph(4)
    sccs4 = nontrivial_sccs(g4)
    assert [len(c) for c in sccs4] == [36, 36]
    # Verify chirality trapping (Paper 2 Thm 2.6(2)): every edge leaving either G_4 SCC
    # hits a dead end in at most 2 steps and can never re-enter either SCC.
    c0_set, c1_set = set(sccs4[0]), set(sccs4[1])
    for own, other in ((c0_set, c1_set), (c1_set, c0_set)):
        def _dead_depth(u: int, depth: int) -> int:
            assert u not in own and u not in other, "Leaked edge re-entered an SCC"
            best = depth
            for nxt in g4.adj[u]:
                best = max(best, _dead_depth(nxt, depth + 1))
            return best
        for u in own:
            for v in g4.adj[u]:
                if v not in own:
                    assert _dead_depth(v, 1) <= 2
    lam4 = spectral_radius(g4)
    assert abs(lam4**6 - lam4**5 - 1.0) < 1e-11, f"Unexpected lambda_4={lam4}"

    # Verify Perron left/right eigenvectors on G_4's SCC
    mat4 = g4.adjacency_matrix(sccs4[0])
    lam, v, w = perron_eigensystem(mat4)
    assert abs(lam - lam4) < 1e-11
    assert np.allclose(mat4 @ w, lam * w, atol=1e-10)
    assert np.allclose(v @ mat4, lam * v, atol=1e-10)
    assert abs(float(np.dot(v, w)) - 1.0) < 1e-11

    from src.core.examples import G4_FIG8_ALPHA, G4_FIG8_BETA, G4_FIG8_SHARED_STATE

    fig8 = find_minimal_figure_eight(g4, preferred_start=G4_FIG8_SHARED_STATE)
    assert fig8 is not None
    shared, alpha, beta = fig8
    assert shared == G4_FIG8_SHARED_STATE
    assert tuple(alpha) == G4_FIG8_ALPHA and tuple(beta) == G4_FIG8_BETA
    for name, seq in (
        ("aa", alpha + alpha),
        ("ab", alpha + beta),
        ("ba", beta + alpha),
        ("bb", beta + beta),
        ("abab", alpha + beta + alpha + beta),
    ):
        for mode in ("box", "occ"):
            res = check_walk(seq, 4, 4, mode)
            assert res.valid, f"Figure-eight sequence {name} failed under {mode}: {res}"
    for mode in ("box", "occ"):
        assert is_periodic_valid(alpha, 4, 4, mode).valid
        assert is_periodic_valid(beta, 4, 4, mode).valid


def main() -> None:
    run_self_tests()
    print("All core.automaton cross-checks and self-tests passed!\n")

    print(
        f"{'Grid':<6} | {'|V(G_N)|':>8} | {'|E(G_N)|':>8} | {'Nontrivial SCCs':<18} | "
        f"{'lambda_N':>12} | {'|W(N,20)|':>12} | {'|W(N,40)|':>15}"
    )
    print("-" * 96)
    for n in (2, 3, 4, 5):
        g = build_transition_graph(n)
        sccs = nontrivial_sccs(g)
        scc_str = str([len(c) for c in sccs])
        lam = spectral_radius(g)
        counts = count_anchored_walks(g, 40)
        print(
            f"G_{n:<4} | {g.num_states:>8} | {g.num_edges:>8} | {scc_str:<18} | "
            f"{lam:>12.8f} | {counts[20]:>12,d} | {counts[40]:>15,d}"
        )


if __name__ == "__main__":
    main()
