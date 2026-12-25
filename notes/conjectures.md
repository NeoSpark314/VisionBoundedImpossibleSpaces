# Conjectures & Proven Results Log

A running log of mathematical findings tested computationally in `src/`, formalized in `docs/`, and verified in `lean/`.

## Verified in Part I & Lean 4 (Section 2)

1. **Intrinsic Characterization (Theorem 2.8 / `intrinsic_iff_realizable`)**:
   - $V$-realizability $\iff$ Locally Induced (C2) + Step-to-Step Overlap Consistency ($F_t \cap V_{t+1} = F_{t+1} \cap V_t$).
2. **Degeneracy of $V_+$ (Proposition 2.9 / `vplus_always_realizable`)**:
   - Under $V_+(v_t) = B_1(v_t, 1)$, *every* corridor walk is $V_+$-realizable.

## Verified in Part I & Lean 4 (Section 3)

3. **Equivalence of $V_\square$ and $V_{\mathrm{occ}}$ at $r = 1$ (Lemma 3.1 & Theorem 3.2 / `lem:occluded-overlap`, `thm:box-occ-equiv`; Lean: `vbox_iff_vocc_realizable`)**:
   - Any occluded corner $p \in V_\square(v_t) \setminus V_{\mathrm{occ}}(v_t)$ satisfies $d_\infty(v_{t\pm 1}, p) = 2 > 1$, so $V_\square(v_t) \cap V_\square(v_{t+1}) = V_{\mathrm{occ}}(v_t) \cap V_{\mathrm{occ}}(v_{t+1})$ and under (C2) $I_t^\square = I_t^{\mathrm{occ}}$.
   - Consequence: $\mathcal{W}_{V_\square}(N, L) = \mathcal{W}_{V_{\mathrm{occ}}}(N, L)$ for all $N, M, L$; corner occlusion is redundant at $r = 1$.

4. **Finite Memory & Local No-U-Turn Characterization (Lemma 3.4 & Corollary 3.5 / `lem:finite-memory`, `cor:no-uturn`; Lean: `vbox_interval_bound`, `vbox_realizable_iff_no_uturn`)**:
   - For every $V_\square$-locally-induced walk, $I_t \subseteq [t-2, t+2]$ ($|I_t| \le 5$).
   - Sharper collapse at $r = 1$: $V_\square$-realizability $\iff$ no 3-step U-turn ($d_1(v_k, v_{k+3}) > 1$ for all $k \le L - 3$).
   - Thus $V_\square$-realizable walks form a Subshift of Finite Type of order 3 with exact transition graph $\mathcal{G}_N$ on valid 3-tile snippets and transfer matrix $A_N$ ($|\mathcal{W}_{V_\square}(N, L)| = \mathbf{e}_0^\top A_N^{L-2} \mathbf{1}$ for $L \ge 2$).

5. **Periodic vs. Aperiodic Infinite Walks (Proposition 3.10 / `prop:periodic-aperiodic`)**:
   - Infinite walk exists $\iff$ $\mathcal{G}_N$ has a directed cycle $\iff$ periodic walk exists.
   - Aperiodic walk exists $\iff$ $\mathcal{G}_N$ has a figure-eight (two distinct first-return cycles sharing a state) $\implies$ $2^{\aleph_0}$ aperiodic walks and exponential growth ($\lambda_N > 1$).

6. **Exact Small-Grid Trichotomy (Theorem 3.11 / `thm:trichotomy`; Lean: `g2_no_vbox_walk_len_ge_3`, `g3_anchored_unique_cycles`, `g4_fig8_prefix_realizable`, `g4_fig8_injective`)**:
   - **$G_2$ ($2 \times 2$)**: $\mathcal{G}_2$ has 8 states, 0 edges (acyclic); $L_{\max}(2) = 2$; zero infinite walks ($\lambda_2 = 0$).
   - **$G_3$ ($3 \times 3$)**: $\mathcal{G}_3$ has 44 states, 48 edges, two isolated 8-cycles (CW/CCW perimeter); $|\mathcal{W}_{V_\square}(3, L)| = 2$ for all $L \ge 5$ ($\lambda_3 = 1$); static interior, no dynamic reconfiguration.
   - **$G_4$ ($4 \times 4$)**: $\mathcal{G}_4$ has 104 states, 160 edges, two symmetric 36-state chiral SCCs; minimal anchored figure-eight $(\alpha, \beta)$ of lengths 8 and 10 at $q_0 = ((0,0),(1,0),(2,0))$ yields $2^{\aleph_0}$ aperiodic walks, dynamic tile reconfiguration, and $|\mathcal{W}_{V_\square}(4, L)| = \Theta(\lambda_4^L)$ where $\lambda_4^6 - \lambda_4^5 - 1 = 0$ ($\lambda_4 \approx 1.285199$).
   - **$G_5$ ($5 \times 5$)**: $\mathcal{G}_5$ has 188 states, 328 edges, a single 156-state SCC (chirality reversal possible), $\lambda_5 \approx 1.541710$. Infinite-grid upper bound on $\mathbb{Z}^2$: silver ratio $\lambda_\infty = 1 + \sqrt{2} \approx 2.414214$.

## Verified in Part II & Lean 4 (`02_interestingness`, `Winding.lean`)

7. **Egocentric No-Same-Turn Equivalence & Winding Speed Limit (Lemma 2.2 & Corollary 2.3 / `lem:egocentric-uturn`, `cor:winding-half`; Lean: `no_uturn_iff_no_same_turn`, `winding_abs_bound`)**:
   - Avoiding $3$-step U-turns is equivalent to forbidding consecutive identical turns ($\mathsf{LL}$ or $\mathsf{RR}$), immediately bounding $|W(k)| \le (k+1)/2$.

8. **Exact Revisit Horizon & $K$-Step Non-Adjacency Threshold (Theorem 2.4 & Corollary 2.5 / `thm:revisit-horizon`, `cor:window-exact`; Lean: `no_close_approach_le_6`, `revisit_gap_ge_8`)**:
   - Every $V_\square$-realizable walk on $\mathbb{Z}^2$ automatically satisfies $d_1(v_i, v_j) > 1$ for all $2 \le |j-i| \le 6$ and $v_i \neq v_j$ for all $1 \le |j-i| \le 7$ (sharp at the $8$-cycle).
   - Thus any $K$-step non-adjacency constraint incurs $0\%$ entropy loss for $K \le 6$; strict loss begins at $K = 7$ ($25.5\%$ on $G_4$, $13.4\%$ on $G_5$).

9. **Winding Dichotomy & Bounded-Winding Automaton (Theorem 2.6 & Proposition 4.3 / `thm:winding-dichotomy`, `prop:bounded-winding-capacity`; Lean: `g4_ccw_winding_lower_bound`, `g5_zero_winding_realizable`, `g5_zero_winding_bounded`)**:
   - Universal minimum span: $|W(t)| \le 1$ terminates on every finite grid $G_{N,M}$.
   - $G_4$: 9-orbit rotation-invariant potential $\phi \in [-4, 0]$ proves $3 W(k) \ge k - 4$ inside $\mathcal{G}_4^{\mathrm{CCW}}$ (every cycle satisfies $1/3 \le W(C)/|C| \le 1/2$); $\mathcal{G}_4^{(W_{\max})}$ is acyclic for all finite $W_{\max}$.
   - $G_5$ (and $G_{5,3}$): admits a $16$-step zero-winding periodic S-loop with $|W(k)| \le 2$, exact zero-drift Parry walks ($\sigma_W^2 \approx 3.4406$ vs. $1.6211$ on $G_6$ and $(\sqrt{2}-1)/2 \approx 0.2071$ on $\mathbb{Z}^2$), and bounded-winding product automata $\mathcal{G}_5^{(4)}$ ($78.8\%$ max entropy) and $\mathcal{G}_6^{(4)}$ ($88.9\%$ max entropy).

10. **Impossibility of Exact Uniform Tile Coverage & Hamiltonian Cycles (Theorem 3.3 & Corollary 3.4 / `thm:no-uniform-coverage`, `cor:no-hamiltonian`)**:
    - On every finite grid $G_{N,M}$ ($N, M \ge 2$), no stationary valid $r = 1$ walk achieves $\pi_{\mathrm{tile}}(p) = 1/(NM)$ for all tiles (and no $V_\square$-realizable periodic Hamiltonian cycle exists), proved via the Corner Domino Cascade.
    - Exact LP max-min uniformity ceiling rises from $85.7\%$ ($3/56$ on $G_4$) to $98.0\%$ ($G_8$), while unbiased Parry minimum corner share drops from $77.2\%$ ($G_4$) to $20.6\%$ ($G_8$).

## Verified in Part III & Lean 4 (`03_floorplans`, `FloorPlan.lean`)

11. **Universal $r = 1$ Floor-Plan Collapse (Theorems 2.4 & 2.5 / `thm:fp-c2-implies-c3`, `thm:fp-vbox-iff-vocc`; Lean: `fp_c2_implies_c3`, `fp_vbox_iff_vocc`)**:
    - For *every* floor-plan immersion $(H, \phi)$ into $G_{N,M}$ at $r = 1$ (paths, trees, multi-tile rooms, cyclic graphs), local injectivity (F1) + local inducedness (C2) automatically implies edge-wise perceptual consistency (C3), and $V_\square = V_{\mathrm{occ}}$ identically.

12. **Tree Characterization, Spur-Depth Staircase & Infinite Binary Trees (Proposition 3.1, Theorems 3.3 & 3.4 / `prop:tree-no-uturn`, `thm:no-every-step-branching`, `thm:spur-tree-thresholds`; Lean: `t_junction_stem_unique_next`, `g3_perimeter_no_alcove`)**:
    - Tree realizability ($\Delta(T) \le 4$) reduces to avoiding $3$-edge U-turns; $1$-tile alcove grafting obeys $d_1(u_1, v_{t\pm 2}) > 1$ ($O(L)$ post-hoc grafting).
    - Strict every-step binary branching is impossible even on $\mathbb{Z}^2$ (perpendicular stem has a unique valid continuation).
    - Exact max spur depth: $0$ on $G_3$, $1$ on $G_{4,3}$, $2$ on $G_4$, and $\infty$ starting on $G_{5,3} \subseteq G_5$.
    - Minimal grid hosting an infinite persistent binary tree: $G_{5,3}$ ($96$ winning states; $288$ on $G_5$; $0$ on $G_4$).

13. **Rigid Multi-Tile Rooms, Universal Room-Margin Bound, $G_4$ Chirality Persistence & Bounded-Winding Final Steering (Lemma 4.2, Corollary 4.3, Theorem 4.5, Proposition 4.6 / `lem:doorway-clearance`, `cor:room-margin-bound`, `thm:g4-room-chirality`, `prop:bounded-final-steer`; Lean: `doorway_no_wall_hug`)**:
    - Exact local doorway law: $d_1(c_2, r) > 1$ for all $r \in R$, implying the universal room-margin bound $\max(N - a, M - b) \ge 2$ for any rigid $a \times b$ room on $G_{N,M}$ admitting an exiting corridor of length $L \ge 3$ (and generalizing directly to non-convex polyomino rooms outside inner reflex notches).
    - Minimal grids: $G_{4,3} \subseteq G_4$ for rigid $2\times 2$ and $2\times 3$ rooms ($64$ pass-through $2\times 2$ gadgets on $G_4$, $0$ for $3\times 3$); $G_{5,3} \subseteq G_5$ for rigid $3\times 3$ rooms ($176$ pass-through gadgets on $G_5$).
    - **Chirality persistence on $G_4$:** Zero $2\times 2$, $2\times 3$, or $2\times 4$ pass-through rooms on $G_4$ can bridge $\mathcal{G}_4^{\mathrm{CCW}} \leftrightarrow \mathcal{G}_4^{\mathrm{CW}}$ (even with transient entry/exit corridors).
    - Inside $\mathcal{G}_5^{(4)}$ ($|W| \le 4$) and $\mathcal{G}_6^{(4)}$, every state steers cleanly into a $1$-exit final $2\times 2$ room in $\le 4$ steps or a $3\times 3$ room in $\le 5$ steps.

## Open Questions for Part IV+ (Virtual Cycles & Higher Radii)

14. **Virtual macro-cycles and discrete holonomy ($r = 1$)**:
    - Characterize when a floor plan $H$ containing cycles (two corridors rejoining in a virtual loop) admits a globally consistent immersion into $G_N$ (discrete holonomy/monodromy obstructions).
15. **Radius $r = 2$ with vs. without line-of-sight occlusion**:
    - At $r = 2$, construct the smallest grid and walk where line-of-sight occlusion strictly expands the set of realizable walks (separating $V_\square^{(2)}$ from $V_{\mathrm{occ}}^{(2)}$), and determine whether Condition (C3) becomes strictly independent of (C2).
16. **Asymptotics of $\lambda_N$ as $N \to \infty$**:
    - Quantify the finite-size convergence rate of $\lambda_\infty - \lambda_N$ as a function of $N$.
