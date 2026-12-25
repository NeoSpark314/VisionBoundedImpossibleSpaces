"""Reproducible computational experiments for Paper 3 (Floor Plans at r = 1).

Run from repository root via:
    python -m src.floorplans.experiments
"""

from __future__ import annotations

from src.floorplans.rooms import analyze_rooms, max_steer_bounded_winding
from src.floorplans.trees import (
    alcove_opportunity_stats,
    binary_tree_winning_set,
    exact_max_spur_depth,
    strict_every_step_branching_set,
)


def main() -> None:
    print("=" * 88)
    print("1. DEAD-END SPURS, ALCOVE OPPORTUNITIES, AND INFINITE BINARY TREES (r = 1)")
    print("=" * 88)
    for n, m in [(3, 3), (4, 3), (4, 4), (5, 3), (5, 4), (5, 5), (6, 6)]:
        alc = alcove_opportunity_stats(n, m)
        sp = exact_max_spur_depth(n, m)
        w_bin, b_bin = binary_tree_winning_set(n, m)
        w_strict = strict_every_step_branching_set(n, m)
        depth_s = "inf" if sp.unbounded else str(sp.max_depth)
        print(
            f"G_{n},{m}: alcove={alc.valid_2paths:>3}/{alc.total_2paths:<3} "
            f"(Parry={alc.parry_rate*100:5.2f}%), max_spur={depth_s:>3}, "
            f"bin_tree_win={len(w_bin):>3} (branch={len(b_bin):>3}), strict={len(w_strict)}"
        )

    print("\n" + "=" * 88)
    print("2. RIGID MULTI-TILE ROOMS (2x2, 2x3, 3x3): 1-EXIT, 2-EXIT, CHIRALITY & STEERING")
    print("=" * 88)
    for n, m in [(3, 3), (4, 3), (4, 4), (5, 3), (5, 4), (5, 5), (6, 6)]:
        print(f"\nGrid G_{n},{m}:")
        for rw, rh in [(2, 2), (2, 3), (3, 3)]:
            ra = analyze_rooms(n, m, rw, rh)
            print(
                f"  {rw}x{rh}: 1-exit={ra.one_exit_starts:>3}, "
                f"rec-entries={len(ra.one_exit_rec_entries):>3}/{ra.num_rec_states:<3}, "
                f"2-exit={len(ra.passthrough_gadgets):>4}, "
                f"chirality-rev={ra.chirality_reversing_count}, "
                f"max-steer={ra.max_steer_to_final}"
            )

    print("\n" + "=" * 88)
    print("3. BOUNDED-WINDING FINAL-ROOM STEERING ON G_5^{(W_max)} AND G_6^{(W_max)}")
    print("=" * 88)
    for n in (5, 6):
        for w_max in (2, 4, 8):
            s22 = max_steer_bounded_winding(n, 2, 2, w_max=w_max)
            s33 = max_steer_bounded_winding(n, 3, 3, w_max=w_max)
            print(f"  G_{n}^({w_max}): states={s22[0] if s22 else 0:>3}, "
                  f"max-steer 2x2={s22[1] if s22 else None}, 3x3={s33[1] if s33 else None}")


if __name__ == "__main__":
    main()
