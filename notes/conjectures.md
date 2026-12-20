# Conjectures & Proven Results Log

A running log of mathematical findings tested computationally in `src/`, formalized in `docs/`, and verified in `lean/`.

## Verified in Paper & Lean 4 (Section 2)

1. **Intrinsic Characterization (Theorem 2.8 / `intrinsic_iff_realizable`)**:
   - $V$-realizability $\iff$ Locally Induced (C2) + Step-to-Step Overlap Consistency ($F_t \cap V_{t+1} = F_{t+1} \cap V_t$).
2. **Degeneracy of $V_+$ (Proposition 2.9 / `vplus_always_realizable`)**:
   - Under $V_+(v_t) = B_1(v_t, 1)$, *every* corridor walk is $V_+$-realizable.

## Verified in Paper & Lean 4 (Section 3)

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

## Open Questions for Section 4+ (Higher Radii & Occlusion)

7. **Radius $r = 2$ with vs. without line-of-sight occlusion**:
   - At $r = 2$, construct the smallest grid and walk where line-of-sight occlusion strictly expands the set of realizable walks (separating $V_\square^{(2)}$ from $V_{\mathrm{occ}}^{(2)}$), and determine whether Condition (C3) becomes strictly independent of (C2).
8. **Asymptotics of $\lambda_N$ as $N \to \infty$**:
   - Quantify the finite-size convergence rate of $\lambda_\infty - \lambda_N$ as a function of $N$.
9. **Generalization to rectangular grids $G_{N,M}$ and branching mazes**:
   - Classify rectangular grids $G_{2,M}$ and $G_{3,M}$ under $r = 1$, and extend the model from single corridors to branching graphs/rooms.
