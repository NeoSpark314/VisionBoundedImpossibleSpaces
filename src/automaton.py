"""Finite-state automaton (transition graph G_N) and transfer matrix A_N for Section 3.

By Lemma 3.2 and the No-U-Turn Characterization (Section 3.2), a corridor walk
gamma = (v_0, ..., v_L) in G_{N,M} is V_box-realizable (equivalently V_occ-realizable)
if and only if it satisfies (W1), (W2), and has no 3-step U-turn:
    d_1(v_k, v_{k+3}) > 1   for all 0 <= k <= L - 3.

Consequently, V_box-realizable walks form a Subshift of Finite Type (SFT) of order 3,
represented exactly by the finite directed transition graph G_N:
- Vertices: valid 3-tile corridor snippets (u, v, w) with d_1(u, v) = d_1(v, w) = 1, u != w.
- Edges:    (u, v, w) -> (v, w, z) iff d_1(w, z) = 1, z != v, and d_1(u, z) > 1.

For all L >= 2, anchored V_box-realizable walks of length L are in exact bijection
with directed walks of length L - 2 in G_N starting at states with u = (0, 0).
"""

from __future__ import annotations

import math
import sys
from collections import deque
from dataclasses import dataclass
from typing import Sequence

from model import DIRS, Tile, check_walk, d1, in_grid, is_periodic_valid
from search import enumerate_anchored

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
            if not in_grid(n, m, z):
                continue
            if z == v:
                continue
            if d1(u, z) <= 1:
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
    # L = 0: only ((0, 0),)
    counts = [1]
    if max_len == 0:
        return counts
    # L = 1: orthogonal neighbors of (0, 0) in grid
    deg0 = sum(1 for dx, dy in DIRS if in_grid(graph.n, graph.m, (dx, dy)))
    counts.append(deg0)
    if max_len == 1:
        return counts

    # L >= 2: e_0^T A^{L-2} 1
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
    """Return SCCs containing at least one directed edge."""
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


def spectral_radius(graph: TransitionGraph, iters: int = 400) -> float:
    """Compute the spectral radius lambda_N = rho(A_N) via power iteration on A_N^2.

    Because Z^2 is bipartite, every directed cycle in G_N has even length, so +lambda_N
    and -lambda_N both appear as dominant eigenvalues. Iterating A_N^2 eliminates the
    sign oscillation and converges cleanly to lambda_N^2.
    """
    nt = nontrivial_sccs(graph)
    if not nt:
        return 0.0

    best_lam = 0.0
    for comp in nt:
        comp_set = set(comp)
        idx_map = {u: k for k, u in enumerate(comp)}
        m = len(comp)
        sub_adj = [[idx_map[v] for v in graph.adj[u] if v in comp_set] for u in comp]

        vec = [1.0 / m] * m
        lam_sq = 0.0
        for _ in range(iters):
            # One step: w = A * vec
            w = [0.0] * m
            for i, x in enumerate(vec):
                for j in sub_adj[i]:
                    w[j] += x
            # Second step: nxt = A * w = A^2 * vec
            nxt = [0.0] * m
            for i, x in enumerate(w):
                for j in sub_adj[i]:
                    nxt[j] += x
            total = sum(nxt)
            if total == 0.0:
                lam_sq = 0.0
                break
            lam_sq = total / sum(vec)
            vec = [x / total for x in nxt]
        lam = math.sqrt(lam_sq)
        if lam > best_lam:
            best_lam = lam
    return best_lam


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
    """Find a minimal figure-eight (two distinct first-return cycles sharing a state).

    If `preferred_start` is given and lies in a branching SCC, searches at that state;
    otherwise minimizes |alpha| + |beta| across all branching states in nontrivial SCCs.
    Returns (shared_state, cycle_alpha_tiles, cycle_beta_tiles).
    """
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
                # Prefer anchored start state ((0,0), ...) on ties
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
    # 1. Exact equality against brute-force enumeration for G_2, G_3, G_4 up to L = 10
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

    # 2. Structural assertions for the Small-Grid Trichotomy (Theorem 3.4)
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
    lam4 = spectral_radius(g4)
    # Exact algebraic relation: lambda_4^6 - lambda_4^5 - 1 = 0
    assert abs(lam4**6 - lam4**5 - 1.0) < 1e-10, f"Unexpected lambda_4={lam4}"

    # 3. Verify minimal anchored figure-eight on G_4 matches canonical examples
    from examples import G4_FIG8_ALPHA, G4_FIG8_BETA, G4_FIG8_SHARED_STATE

    fig8 = find_minimal_figure_eight(g4, preferred_start=G4_FIG8_SHARED_STATE)
    assert fig8 is not None
    shared, alpha, beta = fig8
    assert shared == G4_FIG8_SHARED_STATE
    assert tuple(alpha) == G4_FIG8_ALPHA and tuple(beta) == G4_FIG8_BETA
    # Every 2-block combination aa, ab, ba, bb (and repeating) must be V_box and V_occ valid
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
    print("All automaton.py cross-checks and self-tests passed!\n")

    print(f"{'Grid':<6} | {'|V(G_N)|':>8} | {'|E(G_N)|':>8} | {'Nontrivial SCCs':<18} | {'lambda_N':>12} | {'|W(N,20)|':>12} | {'|W(N,40)|':>15}")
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

    g4 = build_transition_graph(4)
    fig8 = find_minimal_figure_eight(g4, preferred_start=((0, 0), (1, 0), (2, 0)))
    assert fig8 is not None
    shared, alpha, beta = fig8
    print("\nMinimal anchored figure-eight on G_4:")
    print(f"  Shared state q0 = {shared}")
    print(f"  Cycle alpha (len {len(alpha)}): {alpha}")
    print(f"  Cycle beta  (len {len(beta)}): {beta}")


if __name__ == "__main__":
    main()
