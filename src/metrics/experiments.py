"""Reproducible Paper 2 computational exploration & experiment runner.

Computes exact analytical invariants + seeded Monte Carlo diagnostics across
G_4, G_5, G_6 (and rectangular grids G_{4,3}, G_{5,3}, G_{5,4}), printing a
complete report of all candidate theorems and trade-off frontiers.
"""

from __future__ import annotations

import math

import numpy as np

from src.core.automaton import build_transition_graph, nontrivial_sccs
from src.core.model import is_periodic_valid
from src.metrics.markov import (
    build_tilted_policy,
    find_shortest_zero_winding_cycle,
    karp_cycle_mean_winding,
    parry_policy,
    window_heuristic_spectral_radius,
)
from src.metrics.observables import summarize_walk, turn_of_state, turn_sequence


def main() -> None:
    print("=" * 88)
    print("1. EXACT WINDING CYCLE-MEAN BOUNDS (KARP) & CHIRALITY ACROSS GRIDS")
    print("=" * 88)
    for n, m in ((4, 3), (4, 4), (5, 3), (5, 4), (5, 5), (6, 6)):
        g = build_transition_graph(n, m)
        sccs = nontrivial_sccs(g)
        bounds = [karp_cycle_mean_winding(g, c) for c in sccs]
        b_str = ", ".join(f"[{lo:+.4f}, {hi:+.4f}]" for lo, hi in bounds)
        print(f"G_{n},{m}: {len(sccs)} nontrivial SCC(s), sizes={[len(c) for c in sccs]}, cycle-mean W/L in {b_str}")

    g5 = build_transition_graph(5)
    c5 = nontrivial_sccs(g5)[0]
    zcyc = find_shortest_zero_winding_cycle(g5, c5)
    assert zcyc is not None
    z_turns = turn_sequence(zcyc + [zcyc[0], zcyc[1]])
    print(f"\nShortest zero-winding periodic cycle on G_5 (len={len(zcyc)}): {zcyc}")
    print(f"  valid periodic? {is_periodic_valid(zcyc, 5, 5, 'box').valid}, net winding = {sum(z_turns)}")

    print("\n" + "=" * 88)
    print("2. EXACT PARRY MEASURE OBSERVABLES ON G_4, G_5, G_6 AND Z^2")
    print("=" * 88)
    # Closed-form Z^2 silver-ratio Parry chain: M = [[1, 2], [1, 1]], lam = 1 + sqrt(2)
    lam_inf = 1.0 + math.sqrt(2.0)
    # Right eigenvector w = [sqrt(2), 1], left v proportional to [1, sqrt(2)]
    # Stationary pi_S = 1/2, pi_T = 1/2!
    # Check: P_{S->S} = 1/lam_inf = sqrt(2)-1, P_{S->T} = 2/(lam_inf*sqrt(2)) = sqrt(2)/(1+sqrt(2)) = 2-sqrt(2)
    # P_{T->S} = sqrt(2)/lam_inf = 2-sqrt(2), P_{T->T} = 1/lam_inf = sqrt(2)-1
    # Notice p_S = pi_S = 1/2? Wait: S means last 2 steps straight (tau=0), T means turn (tau=+-1)!
    print(f"Z^2 exact: lam_inf = {lam_inf:.6f}, h_top = {math.log2(lam_inf):.6f} bits/step, p_S = 0.5000, E[seg] = 2.0000")

    for n in (4, 5, 6):
        g = build_transition_graph(n)
        pol = parry_policy(g)
        p_l, p_s, p_r = pol.turn_rates()
        drift = pol.mean_winding_drift()
        var_w = pol.asymptotic_winding_variance()
        td = pol.tile_distribution()
        corner_p = td[(0, 0)]
        max_p = max(td.values())
        min_p = min(td.values())
        print(
            f"G_{n}: lam={pol.lam:.6f}, h={pol.entropy_bits:.4f} bits, "
            f"p_S={p_s:.4f}, p_L={p_l:.4f}, p_R={p_r:.4f}, "
            f"E[seg]={pol.mean_segment_length():.3f}, drift={drift:+.4f}, sigma_W^2={var_w:.4f}, "
            f"H_tile_norm={pol.tile_entropy_norm():.4f}, corner={corner_p*100:.2f}%, max/min={max_p/min_p:.2f}x"
        )

    print("\n" + "=" * 88)
    print("3. EXACT ENTROPY LOSS OF K-STEP NON-ADJACENCY CONSTRAINT (K = 3, 4, 5, 6)")
    print("=" * 88)
    for n in (4, 5):
        g = build_transition_graph(n)
        h_exact = math.log2(parry_policy(g).lam)
        print(f"\nGrid G_{n} (exact r=1 entropy = {h_exact:.4f} bits/step):")
        for K in (3, 4, 5, 6):
            ns, lam_w = window_heuristic_spectral_radius(n, window=K)
            h_w = math.log2(lam_w) if lam_w > 0 else 0.0
            loss_pct = (1.0 - h_w / h_exact) * 100.0 if h_exact > 0 else 0.0
            print(f"  K={K}: states={ns:>5}, lambda={lam_w:.6f}, h={h_w:.4f} bits/step, entropy lost={loss_pct:5.1f}%")

    print("\n" + "=" * 88)
    print("4. SEEDED MONTE CARLO NON-LOCAL OBSERVABLES (PARRY, L=2000, 10 TRIALS)")
    print("=" * 88)
    for n in (4, 5, 6):
        g = build_transition_graph(n)
        pol = parry_policy(g)
        sums = [summarize_walk(pol.sample_walk(2000, seed=100 + k), n) for k in range(10)]
        print(
            f"G_{n} Parry: flips/step={np.mean([s.flips_per_step for s in sums]):.3f}, "
            f"cross/step={np.mean([s.crossings_per_step for s in sums]):.4f}, "
            f"topo/step={np.mean([s.topo_reconfigs_per_step for s in sums]):.3f}, "
            f"mean_revisit={np.mean([s.mean_revisit_steps for s in sums]):.2f} steps "
            f"({np.mean([s.mean_revisit_turns for s in sums]):.2f} turns), "
            f"cover_t={np.mean([s.cover_time for s in sums if s.cover_time is not None]):.1f}, "
            f"LZ={np.mean([s.lz_bits_per_step for s in sums]):.3f} bits/step"
        )

    print("\n" + "=" * 88)
    print("5. TILTED PERRON-FROBENIUS FRONTIER ON G_5 (REWARD = STRAIGHT STEP)")
    print("=" * 88)
    rew_straight = lambda s1, s2: 1.0 if turn_of_state(s2) == 0 else 0.0
    for beta in (-2.0, -1.0, -0.5, 0.0, 0.5, 1.0, 2.0, 3.0):
        pol = build_tilted_policy(g5, c5, edge_reward_fn=rew_straight, beta=beta)
        _, p_s, _ = pol.turn_rates()
        var_w = pol.asymptotic_winding_variance()
        print(
            f"  beta={beta:+.1f}: h={pol.entropy_bits:.4f} bits, p_S={p_s:.4f}, "
            f"E[seg]={pol.mean_segment_length():.3f}, sigma_W^2={var_w:.4f}, H_tile_norm={pol.tile_entropy_norm():.4f}"
        )

    print("\n" + "=" * 88)
    print("6. LOCAL TILTING PITFALLS ON G_5 (S-CURVE ZIG-ZAG & INTERIOR-TILE REWARDS)")
    print("=" * 88)
    rew_alt = lambda s1, s2: 1.0 if turn_of_state(s1) * turn_of_state(s2) == -1 else 0.0
    print("S-curve alternation (LR / RL):")
    for beta in (-1.0, 0.0, 1.0, 2.0):
        pol = build_tilted_policy(g5, c5, edge_reward_fn=rew_alt, beta=beta)
        print(
            f"  beta={beta:+.1f}: h={pol.entropy_bits:.4f} bits ({100*pol.entropy_bits/parry_policy(g5).entropy_bits:5.1f}%), "
            f"sigma_W^2={pol.asymptotic_winding_variance():.4f}"
        )
    rew_center = lambda s1, s2: 1.0 if (1 <= s2[2][0] <= 3 and 1 <= s2[2][1] <= 3) else 0.0
    print("Interior 3x3 preference:")
    for beta in (-1.0, 0.0, 1.0, 2.0):
        pol = build_tilted_policy(g5, c5, edge_reward_fn=rew_center, beta=beta)
        print(
            f"  beta={beta:+.1f}: h={pol.entropy_bits:.4f} bits, sigma_W^2={pol.asymptotic_winding_variance():.4f}, "
            f"H_tile_norm={pol.tile_entropy_norm():.4f}"
        )


if __name__ == "__main__":
    main()
