import VisionSpaces.Model

/-!
# Vision-Bounded Impossible Spaces — Equivalence of `V_□` and `V_occ` at `r = 1` (`thm:box-occ-equiv`)

This module mirrors `docs/01_foundations/sections/03_structure.tex` (`\label{sec:equiv}`):
- `occluded_corner_far_from_neighbor`: any occluded corner `p ∈ V_□(v_t) \ V_occ(v_t)`
  lies at Chebyshev distance `2` from every immediate corridor neighbor `v_{t±1}`.
- `vbox_inter_eq_vocc_inter`: `V_□(v_t) ∩ V_□(v_{t+1}) = V_occ(v_t) ∩ V_occ(v_{t+1})`.
- `visibleInterval_vbox_iff_vocc`: under Condition (C2), `I_t^□ = I_t^occ`.
- `vbox_iff_vocc_realizable`: `thm:box-occ-equiv` (`IsRealizable γ (Vbox γ) ↔ IsRealizable γ (Vocc γ)`).
-/

namespace VisionSpaces

/-- Helper: if `p` is in `B_∞(u, 1)` but not in `B₁(u, 1)`, then `p` is a diagonal
neighbor of `u`, i.e., `d₁(u, p) = 2` and `d_∞(u, p) = 1`. -/
theorem diag_of_box_not_plus {N M : Nat} {u p : Tile}
    (hbox : Binf N M u 1 p) (hnot : ¬ B1 N M u 1 p) :
    d1 u p = 2 ∧ dinf u p = 1 := by
  have hg : inGrid N M p := hbox.1
  have hdinf : dinf u p ≤ 1 := hbox.2
  have hd1 : ¬ d1 u p ≤ 1 := fun h => hnot ⟨hg, h⟩
  cases u with | mk ux uy =>
  cases p with | mk px py =>
  simp only [d1, dinf] at hdinf hd1 ⊢
  omega

/-- Helper: any tile `q` orthogonally adjacent to a diagonal corner `p` of `u` that
also lies inside `B_∞(u, 1)` must be one of the two shared orthogonal neighbors
`⟨p.x, u.y⟩` or `⟨u.x, p.y⟩`. -/
theorem shared_orth_of_diag_step {u p q : Tile}
    (hd1 : d1 u p = 2) (hdinf : dinf u p = 1)
    (hstep : d1 q p = 1) (hqbox : dinf u q ≤ 1) :
    q = ⟨p.x, u.y⟩ ∨ q = ⟨u.x, p.y⟩ := by
  cases u with | mk ux uy =>
  cases p with | mk px py =>
  cases q with | mk qx qy =>
  simp only [d1, dinf] at hd1 hdinf hstep hqbox
  dsimp only
  by_cases h1 : qx = px ∧ qy = uy
  · left; rcases h1 with ⟨rfl, rfl⟩; rfl
  · right
    have hx : qx = ux := by omega
    have hy : qy = py := by omega
    subst hx; subst hy; rfl

/-- Corresponds to Step 1 of Theorem 3.1:
if `p ∈ V_□(v_t) \ V_occ(v_t)` is an occluded corner tile at step `t`, then for any
immediate neighbor step `s` (`|s - t| = 1`), we have `d_∞(v_s, p) = 2` (so `p ∉ V_□(v_s)`). -/
theorem occluded_corner_far_from_neighbor {N M L : Nat} (γ : CorridorWalk N M L)
    (t s : Fin (L + 1)) (p : Tile)
    (hadj : s.val + 1 = t.val ∨ t.val + 1 = s.val)
    (hbox : Vbox γ t p) (hnocc : ¬ Vocc γ t p) :
    dinf (γ.v s) p = 2 := by
  have hnplus : ¬ B1 N M (γ.v t) 1 p := fun h => hnocc (Or.inl h)
  have ⟨hd1, hdinf⟩ := diag_of_box_not_plus hbox hnplus
  have hstep : d1 (γ.v t) (γ.v s) = 1 := by
    rcases hadj with h1 | h2
    · have hs := γ.step_unit s.val (by omega)
      have hts : (⟨s.val + 1, by omega⟩ : Fin (L + 1)) = t := by apply Fin.ext; exact h1
      rw [hts, d1_symm] at hs
      exact hs
    · have hs := γ.step_unit t.val (by omega)
      have hst : (⟨t.val + 1, by omega⟩ : Fin (L + 1)) = s := by apply Fin.ext; exact h2
      rw [hst] at hs
      exact hs
  have hnot_qx : γ.v s ≠ ⟨p.x, (γ.v t).y⟩ := by
    intro heq
    apply hnocc
    right
    exact ⟨hbox.1, hd1, hdinf, Or.inl ⟨s, hadj, heq⟩⟩
  have hnot_qy : γ.v s ≠ ⟨(γ.v t).x, p.y⟩ := by
    intro heq
    apply hnocc
    right
    exact ⟨hbox.1, hd1, hdinf, Or.inr ⟨s, hadj, heq⟩⟩
  generalize hu : γ.v t = u at hd1 hdinf hstep hnot_qx hnot_qy
  generalize hv : γ.v s = v at hstep hnot_qx hnot_qy ⊢
  cases u with | mk ux uy =>
  cases v with | mk vx vy =>
  cases p with | mk px py =>
  simp only [d1, dinf] at hd1 hdinf hstep ⊢
  have hnx : ¬ (vx = px ∧ vy = uy) := by
    intro ⟨hx, hy⟩; apply hnot_qx; subst hx; subst hy; rfl
  have hny : ¬ (vx = ux ∧ vy = py) := by
    intro ⟨hx, hy⟩; apply hnot_qy; subst hx; subst hy; rfl
  omega

/-- Corresponds to Step 2 of Theorem 3.1:
step-to-step visibility overlaps are identical under `V_□` and `V_occ`. -/
theorem vbox_inter_eq_vocc_inter {N M L : Nat} (γ : CorridorWalk N M L)
    (t : Nat) (h : t + 1 ≤ L) (p : Tile) :
    (Vbox γ ⟨t, by omega⟩ p ∧ Vbox γ ⟨t + 1, by omega⟩ p) ↔
    (Vocc γ ⟨t, by omega⟩ p ∧ Vocc γ ⟨t + 1, by omega⟩ p) := by
  constructor
  · rintro ⟨hb0, hb1⟩
    constructor
    · by_cases ho0 : Vocc γ ⟨t, by omega⟩ p
      · exact ho0
      · have hfar := occluded_corner_far_from_neighbor γ ⟨t, by omega⟩ ⟨t + 1, by omega⟩ p
          (Or.inr rfl) hb0 ho0
        have hle := hb1.2
        omega
    · by_cases ho1 : Vocc γ ⟨t + 1, by omega⟩ p
      · exact ho1
      · have hfar := occluded_corner_far_from_neighbor γ ⟨t + 1, by omega⟩ ⟨t, by omega⟩ p
          (Or.inl rfl) hb1 ho1
        have hle := hb0.2
        omega
  · rintro ⟨ho0, ho1⟩
    exact ⟨vocc_sub_vbox γ _ p ho0, vocc_sub_vbox γ _ p ho1⟩

/-- Monotonicity of visible intervals: `I_t^occ ⊆ I_t^□`. -/
theorem visibleInterval_vocc_sub_vbox {N M L : Nat} (γ : CorridorWalk N M L)
    (t s : Fin (L + 1)) :
    inVisibleInterval γ (Vocc γ) t s → inVisibleInterval γ (Vbox γ) t s := by
  intro h k hk1 hk2
  exact vocc_sub_vbox γ t (γ.v k) (h k hk1 hk2)

/-- Helper: `t` itself always lies in `I_t^occ`. -/
theorem self_in_visibleInterval_vocc {N M L : Nat} (γ : CorridorWalk N M L)
    (t : Fin (L + 1)) :
    inVisibleInterval γ (Vocc γ) t t := by
  intro k hk1 hk2
  have hkt : k = t := by apply Fin.ext; omega
  rw [hkt]
  exact Or.inl ⟨γ.in_grid t, by rw [d1_self]; omega⟩

/-- Helper: both shared orthogonal neighbors of a diagonal corner `p` of `u` have `d₁ = 1` from `u`. -/
private theorem d1_shared_orth_eq_one {u p q : Tile}
    (hd1 : d1 u p = 2) (hdinf : dinf u p = 1)
    (hq : q = ⟨p.x, u.y⟩ ∨ q = ⟨u.x, p.y⟩) :
    d1 u q = 1 := by
  rcases hq with rfl | rfl <;>
  · cases u with | mk ux uy =>
    cases p with | mk px py =>
    simp only [d1, dinf] at hd1 hdinf ⊢
    omega

/-- Helper: under Condition (C2) for `V_occ`, every tile `v_s` with `s ∈ I_t^□`
actually belongs to `V_occ(v_t)` (proved by strong induction on `|s - t|`). -/
private theorem box_interval_mem_vocc_aux {N M L : Nat} (γ : CorridorWalk N M L)
    (hInd : LocallyInduced γ (Vocc γ)) (t : Fin (L + 1)) :
    ∀ (d : Nat) (s : Fin (L + 1)),
      (s.val - t.val) + (t.val - s.val) = d →
      inVisibleInterval γ (Vbox γ) t s →
      inVisibleInterval γ (Vocc γ) t s := by
  intro d
  induction d with
  | zero =>
    intro s hd _
    have hst : s = t := by apply Fin.ext; omega
    rw [hst]
    exact self_in_visibleInterval_vocc γ t
  | succ d ih =>
    intro s hd hbox_int
    have hvs_box : Vbox γ t (γ.v s) :=
      hbox_int s (by omega) (by omega)
    by_cases hgt : t.val < s.val
    · -- Case s > t: let prev = s - 1
      let prev : Fin (L + 1) := ⟨s.val - 1, by omega⟩
      have hprev_box : inVisibleInterval γ (Vbox γ) t prev := by
        intro k hk1 hk2
        exact hbox_int k (by dsimp only [prev] at hk1; omega) (by dsimp only [prev] at hk2; omega)
      have hprev_occ : inVisibleInterval γ (Vocc γ) t prev :=
        ih prev (by dsimp only [prev]; omega) hprev_box
      have hvs_occ : Vocc γ t (γ.v s) := by
        by_cases hplus : B1 N M (γ.v t) 1 (γ.v s)
        · exact Or.inl hplus
        · have ⟨hd1, hdinf⟩ := diag_of_box_not_plus hvs_box hplus
          -- s cannot be t + 1 since d1(v_t, v_s) = 2 while d1(v_t, v_{t+1}) = 1
          have hs_ge2 : t.val + 2 ≤ s.val := by
            refine Nat.le_of_not_lt fun hlt => ?_
            have hseq : s = ⟨t.val + 1, by omega⟩ := by apply Fin.ext; dsimp only; omega
            have hs1 := γ.step_unit t.val (by omega)
            have ht_eq : (⟨t.val, by omega⟩ : Fin (L + 1)) = t := by apply Fin.ext; rfl
            rw [ht_eq, ← hseq] at hs1
            omega
          have hstep : d1 (γ.v prev) (γ.v s) = 1 := by
            have hs := γ.step_unit (s.val - 1) (by omega)
            have hseq : (⟨s.val - 1 + 1, by omega⟩ : Fin (L + 1)) = s := by
              apply Fin.ext; dsimp only; omega
            rw [hseq] at hs
            exact hs
          have hprev_dinf : dinf (γ.v t) (γ.v prev) ≤ 1 :=
            (hbox_int prev (by dsimp only [prev]; omega) (by dsimp only [prev]; omega)).2
          have hshared := shared_orth_of_diag_step hd1 hdinf hstep hprev_dinf
          by_cases hdist : prev.val = t.val + 1
          · right
            refine ⟨hvs_box.1, hd1, hdinf, ?_⟩
            rcases hshared with heq | heq
            · exact Or.inl ⟨prev, Or.inr hdist.symm, heq⟩
            · exact Or.inr ⟨prev, Or.inr hdist.symm, heq⟩
          · have hd1_prev : d1 (γ.v t) (γ.v prev) = 1 :=
              d1_shared_orth_eq_one hd1 hdinf hshared
            have hcontra := hInd t t prev (self_in_visibleInterval_vocc γ t) hprev_occ
              (Or.inl (by dsimp only [prev] at hdist ⊢; omega))
            omega
      intro k hk1 hk2
      by_cases hks : k.val = s.val
      · have hkeq : k = s := Fin.ext hks
        rw [hkeq]; exact hvs_occ
      · exact hprev_occ k (by dsimp only [prev]; omega) (by dsimp only [prev]; omega)
    · -- Case s < t: let prev = s + 1
      let prev : Fin (L + 1) := ⟨s.val + 1, by omega⟩
      have hprev_box : inVisibleInterval γ (Vbox γ) t prev := by
        intro k hk1 hk2
        exact hbox_int k (by dsimp only [prev] at hk1; omega) (by dsimp only [prev] at hk2; omega)
      have hprev_occ : inVisibleInterval γ (Vocc γ) t prev :=
        ih prev (by dsimp only [prev]; omega) hprev_box
      have hvs_occ : Vocc γ t (γ.v s) := by
        by_cases hplus : B1 N M (γ.v t) 1 (γ.v s)
        · exact Or.inl hplus
        · have ⟨hd1, hdinf⟩ := diag_of_box_not_plus hvs_box hplus
          -- s cannot be t - 1 since d1(v_t, v_s) = 2 while d1(v_s, v_t) = 1
          have ht_ge2 : s.val + 2 ≤ t.val := by
            refine Nat.le_of_not_lt fun hlt => ?_
            have hteq : t = ⟨s.val + 1, by omega⟩ := by apply Fin.ext; dsimp only; omega
            have hs1 := γ.step_unit s.val (by omega)
            have hs_eq : (⟨s.val, by omega⟩ : Fin (L + 1)) = s := by apply Fin.ext; rfl
            rw [hs_eq, ← hteq, d1_symm] at hs1
            omega
          have hstep : d1 (γ.v prev) (γ.v s) = 1 := by
            have hs := γ.step_unit s.val (by omega)
            rw [d1_symm] at hs
            exact hs
          have hprev_dinf : dinf (γ.v t) (γ.v prev) ≤ 1 :=
            (hbox_int prev (by dsimp only [prev]; omega) (by dsimp only [prev]; omega)).2
          have hshared := shared_orth_of_diag_step hd1 hdinf hstep hprev_dinf
          by_cases hdist : prev.val + 1 = t.val
          · right
            refine ⟨hvs_box.1, hd1, hdinf, ?_⟩
            rcases hshared with heq | heq
            · exact Or.inl ⟨prev, Or.inl hdist, heq⟩
            · exact Or.inr ⟨prev, Or.inl hdist, heq⟩
          · have hd1_prev : d1 (γ.v t) (γ.v prev) = 1 :=
              d1_shared_orth_eq_one hd1 hdinf hshared
            have hcontra := hInd t t prev (self_in_visibleInterval_vocc γ t) hprev_occ
              (Or.inr (by dsimp only [prev] at hdist ⊢; omega))
            omega
      intro k hk1 hk2
      by_cases hks : k.val = s.val
      · have hkeq : k = s := Fin.ext hks
        rw [hkeq]; exact hvs_occ
      · exact hprev_occ k (by dsimp only [prev]; omega) (by dsimp only [prev]; omega)

/-- Corresponds to Step 3 of Theorem 3.1:
under Condition (C2) for `V_occ`, the visible corridor intervals `I_t^□` and `I_t^occ` coincide. -/
theorem visibleInterval_vbox_iff_vocc {N M L : Nat} (γ : CorridorWalk N M L)
    (hInd : LocallyInduced γ (Vocc γ)) (t s : Fin (L + 1)) :
    inVisibleInterval γ (Vbox γ) t s ↔ inVisibleInterval γ (Vocc γ) t s := by
  constructor
  · exact box_interval_mem_vocc_aux γ hInd t ((s.val - t.val) + (t.val - s.val)) s rfl
  · exact visibleInterval_vocc_sub_vbox γ t s

/-- Under Condition (C2) for `V_occ`, the local floor sets `F_t^□` and `F_t^occ` coincide. -/
theorem localFloor_vbox_iff_vocc {N M L : Nat} (γ : CorridorWalk N M L)
    (hInd : LocallyInduced γ (Vocc γ)) (t : Fin (L + 1)) (p : Tile) :
    inLocalFloor γ (Vbox γ) t p ↔ inLocalFloor γ (Vocc γ) t p := by
  unfold inLocalFloor
  constructor
  · rintro ⟨s, hs, hp⟩
    exact ⟨s, (visibleInterval_vbox_iff_vocc γ hInd t s).mp hs, hp⟩
  · rintro ⟨s, hs, hp⟩
    exact ⟨s, (visibleInterval_vbox_iff_vocc γ hInd t s).mpr hs, hp⟩

/-- Condition (C2) holds under `V_□` if and only if it holds under `V_occ`. -/
theorem locallyInduced_vbox_iff_vocc {N M L : Nat} (γ : CorridorWalk N M L) :
    LocallyInduced γ (Vbox γ) ↔ LocallyInduced γ (Vocc γ) := by
  constructor
  · intro hBox t i j hi hj hsep
    exact hBox t i j
      (visibleInterval_vocc_sub_vbox γ t i hi)
      (visibleInterval_vocc_sub_vbox γ t j hj) hsep
  · intro hOcc t i j hi hj hsep
    exact hOcc t i j
      ((visibleInterval_vbox_iff_vocc γ hOcc t i).mp hi)
      ((visibleInterval_vbox_iff_vocc γ hOcc t j).mp hj) hsep

/-- Corresponds to `thm:box-occ-equiv` (Equivalence of `V_□` and `V_occ` at `r = 1`):
a corridor walk is `V_□`-realizable if and only if it is `V_occ`-realizable. -/
theorem vbox_iff_vocc_realizable {N M L : Nat} (γ : CorridorWalk N M L) :
    IsRealizable γ (Vbox γ) ↔ IsRealizable γ (Vocc γ) := by
  rw [intrinsic_iff_realizable, intrinsic_iff_realizable]
  constructor
  · rintro ⟨hIndBox, hOvBox⟩
    have hIndOcc : LocallyInduced γ (Vocc γ) :=
      (locallyInduced_vbox_iff_vocc γ).mp hIndBox
    refine ⟨hIndOcc, ?_⟩
    intro t h p ho0 ho1
    have ⟨hb0, hb1⟩ := (vbox_inter_eq_vocc_inter γ t h p).mpr ⟨ho0, ho1⟩
    rw [← localFloor_vbox_iff_vocc γ hIndOcc ⟨t, by omega⟩ p,
        ← localFloor_vbox_iff_vocc γ hIndOcc ⟨t + 1, by omega⟩ p]
    exact hOvBox t h p hb0 hb1
  · rintro ⟨hIndOcc, hOvOcc⟩
    have hIndBox : LocallyInduced γ (Vbox γ) :=
      (locallyInduced_vbox_iff_vocc γ).mpr hIndOcc
    refine ⟨hIndBox, ?_⟩
    intro t h p hb0 hb1
    have ⟨ho0, ho1⟩ := (vbox_inter_eq_vocc_inter γ t h p).mp ⟨hb0, hb1⟩
    rw [localFloor_vbox_iff_vocc γ hIndOcc ⟨t, by omega⟩ p,
        localFloor_vbox_iff_vocc γ hIndOcc ⟨t + 1, by omega⟩ p]
    exact hOvOcc t h p ho0 ho1

end VisionSpaces
