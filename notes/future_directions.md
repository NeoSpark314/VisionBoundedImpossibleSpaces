# Future Research & Design Directions (Brainstorming Notes)

This note collects open ideas across four tracks: (1) mathematical metrics for how "interesting" a corridor feels to a player, (2) pure mathematical extensions of the v1 formalization, (3) VR/perceptual model relaxations, and (4) interactive explorer & generator ideas.

---

## 1. Formalizing How "Interesting" a Walk Is (Player Experience Meets Math)

A valid infinite walk on $G_4$ or $G_5$ can still feel boring (e.g., repeating a short cycle) or physically unpleasant (e.g., endlessly spiraling clockwise). Because $\mathcal{W}_{V_\square}(N, L)$ is governed by a finite transition graph $\mathcal{G}_N$, "interestingness" can be decomposed into clean, measurable mathematical quantities—both for scoring individual walks and for biasing Markov generators on $\mathcal{G}_N$.

### 1.1 Unpredictability & Perceptual Entropy
- **Egocentric action encoding:** Map a walk $\gamma = (v_0, \dots, v_L)$ to relative player turns $a_t \in \{\mathsf{Straight}, \mathsf{Left}, \mathsf{Right}\}$.
- **Empirical complexity (single walk):** Measure $k$-gram Shannon entropy or Lempel–Ziv / compression complexity of $(a_t)$. Periodic walks (like $G_3$'s perimeter ring) have asymptotic entropy $0$.
- **Maximum-entropy Markov walks (Parry measure):** On any irreducible SCC of $\mathcal{G}_N$ with Perron–Frobenius left/right eigenvectors $\mathbf{v}, \mathbf{w}$ and eigenvalue $\lambda_N$, the Markov chain with transition probabilities
  $$P_{i \to j} = \frac{(A_N)_{ij}\, w_j}{\lambda_N\, w_i}$$
  is the unique *Parry measure* achieving the theoretical maximum topological entropy $h_{\mathrm{top}} = \log \lambda_N$ bits/step. Every walk of length $L$ is sampled nearly uniformly—giving maximal unpredictability inside the physical room.

### 1.2 Winding Balance & Chirality Neutrality (Avoiding Dizzying Spirals)
- **Cumulative winding number:** Assign $\tau_t \in \{-1, 0, +1\}$ for $(\mathsf{Right}, \mathsf{Straight}, \mathsf{Left})$ and track $W(t) = \sum_{s=1}^t \tau_s$.
- **Why $G_5$ beats $G_4$ in VR:** In Section 3 we saw that $\mathcal{G}_4$ splits into two disjoint chiral SCCs (CW and CCW), so *every* infinite walk on $G_4$ has $|W(t)| = \Theta(t)$—the player continuously turns in one direction (dizzying, and twists a cabled headset). Starting at $G_5$, the SCC is connected and chirality can reverse, allowing **zero-drift** ($\lim W(t)/t = 0$) or **bounded-winding** ($|W(t)| \le C$) infinite walks!
- **Run-length variety:** A corridor that zig-zags every step feels cramped; a good architectural mix balances straight runs of length $1, 2, 3, \dots$ with balanced left/right turns.

### 1.3 "Impossibility" & Cognitive-Map Contradiction
- **Reconfiguration density:** Fraction of steps (or tiles) where a previously visible physical tile flips $\mathsf{Wall} \leftrightarrow \mathsf{Floor}$ across an unseen gap, or changes local topology (straight $\leftrightarrow$ corner $\leftrightarrow$ perpendicular crossing).
- **Perpendicular crossing density:** Distinguish mild "breathing" reconfigurations (like switching between $\alpha$ and $\beta$ in the $G_4$ figure-eight) from full perpendicular self-crossings (like Figure 2), which create the strongest sense of impossible space.
- **Revisit horizon (human spatial-memory gap):** Because walking is 1:1 tracked (no redirected walking), revisiting the exact same physical tile $v_{t_1} = v_{t_2}$ feels convincing only if $|t_2 - t_1|$—and the number of turns in between—exceeds the player's internal path-integration horizon. A natural objective is maximizing the minimum (or median) revisit gap $\min \{|t_2 - t_1| : v_{t_1} = v_{t_2}\}$, or counting **turns between revisits**.

### 1.4 Spatial Coverage & Mixing
- **Physical room utilization:** Shannon entropy of tile visit frequencies $\pi(p)$ over $G_N$, and **cover time** (expected steps to visit every tile). Comparing the Parry measure's stationary tile distribution across $G_4, G_5, G_6$ shows which tiles are naturally over-/under-used (e.g., corners vs. interior).

### 1.5 Decision Density & Post-Hoc Dead-End Spurs (Alcoves & Treasure Branches)
- **Why single corridors feel passive:** Even a high-entropy single corridor gives the player zero navigational choices—only forward or backward.
- **Grafting dead-end spurs onto a valid backbone:** After generating a valid backbone corridor $\gamma = (v_0, \dots, v_L)$, attach short valid side branches (spurs) $\sigma = (u_0 = v_{t^\star}, u_1, \dots, u_k)$ ($k \ge 1$) that terminate in dead ends (e.g., alcoves or treasure rooms).
- **Decision density metric:** Fraction of backbone steps $t$ offering a genuine fork (backbone vs. side branch), plus average spur depth $k$.
- **Why this is a sweet spot mathematically:** The resulting virtual topology is a **spined tree** (a *caterpillar* when $k = 1$), so full backtracking persistence still holds cleanly (grid state $C_x$ is indexed by tree vertex $x \in T$ rather than step $t$), while the player gets real exploration choices and rewards without needing full cyclic maze topology.

### 1.6 Multi-Objective Interestingness & Weighted Automaton Generation
- Combine metrics into a local edge/snippet reward $R(q \to q')$ (e.g., bonus for straight runs, penalty for large $|W(t)|$, bonus for chirality reversals, bonus for spur-graftable tiles, memory penalty for recently visited physical tiles) and solve a **tilted Perron–Frobenius / max-entropy Markov chain** on $\mathcal{G}_N$.
- Result: an $O(1)$-per-step, **zero-dead-end** procedural generator whose output is provably 100% perceptually consistent by Corollary 3.5 (`cor:no-uturn`)—completely replacing backtracking DFS heuristics like `WINDOW = 6`.

---

## 2. Pure Mathematical Theory Extensions (Paper 1 Section 4+ & Paper 2)

### 2.1 Higher Vision Radius ($r \ge 2$) and True Line-of-Sight Occlusion *(Natural Section 4)*
- **Separating $V_\square^{(r)}$ from $V_{\mathrm{occ}}^{(r)}$:** At $r = 1$, corner occlusion was redundant (Theorem 3.2, `thm:box-occ-equiv`) and Condition (C3) collapsed into (C2) (Corollary 3.5, `cor:no-uturn`). At $r = 2$:
  - Formalize clean discrete line-of-sight occlusion models (e.g., shadowcasting, symmetric Bresenham / supercover rays, or corridor-wall visibility polygons).
  - Find the minimal grid and walk proving $\mathcal{W}_{V_\square^{(2)}}(N, L) \subsetneq \mathcal{W}_{V_{\mathrm{occ}}^{(2)}}(N, L)$.
  - Test whether Condition (C3) becomes genuinely independent of Condition (C2) at $r = 2$.
- **Finite memory at general $r$ (connection to Snake-in-the-Box!):** Does $|I_t|$ stay bounded for all $r \ge 1$? Inside a $(2r+1)\times(2r+1)$ box, a locally induced corridor is literally an induced path ("snake") in $G_{2r+1}$, whose max length grows as $\Theta(r^2)$ rather than $\Theta(r)$! Does overlap consistency (C3) tighten $|I_t|$ back down, or does SFT memory order grow quadratically in $r$?
- **Minimal room size $N^*(r)$:** Determine the exact threshold room sizes for (a) existence of infinite walks, (b) dynamic reconfiguration / exponential growth, and (c) chirality reversal as functions of $r$.

### 2.2 Rectangular Grids $G_{N,M}$, Non-Square Rooms, and General Graphs
- **Rectangular classification at $r = 1$:**
  - Note: our $G_4$ figure-eight $(\alpha, \beta)$ only uses $y \in \{0, 1, 2\}$, so it already fits inside the $12$-tile rectangular grid **$G_{4,3}$**!
  - Classify $G_{2,M}$ (conjecture: acyclic for all $M$, with $L_{\max}(2, 2) = 2$ and $L_{\max}(2, M) = M + 1$ for $M \ge 3$?) and $G_{3,M}$ ($M = 3$: periodic only; $M \ge 4$: exponential growth!).
  - What is the smallest rectangular grid admitting chirality reversal ($G_{5,3}$? $G_{5,4}$? $G_{5,5}$?)?
- **Non-convex physical play areas (real living rooms!):** Remove obstacle/furniture tiles from $G_{N,M}$ (an arbitrary subgraph $H \subseteq G_{N,M}$). Which graph invariants of $H$ determine whether an infinite / aperiodic / chirality-neutral corridor exists?
- **Alternative lattices:** Hexagonal grids (no $90^\circ$ corners; degree 3!) and triangular grids—how do the minimal room sizes and $\lambda_\infty$ compare?

### 2.3 Spectral & Asymptotic Analysis of $\lambda_N$
- **Finite-size scaling:** We have $\lambda_2 = 0$, $\lambda_3 = 1$, $\lambda_4 \approx 1.2852$ ($\lambda^6 - \lambda^5 - 1 = 0$), $\lambda_5 \approx 1.5417$, $\lambda_6 \approx 1.7219$, approaching the silver ratio $\lambda_\infty = 1 + \sqrt{2} \approx 2.4142$.
  - What is the convergence rate of $\lambda_\infty - \lambda_N$ as $N \to \infty$ (e.g., $\Theta(1/N^2)$ as in diffusion/Laplacian eigenvalue scaling)?
  - Can we find the minimal polynomial of $\lambda_5$ via $D_4$ quotienting of its $156$-state SCC?
- **Quantifying heuristic loss:** Measure the exact entropy gap $\log \lambda_N - \log \lambda_N^{(\text{WINDOW}=W)}$ lost by the fixed-window heuristic (`WINDOW = 6, PAD = 1`) as a function of $N$ and $W$.

### 2.4 Beyond Single Corridors: Dead-End Spurs, Rooms, and Virtual Floor-Plan Embeddings
These form a natural ladder of generalizations, all unified by replacing the 1D path $P_L$ with a **virtual floor-plan graph $H_{\mathrm{virt}}$** (a subgraph of $\mathbb{Z}^2$) equipped with a locally consistent immersion $f : H_{\mathrm{virt}} \to G_N$:

1. **Post-hoc dead-end spurs (caterpillar & spined-tree corridors):**
   - Given a valid $V_\square$-realizable backbone walk $\gamma$ in $G_N$, attach dead-end side branches $\sigma = (v_{t^\star}, u_1, \dots, u_k)$ ($k \ge 1$).
   - **Key consistency check:** Grafting $u_1$ at junction $v_{t^\star}$ turns $u_1$ from $\mathsf{Wall}$ to $\mathsf{Floor}$ for every backbone step $t$ that sees $u_1$, so:
     - $u_1$ cannot be orthogonally adjacent to any other visible backbone tile $v_s$ ($s \neq t^\star$) without violating (C2) (no accidental $2\times 2$ open corners or shortcuts);
     - any earlier/later backbone passage where $u_1$ must be $\mathsf{Wall}$ must be separated from the junction's visibility window by an unseen gap;
     - stepping onto $u_1, \dots, u_k$ must itself obey (C1)–(C3) along the tree neighborhood (and interestingly, for deeper spurs $k \ge 2$ or $3$, walking into the dead end leaves the backbone behind in the fog—so even a dead-end treasure branch can dynamically reconfigure the room and then seamlessly restore the backbone junction on the way back!).
   - **Open questions:** What is the exact local condition (analogous to Corollary 3.5, `cor:no-uturn`) for grafting a length-$1$ alcove or length-$k$ spur onto $\gamma$? What is the maximum **spur-grafting density** achievable on $G_4$ and $G_5$? Can a dead-end spur be grafted *after* backbone generation in linear time via a simple local visibility mask?

2. **Multi-tile rooms + connecting corridors (architectural variety):**
   - Real VR environments need open rooms ($2\times 2$, $2\times 3$, $3\times 3$) connected by corridors, not just $1$-tile tunnels.
   - **Mathematical formulation:** Generalize the walk $\gamma$ to a virtual floor-plan graph $H_{\mathrm{virt}}$ containing rectangular room subgrids ($a \times b$ grid patches) connected via $1$-tile corridor bridges. Replace Condition (C2) with **local inducedness**: for every player position $x \in H_{\mathrm{virt}}$, the visible floor set $F_x$ must induce the *exact* subgraph of $H_{\mathrm{virt}}$ inside $V_x$—so tiles that are adjacent inside the same virtual room are allowed to be adjacent in $G_N$, while distinct corridor segments or separate rooms may never merge across a missing wall (formalizing the `PAD = 1` rule in `stuff/prototype_generator.ts`).
   - **Open questions:**
     - What is the **minimal physical grid $G_N$** that can host a sequence of $2\times 2$ (or $3\times 3$) virtual rooms connected by dynamically reconfiguring corridors (at $r = 1$ and $r = 2$)?
     - How does room size $a \times b$ interact with vision radius $r$? (For example, at $r = 1$, a $3\times 3$ room fits inside a single $V_\square$ from its center, whereas a $4\times 4$ room already has fog inside the room itself—allowing walls *on the opposite side of the same room* to reconfigure!)
     - Can rooms also serve as **dead-end treasure rooms** grafted onto a backbone corridor (combining ideas 1 and 2)?

3. **General branching trees, virtual cycles, and stateful spaces:**
   - **Branching trees:** When can a fixed room $G_N$ host an infinite binary tree of corridors with full backtracking persistence?
   - **Non-trivial virtual loops (impossible manifolds):** Allow $H_{\mathrm{virt}}$ itself to contain cycles (e.g., walking around a virtual block returns you to the same virtual room—or a shifted/overlapping portal layout), formalizing the bridge to Suma et al.'s overlapping-room impossible spaces.
   - **Stateful / non-persistent impossible spaces:** Relax global persistence ($C_x$ indexed by virtual position $x \in H_{\mathrm{virt}}$) to path-history-dependent worlds (like *Antichamber* or *Manifold Garden*), where turning around after an unseen gap can legitimately lead somewhere new.

---

## 3. Perceptual & VR-Specific Model Variants

- **Directional Field of View (FOV cone / facing direction):** Instead of a $360^\circ$ lantern box $B_\infty(v_t, r)$, model a player with position *and* heading $(v_t, \theta_t)$ who only sees tiles in a forward cone/half-plane.
  - Trade-off: if head-turning is unconstrained, $360^\circ$ rotation at a fixed tile forces the omnidirectional neighborhood anyway; if tiles can reconfigure whenever they leave the instantaneous view frustum ("blink / look-away" impossible spaces), much tighter rooms become possible!
- **Continuous geometry ($\mathbb{R}^2$):** Replace discrete grid tiles with continuous corridor width $w$, minimum turning radius, and Euclidean visibility disk $B_2(p, R)$ (or polygon line-of-sight). Check whether the discrete $N^*(r)$ thresholds converge to a clean continuous ratio $D_{\mathrm{room}} / R$.
- **Multi-player shared physical space:** Two players walking simultaneously in $G_N$ with visibility sets $V^{(1)}, V^{(2)}$: can they share a consistent impossible space (or independent personal spaces) while maintaining a physical separation buffer $d_\infty(v_t^{(1)}, v_t^{(2)}) \ge d_{\mathrm{safe}}$?

---

## 4. Interactive Tools & Implementation (`web/` & `src/`)

- **Interactive Web Explorer (`web/`):**
  - Dual-view browser app: left pane shows the player's first-person / lantern-fog local view $V_t$; right pane shows the "god view" of $G_N$ where walls outside $V_t$ quietly morph as you walk!
  - Toggleable modes: $V_+ / V_\square / V_{\mathrm{occ}}$, grid size $N \times M$, radius $r \in \{1, 2\}$, and live interestingness telemetry (winding number $W(t)$, revisit gap, reconfiguration count, empirical entropy).
- **Automaton-backed generator export:** Export $\mathcal{G}_N$ and weighted Markov policies (Parry max-entropy, chirality-balanced, max-revisit-gap) from Python to TypeScript so the VR prototype can generate infinite, provably glitch-free corridors in real time.
