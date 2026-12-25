# Future Research & Design Directions (Paper 3+ Roadmap)

Papers 1 (`docs/01_foundations/`), 2 (`docs/02_interestingness/`), and 3 (`docs/03_floorplans/`) resolve both single corridors and tree-structured floor plans (dead-end spurs, infinite binary trees, and rigid multi-tile rooms) at $r = 1$, including visibility equivalence, finite memory, the $G_2 / G_3 / G_4$ trichotomy, revisit horizons ($K \le 6$ non-adjacency redundancy), the $G_4$ vs. $G_5$ winding dichotomy, impossibility of exact uniform tile coverage, Parry/tilted chains, the winding-bounded product automaton $\mathcal{G}_N^{(W_{\max})}$, Universal $r = 1$ Floor-Plan Collapse, spur-depth staircase ($0/1/2/\infty$), $G_4$ room chirality persistence, and bounded-winding final-room steering.

This note tracks the **remaining open directions** across four tracks (no overlap with already-completed results in Papers 1–3).

---

## 1. Remaining Single-Corridor Questions ($r = 1$)

- **Online non-local revisit repulsion:** Paper 2 solves local Markov tilting and global winding caps ($\mathcal{G}_N^{(W_{\max})}$), but physical revisit gaps are non-local. Design a lightweight online memory penalty on $\mathcal{G}_N$ (or $\mathcal{G}_N^{(W_{\max})}$) that maximizes minimum/median revisit intervals (in steps and intermediate turns) while preserving $O(1)$ dead-end-free generation.
- **Rectangular grid classification ($G_{N,M}$):**
  - Paper 2 showed $G_{4,3}$ already achieves exponential growth (two chiral $16$-state SCCs, $W/L \in [\frac{2}{5}, \frac{1}{2}]$) and **$G_{5,3}$** is already chirality-neutral (one $46$-state SCC, hosting the $16$-step zero-winding cycle $\gamma_{\mathrm{S}}$).
  - Still open: complete proof for $G_{2,M}$ (conjecture: acyclic for all $M$, with $L_{\max}(2,2)=2$ and $L_{\max}(2,M)=M+1$ for $M \ge 3$) and $G_{3,M}$ ($M=3$ periodic; $M \ge 4$ exponential).
- **Non-convex physical play areas & alternative lattices:** Remove furniture/obstacle tiles ($H \subseteq G_{N,M}$) or switch to hexagonal/triangular lattices—which graph invariants govern existence of aperiodic and chirality-neutral corridors?
- **Spectral asymptotics of $\lambda_N$:** Quantify the convergence rate of $\lambda_\infty - \lambda_N$ to $1 + \sqrt{2}$ as $N \to \infty$ (e.g., $\Theta(1/N^2)$), and find the minimal polynomial of $\lambda_5$ via $D_4$ quotienting of its $156$-state SCC.

---

## 2. Paper 4 Candidate: Virtual Macro-Cycles & Oversized Chambers ($r = 1$)

Paper 3 resolved tree-structured floor plans (dead-end spurs, infinite binary trees, and rigid $2\times 2, 2\times 3, 3\times 3$ rooms as macro-edges) at $r = 1$. Remaining floor-plan topologies at $r = 1$:

1. **Virtual macro-cycles and discrete holonomy:**
   - Allowing cycles in $H_{\mathrm{virt}}$ (two corridors rejoining in a virtual loop) introduces discrete holonomy/monodromy obstructions analogous to self-overlapping architectural loops (Suma et al.).
2. **Oversized non-rigid chambers ($4\times 4+$ at $r = 1$) and stateful spaces:**
   - Exploiting interior fog inside $4\times 4+$ rooms so opposite walls of a single chamber can dynamically reconfigure.
   - Relaxing global persistence to path-history-dependent worlds (turning around after an unseen gap can lead somewhere new).

---

## 3. Higher Vision Radii ($r \ge 2$) & Perceptual Variants

- **Separating $V_\square^{(r)}$ from $V_{\mathrm{occ}}^{(r)}$ at $r = 2$:** Formalize discrete line-of-sight occlusion (shadowcasting / supercover rays / corridor-wall visibility polygons), find the minimal witness separating $\mathcal{W}_{V_\square^{(2)}}$ from $\mathcal{W}_{V_{\mathrm{occ}}^{(2)}}$, and test whether Condition (C3) becomes strictly independent of (C2).
- **Finite-memory order in $r$ (Snake-in-the-Box connection):** Inside a $(2r+1)\times(2r+1)$ box, an induced path can have length $\Theta(r^2)$—determine whether (C3) keeps SFT memory linear or quadratic in $r$, and find minimal room thresholds $N^*(r)$.
- **Directional FOV cones & continuous $\mathbb{R}^2$ geometry:** Compare $360^\circ$ lantern boxes against heading-dependent view frustums ("look-away" reconfiguration) and continuous Euclidean visibility disks $B_2(p, R)$.
- **Multi-player shared physical space:** Two simultaneous walkers maintaining consistent spaces plus a physical separation buffer $d_\infty(v_t^{(1)}, v_t^{(2)}) \ge d_{\mathrm{safe}}$.

---

## 4. Planned Progression & Implementation Architecture (Order: A → B → C)

To keep Python research cleanly separated from TypeScript runtime apps—and deploy both the academic explorer and the 3D WebXR game together cleanly on a single GitHub Pages site—we use a **unified `web/` TypeScript workspace** fed by Python-exported JSON artifacts (`data/`):

- **Stage A — Online Algorithm Bridge (`src/export/` → `data/`):**
  - Benchmark a lightweight **online revisit-repulsion** heuristic on $\mathcal{G}_N^{(W_{\max})}$ (down-weighting recently visited physical tiles while staying inside the recurrent SCC) so generation preserves $O(1)$/step dead-end-free operation while widening revisit intervals.
  - Export compact precomputed policy tables (`data/policies/`, e.g., transition graphs, Parry/tilted weights, room macro-edges, BFS final-room steering tables) so TypeScript never re-implements Perron–Frobenius or Tarjan SCC at runtime, plus golden cross-language test vectors (`data/conformance.json`) verified in `vitest`.
- **Stage B — Shared TS Engine & 2D Web Explorer (`web/packages/engine/`, `web/apps/explorer/`):**
  - **Shared zero-DOM TS core (`web/packages/engine/`, `@vision-spaces/engine`):** Loads `data/policies/`, runs $O(1)$-per-step streaming generation, online revisit repulsion, spur/room grafting, `checkWalk()`, and live telemetry ($W(t)$, revisit gap, flip count). Zero game branding or 3D dependencies.
  - **Interactive 2D Paper Companion & Explorer (`web/apps/explorer/`):** Deploys to `/` on GitHub Pages (with compiled PDFs under `/papers/`); dual-pane view (lantern-fog view $V_t$ beside a live god view of $G_N$ showing out-of-view wall morphing, rooms, spurs, and live metrics).
- **Stage C — 3D WebXR VR Game (`web/apps/vr-game/`):**
  - Deploys to `/game/` on the same GitHub Pages site via the shared `web/` build pipeline.
  - Imports `@vision-spaces/engine` as a pure workspace dependency and keeps 100% of game title, gameplay loop, dead-end loot/encounters, 3D/WebXR rendering, and audio isolated inside `web/apps/vr-game/`.
