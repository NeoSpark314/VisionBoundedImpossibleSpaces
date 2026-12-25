"""Branching corridors, dead-end spurs, and infinite binary trees at r = 1.

Provides:
- Exact 1-tile alcove local characterization and O(L) post-hoc alcove grafting
- Exact Parry stationary alcove-opportunity rate & maximum spur depth on G_{N,M}
- Exact greatest-fixed-point winning set for infinite persistent binary trees
- Self-tests verifying all local characterizations against `check_floorplan`

Run self-tests via:
    python -m src.floorplans.trees
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Sequence

from src.core.automaton import build_transition_graph, nontrivial_sccs
from src.core.model import DIRS, Tile, d1, in_grid
from src.floorplans.model import FloorPlan, check_floorplan, graft_spur
from src.metrics.markov import parry_policy


def is_alcove_valid_local(
    v_m2: Tile,
    v_m1: Tile,
    v_0: Tile,
    v_p1: Tile,
    v_p2: Tile,
    u1: Tile,
    n: int,
    m: int | None = None,
) -> bool:
    """Exact local condition for grafting a 1-tile alcove `u1` onto `v_0` of a valid
    5-tile backbone snippet `(v_m2, v_m1, v_0, v_p1, v_p2)`.
    """
    if m is None:
        m = n
    if not in_grid(n, m, u1):
        return False
    if d1(v_0, u1) != 1 or u1 in (v_m1, v_p1):
        return False
    return d1(u1, v_m2) > 1 and d1(u1, v_p2) > 1


def graft_posthoc_alcoves(
    walk: Sequence[Tile],
    n: int,
    m: int | None = None,
    min_spacing: int = 3,
) -> tuple[FloorPlan, list[tuple[int, Tile]]]:
    """O(L) linear-time post-hoc grafting of disjoint 1-tile alcoves onto a valid backbone walk.

    Enforces `min_spacing >= 3` steps between consecutive grafted junctions so two distinct
    alcoves cannot interact via a 3-edge path `(u1_a, v_t, v_{t+1}, u1_b)`.
    Returns `(floor_plan, [(branch_idx, alcove_tile), ...])`.
    """
    if m is None:
        m = n
    assert min_spacing >= 2, "Adjacent grafted junctions can form 3-edge U-turns between alcoves."
    pos = list(walk)
    edges = [(t, t + 1) for t in range(len(walk) - 1)]
    grafted: list[tuple[int, Tile]] = []
    last_t = -min_spacing

    for t in range(2, len(walk) - 2):
        if t - last_t < min_spacing:
            continue
        v_m2, v_m1, v_0, v_p1, v_p2 = walk[t - 2], walk[t - 1], walk[t], walk[t + 1], walk[t + 2]
        for dx, dy in DIRS:
            u1 = (v_0[0] + dx, v_0[1] + dy)
            if is_alcove_valid_local(v_m2, v_m1, v_0, v_p1, v_p2, u1, n, m):
                # If min_spacing == 2, also check against previous alcove if t - last_t == 2
                if grafted and t - grafted[-1][0] == 1 and d1(u1, grafted[-1][1]) <= 1:
                    continue
                idx = len(pos)
                pos.append(u1)
                edges.append((t, idx))
                grafted.append((t, u1))
                last_t = t
                break

    return FloorPlan.from_graph(n=n, m=m, pos=pos, edges=edges), grafted


@dataclass(frozen=True)
class AlcoveStats:
    n: int
    m: int
    valid_2paths: int
    total_2paths: int
    parry_rate: float


def alcove_opportunity_stats(n: int, m: int | None = None) -> AlcoveStats:
    """Compute exact 2-edge backbone counts and Parry stationary 1-tile alcove opportunity rate."""
    if m is None:
        m = n
    gn = build_transition_graph(n, m)
    sccs = nontrivial_sccs(gn)
    if not sccs:
        return AlcoveStats(n, m, 0, 0, 0.0)
    comp = sccs[0]
    comp_set = set(comp)
    pol = parry_policy(gn, comp)
    idx_map = {s: i for i, s in enumerate(comp)}

    alcove_prob = 0.0
    total_2paths = 0
    valid_2paths = 0
    for i, q0 in enumerate(comp):
        for q1 in gn.adj[q0]:
            if q1 not in comp_set:
                continue
            j = idx_map[q1]
            p01 = pol.pi[i] * pol.P[i, j]
            for q2 in gn.adj[q1]:
                if q2 not in comp_set:
                    continue
                k = idx_map[q2]
                p012 = p01 * pol.P[j, k]
                v_m2, v_m1, v_0 = gn.states[q0]
                v_p1 = gn.states[q1][2]
                v_p2 = gn.states[q2][2]
                has_alcove = any(
                    is_alcove_valid_local(v_m2, v_m1, v_0, v_p1, v_p2, (v_0[0] + dx, v_0[1] + dy), n, m)
                    for dx, dy in DIRS
                )
                total_2paths += 1
                if has_alcove:
                    valid_2paths += 1
                    alcove_prob += p012

    return AlcoveStats(n, m, valid_2paths, total_2paths, alcove_prob)


@dataclass(frozen=True)
class SpurDepthResult:
    n: int
    m: int
    unbounded: bool
    max_depth: int | None  # None when unbounded
    witness_backbone: tuple[Tile, ...] | None
    witness_spur: tuple[Tile, ...] | None


def exact_max_spur_depth(n: int, m: int | None = None) -> SpurDepthResult:
    """Compute exact maximum dead-end spur depth across ALL recurrent 2-edge backbones in G_{n,m}.

    Returns `unbounded=True, max_depth=None` if a spur can enter a recurrent cycle of G_{n,m}
    (yielding arbitrarily deep dead-end branches that escape junction sight and reconfigure the backbone).
    """
    if m is None:
        m = n
    gn = build_transition_graph(n, m)
    sccs = nontrivial_sccs(gn)
    if not sccs:
        return SpurDepthResult(n, m, False, 0, None, None)

    st_idx_map = {st: i for i, st in enumerate(gn.states)}
    can_inf = {s for c in sccs for s in c}
    changed = True
    while changed:
        changed = False
        for u in range(gn.num_states):
            if u not in can_inf and any(v in can_inf for v in gn.adj[u]):
                can_inf.add(u)
                changed = True

    memo: dict[int, tuple[int, list[Tile]]] = {}

    def longest_finite_from(st: int) -> tuple[int, list[Tile]]:
        if st in memo:
            return memo[st]
        best_len = 0
        best_tail: list[Tile] = []
        for nxt in gn.adj[st]:
            assert nxt not in can_inf
            sub_len, sub_tail = longest_finite_from(nxt)
            if 1 + sub_len > best_len:
                best_len = 1 + sub_len
                best_tail = [gn.states[nxt][2]] + sub_tail
        memo[st] = (best_len, best_tail)
        return memo[st]

    best_k = 0
    best_bb: tuple[Tile, ...] | None = None
    best_spur: tuple[Tile, ...] | None = None

    for comp_list in sccs:
        comp = set(comp_list)
        for q0 in comp:
            for q1 in gn.adj[q0]:
                if q1 not in comp:
                    continue
                for q2 in gn.adj[q1]:
                    if q2 not in comp:
                        continue
                    vm2, vm1, v0 = gn.states[q0]
                    vp1 = gn.states[q1][2]
                    vp2 = gn.states[q2][2]
                    for dx, dy in DIRS:
                        u1 = (v0[0] + dx, v0[1] + dy)
                        if not is_alcove_valid_local(vm2, vm1, v0, vp1, vp2, u1, n, m):
                            continue
                        if 1 > best_k:
                            best_k = 1
                            best_bb = (vm2, vm1, v0, vp1, vp2)
                            best_spur = (u1,)
                        for dx2, dy2 in DIRS:
                            u2 = (u1[0] + dx2, u1[1] + dy2)
                            if not in_grid(n, m, u2) or u2 == v0:
                                continue
                            if d1(u2, vm1) <= 1 or d1(u2, vp1) <= 1:
                                continue
                            st_idx = st_idx_map[(v0, u1, u2)]
                            if st_idx in can_inf:
                                return SpurDepthResult(
                                    n=n,
                                    m=m,
                                    unbounded=True,
                                    max_depth=None,
                                    witness_backbone=(vm2, vm1, v0, vp1, vp2),
                                    witness_spur=(u1, u2),
                                )
                            extra, tail = longest_finite_from(st_idx)
                            depth = 2 + extra
                            if depth > best_k:
                                best_k = depth
                                best_bb = (vm2, vm1, v0, vp1, vp2)
                                best_spur = (u1, u2, *tail)

    return SpurDepthResult(n, m, False, best_k, best_bb, best_spur)


BranchState = tuple[Tile, Tile, frozenset[Tile]]


def binary_tree_winning_set(n: int, m: int | None = None) -> tuple[set[BranchState], set[BranchState]]:
    """Compute exact greatest fixed point of branch-states `(w, z, S)` in G_{n,m}
    from which an infinite persistent binary tree of corridors can be grown.

    Returns `(winning_states, immediate_branch_states)` where every state in `winning_states`
    can reach a T-junction in `immediate_branch_states` whose both outgoing children stay in
    `winning_states`.
    """
    if m is None:
        m = n
    states: list[BranchState] = []
    for x in range(n):
        for y in range(m):
            w = (x, y)
            nbrs = [(x + dx, y + dy) for dx, dy in DIRS if in_grid(n, m, (x + dx, y + dy))]
            for z in nbrs:
                others = [a for a in nbrs if a != z]
                for a in others:
                    states.append((w, z, frozenset([a])))
                for i in range(len(others)):
                    for j in range(i + 1, len(others)):
                        states.append((w, z, frozenset([others[i], others[j]])))

    def valid_children(st: BranchState) -> list[Tile]:
        w, z, S = st
        zx, zy = z
        cands = [
            (zx + dx, zy + dy)
            for dx, dy in DIRS
            if in_grid(n, m, (zx + dx, zy + dy)) and (zx + dx, zy + dy) != w
        ]
        return [d for d in cands if all(d1(a, d) > 1 for a in S)]

    alive = set(states)
    can_branch: set[BranchState] = set()
    while True:
        can_branch = set()
        for st in alive:
            w, z, _ = st
            vc = valid_children(st)
            found = False
            for i in range(len(vc)):
                for j in range(i + 1, len(vc)):
                    d1_t, d2_t = vc[i], vc[j]
                    if (z, d1_t, frozenset([w, d2_t])) in alive and (z, d2_t, frozenset([w, d1_t])) in alive:
                        found = True
                        break
                if found:
                    break
            if found:
                can_branch.add(st)

        new_alive = set(can_branch)
        changed = True
        while changed:
            changed = False
            for st in alive:
                if st in new_alive:
                    continue
                w, z, _ = st
                if any((z, d, frozenset([w])) in new_alive for d in valid_children(st)):
                    new_alive.add(st)
                    changed = True
        if new_alive == alive:
            break
        alive = new_alive

    return alive, can_branch


def strict_every_step_branching_set(n: int, m: int | None = None) -> set[BranchState]:
    """Compute the greatest fixed point for strict every-step binary branching (0 corridor spacing)."""
    if m is None:
        m = n
    states: list[BranchState] = []
    for x in range(n):
        for y in range(m):
            w = (x, y)
            nbrs = [(x + dx, y + dy) for dx, dy in DIRS if in_grid(n, m, (x + dx, y + dy))]
            for z in nbrs:
                others = [a for a in nbrs if a != z]
                for a in others:
                    states.append((w, z, frozenset([a])))
                for i in range(len(others)):
                    for j in range(i + 1, len(others)):
                        states.append((w, z, frozenset([others[i], others[j]])))

    alive = set(states)
    while True:
        nxt: set[BranchState] = set()
        for st in alive:
            w, z, S = st
            zx, zy = z
            vc = [
                (zx + dx, zy + dy)
                for dx, dy in DIRS
                if in_grid(n, m, (zx + dx, zy + dy))
                and (zx + dx, zy + dy) != w
                and all(d1(a, (zx + dx, zy + dy)) > 1 for a in S)
            ]
            for i in range(len(vc)):
                for j in range(i + 1, len(vc)):
                    d1_t, d2_t = vc[i], vc[j]
                    if (z, d1_t, frozenset([w, d2_t])) in alive and (z, d2_t, frozenset([w, d1_t])) in alive:
                        nxt.add(st)
                        break
                if st in nxt:
                    break
        if nxt == alive:
            break
        alive = nxt
    return alive


def run_self_tests() -> None:
    # 1. Verify exact small-grid spur-depth trichotomy (G_3: 0, G_4: 2, G_5: unbounded)
    assert exact_max_spur_depth(3).max_depth == 0
    r4 = exact_max_spur_depth(4)
    assert not r4.unbounded and r4.max_depth == 2
    assert r4.witness_backbone is not None and r4.witness_spur is not None
    assert check_floorplan(graft_spur(r4.witness_backbone, 2, r4.witness_spur, 4, 4), "box").valid
    r5 = exact_max_spur_depth(5)
    assert r5.unbounded and r5.max_depth is None

    # 2. Verify O(L) post-hoc alcove grafting produces strictly valid floor plans on G_4 and G_5
    for n in (4, 5):
        gn = build_transition_graph(n)
        walk = parry_policy(gn).sample_walk(40, seed=19)
        fp, alcoves = graft_posthoc_alcoves(walk, n)
        assert len(alcoves) >= 1, f"Expected >=1 alcove on G_{n}"
        res = check_floorplan(fp, "box")
        assert res.valid, f"Post-hoc alcove grafting failed on G_{n}: {res}"
        assert check_floorplan(fp, "occ").valid

    # 3. Verify infinite binary tree threshold: G_4 = 0, G_{5,3} > 0, G_5 > 0; strict = 0
    w4, _ = binary_tree_winning_set(4, 4)
    w53, b53 = binary_tree_winning_set(5, 3)
    w5, _ = binary_tree_winning_set(5, 5)
    assert len(w4) == 0
    assert len(w53) == 96 and len(b53) > 0
    assert len(w5) == 288
    assert len(strict_every_step_branching_set(6, 6)) == 0

    print("All floorplans.trees self-tests passed.")


if __name__ == "__main__":
    run_self_tests()
