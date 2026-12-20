/-!
# Vision-Bounded Impossible Spaces — Section 2 Formalization (v1: Single Corridor, r = 1)

This module mirrors `docs/01_foundations/sections/02_model.tex` (`\label{sec:model}`) 1-to-1:
- `def:grid`: Physical grid `inGrid`, Manhattan metric `d1`, Chebyshev metric `dinf`, balls `B1`, `Binf`.
- `def:walk`: Non-backtracking corridor walk `CorridorWalk`.
- `def:visibility`: Radius-1 visibility models `Vplus`, `Vbox`, `Vocc`.
- `def:interval`: Visible corridor interval `inVisibleInterval` and local floor set `inLocalFloor`.
- `def:extrinsic`: Perceptually consistent realization `ConsistentRealization` and `IsRealizable`.
- `thm:intrinsic`: `intrinsic_iff_realizable`.
- `prop:vplus-degenerate`: `vplus_always_realizable`.
-/

namespace VisionSpaces

/-! ## 2.1 Physical Grid and Metrics -/

/-- An integer lattice point in `ℤ²`. -/
structure Tile where
  x : Int
  y : Int
  deriving DecidableEq, Repr

/-- Corresponds to Definition 2.1: membership in the `N × M` physical grid `G_{N,M}`. -/
def inGrid (N M : Nat) (p : Tile) : Prop :=
  0 ≤ p.x ∧ p.x < N ∧ 0 ≤ p.y ∧ p.y < M

/-- Manhattan (`ℓ₁`) distance on `ℤ²`, used for orthogonal movement. -/
def d1 (u v : Tile) : Nat :=
  (u.x - v.x).natAbs + (u.y - v.y).natAbs

/-- Chebyshev (`ℓ_∞`) distance on `ℤ²`, used for square vision windows. -/
def dinf (u v : Tile) : Nat :=
  max (u.x - v.x).natAbs (u.y - v.y).natAbs

/-- Closed Manhattan ball `B₁(u, r)` restricted to `G_{N,M}`. -/
def B1 (N M : Nat) (u : Tile) (r : Nat) (p : Tile) : Prop :=
  inGrid N M p ∧ d1 u p ≤ r

/-- Closed Chebyshev ball `B_∞(u, r)` restricted to `G_{N,M}`. -/
def Binf (N M : Nat) (u : Tile) (r : Nat) (p : Tile) : Prop :=
  inGrid N M p ∧ dinf u p ≤ r

theorem d1_self (u : Tile) : d1 u u = 0 := by
  simp [d1]

theorem d1_symm (u v : Tile) : d1 u v = d1 v u := by
  unfold d1
  omega

theorem dinf_le_d1 (u v : Tile) : dinf u v ≤ d1 u v := by
  unfold dinf d1
  omega

theorem d1_eq_zero_iff (u v : Tile) : d1 u v = 0 ↔ u = v := by
  cases u with | mk ux uy =>
  cases v with | mk vx vy =>
  unfold d1
  dsimp only
  constructor
  · intro h
    have hx : ux = vx := by omega
    have hy : uy = vy := by omega
    subst hx; subst hy; rfl
  · intro h
    cases h
    omega

/-! ## 2.2 Corridor Walks -/

/-- Corresponds to Definition 2.2 (Non-Backtracking Walk) of length `L` in `G_{N,M}`. -/
structure CorridorWalk (N M L : Nat) where
  v : Fin (L + 1) → Tile
  in_grid : ∀ t : Fin (L + 1), inGrid N M (v t)
  step_unit : ∀ (t : Nat) (h : t + 1 ≤ L),
    d1 (v ⟨t, by omega⟩) (v ⟨t + 1, by omega⟩) = 1
  no_foldback : ∀ (t : Nat) (h1 : 1 ≤ t) (h2 : t + 1 ≤ L),
    v ⟨t + 1, by omega⟩ ≠ v ⟨t - 1, by omega⟩

/-- A corridor walk is anchored if `v₀ = (0, 0)`. -/
def CorridorWalk.isAnchored {N M L : Nat} (γ : CorridorWalk N M L) : Prop :=
  γ.v ⟨0, Nat.zero_lt_succ L⟩ = ⟨0, 0⟩

/-! ## 2.3 Radius-1 Visibility Neighborhoods -/

/-- Immediate corridor neighbor set `N_t(γ)` from Definition 2.4. -/
def isImmediateNeighbor {N M L : Nat} (γ : CorridorWalk N M L)
    (t : Fin (L + 1)) (q : Tile) : Prop :=
  ∃ s : Fin (L + 1), (s.val + 1 = t.val ∨ t.val + 1 = s.val) ∧ γ.v s = q

/-- Corresponds to Definition 2.4(1): Manhattan plus-shape `V₊(v_t) = B₁(v_t, 1)`. -/
def Vplus {N M L : Nat} (γ : CorridorWalk N M L) (t : Fin (L + 1)) (p : Tile) : Prop :=
  B1 N M (γ.v t) 1 p

/-- Corresponds to Definition 2.4(2): Full `3 × 3` box `V_□(v_t) = B_∞(v_t, 1)`. -/
def Vbox {N M L : Nat} (γ : CorridorWalk N M L) (t : Fin (L + 1)) (p : Tile) : Prop :=
  Binf N M (γ.v t) 1 p

/-- Corresponds to Definition 2.4(3): Corner-occluded `3 × 3` box `V_occ(v_t)`.
A diagonal neighbor `p` of `v_t` is visible iff at least one of the two shared
orthogonal neighbors `⟨p.x, (v_t).y⟩` or `⟨(v_t).x, p.y⟩` belongs to `N_t(γ)`. -/
def Vocc {N M L : Nat} (γ : CorridorWalk N M L) (t : Fin (L + 1)) (p : Tile) : Prop :=
  B1 N M (γ.v t) 1 p ∨
    (inGrid N M p ∧ d1 (γ.v t) p = 2 ∧ dinf (γ.v t) p = 1 ∧
      (isImmediateNeighbor γ t ⟨p.x, (γ.v t).y⟩ ∨
       isImmediateNeighbor γ t ⟨(γ.v t).x, p.y⟩))

theorem vplus_sub_vocc {N M L : Nat} (γ : CorridorWalk N M L)
    (t : Fin (L + 1)) (p : Tile) :
    Vplus γ t p → Vocc γ t p :=
  Or.inl

theorem vocc_sub_vbox {N M L : Nat} (γ : CorridorWalk N M L)
    (t : Fin (L + 1)) (p : Tile) :
    Vocc γ t p → Vbox γ t p := by
  intro h
  rcases h with ⟨hg, hd1⟩ | ⟨hg, _, hdinf, _⟩
  · exact ⟨hg, Nat.le_trans (dinf_le_d1 _ _) hd1⟩
  · exact ⟨hg, Nat.le_of_eq hdinf⟩

/-! ## 2.4 Extrinsic Model: Perceptually Consistent Dynamic Grids -/

/-- The two possible states of a grid tile. -/
inductive TileState where
  | Wall
  | Floor
  deriving DecidableEq, Repr

/-- Corresponds to Definition 2.5: membership `s ∈ I_t` in the visible corridor interval. -/
def inVisibleInterval {N M L : Nat} (γ : CorridorWalk N M L)
    (V : Fin (L + 1) → Tile → Prop) (t s : Fin (L + 1)) : Prop :=
  ∀ k : Fin (L + 1), min t.val s.val ≤ k.val → k.val ≤ max t.val s.val → V t (γ.v k)

/-- Corresponds to Definition 2.5: membership `p ∈ F_t(γ)` in the local floor set. -/
def inLocalFloor {N M L : Nat} (γ : CorridorWalk N M L)
    (V : Fin (L + 1) → Tile → Prop) (t : Fin (L + 1)) (p : Tile) : Prop :=
  ∃ s : Fin (L + 1), inVisibleInterval γ V t s ∧ γ.v s = p

/-- Corresponds to Condition (C2): No Visible Shortcuts (Locally Induced). -/
def LocallyInduced {N M L : Nat} (γ : CorridorWalk N M L)
    (V : Fin (L + 1) → Tile → Prop) : Prop :=
  ∀ t i j : Fin (L + 1),
    inVisibleInterval γ V t i →
    inVisibleInterval γ V t j →
    (i.val + 2 ≤ j.val ∨ j.val + 2 ≤ i.val) →
    d1 (γ.v i) (γ.v j) > 1

/-- Corresponds to Definition 2.6: A `V`-consistent realization `(C_t)_{t=0}^L` of `γ`. -/
structure ConsistentRealization {N M L : Nat} (γ : CorridorWalk N M L)
    (V : Fin (L + 1) → Tile → Prop) where
  C : Fin (L + 1) → Tile → TileState
  local_fidelity : ∀ (t : Fin (L + 1)) (p : Tile),
    V t p → (C t p = TileState.Floor ↔ inLocalFloor γ V t p)
  locally_induced : LocallyInduced γ V
  no_popping : ∀ (t : Nat) (h : t + 1 ≤ L) (p : Tile),
    V ⟨t, by omega⟩ p → V ⟨t + 1, by omega⟩ p →
    C ⟨t, by omega⟩ p = C ⟨t + 1, by omega⟩ p

/-- A corridor walk `γ` is `V`-realizable if it admits a `V`-consistent realization. -/
def IsRealizable {N M L : Nat} (γ : CorridorWalk N M L)
    (V : Fin (L + 1) → Tile → Prop) : Prop :=
  Nonempty (ConsistentRealization γ V)

/-! ## 2.5 Intrinsic Characterization and Warm-Up Results -/

/-- Equation (1) from Theorem 2.8: `F_t(γ) ∩ V_{t+1} = F_{t+1}(γ) ∩ V_t`. -/
def OverlapConsistent {N M L : Nat} (γ : CorridorWalk N M L)
    (V : Fin (L + 1) → Tile → Prop) : Prop :=
  ∀ (t : Nat) (h : t + 1 ≤ L) (p : Tile),
    V ⟨t, by omega⟩ p → V ⟨t + 1, by omega⟩ p →
    (inLocalFloor γ V ⟨t, by omega⟩ p ↔ inLocalFloor γ V ⟨t + 1, by omega⟩ p)

/-- Corresponds to `thm:intrinsic` (Intrinsic Characterization). -/
theorem intrinsic_iff_realizable {N M L : Nat} (γ : CorridorWalk N M L)
    (V : Fin (L + 1) → Tile → Prop) :
    IsRealizable γ V ↔ (LocallyInduced γ V ∧ OverlapConsistent γ V) := by
  constructor
  · rintro ⟨R⟩
    refine ⟨R.locally_induced, ?_⟩
    intro t h p hv0 hv1
    rw [← R.local_fidelity ⟨t, by omega⟩ p hv0,
        ← R.local_fidelity ⟨t + 1, by omega⟩ p hv1,
        R.no_popping t h p hv0 hv1]
  · rintro ⟨hInd, hOv⟩
    classical
    refine ⟨{
      C := fun t p => if inLocalFloor γ V t p then TileState.Floor else TileState.Wall
      local_fidelity := by
        intro t p _
        by_cases hp : inLocalFloor γ V t p
        · simp [hp]
        · simp [hp]
      locally_induced := hInd
      no_popping := by
        intro t h p hv0 hv1
        have hiff := hOv t h p hv0 hv1
        by_cases hp : inLocalFloor γ V ⟨t, by omega⟩ p
        · have hp' : inLocalFloor γ V ⟨t + 1, by omega⟩ p := hiff.mp hp
          simp [hp, hp']
        · have hp' : ¬ inLocalFloor γ V ⟨t + 1, by omega⟩ p := fun h1 => hp (hiff.mpr h1)
          simp [hp, hp']
    }⟩

/-- Key lattice lemma for Proposition 2.9: if `d₁(u, v) = 1`, then
`B₁(u, 1) ∩ B₁(v, 1) = {u, v}`. -/
theorem b1_inter_adjacent {u v p : Tile}
    (huv : d1 u v = 1) (hup : d1 u p ≤ 1) (hvp : d1 v p ≤ 1) :
    p = u ∨ p = v := by
  cases u with | mk ux uy =>
  cases v with | mk vx vy =>
  cases p with | mk px py =>
  unfold d1 at huv hup hvp
  dsimp only at huv hup hvp
  by_cases h1 : px = ux ∧ py = uy
  · left; rcases h1 with ⟨rfl, rfl⟩; rfl
  · right
    have hx : px = vx := by omega
    have hy : py = vy := by omega
    subst hx; subst hy; rfl

/-- Two steps along a non-backtracking walk always have `d₁ = 2` (never `≤ 1`). -/
theorem d1_two_steps {N M L : Nat} (γ : CorridorWalk N M L)
    (t : Nat) (h1 : 1 ≤ t) (h2 : t + 1 ≤ L) :
    d1 (γ.v ⟨t - 1, by omega⟩) (γ.v ⟨t + 1, by omega⟩) = 2 := by
  have hs1 := γ.step_unit (t - 1) (by omega)
  have hs2 := γ.step_unit t h2
  have hne := γ.no_foldback t h1 h2
  have hprev : (⟨t - 1 + 1, by omega⟩ : Fin (L + 1)) = ⟨t, by omega⟩ := by
    apply Fin.ext; dsimp only; omega
  rw [hprev] at hs1
  generalize ha : γ.v ⟨t - 1, by omega⟩ = a at hs1 hne ⊢
  generalize hb : γ.v ⟨t, by omega⟩ = b at hs1 hs2
  generalize hc : γ.v ⟨t + 1, by omega⟩ = c at hs2 hne ⊢
  cases a with | mk ax ay =>
  cases b with | mk bx by_ =>
  cases c with | mk cx cy =>
  unfold d1 at hs1 hs2 ⊢
  dsimp only at hs1 hs2 ⊢
  have hne' : ¬ (cx = ax ∧ cy = ay) := by
    intro ⟨hx, hy⟩
    apply hne
    subst hx; subst hy; rfl
  omega

/-- Under `V₊`, the visible interval `I_t` contains only indices with `|s - t| ≤ 1`. -/
theorem vplus_interval_bound {N M L : Nat} (γ : CorridorWalk N M L)
    (t s : Fin (L + 1)) (hs : inVisibleInterval γ (Vplus γ) t s) :
    t.val ≤ s.val + 1 ∧ s.val ≤ t.val + 1 := by
  constructor
  · exact Nat.le_of_not_lt fun hgt => by
      have hk : Vplus γ t (γ.v ⟨t.val - 2, by omega⟩) :=
        hs ⟨t.val - 2, by omega⟩ (by dsimp only; omega) (by dsimp only; omega)
      have h2 := d1_two_steps γ (t.val - 1) (by omega) (by omega)
      have hidx1 : (⟨t.val - 1 - 1, by omega⟩ : Fin (L + 1)) = ⟨t.val - 2, by omega⟩ := by
        apply Fin.ext; dsimp only; omega
      have hidx2 : (⟨t.val - 1 + 1, by omega⟩ : Fin (L + 1)) = t := by
        apply Fin.ext; dsimp only; omega
      rw [hidx1, hidx2] at h2
      have hd := hk.2
      rw [d1_symm] at hd
      omega
  · exact Nat.le_of_not_lt fun hgt => by
      have hk : Vplus γ t (γ.v ⟨t.val + 2, by omega⟩) :=
        hs ⟨t.val + 2, by omega⟩ (by dsimp only; omega) (by dsimp only; omega)
      have h2 := d1_two_steps γ (t.val + 1) (by omega) (by omega)
      have hidx1 : (⟨t.val + 1 - 1, by omega⟩ : Fin (L + 1)) = t := by
        apply Fin.ext; rfl
      have hidx2 : (⟨t.val + 1 + 1, by omega⟩ : Fin (L + 1)) = ⟨t.val + 2, by omega⟩ := by
        apply Fin.ext; rfl
      rw [hidx1, hidx2] at h2
      have hd := hk.2
      omega

/-- Corresponds to `prop:vplus-degenerate` (Degeneracy of `V₊`):
every corridor walk is `V₊`-realizable. -/
theorem vplus_always_realizable {N M L : Nat} (γ : CorridorWalk N M L) :
    IsRealizable γ (Vplus γ) := by
  rw [intrinsic_iff_realizable]
  constructor
  · -- (C2) Locally Induced: at most 3 indices in I_t, so |i - j| ≥ 2 means {i, j} = {t-1, t+1}
    intro t i j hi hj hsep
    have bi := vplus_interval_bound γ t i hi
    have bj := vplus_interval_bound γ t j hj
    rcases hsep with hij | hji
    · have ht1 : 1 ≤ t.val := by omega
      have ht2 : t.val + 1 ≤ L := by omega
      have h2 := d1_two_steps γ t.val ht1 ht2
      have hhi : i = ⟨t.val - 1, by omega⟩ := by apply Fin.ext; dsimp only; omega
      have hhj : j = ⟨t.val + 1, by omega⟩ := by apply Fin.ext; dsimp only; omega
      rw [hhi, hhj, h2]; omega
    · have ht1 : 1 ≤ t.val := by omega
      have ht2 : t.val + 1 ≤ L := by omega
      have h2 := d1_two_steps γ t.val ht1 ht2
      have hhi : i = ⟨t.val + 1, by omega⟩ := by apply Fin.ext; dsimp only; omega
      have hhj : j = ⟨t.val - 1, by omega⟩ := by apply Fin.ext; dsimp only; omega
      rw [hhi, hhj, d1_symm, h2]; omega
  · -- Overlap consistency: V₊(v_t) ∩ V₊(v_{t+1}) = {v_t, v_{t+1}}, both in F_t and F_{t+1}
    intro t h p hv0 hv1
    have hstep := γ.step_unit t h
    have hp := b1_inter_adjacent hstep hv0.2 hv1.2
    have hself : ∀ (u : Fin (L + 1)), inLocalFloor γ (Vplus γ) u (γ.v u) := by
      intro u
      refine ⟨u, ?_, rfl⟩
      intro k hk1 hk2
      have hku : k = u := by apply Fin.ext; omega
      rw [hku]
      exact ⟨γ.in_grid u, by rw [d1_self]; omega⟩
    have hnext : inLocalFloor γ (Vplus γ) ⟨t, by omega⟩ (γ.v ⟨t + 1, by omega⟩) := by
      refine ⟨⟨t + 1, by omega⟩, ?_, rfl⟩
      intro k hk1 hk2
      dsimp only at hk1 hk2
      by_cases hkt : k.val = t
      · have hkeq : k = ⟨t, by omega⟩ := by apply Fin.ext; exact hkt
        rw [hkeq]
        exact ⟨γ.in_grid _, by rw [d1_self]; omega⟩
      · have hkeq : k = ⟨t + 1, by omega⟩ := by apply Fin.ext; dsimp only; omega
        rw [hkeq]
        exact ⟨γ.in_grid _, by rw [hstep]; exact Nat.le_refl 1⟩
    have hprev : inLocalFloor γ (Vplus γ) ⟨t + 1, by omega⟩ (γ.v ⟨t, by omega⟩) := by
      refine ⟨⟨t, by omega⟩, ?_, rfl⟩
      intro k hk1 hk2
      dsimp only at hk1 hk2
      by_cases hkt : k.val = t
      · have hkeq : k = ⟨t, by omega⟩ := by apply Fin.ext; exact hkt
        rw [hkeq]
        exact ⟨γ.in_grid _, by rw [d1_symm, hstep]; exact Nat.le_refl 1⟩
      · have hkeq : k = ⟨t + 1, by omega⟩ := by apply Fin.ext; dsimp only; omega
        rw [hkeq]
        exact ⟨γ.in_grid _, by rw [d1_self]; omega⟩
    rcases hp with rfl | rfl
    · exact ⟨fun _ => hprev, fun _ => hself ⟨t, by omega⟩⟩
    · exact ⟨fun _ => hself ⟨t + 1, by omega⟩, fun _ => hnext⟩

end VisionSpaces
