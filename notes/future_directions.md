# Future Research & Design Directions (Paper 3+ Roadmap)

Papers 1 (`docs/01_foundations/`) and 2 (`docs/02_interestingness/`) resolve single non-branching corridors at $r = 1$, including visibility equivalence, finite memory, the $G_2 / G_3 / G_4$ trichotomy, revisit horizons ($W \le 6$ non-adjacency redundancy), the $G_4$ vs. $G_5$ winding dichotomy, impossibility of exact uniform tile coverage, Parry/tilted chains, and the winding-bounded product automaton $\mathcal{G}_N^{(W_{\max})}$.

This note tracks the **remaining open directions** across four tracks (no overlap with already-completed results in Papers 1–2).

---

## 1. Remaining Single-Corridor Questions ($r = 1$)

- **Online non-local revisit repulsion:** Paper 2 solves local Markov tilting and global winding caps ($\mathcal{G}_N^{(W_{\max})}$), but physical revisit gaps are non-local. Design a lightweight online memory penalty on $\mathcal{G}_N$ (or $\mathcal{G}_N^{(W_{\max})}$) that maximizes minimum/median revisit intervals (in steps and intermediate turns) while preserving $O(1)$ dead-end-free generation.
- **Rectangular grid classification ($G_{N,M}$):**
  - Paper 2 showed $G_{4,3}$ already achieves exponential growth (two chiral $16$-state SCCs, $W/L \in [\frac{2}{5}, \frac{1}{2}]$) and **$G_{5,3}$** is already chirality-neutral (one $46$-state SCC, hosting the $16$-step zero-winding cycle $\gamma_{\mathrm{S}}$).
  - Still open: complete proof for $G_{2,M}$ (conjecture: acyclic for all $M$, with $L_{\max}(2,2)=2$ and $L_{\max}(2,M)=M+1$ for $M \ge 3$) and $G_{3,M}$ ($M=3$ periodic; $M \ge 4$ exponential).
- **Non-convex physical play areas & alternative lattices:** Remove furniture/obstacle tiles ($H \subseteq G_{N,M}$) or switch to hexagonal/triangular lattices—which graph invariants govern existence of aperiodic and chirality-neutral corridors?
- **Spectral asymptotics of $\lambda_N$:** Quantify the convergence rate of $\lambda_\infty - \lambda_N$ to $1 + \sqrt{2}$ as $N \to \infty$ (e.g., $\Theta(1/N^2)$), and find the minimal polynomial of $\lambda_5$ via $D_4$ quotienting of its $156$-state SCC.

---

## 2. Paper 3 Candidate: Floor-Plan Topologies ($r = 1$)

Replace the 1D path walk with a **virtual floor-plan graph $H_{\mathrm{virt}} \subseteq \mathbb{Z}^2$** equipped with a locally consistent immersion $f : H_{\mathrm{virt}} \to G_N$:

1. **Post-hoc dead-end spurs (caterpillar & spined-tree corridors):**
   - Graft short valid side branches $\sigma = (v_{t^\star}, u_1, \dots, u_k)$ ($k \ge 1$) onto a valid backbone corridor $\gamma$ to add navigational choices and alcoves/treasure branches while keeping full backtracking persistence ($C_x$ indexed by tree vertex $x \in T$).
   - **Open questions:** Exact local grafting condition (analogous to Paper 1 Corollary 3.5, `cor:no-uturn`), maximum **decision / spur-grafting density** on $G_4$ and $G_5$, linear-time post-hoc grafting via local visibility masks, and deep spurs ($k \ge 2, 3$) that reconfigure the backbone behind the player and restore the junction on return.

2. **Multi-tile rooms + connecting corridors:**
   - Model $H_{\mathrm{virt}}$ as rectangular room subgrids ($a \times b$ grid patches) connected via $1$-tile corridor bridges, generalizing Condition (C2) to **local inducedness**: inside $V_x$, $F_x$ must induce the exact subgraph of $H_{\mathrm{virt}}$ (formalizing `PAD = 1` in `stuff/prototype_generator.ts`).
   - **Open questions:** Minimal physical grid $G_N$ hosting dynamically reconfiguring sequences of $2\times 2$ or $3\times 3$ rooms; interaction between room size $a \times b$ and vision radius $r$ (e.g., a $4\times 4$ room at $r = 1$ has interior fog allowing opposite walls of the same room to reconfigure); combining rooms as dead-end treasure branches.

3. **General branching trees, virtual cycles, and stateful spaces:**
   - Minimal $G_N$ hosting an infinite binary tree of corridors with full backtracking persistence.
   - Allowing cycles in $H_{\mathrm{virt}}$ (impossible manifolds / overlapping-room bridges to Suma et al.).
   - Relaxing global persistence to path-history-dependent worlds (turning around after an unseen gap can lead somewhere new).

---

## 3. Higher Vision Radii ($r \ge 2$) & Perceptual Variants

- **Separating $V_\square^{(r)}$ from $V_{\mathrm{occ}}^{(r)}$ at $r = 2$:** Formalize discrete line-of-sight occlusion (shadowcasting / supercover rays / corridor-wall visibility polygons), find the minimal witness separating $\mathcal{W}_{V_\square^{(2)}}$ from $\mathcal{W}_{V_{\mathrm{occ}}^{(2)}}$, and test whether Condition (C3) becomes strictly independent of (C2).
- **Finite-memory order in $r$ (Snake-in-the-Box connection):** Inside a $(2r+1)\times(2r+1)$ box, an induced path can have length $\Theta(r^2)$—determine whether (C3) keeps SFT memory linear or quadratic in $r$, and find minimal room thresholds $N^*(r)$.
- **Directional FOV cones & continuous $\mathbb{R}^2$ geometry:** Compare $360^\circ$ lantern boxes against heading-dependent view frustums ("look-away" reconfiguration) and continuous Euclidean visibility disks $B_2(p, R)$.
- **Multi-player shared physical space:** Two simultaneous walkers maintaining consistent spaces plus a physical separation buffer $d_\infty(v_t^{(1)}, v_t^{(2)}) \ge d_{\mathrm{safe}}$.

---

## 4. Planned Progression & Implementation Architecture (Order: A → B → C)

To keep Python research cleanly separated from TypeScript runtime apps without duplicating math three times, follow a 3-stage progression with a shared TypeScript engine (`packages/engine/`) fed by Python-exported JSON artifacts (`data/`):

- **Stage A — Paper 3 & Algorithm Exploration (`docs/03_floorplans/`, `src/algorithms/`):**
  - Explore, prove, and benchmark efficient $r = 1$ online generation algorithms in Python: online revisit-repulsion penalties on $\mathcal{G}_N^{(W_{\max})}$, post-hoc dead-end spur grafting, and multi-tile room + corridor generation.
- **Stage B — Python Exporter, Shared TS Engine & Web Explorer (`src/export/` → `data/` → `packages/engine/` → `web/`):**
  - **Data-driven handoff (`src/export/` → `data/`):** Export compact precomputed policy tables (`data/policies/`, e.g., `g5_parry.json`, `g5_bw4.json`) so TypeScript never re-implements Perron–Frobenius or Tarjan SCC at runtime, plus golden cross-language test vectors (`data/conformance.json`) verified in `vitest`.
  - **Shared zero-DOM TS core (`packages/engine/`, `@vision-spaces/engine`):** Loads `data/policies/`, runs $O(1)$-per-step streaming generation, online revisit repulsion, spur/room grafting, `checkWalk()`, and live telemetry ($W(t)$, revisit gap, flip count).
  - **Interactive Web Explorer (`web/`, Vite + GitHub Pages):** Imports `@vision-spaces/engine` (no game branding); dual-pane view (lantern-fog first-person view $V_t$ beside a live god view of $G_N$ showing out-of-view wall morphing) + links to compiled PDFs.
- **Stage C — VR Dungeon Crawler (`game/`):**
  - Imports `@vision-spaces/engine` as a pure dependency and keeps 100% of game title, gameplay loop, dead-end loot/encounters, 3D/WebXR rendering, and audio isolated inside `game/`.
