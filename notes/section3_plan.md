# Section 3 Plan: Visibility Equivalence, Finite Memory, and the Small-Grid Trichotomy

This plan captures the next phase of `docs/01_foundations/foundations.tex`, `src/`, and `lean/VisionSpaces/` for the $r = 1$ single-corridor model.

## 1. Mathematical Sequence (`docs/01_foundations/sections/03_structure.tex`)

1. **Theorem 3.1 — Equivalence of $\Vbox$ and $\Vocc$ at $r = 1$** (`lean/VisionSpaces/Equivalence.lean`):
   - Prove that for any corner tile $p \in \Vbox(v_t) \setminus \Vocc(v_t)$, we have $\dinf{v_{t \pm 1}}{p} = 2 > 1$.
   - Deduce $\Vbox(v_t) \cap \Vbox(v_{t+1}) = \Vocc(v_t) \cap \Vocc(v_{t+1})$ for all $0 \le t < L$.
   - Prove that under Condition (C2), $p \notin \LocFloor{t}$ (no path inside $\Vbox(v_t)$ can reach $p$ without stepping onto an orthogonally adjacent wall neighbor of $v_t$).
   - Conclude via Theorem 2.8 that $\ValidWalks{\Vbox}{N}{L} = \ValidWalks{\Vocc}{N}{L}$ for all $N, L$.

2. **Lemma 3.2 — Finite Memory ($I_t \subseteq [t-2, t+2]$)** (`lean/VisionSpaces/FiniteMemory.lean`):
   - Prove that for every $\Vbox$-realizable walk $\Walk$, the visible corridor interval satisfies $|s - t| \le 2$ for all $s \in I_t$ (hence $|I_t| \le 5$).
   - Conclude that $\Vbox$-realizability is a purely local sliding-window condition (a **Subshift of Finite Type**), representable by a finite directed **transition graph** $\mathcal{G}_N$ on valid short local walk snippets with transfer (adjacency) matrix $A_N$.
   - Connect this to the prototype's fixed-window heuristic (`WINDOW = 6`).

3. **Proposition 3.3 — Periodic vs. Non-Periodic Infinite Walks**:
   - Define infinite $\Vbox$-realizable walks $\Walk : \N \to \SqGrid{N}$ via the same local conditions.
   - Show via $\mathcal{G}_N$:
     - An infinite valid walk exists $\iff$ $\mathcal{G}_N$ has a directed cycle $\iff$ a *periodic* valid walk exists (pigeonhole on finite state space).
     - A *non-periodic* infinite walk exists $\iff$ $\mathcal{G}_N$ contains two distinct cycles sharing a state (a "figure-eight"), yielding uncountably many ($2^{\aleph_0}$) aperiodic walks and exponential growth $\Theta(\lambda_N^L)$ with $\lambda_N > 1$.

4. **Theorem 3.4 — Exact Small-Grid Trichotomy ($G_2, G_3, G_4$)**:
   - **$G_2$ ($2\times 2$)**: $\mathcal{G}_2$ is acyclic; $L_{\max}(2) = 2$; zero infinite walks. *(Prove in Lean 4!)*
   - **$G_3$ ($3\times 3$)**: $\mathcal{G}_3$ has only two isolated 8-cycles (CW/CCW perimeter ring); $|\ValidWalks{\Vbox}{3}{L}| = 2$ for all $L \ge 5$; periodic only, no dynamic reconfiguration.
   - **$G_4$ ($4\times 4$)**: Explicit figure-eight construction in $\mathcal{G}_4$ proving both uncountably many non-periodic infinite walks, genuine dynamic tile reconfiguration, and exponential path count $|\ValidWalks{\Vbox}{4}{L}| = \Theta(\lambda_4^L)$ ($\lambda_4 > 1$).

## 2. Computational Exploration & Figures (`src/`)

- Add `src/automaton.py`:
  - Build the exact transition graph $\mathcal{G}_N$ and transfer matrix $A_N$ for $N = 2, 3, 4, 5$.
  - Cross-check transfer-matrix counts against brute-force `src/search.py` for $N = 2, 3, 4$ and $L \le 10$ (exact equality test!).
  - Compute exact counts for large $L$, spectral radii $\lambda_N$ (growth rates), strongly connected components, and extract a minimal figure-eight pair of cycles on $G_4$.
- Add generated TikZ figure(s) via `src/tikz_gen.py` & `src/build_figures.py`:
  - Visualizing the $G_4$ figure-eight cycles (and/or growth-rate comparison across $G_2, G_3, G_4, G_5$).

## 3. Sync Companion Docs & Verification

- Update `docs/cheatsheet/cheatsheet.tex` (keep on 1 page) and add Section 3 exercises to `docs/workbook/exercises.tex` + `exercise_hints.tex`.
- Run `python build.py all` (figures, all PDFs into `out/`, zero-`sorry` Lean 4 build, Python tests).
