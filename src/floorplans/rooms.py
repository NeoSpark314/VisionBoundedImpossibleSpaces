"""Rigid multi-tile rooms (2x2, 2x3, 3x3, ...) as macro-automaton gadgets at r = 1.

Provides:
- Exact local doorway clearance rule (`d_1(c_2, r) > 1` for all `r in R`)
- Exact enumeration of 1-exit terminal rooms (start / final) and 2-exit pass-through
  room macro-edges `q_in -> R -> q_out` on G_{N,M}
- Exact verification of G_4 room chirality persistence (0 SCC-bridging rooms)
- Exact worst-case steering distance into a 1-exit final room on both G_N and the
  winding-bounded product automaton G_N^{(W_max)}

Run self-tests via:
    python -m src.floorplans.rooms
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass

from src.core.automaton import TransitionGraph, build_transition_graph, nontrivial_sccs
from src.core.model import Tile, d1
from src.floorplans.model import build_room_with_corridors, check_floorplan, room_tiles
from src.metrics.markov import build_bounded_winding_policy
from src.metrics.observables import turn_of_state


def is_doorway_valid_local(
    rset: frozenset[Tile],
    door: Tile,
    c1: Tile,
    c2: Tile,
) -> bool:
    """Exact local condition for a doorway exit `(door -> c1 -> c2)` from a rigid
    rectangular room `rset` (or reversed entry `c2 -> c1 -> door`).
    """
    if door not in rset or c1 in rset or c2 in rset:
        return False
    if d1(door, c1) != 1 or d1(c1, c2) != 1 or c2 == door:
        return False
    return all(d1(c2, r) > 1 for r in rset)


@dataclass(frozen=True)
class RoomGadget:
    origin: Tile
    width: int
    height: int
    door_in: Tile
    state_in: int
    door_out: Tile
    state_out: int
    scc_in: int | None
    scc_out: int | None


@dataclass(frozen=True)
class RoomAnalysis:
    n: int
    m: int
    rw: int
    rh: int
    num_rec_states: int
    one_exit_starts: int
    one_exit_rec_entries: frozenset[int]
    passthrough_gadgets: tuple[RoomGadget, ...]
    chirality_reversing_count: int
    max_steer_to_final: int | None  # worst-case steps from any recurrent state to a final room


def _reachability_sets(gn: TransitionGraph, sccs: list[list[int]]) -> tuple[list[set[int]], list[set[int]]]:
    """Return `(from_scc, to_scc)` per SCC (including transient states)."""
    rev: list[list[int]] = [[] for _ in range(gn.num_states)]
    for u, nbrs in enumerate(gn.adj):
        for v in nbrs:
            rev[v].append(u)

    from_scc: list[set[int]] = []
    to_scc: list[set[int]] = []
    for comp in sccs:
        fset = set(comp)
        q = deque(comp)
        while q:
            u = q.popleft()
            for v in gn.adj[u]:
                if v not in fset:
                    fset.add(v)
                    q.append(v)
        from_scc.append(fset)

        tset = set(comp)
        q = deque(comp)
        while q:
            u = q.popleft()
            for p in rev[u]:
                if p not in tset:
                    tset.add(p)
                    q.append(p)
        to_scc.append(tset)
    return from_scc, to_scc


def analyze_rooms(n: int, m: int, rw: int, rh: int) -> RoomAnalysis:
    """Exhaustively analyze rigid `rw x rh` rooms on physical grid G_{n,m}."""
    gn = build_transition_graph(n, m)
    sccs = nontrivial_sccs(gn)
    s2c = {s: idx for idx, comp in enumerate(sccs) for s in comp}
    rec_states = set(s2c.keys())

    if not sccs or rw > n or rh > m:
        return RoomAnalysis(n, m, rw, rh, len(rec_states), 0, frozenset(), (), 0, None)

    from_scc, to_scc = _reachability_sets(gn, sccs)
    any_from_scc = set().union(*from_scc)
    any_to_scc = set().union(*to_scc)

    one_exit_starts = 0
    one_exit_rec_entries: set[int] = set()
    passthrough: list[RoomGadget] = []
    chirality_rev = 0

    for ox in range(n - rw + 1):
        for oy in range(m - rh + 1):
            origin = (ox, oy)
            rset = frozenset(room_tiles(origin, rw, rh))

            # All valid 1-exit starts (can reach some SCC)
            valid_outs: list[int] = []
            # All valid entries reachable from some SCC (for chirality check) and strictly recurrent entries
            valid_ins_any: list[int] = []
            valid_ins_rec: list[int] = []

            for s_idx, (u, v, w) in enumerate(gn.states):
                if u in rset and v not in rset and s_idx in any_to_scc:
                    if is_doorway_valid_local(rset, u, v, w):
                        fp = build_room_with_corridors(n, m, origin, rw, rh, [(u, [v, w])])
                        assert check_floorplan(fp, "box").valid
                        valid_outs.append(s_idx)
                        one_exit_starts += 1

                if w in rset and v not in rset and s_idx in any_from_scc:
                    if is_doorway_valid_local(rset, w, v, u):
                        fp = build_room_with_corridors(n, m, origin, rw, rh, [(w, [v, u])])
                        assert check_floorplan(fp, "box").valid
                        valid_ins_any.append(s_idx)
                        if s_idx in rec_states:
                            valid_ins_rec.append(s_idx)
                            one_exit_rec_entries.add(s_idx)

            # 2-exit pass-through gadgets connecting recurrent entry -> valid exit (to SCC)
            for s_in in valid_ins_rec:
                ui, vi, wi = gn.states[s_in]
                for s_out in valid_outs:
                    uo, vo, wo = gn.states[s_out]
                    if wi == uo:
                        continue
                    fp = build_room_with_corridors(n, m, origin, rw, rh, [(wi, [vi, ui]), (uo, [vo, wo])])
                    if check_floorplan(fp, "box").valid:
                        passthrough.append(
                            RoomGadget(
                                origin=origin,
                                width=rw,
                                height=rh,
                                door_in=wi,
                                state_in=s_in,
                                door_out=uo,
                                state_out=s_out,
                                scc_in=s2c.get(s_in),
                                scc_out=s2c.get(s_out),
                            )
                        )

            # Exhaustive chirality-reversal check (including transient states in from_scc[ci] / to_scc[cj])
            if len(sccs) >= 2:
                for s_in in valid_ins_any:
                    ui, vi, wi = gn.states[s_in]
                    in_sccs = [ci for ci in range(len(sccs)) if s_in in from_scc[ci]]
                    for s_out in valid_outs:
                        uo, vo, wo = gn.states[s_out]
                        if wi == uo:
                            continue
                        out_sccs = [cj for cj in range(len(sccs)) if s_out in to_scc[cj]]
                        if not any(ci != cj for ci in in_sccs for cj in out_sccs):
                            continue
                        fp = build_room_with_corridors(n, m, origin, rw, rh, [(wi, [vi, ui]), (uo, [vo, wo])])
                        if check_floorplan(fp, "box").valid:
                            chirality_rev += 1

    # Worst-case steering distance inside recurrent SCCs to reach a valid 1-exit final room
    max_steer: int | None = None
    if one_exit_rec_entries:
        rev_rec: list[list[int]] = [[] for _ in range(gn.num_states)]
        for u, nbrs in enumerate(gn.adj):
            if u not in rec_states:
                continue
            for v in nbrs:
                if v in rec_states:
                    rev_rec[v].append(u)
        dist = {s: 0 for s in one_exit_rec_entries}
        q = deque(one_exit_rec_entries)
        while q:
            u = q.popleft()
            for p in rev_rec[u]:
                if p not in dist:
                    dist[p] = dist[u] + 1
                    q.append(p)
        max_steer = max(dist.values()) if len(dist) == len(rec_states) else -1

    return RoomAnalysis(
        n=n,
        m=m,
        rw=rw,
        rh=rh,
        num_rec_states=len(rec_states),
        one_exit_starts=one_exit_starts,
        one_exit_rec_entries=frozenset(one_exit_rec_entries),
        passthrough_gadgets=tuple(passthrough),
        chirality_reversing_count=chirality_rev,
        max_steer_to_final=max_steer,
    )


def max_steer_bounded_winding(n: int, rw: int, rh: int, w_max: int) -> tuple[int, int] | None:
    """Compute `(num_bounded_scc_states, max_steer_steps)` from ANY state in the dominant SCC
    of the winding-bounded product automaton G_n^{(w_max)} into a valid 1-exit final `rw x rh`
    room while staying strictly inside `|W| <= w_max`.
    """
    gn = build_transition_graph(n, n)
    ra = analyze_rooms(n, n, rw, rh)
    if not ra.one_exit_rec_entries:
        return None
    bw = build_bounded_winding_policy(gn, w_max=w_max)
    if bw is None:
        return None
    _, _, prod_states, _, _ = bw
    prod_set = set(prod_states)
    prod_idx = {ps: i for i, ps in enumerate(prod_states)}

    # Build reverse edges inside the bounded SCC
    rev: list[list[int]] = [[] for _ in range(len(prod_states))]
    for i, (q_idx, w) in enumerate(prod_states):
        for q_nxt in gn.adj[q_idx]:
            w_nxt = w + turn_of_state(gn.states[q_nxt])
            if (q_nxt, w_nxt) in prod_set:
                rev[prod_idx[(q_nxt, w_nxt)]].append(i)

    targets = [i for i, (q_idx, _) in enumerate(prod_states) if q_idx in ra.one_exit_rec_entries]
    if not targets:
        return (len(prod_states), -1)

    dist = {i: 0 for i in targets}
    q = deque(targets)
    while q:
        u = q.popleft()
        for p in rev[u]:
            if p not in dist:
                dist[p] = dist[u] + 1
                q.append(p)
    if len(dist) < len(prod_states):
        return (len(prod_states), -1)
    return (len(prod_states), max(dist.values()))


def run_self_tests() -> None:
    # 1. G_3 admits zero 2x2 rooms; G_4 admits 2x2 and 2x3 (zero 3x3); G_5 admits 3x3
    assert analyze_rooms(3, 3, 2, 2).one_exit_starts == 0
    r4_22 = analyze_rooms(4, 4, 2, 2)
    assert r4_22.one_exit_starts == 40
    assert len(r4_22.passthrough_gadgets) == 64
    assert r4_22.chirality_reversing_count == 0
    assert r4_22.max_steer_to_final == 4
    assert analyze_rooms(4, 4, 2, 3).chirality_reversing_count == 0
    assert analyze_rooms(4, 4, 2, 4).chirality_reversing_count == 0
    assert analyze_rooms(4, 4, 3, 3).one_exit_starts == 0

    r5_33 = analyze_rooms(5, 5, 3, 3)
    assert r5_33.one_exit_starts == 52
    assert len(r5_33.passthrough_gadgets) == 176
    assert r5_33.max_steer_to_final == 5

    # 2. Bounded-winding steering on G_5^{(4)} into final 2x2 and 3x3 rooms
    bw22 = max_steer_bounded_winding(5, 2, 2, w_max=4)
    bw33 = max_steer_bounded_winding(5, 3, 3, w_max=4)
    assert bw22 is not None and bw22[1] >= 0
    assert bw33 is not None and bw33[1] >= 0

    print(f"All floorplans.rooms self-tests passed. (G_5^(4) max-steer: 2x2={bw22[1]}, 3x3={bw33[1]})")


if __name__ == "__main__":
    run_self_tests()
