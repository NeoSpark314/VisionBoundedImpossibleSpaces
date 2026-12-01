# Conjectures & Proven Results Log

A running log of mathematical findings tested computationally in `src/`, formalized in `paper/`, and verified in `lean/`.

## Verified in Paper & Lean 4 (Section 2)

1. **Intrinsic Characterization (Theorem 2.8 / `intrinsic_iff_realizable`)**:
   - $V$-realizability $\iff$ Locally Induced (C2) + Step-to-Step Overlap Consistency ($F_t \cap V_{t+1} = F_{t+1} \cap V_t$).
2. **Degeneracy of $V_+$ (Proposition 2.9 / `vplus_always_realizable`)**:
   - Under $V_+(v_t) = B_1(v_t, 1)$, *every* corridor walk is $V_+$-realizable.

## New Discoveries from Phase 2 (`src/search.py`) — Ready for Section 3 & Lean 4!

3. **Equivalence of $V_\square$ and $V_{\mathrm{occ}}$ at $r = 1$ (Ready to prove!)**:
   - *Finding*: Computational search on $G_2, G_3, G_4$ up to $L = 12$ found **zero** walks valid under $V_{\mathrm{occ}}$ that fail under $V_\square$.
   - *Proof sketch*: Any corner tile $p = v_t + (\sigma_x, \sigma_y) \in V_\square(v_t) \setminus V_{\mathrm{occ}}(v_t)$ is behind two orthogonal walls, so $v_{t-1}, v_{t+1} \in \{v_t + (-\sigma_x, 0), v_t + (0, -\sigma_y)\}$, which gives $d_\infty(v_{t\pm 1}, p) = 2 > 1$. Hence $p$ **never** lies in $V_\square(v_t) \cap V_\square(v_{t\pm 1})$, and cannot lie in $I_t^\square$ without violating (C2).
   - *Consequence*: $\mathcal{W}_{V_\square}(N, L) = \mathcal{W}_{V_{\mathrm{occ}}}(N, L)$ for **all** $N, M, L$! Corner occlusion at $r = 1$ is provably redundant; occlusion only affects realizability at $r \ge 2$.

4. **Exact Small-Grid Classification under $V_\square$ (and $V_{\mathrm{occ}}$)**:
   - **$G_2$ ($2 \times 2$)**: $|\mathcal{W}_{V_\square}(2, L)| = 1, 2, 2, 0, 0, \dots$ — maximum walk length is $L_{\max}(2) = 2$ (no infinite walk exists).
   - **$G_3$ ($3 \times 3$)**: $|\mathcal{W}_{V_\square}(3, L)| = 1, 2, 4, 6, 8, 2, 2, 2, \dots$ — for all $L \ge 5$, there are **exactly 2** anchored valid walks (the two orientations of the static perimeter 8-cycle around the central pillar $(1,1)$). No dynamic reconfiguration occurs on $G_3$.
   - **$G_4$ ($4 \times 4$)**: $|\mathcal{W}_{V_\square}(4, L)| = 1, 2, 4, 8, 16, 28, 32, 24, 24, 36, 48, \dots$ — **$G_4$ is the smallest square grid** admitting genuine dynamic reconfiguration (self-crossing walks) and exponential growth!

## Open Questions for Phase 3+

5. **Growth rate of $|\mathcal{W}_{V_\square}(N, L)|$**:
   - Can we compute the exact transfer matrix / finite-state automaton on the sliding local window to get the exact asymptotic growth rate $\lambda_N = \lim_{L\to\infty} |\mathcal{W}_{V_\square}(N, L)|^{1/L}$ for $N = 4, 5, \dots$?
6. **Comparison with fixed-window heuristic (`WINDOW = 6`, `PAD = 1`)**:
   - Quantify how restrictive `WINDOW = 6` + `PAD = 1` is compared to the exact $V_\square$ condition on $G_4$ and $G_5$.
7. **Radius $r = 2$ with vs. without occlusion**:
   - At $r = 2$, construct the smallest grid and walk where line-of-sight occlusion strictly expands the set of realizable walks.
