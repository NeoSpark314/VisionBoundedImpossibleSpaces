# Conjectures & Open Questions

A running log of candidate theorems, edge cases, and questions to test computationally in `src/` before proving in `paper/` (and later `lean/`).

## Active Questions (v1: $r = 1$, single non-branching walk)

1. **Degeneracy of $V_+$ ($B_1(u, 1)$)**:
   - *Claim*: Under the 5-tile plus-shape neighborhood $V_+(u) = B_1(u, 1)$, every non-backtracking walk on $G_N$ ($N \ge 2$) admits a perceptually consistent dynamic grid $(C_t)$.
   - *Status*: Proved directly in `02_model.tex` (since $B_1(v_t, 1) \cap B_1(v_{t+1}, 1) = \{v_t, v_{t+1}\}$).

2. **Minimum grid size $N_{\min}$ for an infinite (periodic) walk**:
   - Under full $3 \times 3$ vision $V_\square(u) = B_\infty(u, 1)$: What is the smallest $N$ such that $G_N$ admits an infinite valid walk? (Check $N = 3, 4, 5$ in Python.)
   - Under corner-occluded $3 \times 3$ vision $V_{\text{occ}}(v_t)$: Does allowing diagonal corner-touching strictly reduce $N_{\min}$ compared to $V_\square$?

3. **Unseen-gap characterization (Equivalence Theorem)**:
   - Formalize and prove the exact necessary and sufficient condition on $\gamma = (v_0, \dots, v_L)$ (without mentioning $C_t$) for a perceptually consistent dynamic grid $(C_t)$ to exist under $V_\square$ and under $V_{\text{occ}}$.

4. **Comparison with fixed-window heuristic (`WINDOW = 6`, `PAD = 1`)**:
   - When is a fixed index gap $|i - j| > W$ sufficient for $V_\square$? Construct the smallest counterexample where $|i - j| > 6$ still causes a visual pop (if one exists) or prove it is sufficient.
