"""Export golden cross-language conformance vectors to `data/conformance.json`.

Python remains the ground-truth mathematical oracle for Papers 1-3. The TypeScript
engine (`web/packages/engine/`) solves arbitrary play areas dynamically at runtime
and validates every algorithm (automaton construction, Tarjan SCC, damped sparse
power iteration, winding-bounded product SCC, rigid rooms, BFS steering, and exact
walk/floor-plan verifiers) against this JSON file in `vitest`.

Run via:
    python -m src.export.conformance
"""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Sequence

import numpy as np

from src.core.automaton import (
    State,
    TransitionGraph,
    build_transition_graph,
    nontrivial_sccs,
    perron_eigensystem,
)
from src.core.examples import (
    CROSSING_WALK_G4,
    G3_PERIMETER_CCW,
    G4_FIG8_ALPHA,
    G4_FIG8_BETA,
    G5_CHIRALITY_REVERSAL,
    G5_ZERO_WINDING_CYCLE,
    TURN_WALK,
    UTURN_G2,
)
from src.core.model import DIRS, Tile, check_walk, d1
from src.floorplans.model import FloorPlan, build_room_with_corridors, check_floorplan
from src.floorplans.rooms import analyze_rooms, max_steer_bounded_winding
from src.floorplans.trees import graft_posthoc_alcoves
from src.metrics.markov import build_bounded_winding_policy, build_tilted_policy, parry_policy
from src.metrics.observables import turn_of_state, winding_trajectory

ROOT = Path(__file__).resolve().parents[2]
CONFORMANCE_PATH = ROOT / "data" / "conformance.json"


def _straight_reward(_u: State, v: State) -> float:
    return 1.0 if turn_of_state(v) == 0 else 0.0


def _min_revisit_gap(walk: Sequence[Tile]) -> int | None:
    last: dict[Tile, int] = {}
    best: int | None = None
    for t, tile in enumerate(walk):
        if tile in last:
            gap = t - last[tile]
            if best is None or gap < best:
                best = gap
        last[tile] = t
    return best


def _build_masked_automaton_stats(
    n: int, m: int, blocked: set[Tile]
) -> dict[str, object]:
    """Build exact r=1 no-U-turn automaton on an arbitrary walkable tile mask."""
    walkable = {
        (x, y)
        for x in range(n)
        for y in range(m)
        if (x, y) not in blocked
    }
    states: list[State] = []
    for u in sorted(walkable):
        for dx1, dy1 in DIRS:
            v = (u[0] + dx1, u[1] + dy1)
            if v not in walkable:
                continue
            for dx2, dy2 in DIRS:
                w = (v[0] + dx2, v[1] + dy2)
                if w not in walkable or w == u:
                    continue
                states.append((u, v, w))
    state_index = {s: i for i, s in enumerate(states)}
    adj: list[tuple[int, ...]] = []
    for u, v, w in states:
        nbrs: list[int] = []
        for dx, dy in DIRS:
            x = (w[0] + dx, w[1] + dy)
            if x not in walkable or x == v:
                continue
            if d1(u, x) > 1:
                nbrs.append(state_index[(v, w, x)])
        adj.append(tuple(nbrs))

    tg = TransitionGraph(n=n, m=m, states=tuple(states), state_index=state_index, adj=tuple(adj))
    sccs = nontrivial_sccs(tg)
    dom = sccs[0] if sccs else []
    lam = float(perron_eigensystem(tg.adjacency_matrix(dom))[0]) if dom else 0.0
    return {
        "n": n,
        "m": m,
        "blocked": [list(t) for t in sorted(blocked)],
        "num_states": tg.num_states,
        "num_edges": sum(len(a) for a in adj),
        "scc_sizes": [len(c) for c in sccs],
        "parry_lambda": round(lam, 10),
    }


def _export_automaton_benchmarks() -> list[dict[str, object]]:
    grids = [(3, 3), (4, 3), (4, 4), (5, 3), (5, 5), (6, 6), (8, 7)]
    results: list[dict[str, object]] = []
    for n, m in grids:
        gn = build_transition_graph(n, m)
        sccs = nontrivial_sccs(gn)
        dom = sccs[0] if sccs else []
        pol_parry = parry_policy(gn, dom) if dom else None
        pol_tilt = (
            build_tilted_policy(gn, dom, edge_reward_fn=_straight_reward, beta=1.0)
            if dom
            else None
        )

        bw_data: dict[str, object] = {}
        for w_max in (2, 4):
            bw = build_bounded_winding_policy(gn, w_max=w_max, comp=dom) if dom else None
            if bw is None:
                bw_data[str(w_max)] = None
            else:
                bw_data[str(w_max)] = {
                    "scc_size": int(bw[0]),
                    "lambda": round(float(bw[1]), 10),
                }

        rooms_data: dict[str, object] = {}
        # Run full room enumeration on compact grids (fast); on 8x7 check 2x2 & 3x3
        room_specs = [(2, 2), (2, 3), (3, 3)] if n * m <= 36 else [(2, 2), (3, 3)]
        for rw, rh in room_specs:
            ra = analyze_rooms(n, m, rw, rh)
            entry: dict[str, object] = {
                "one_exit_starts": ra.one_exit_starts,
                "passthrough_count": len(ra.passthrough_gadgets),
                "max_steer_to_final": ra.max_steer_to_final,
            }
            if n == m and n in (5, 6) and (rw, rh) in ((2, 2), (3, 3)):
                bw4 = max_steer_bounded_winding(n, rw, rh, w_max=4)
                entry["bw4_max_steer"] = bw4[1] if bw4 is not None else None
            rooms_data[f"{rw}x{rh}"] = entry

        results.append(
            {
                "n": n,
                "m": m,
                "num_states": gn.num_states,
                "num_edges": sum(len(a) for a in gn.adj),
                "scc_sizes": [len(c) for c in sccs],
                "parry_lambda": round(float(pol_parry.lam), 10) if pol_parry else 0.0,
                "parry_entropy_bits": (
                    round(float(pol_parry.entropy_bits), 10) if pol_parry else 0.0
                ),
                "tilted_straight_beta1_lambda": (
                    round(float(pol_tilt.lam), 10) if pol_tilt else 0.0
                ),
                "bounded_winding": bw_data,
                "rooms": rooms_data,
            }
        )
    return results


def _export_walk_cases() -> list[dict[str, object]]:
    # Open walks (plus closed loops unrolled by 3 tiles so U-turn across wrap is also checked)
    fig8_concat = G4_FIG8_ALPHA + G4_FIG8_BETA + G4_FIG8_ALPHA[:3]
    g3_loop = G3_PERIMETER_CCW + G3_PERIMETER_CCW[:3]
    g5_sloop = G5_ZERO_WINDING_CYCLE + G5_ZERO_WINDING_CYCLE[:3]

    raw_cases: list[tuple[str, int, int, Sequence[Tile]]] = [
        ("turn_walk_g3", 3, 3, TURN_WALK),
        ("uturn_g2_invalid", 2, 2, UTURN_G2),
        ("crossing_walk_g4", 4, 4, CROSSING_WALK_G4),
        ("g3_perimeter_ccw", 3, 3, g3_loop),
        ("g4_fig8_alpha_beta", 4, 4, fig8_concat),
        ("g5_chirality_reversal", 5, 5, G5_CHIRALITY_REVERSAL),
        ("g5_zero_winding_sloop", 5, 5, g5_sloop),
    ]

    cases: list[dict[str, object]] = []
    for name, n, m, walk in raw_cases:
        rb = check_walk(walk, n, m, "box")
        ro = check_walk(walk, n, m, "occ")
        rp = check_walk(walk, n, m, "plus")
        wp = winding_trajectory(walk)
        cases.append(
            {
                "name": name,
                "n": n,
                "m": m,
                "walk": [list(t) for t in walk],
                "valid_box": rb.valid,
                "valid_occ": ro.valid,
                "valid_plus": rp.valid,
                "winding_final": int(wp[-1]) if wp else 0,
                "winding_max_abs": max((abs(int(w)) for w in wp), default=0),
                "min_revisit_gap": _min_revisit_gap(walk),
            }
        )
    return cases


def _export_floorplan_cases() -> list[dict[str, object]]:
    cases: list[dict[str, object]] = []

    def add_case(name: str, fp: FloorPlan) -> None:
        rb = check_floorplan(fp, "box")
        ro = check_floorplan(fp, "occ")
        cases.append(
            {
                "name": name,
                "n": fp.n,
                "m": fp.m,
                "pos": [list(t) for t in fp.pos],
                "edges": [list(e) for e in sorted(fp.edges)],
                "valid_box": rb.valid,
                "valid_occ": ro.valid,
            }
        )

    # 1. Valid grafted alcoves on G5 S-loop
    sloop_walk = list(G5_ZERO_WINDING_CYCLE + G5_ZERO_WINDING_CYCLE[:4])
    fp_alcoves, grafted = graft_posthoc_alcoves(sloop_walk, 5, 5)
    assert len(grafted) > 0
    add_case("g5_sloop_posthoc_alcoves", fp_alcoves)

    # 2. Invalid alcove violating d1(u1, v_{t+2}) = 1 on G3 perimeter
    g3_bb = list(G3_PERIMETER_CCW[:5])
    # Branch off (2,0) toward (1,1): d1((1,1), (2,1))=1 (actually v_{t+1} is (2,1)); use (1,0) -> (1,1)
    fp_bad_alcove = FloorPlan.from_graph(
        n=3,
        m=3,
        pos=[(0, 0), (1, 0), (2, 0), (2, 1), (2, 2), (1, 1)],
        edges=[(0, 1), (1, 2), (2, 3), (3, 4), (1, 5)],
    )
    add_case("g3_invalid_alcove", fp_bad_alcove)

    # 3. Valid 1-exit 2x2 room on G5
    fp_room22 = build_room_with_corridors(
        5, 5, (0, 0), 2, 2, [((1, 0), [(2, 0), (3, 0), (4, 0)])]
    )
    add_case("g5_valid_1exit_2x2", fp_room22)

    # 4. Invalid wall-hugging doorway on G5 (Lemma 4.2 violation)
    fp_bad_door = build_room_with_corridors(
        5, 5, (0, 0), 2, 2, [((1, 0), [(2, 0), (2, 1)])]
    )
    add_case("g5_invalid_wallhug_doorway", fp_bad_door)

    # 5. Valid 2-exit pass-through 3x3 room on G5
    fp_room33 = build_room_with_corridors(
        5,
        5,
        (0, 0),
        3,
        3,
        [
            ((0, 2), [(0, 3), (0, 4)]),
            ((2, 0), [(3, 0), (4, 0)]),
        ],
    )
    add_case("g5_valid_passthrough_3x3", fp_room33)

    # 6. Invalid G4 chirality clash on North wall of 2x2 room (Theorem 4.5(2))
    fp_g4_clash = build_room_with_corridors(
        4,
        4,
        (0, 0),
        2,
        2,
        [
            ((0, 1), [(0, 2), (0, 3)]),
            ((1, 1), [(1, 2), (1, 3)]),
        ],
    )
    add_case("g4_invalid_chirality_clash", fp_g4_clash)

    return cases


def build_conformance_payload() -> dict[str, object]:
    l_shape_blocked = {(4, 4), (5, 4), (4, 5), (5, 5)}
    return {
        "schema_version": 1,
        "description": "Golden cross-language conformance vectors generated by Python oracle (src/export/conformance.py).",
        "automaton_benchmarks": _export_automaton_benchmarks(),
        "masked_grid_benchmark": _build_masked_automaton_stats(6, 6, l_shape_blocked),
        "walk_cases": _export_walk_cases(),
        "floorplan_cases": _export_floorplan_cases(),
    }


def export_conformance(path: Path = CONFORMANCE_PATH) -> Path:
    payload = build_conformance_payload()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return path


def run_self_tests() -> None:
    payload = build_conformance_payload()
    benches = {f"{b['n']}x{b['m']}": b for b in payload["automaton_benchmarks"]}
    assert benches["4x4"]["scc_sizes"] == [36, 36]
    assert benches["5x5"]["scc_sizes"] == [156]
    assert benches["5x5"]["bounded_winding"]["4"]["scc_size"] == 211
    assert benches["8x7"]["scc_sizes"] == [468]
    assert benches["8x7"]["bounded_winding"]["4"]["scc_size"] == 836
    assert payload["masked_grid_benchmark"]["scc_sizes"][0] > 0
    for wc in payload["walk_cases"]:
        assert wc["valid_box"] == wc["valid_occ"]
    for fc in payload["floorplan_cases"]:
        assert fc["valid_box"] == fc["valid_occ"]
    out = export_conformance()
    print(f"Exported conformance vectors cleanly to {out.relative_to(ROOT)} ({out.stat().st_size:,} bytes).")


if __name__ == "__main__":
    run_self_tests()
