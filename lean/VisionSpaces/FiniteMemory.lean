import VisionSpaces.Model

/-!
# Vision-Bounded Impossible Spaces — Finite Memory & Local Characterization (`lem:finite-memory`, `cor:no-uturn`)

This module mirrors `docs/01_foundations/sections/03_structure.tex` (`\label{sec:finite-memory}`):
- `vbox_interval_bound`: `lem:finite-memory` — for any locally induced (hence any `V_□`-realizable)
  walk, the visible corridor interval satisfies `I_t ⊆ [t - 2, t + 2]` (hence `|I_t| ≤ 5`).
- `NoUTurn`: the purely local 3-step forbidden-word condition `d₁(v_k, v_{k+3}) > 1`.
- `vbox_realizable_iff_no_uturn`: `cor:no-uturn` showing that at `r = 1`,
  `V_□`-realizability (and by `thm:box-occ-equiv`, `V_occ`-realizability) is equivalent to
  `NoUTurn` — a Subshift of Finite Type of order 3.
-/

namespace VisionSpaces

private theorem dinf_self_zero (u : Tile) : dinf u u = 0 := by
  simp [dinf]

/-- Explicit 4-direction characterization of a unit orthogonal step `d₁(u, v) = 1`.
Splitting unit steps via this lemma eliminates `natAbs` case-explosion in `omega`. -/
private theorem d1_eq_one_cases {u v : Tile} (h : d1 u v = 1) :
    (v.x = u.x + 1 ∧ v.y = u.y) ∨
    (v.x = u.x - 1 ∧ v.y = u.y) ∨
    (v.x = u.x ∧ v.y = u.y + 1) ∨
    (v.x = u.x ∧ v.y = u.y - 1) := by
  cases u with | mk ux uy =>
  cases v with | mk vx vy =>
  simp only [d1] at h
  dsimp only
  omega

/-- Lattice lemma: any 3-step non-backtracking path `a → b → c → d` that stays
inside `B_∞(a, 1)` must end orthogonally adjacent to `a` (`d₁(a, d) = 1`). -/
theorem three_steps_in_box_implies_d1_eq_one {a b c d : Tile}
    (hab : d1 a b = 1) (hbc : d1 b c = 1) (hcd : d1 c d = 1)
    (hac : c ≠ a) (hbd : d ≠ b)
    (hbox_c : dinf a c ≤ 1) (hbox_d : dinf a d ≤ 1) :
    d1 a d = 1 := by
  have cab := d1_eq_one_cases hab
  have cbc := d1_eq_one_cases hbc
  have ccd := d1_eq_one_cases hcd
  cases a with | mk ax ay =>
  cases b with | mk bx by_ =>
  cases c with | mk cx cy =>
  cases d with | mk dx dy =>
  simp only [d1, dinf] at hbox_c hbox_d ⊢
  dsimp only at cab cbc ccd
  have hne1 : ¬ (cx = ax ∧ cy = ay) := by
    intro ⟨hx, hy⟩; apply hac; subst hx; subst hy; rfl
  have hne2 : ¬ (dx = bx ∧ dy = by_) := by
    intro ⟨hx, hy⟩; apply hbd; subst hx; subst hy; rfl
  rcases cab with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases cbc with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases ccd with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  omega

/-- Lattice lemma: if a 3-step non-backtracking path `a → b → c → d` forms a U-turn
(`d₁(a, d) ≤ 1`), then all four tiles lie inside `B_∞(a, 1)`. -/
theorem uturn_lies_in_box {a b c d : Tile}
    (hab : d1 a b = 1) (hbc : d1 b c = 1) (hcd : d1 c d = 1)
    (hac : c ≠ a) (hbd : d ≠ b)
    (hut : d1 a d ≤ 1) :
    dinf a c ≤ 1 ∧ dinf a d ≤ 1 := by
  have cab := d1_eq_one_cases hab
  have cbc := d1_eq_one_cases hbc
  have ccd := d1_eq_one_cases hcd
  cases a with | mk ax ay =>
  cases b with | mk bx by_ =>
  cases c with | mk cx cy =>
  cases d with | mk dx dy =>
  simp only [d1, dinf] at hut ⊢
  dsimp only at cab cbc ccd
  have hne1 : ¬ (cx = ax ∧ cy = ay) := by
    intro ⟨hx, hy⟩; apply hac; subst hx; subst hy; rfl
  have hne2 : ¬ (dx = bx ∧ dy = by_) := by
    intro ⟨hx, hy⟩; apply hbd; subst hx; subst hy; rfl
  rcases cab with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases cbc with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases ccd with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  omega

/-- Lattice lemma: if a 3-step non-backtracking path `a → b → c → d` has `a ∈ B_∞(c, 1)`
and `a ∈ B_∞(d, 1)`, then `d₁(a, d) = 1` (a 3-step U-turn). -/
theorem step_two_back_in_next_box_implies_uturn {a b c d : Tile}
    (hab : d1 a b = 1) (hbc : d1 b c = 1) (hcd : d1 c d = 1)
    (hac : c ≠ a) (hbd : d ≠ b)
    (hca : dinf c a ≤ 1) (hda : dinf d a ≤ 1) :
    d1 a d = 1 := by
  have cab := d1_eq_one_cases hab
  have cbc := d1_eq_one_cases hbc
  have ccd := d1_eq_one_cases hcd
  cases a with | mk ax ay =>
  cases b with | mk bx by_ =>
  cases c with | mk cx cy =>
  cases d with | mk dx dy =>
  simp only [d1, dinf] at hca hda ⊢
  dsimp only at cab cbc ccd
  have hne1 : ¬ (cx = ax ∧ cy = ay) := by
    intro ⟨hx, hy⟩; apply hac; subst hx; subst hy; rfl
  have hne2 : ¬ (dx = bx ∧ dy = by_) := by
    intro ⟨hx, hy⟩; apply hbd; subst hx; subst hy; rfl
  rcases cab with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases cbc with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases ccd with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  omega

/-- Lattice lemma: for a 4-step non-backtracking path `a → b → c → d → e` inside
`B_∞(c, 1)` with no 3-step U-turns (`d₁(a, d) > 1` and `d₁(b, e) > 1`), the endpoints
satisfy `d₁(a, e) > 1`. -/
theorem four_steps_in_box_no_uturn_far {a b c d e : Tile}
    (hab : d1 a b = 1) (hbc : d1 b c = 1) (hcd : d1 c d = 1) (hde : d1 d e = 1)
    (hac : c ≠ a) (hbd : d ≠ b) (hce : e ≠ c)
    (hca : dinf c a ≤ 1) (hce_box : dinf c e ≤ 1)
    (hu1 : d1 a d > 1) (hu2 : d1 b e > 1) :
    d1 a e > 1 := by
  have cab := d1_eq_one_cases hab
  have cbc := d1_eq_one_cases hbc
  have ccd := d1_eq_one_cases hcd
  have cde := d1_eq_one_cases hde
  cases a with | mk ax ay =>
  cases b with | mk bx by_ =>
  cases c with | mk cx cy =>
  cases d with | mk dx dy =>
  cases e with | mk ex ey =>
  simp only [d1, dinf] at hca hce_box hu1 hu2 ⊢
  dsimp only at cab cbc ccd cde
  have hne1 : ¬ (cx = ax ∧ cy = ay) := by
    intro ⟨hx, hy⟩; apply hac; subst hx; subst hy; rfl
  have hne2 : ¬ (dx = bx ∧ dy = by_) := by
    intro ⟨hx, hy⟩; apply hbd; subst hx; subst hy; rfl
  have hne3 : ¬ (ex = cx ∧ ey = cy) := by
    intro ⟨hx, hy⟩; apply hce; subst hx; subst hy; rfl
  rcases cab with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases cbc with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases ccd with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases cde with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  omega

/-- The purely local 3-step forbidden-word condition: no 3-step U-turn (`d₁(v_k, v_{k+3}) > 1`). -/
def NoUTurn {N M L : Nat} (γ : CorridorWalk N M L) : Prop :=
  ∀ (k : Nat) (h : k + 3 ≤ L),
    d1 (γ.v ⟨k, by omega⟩) (γ.v ⟨k + 3, by omega⟩) > 1

/-- Helper: `t` itself always belongs to `I_t^□`. -/
theorem self_in_visibleInterval_vbox {N M L : Nat} (γ : CorridorWalk N M L)
    (t : Fin (L + 1)) :
    inVisibleInterval γ (Vbox γ) t t := by
  intro k hk1 hk2
  have hkt : k = t := by apply Fin.ext; omega
  rw [hkt]
  exact ⟨γ.in_grid t, by rw [dinf_self_zero]; omega⟩

/-- Helper: under `NoUTurn`, the visible interval `I_t^□` is contained in `[t - 2, t + 2]`. -/
theorem vbox_interval_bound_of_no_uturn {N M L : Nat} (γ : CorridorWalk N M L)
    (hnu : NoUTurn γ) (t s : Fin (L + 1))
    (hs : inVisibleInterval γ (Vbox γ) t s) :
    t.val ≤ s.val + 2 ∧ s.val ≤ t.val + 2 := by
  constructor
  · exact Nat.le_of_not_lt fun hgt => by
      have hk2 : Vbox γ t (γ.v ⟨t.val - 2, by omega⟩) :=
        hs ⟨t.val - 2, by omega⟩ (by dsimp only; omega) (by dsimp only; omega)
      have hk3 : Vbox γ t (γ.v ⟨t.val - 3, by omega⟩) :=
        hs ⟨t.val - 3, by omega⟩ (by dsimp only; omega) (by dsimp only; omega)
      have hab : d1 (γ.v t) (γ.v ⟨t.val - 1, by omega⟩) = 1 := by
        have h := γ.step_unit (t.val - 1) (by omega)
        have heq : (⟨t.val - 1 + 1, by omega⟩ : Fin (L + 1)) = t := by apply Fin.ext; dsimp only; omega
        rw [heq, d1_symm] at h; exact h
      have hbc : d1 (γ.v ⟨t.val - 1, by omega⟩) (γ.v ⟨t.val - 2, by omega⟩) = 1 := by
        have h := γ.step_unit (t.val - 2) (by omega)
        have heq : (⟨t.val - 2 + 1, by omega⟩ : Fin (L + 1)) = ⟨t.val - 1, by omega⟩ := by
          apply Fin.ext; dsimp only; omega
        rw [heq, d1_symm] at h; exact h
      have hcd : d1 (γ.v ⟨t.val - 2, by omega⟩) (γ.v ⟨t.val - 3, by omega⟩) = 1 := by
        have h := γ.step_unit (t.val - 3) (by omega)
        have heq : (⟨t.val - 3 + 1, by omega⟩ : Fin (L + 1)) = ⟨t.val - 2, by omega⟩ := by
          apply Fin.ext; dsimp only; omega
        rw [heq, d1_symm] at h; exact h
      have hac : γ.v ⟨t.val - 2, by omega⟩ ≠ γ.v t := by
        have h := γ.no_foldback (t.val - 1) (by omega) (by omega)
        have h1 : (⟨t.val - 1 + 1, by omega⟩ : Fin (L + 1)) = t := by apply Fin.ext; dsimp only; omega
        have h2 : (⟨t.val - 1 - 1, by omega⟩ : Fin (L + 1)) = ⟨t.val - 2, by omega⟩ := by
          apply Fin.ext; dsimp only; omega
        rw [h1, h2] at h; exact Ne.symm h
      have hbd : γ.v ⟨t.val - 3, by omega⟩ ≠ γ.v ⟨t.val - 1, by omega⟩ := by
        have h := γ.no_foldback (t.val - 2) (by omega) (by omega)
        have h1 : (⟨t.val - 2 + 1, by omega⟩ : Fin (L + 1)) = ⟨t.val - 1, by omega⟩ := by
          apply Fin.ext; dsimp only; omega
        have h2 : (⟨t.val - 2 - 1, by omega⟩ : Fin (L + 1)) = ⟨t.val - 3, by omega⟩ := by
          apply Fin.ext; dsimp only; omega
        rw [h1, h2] at h; exact Ne.symm h
      have hd1 := three_steps_in_box_implies_d1_eq_one hab hbc hcd hac hbd hk2.2 hk3.2
      have hnu3 := hnu (t.val - 3) (by omega)
      have ht_eq : (⟨t.val - 3 + 3, by omega⟩ : Fin (L + 1)) = t := by apply Fin.ext; dsimp only; omega
      rw [ht_eq, d1_symm] at hnu3
      omega
  · exact Nat.le_of_not_lt fun hgt => by
      have hk2 : Vbox γ t (γ.v ⟨t.val + 2, by omega⟩) :=
        hs ⟨t.val + 2, by omega⟩ (by dsimp only; omega) (by dsimp only; omega)
      have hk3 : Vbox γ t (γ.v ⟨t.val + 3, by omega⟩) :=
        hs ⟨t.val + 3, by omega⟩ (by dsimp only; omega) (by dsimp only; omega)
      have ht_eq : (⟨t.val, by omega⟩ : Fin (L + 1)) = t := by apply Fin.ext; rfl
      have hab : d1 (γ.v t) (γ.v ⟨t.val + 1, by omega⟩) = 1 := by
        have h := γ.step_unit t.val (by omega)
        rw [ht_eq] at h; exact h
      have hbc : d1 (γ.v ⟨t.val + 1, by omega⟩) (γ.v ⟨t.val + 2, by omega⟩) = 1 :=
        γ.step_unit (t.val + 1) (by omega)
      have hcd : d1 (γ.v ⟨t.val + 2, by omega⟩) (γ.v ⟨t.val + 3, by omega⟩) = 1 :=
        γ.step_unit (t.val + 2) (by omega)
      have hac : γ.v ⟨t.val + 2, by omega⟩ ≠ γ.v t := by
        have h := γ.no_foldback (t.val + 1) (by omega) (by omega)
        have h1 : (⟨t.val + 1 + 1, by omega⟩ : Fin (L + 1)) = ⟨t.val + 2, by omega⟩ := by
          apply Fin.ext; rfl
        have h2 : (⟨t.val + 1 - 1, by omega⟩ : Fin (L + 1)) = t := by apply Fin.ext; dsimp only; omega
        rw [h1, h2] at h; exact h
      have hbd : γ.v ⟨t.val + 3, by omega⟩ ≠ γ.v ⟨t.val + 1, by omega⟩ := by
        have h := γ.no_foldback (t.val + 2) (by omega) (by omega)
        have h1 : (⟨t.val + 2 + 1, by omega⟩ : Fin (L + 1)) = ⟨t.val + 3, by omega⟩ := by
          apply Fin.ext; rfl
        have h2 : (⟨t.val + 2 - 1, by omega⟩ : Fin (L + 1)) = ⟨t.val + 1, by omega⟩ := by
          apply Fin.ext; dsimp only; omega
        rw [h1, h2] at h; exact h
      have hd1 := three_steps_in_box_implies_d1_eq_one hab hbc hcd hac hbd hk2.2 hk3.2
      have hnu3 := hnu t.val (by omega)
      rw [ht_eq] at hnu3
      omega

/-- Condition (C2) under `V_□` implies `NoUTurn`. -/
theorem no_uturn_of_locallyInduced_vbox {N M L : Nat} (γ : CorridorWalk N M L)
    (hInd : LocallyInduced γ (Vbox γ)) :
    NoUTurn γ := by
  intro k hk
  refine Nat.lt_of_not_ge fun hle => ?_
  have hab := γ.step_unit k (by omega)
  have hbc := γ.step_unit (k + 1) (by omega)
  have hcd := γ.step_unit (k + 2) (by omega)
  have hac : γ.v ⟨k + 2, by omega⟩ ≠ γ.v ⟨k, by omega⟩ := by
    have h := γ.no_foldback (k + 1) (by omega) (by omega)
    have h1 : (⟨k + 1 + 1, by omega⟩ : Fin (L + 1)) = ⟨k + 2, by omega⟩ := by apply Fin.ext; rfl
    have h2 : (⟨k + 1 - 1, by omega⟩ : Fin (L + 1)) = ⟨k, by omega⟩ := by apply Fin.ext; dsimp only; omega
    rw [h1, h2] at h; exact h
  have hbd : γ.v ⟨k + 3, by omega⟩ ≠ γ.v ⟨k + 1, by omega⟩ := by
    have h := γ.no_foldback (k + 2) (by omega) (by omega)
    have h1 : (⟨k + 2 + 1, by omega⟩ : Fin (L + 1)) = ⟨k + 3, by omega⟩ := by apply Fin.ext; rfl
    have h2 : (⟨k + 2 - 1, by omega⟩ : Fin (L + 1)) = ⟨k + 1, by omega⟩ := by apply Fin.ext; dsimp only; omega
    rw [h1, h2] at h; exact h
  have ⟨hc_box, hd_box⟩ := uturn_lies_in_box hab hbc hcd hac hbd hle
  have hk3_in : inVisibleInterval γ (Vbox γ) ⟨k, by omega⟩ ⟨k + 3, by omega⟩ := by
    intro m hm1 hm2
    dsimp only at hm1 hm2
    have hcases : m.val = k ∨ m.val = k + 1 ∨ m.val = k + 2 ∨ m.val = k + 3 := by omega
    rcases hcases with h0 | h1 | h2 | h3
    · have heq : m = ⟨k, by omega⟩ := Fin.ext h0
      rw [heq]; exact ⟨γ.in_grid _, by rw [dinf_self_zero]; omega⟩
    · have heq : m = ⟨k + 1, by omega⟩ := Fin.ext h1
      rw [heq]; exact ⟨γ.in_grid _, Nat.le_trans (dinf_le_d1 _ _) (Nat.le_of_eq hab)⟩
    · have heq : m = ⟨k + 2, by omega⟩ := Fin.ext h2
      rw [heq]; exact ⟨γ.in_grid _, hc_box⟩
    · have heq : m = ⟨k + 3, by omega⟩ := Fin.ext h3
      rw [heq]; exact ⟨γ.in_grid _, hd_box⟩
  have hgt := hInd ⟨k, by omega⟩ ⟨k, by omega⟩ ⟨k + 3, by omega⟩
    (self_in_visibleInterval_vbox γ ⟨k, by omega⟩) hk3_in (Or.inl (by dsimp only; omega))
  omega

/-- Corresponds to `lem:finite-memory` (Finite Memory):
for any `V_□`-realizable (in fact, any `V_□`-locally-induced) corridor walk `γ`,
every index `s ∈ I_t` satisfies `|s - t| ≤ 2` (so `I_t ⊆ [t - 2, t + 2]` and `|I_t| ≤ 5`). -/
theorem vbox_interval_bound {N M L : Nat} (γ : CorridorWalk N M L)
    (hInd : LocallyInduced γ (Vbox γ)) (t s : Fin (L + 1))
    (hs : inVisibleInterval γ (Vbox γ) t s) :
    t.val ≤ s.val + 2 ∧ s.val ≤ t.val + 2 :=
  vbox_interval_bound_of_no_uturn γ (no_uturn_of_locallyInduced_vbox γ hInd) t s hs

/-- Corresponds to `lem:finite-memory` stated directly for `IsRealizable γ (Vbox γ)`. -/
theorem vbox_interval_bound_of_realizable {N M L : Nat} (γ : CorridorWalk N M L)
    (hReal : IsRealizable γ (Vbox γ)) (t s : Fin (L + 1))
    (hs : inVisibleInterval γ (Vbox γ) t s) :
    t.val ≤ s.val + 2 ∧ s.val ≤ t.val + 2 :=
  vbox_interval_bound γ ((intrinsic_iff_realizable γ (Vbox γ)).mp hReal).1 t s hs

/-- Helper: `NoUTurn` implies Condition (C2) under `V_□`. -/
theorem locallyInduced_vbox_of_no_uturn {N M L : Nat} (γ : CorridorWalk N M L)
    (hnu : NoUTurn γ) :
    LocallyInduced γ (Vbox γ) := by
  intro t i j hi hj hsep
  have bi := vbox_interval_bound_of_no_uturn γ hnu t i hi
  have bj := vbox_interval_bound_of_no_uturn γ hnu t j hj
  suffices hord : ∀ (a b : Fin (L + 1)),
      inVisibleInterval γ (Vbox γ) t a →
      inVisibleInterval γ (Vbox γ) t b →
      t.val ≤ a.val + 2 → a.val ≤ t.val + 2 →
      t.val ≤ b.val + 2 → b.val ≤ t.val + 2 →
      a.val + 2 ≤ b.val → d1 (γ.v a) (γ.v b) > 1 by
    rcases hsep with hij | hji
    · exact hord i j hi hj bi.1 bi.2 bj.1 bj.2 hij
    · rw [d1_symm]
      exact hord j i hj hi bj.1 bj.2 bi.1 bi.2 hji
  intro a b ha hb ba1 ba2 bb1 bb2 hab_sep
  have hdiff : b.val = a.val + 2 ∨ b.val = a.val + 3 ∨ b.val = a.val + 4 := by omega
  rcases hdiff with h2 | h3 | h4
  · have htwo := d1_two_steps γ (a.val + 1) (by omega) (by omega)
    have ha_eq : (⟨a.val + 1 - 1, by omega⟩ : Fin (L + 1)) = a := by apply Fin.ext; dsimp only; omega
    have hb_eq : (⟨a.val + 1 + 1, by omega⟩ : Fin (L + 1)) = b := by apply Fin.ext; dsimp only; omega
    rw [ha_eq, hb_eq] at htwo
    omega
  · have hnu3 := hnu a.val (by omega)
    have ha_eq : (⟨a.val, by omega⟩ : Fin (L + 1)) = a := by apply Fin.ext; rfl
    have hb_eq : (⟨a.val + 3, by omega⟩ : Fin (L + 1)) = b := by apply Fin.ext; dsimp only; omega
    rw [ha_eq, hb_eq] at hnu3
    exact hnu3
  · -- |b - a| = 4: forced to have a.val = t.val - 2 and b.val = t.val + 2
    have hbox_a : dinf (γ.v t) (γ.v a) ≤ 1 := (ha a (by omega) (by omega)).2
    have hbox_b : dinf (γ.v t) (γ.v b) ≤ 1 := (hb b (by omega) (by omega)).2
    have s1 := γ.step_unit (t.val - 2) (by omega)
    have s2 := γ.step_unit (t.val - 1) (by omega)
    have s3 := γ.step_unit t.val (by omega)
    have s4 := γ.step_unit (t.val + 1) (by omega)
    have n1 := γ.no_foldback (t.val - 1) (by omega) (by omega)
    have n2 := γ.no_foldback t.val (by omega) (by omega)
    have n3 := γ.no_foldback (t.val + 1) (by omega) (by omega)
    have u1 := hnu (t.val - 2) (by omega)
    have u2 := hnu (t.val - 1) (by omega)
    have e_m2 : (⟨t.val - 2, by omega⟩ : Fin (L + 1)) = a := by apply Fin.ext; dsimp only; omega
    have e_m1 : (⟨t.val - 2 + 1, by omega⟩ : Fin (L + 1)) = ⟨t.val - 1, by omega⟩ := by
      apply Fin.ext; dsimp only; omega
    have e_0 : (⟨t.val - 1 + 1, by omega⟩ : Fin (L + 1)) = t := by
      apply Fin.ext; dsimp only; omega
    have e_t : (⟨t.val, by omega⟩ : Fin (L + 1)) = t := by apply Fin.ext; rfl
    have e_p2 : (⟨t.val + 1 + 1, by omega⟩ : Fin (L + 1)) = b := by
      apply Fin.ext; dsimp only; omega
    have e_n1_r : (⟨t.val - 1 - 1, by omega⟩ : Fin (L + 1)) = a := by
      apply Fin.ext; dsimp only; omega
    have e_n3_r : (⟨t.val + 1 - 1, by omega⟩ : Fin (L + 1)) = t := by
      apply Fin.ext; dsimp only; omega
    have e_u1_r : (⟨t.val - 2 + 3, by omega⟩ : Fin (L + 1)) = ⟨t.val + 1, by omega⟩ := by
      apply Fin.ext; dsimp only; omega
    have e_u2_r : (⟨t.val - 1 + 3, by omega⟩ : Fin (L + 1)) = b := by
      apply Fin.ext; dsimp only; omega
    rw [e_m2, e_m1] at s1
    rw [e_0] at s2
    rw [e_t] at s3
    rw [e_p2] at s4
    rw [e_0, e_n1_r] at n1
    rw [e_p2, e_n3_r] at n3
    rw [e_m2, e_u1_r] at u1
    rw [e_u2_r] at u2
    exact four_steps_in_box_no_uturn_far s1 s2 s3 s4 n1 n2 n3 hbox_a hbox_b u1 u2

/-- Helper: `NoUTurn` automatically implies Overlap Consistency (Condition C3) under `V_□`. -/
theorem overlapConsistent_vbox_of_no_uturn {N M L : Nat} (γ : CorridorWalk N M L)
    (hnu : NoUTurn γ) :
    OverlapConsistent γ (Vbox γ) := by
  intro t h p hv0 hv1
  let t0 : Fin (L + 1) := ⟨t, by omega⟩
  let t1 : Fin (L + 1) := ⟨t + 1, by omega⟩
  have hstep_t : d1 (γ.v t0) (γ.v t1) = 1 := γ.step_unit t h
  have hbox_t0_t0 : Vbox γ t0 (γ.v t0) := ⟨γ.in_grid t0, by rw [dinf_self_zero]; omega⟩
  have hbox_t1_t1 : Vbox γ t1 (γ.v t1) := ⟨γ.in_grid t1, by rw [dinf_self_zero]; omega⟩
  have hbox_t0_t1 : Vbox γ t0 (γ.v t1) :=
    ⟨γ.in_grid t1, Nat.le_trans (dinf_le_d1 _ _) (Nat.le_of_eq hstep_t)⟩
  have hbox_t1_t0 : Vbox γ t1 (γ.v t0) :=
    ⟨γ.in_grid t0, Nat.le_trans (dinf_le_d1 _ _) (by rw [d1_symm]; exact Nat.le_of_eq hstep_t)⟩
  constructor
  · -- F_t ∩ V_{t+1} ⊆ F_{t+1}
    rintro ⟨s, hs, rfl⟩
    have bs := vbox_interval_bound_of_no_uturn γ hnu t0 s hs
    have hcases : s.val + 2 = t ∨ s.val + 1 = t ∨ s.val = t ∨ s.val = t + 1 ∨ s.val = t + 2 := by
      dsimp only [t0] at bs; omega
    rcases hcases with hm2 | hm1 | h0 | hp1 | hp2
    · -- s = t - 2: impossible because v_{t-2} ∈ V_□(v_t) ∩ V_□(v_{t+1}) forces a U-turn
      have hca : dinf (γ.v t0) (γ.v s) ≤ 1 := (hs s (by omega) (by omega)).2
      have hda : dinf (γ.v t1) (γ.v s) ≤ 1 := hv1.2
      have s1 := γ.step_unit s.val (by omega)
      have s2 := γ.step_unit (s.val + 1) (by omega)
      have n1 := γ.no_foldback (s.val + 1) (by omega) (by omega)
      have n2 := γ.no_foldback t (by omega) h
      have e_s0 : (⟨s.val, by omega⟩ : Fin (L + 1)) = s := by apply Fin.ext; rfl
      have e_s2 : (⟨s.val + 1 + 1, by omega⟩ : Fin (L + 1)) = t0 := by
        apply Fin.ext; dsimp only [t0]; omega
      have e_n1_r : (⟨s.val + 1 - 1, by omega⟩ : Fin (L + 1)) = s := by
        apply Fin.ext; dsimp only; omega
      have e_n2_r : (⟨t - 1, by omega⟩ : Fin (L + 1)) = ⟨s.val + 1, by omega⟩ := by
        apply Fin.ext; dsimp only; omega
      rw [e_s0] at s1
      rw [e_s2] at s2
      rw [e_s2, e_n1_r] at n1
      rw [e_n2_r] at n2
      have hut := step_two_back_in_next_box_implies_uturn s1 s2 hstep_t n1 n2 hca hda
      have hnu3 := hnu s.val (by omega)
      have e_s3 : (⟨s.val + 3, by omega⟩ : Fin (L + 1)) = t1 := by
        apply Fin.ext; dsimp only [t1]; omega
      rw [e_s0, e_s3] at hnu3
      omega
    · -- s = t - 1
      refine ⟨s, ?_, rfl⟩
      intro k hk1 hk2
      have hv : k.val = s.val ∨ k.val = t ∨ k.val = t + 1 := by dsimp only [t1] at hk1 hk2; omega
      rcases hv with h' | h' | h'
      · have hk : k = s := Fin.ext h'; rw [hk]; exact hv1
      · have hk : k = t0 := Fin.ext h'; rw [hk]; exact hbox_t1_t0
      · have hk : k = t1 := Fin.ext h'; rw [hk]; exact hbox_t1_t1
    · -- s = t
      refine ⟨t0, ?_, by have heq : s = t0 := Fin.ext h0; rw [heq]⟩
      intro k hk1 hk2
      have hv : k.val = t ∨ k.val = t + 1 := by dsimp only [t0, t1] at hk1 hk2; omega
      rcases hv with h' | h'
      · have hk : k = t0 := Fin.ext h'; rw [hk]; exact hbox_t1_t0
      · have hk : k = t1 := Fin.ext h'; rw [hk]; exact hbox_t1_t1
    · -- s = t + 1
      refine ⟨t1, self_in_visibleInterval_vbox γ t1, by have heq : s = t1 := Fin.ext hp1; rw [heq]⟩
    · -- s = t + 2
      refine ⟨s, ?_, rfl⟩
      intro k hk1 hk2
      have hv : k.val = t + 1 ∨ k.val = s.val := by dsimp only [t1] at hk1 hk2; omega
      rcases hv with h' | h'
      · have hk : k = t1 := Fin.ext h'; rw [hk]; exact hbox_t1_t1
      · have hk : k = s := Fin.ext h'; rw [hk]
        have hs1 := γ.step_unit (t + 1) (by omega)
        have heq : (⟨t + 1 + 1, by omega⟩ : Fin (L + 1)) = s := by apply Fin.ext; dsimp only; omega
        rw [heq] at hs1
        exact ⟨γ.in_grid s, Nat.le_trans (dinf_le_d1 _ _) (Nat.le_of_eq hs1)⟩
  · -- F_{t+1} ∩ V_t ⊆ F_t (symmetric)
    rintro ⟨s, hs, rfl⟩
    have bs := vbox_interval_bound_of_no_uturn γ hnu t1 s hs
    have hcases : s.val + 1 = t ∨ s.val = t ∨ s.val = t + 1 ∨ s.val = t + 2 ∨ s.val = t + 3 := by
      dsimp only [t1] at bs; omega
    rcases hcases with hm1 | h0 | hp1 | hp2 | hp3
    · -- s = t - 1
      refine ⟨s, ?_, rfl⟩
      intro k hk1 hk2
      have hv : k.val = s.val ∨ k.val = t := by dsimp only [t0] at hk1 hk2; omega
      rcases hv with h' | h'
      · have hk : k = s := Fin.ext h'; rw [hk]
        have hs0 := γ.step_unit s.val (by omega)
        have e_s0 : (⟨s.val, by omega⟩ : Fin (L + 1)) = s := by apply Fin.ext; rfl
        have heq : (⟨s.val + 1, by omega⟩ : Fin (L + 1)) = t0 := by apply Fin.ext; dsimp only [t0]; omega
        rw [e_s0, heq, d1_symm] at hs0
        exact ⟨γ.in_grid s, Nat.le_trans (dinf_le_d1 _ _) (Nat.le_of_eq hs0)⟩
      · have hk : k = t0 := Fin.ext h'; rw [hk]; exact hbox_t0_t0
    · -- s = t
      refine ⟨t0, self_in_visibleInterval_vbox γ t0, by have heq : s = t0 := Fin.ext h0; rw [heq]⟩
    · -- s = t + 1
      refine ⟨t1, ?_, by have heq : s = t1 := Fin.ext hp1; rw [heq]⟩
      intro k hk1 hk2
      have hv : k.val = t ∨ k.val = t + 1 := by dsimp only [t0, t1] at hk1 hk2; omega
      rcases hv with h' | h'
      · have hk : k = t0 := Fin.ext h'; rw [hk]; exact hbox_t0_t0
      · have hk : k = t1 := Fin.ext h'; rw [hk]; exact hbox_t0_t1
    · -- s = t + 2
      refine ⟨s, ?_, rfl⟩
      intro k hk1 hk2
      have hv : k.val = t ∨ k.val = t + 1 ∨ k.val = s.val := by dsimp only [t0] at hk1 hk2; omega
      rcases hv with h' | h' | h'
      · have hk : k = t0 := Fin.ext h'; rw [hk]; exact hbox_t0_t0
      · have hk : k = t1 := Fin.ext h'; rw [hk]; exact hbox_t0_t1
      · have hk : k = s := Fin.ext h'; rw [hk]; exact hv0
    · -- s = t + 3: impossible by symmetry
      have hca : dinf (γ.v t1) (γ.v s) ≤ 1 := (hs s (by omega) (by omega)).2
      have hda : dinf (γ.v t0) (γ.v s) ≤ 1 := hv0.2
      have s1 : d1 (γ.v s) (γ.v ⟨t + 2, by omega⟩) = 1 := by
        have h' := γ.step_unit (t + 2) (by omega)
        have heq : (⟨t + 2 + 1, by omega⟩ : Fin (L + 1)) = s := by apply Fin.ext; dsimp only; omega
        rw [heq, d1_symm] at h'; exact h'
      have s2 : d1 (γ.v ⟨t + 2, by omega⟩) (γ.v t1) = 1 := by
        have h' := γ.step_unit (t + 1) (by omega)
        rw [d1_symm] at h'; exact h'
      have s3 : d1 (γ.v t1) (γ.v t0) = 1 := by
        rw [d1_symm]; exact hstep_t
      have n1 : γ.v t1 ≠ γ.v s := by
        have h' := γ.no_foldback (t + 2) (by omega) (by omega)
        have e1 : (⟨t + 2 + 1, by omega⟩ : Fin (L + 1)) = s := by apply Fin.ext; dsimp only; omega
        have e2 : (⟨t + 2 - 1, by omega⟩ : Fin (L + 1)) = t1 := by apply Fin.ext; dsimp only [t1]; omega
        rw [e1, e2] at h'; exact Ne.symm h'
      have n2 : γ.v t0 ≠ γ.v ⟨t + 2, by omega⟩ := by
        have h' := γ.no_foldback (t + 1) (by omega) (by omega)
        have e1 : (⟨t + 1 + 1, by omega⟩ : Fin (L + 1)) = ⟨t + 2, by omega⟩ := by apply Fin.ext; rfl
        have e2 : (⟨t + 1 - 1, by omega⟩ : Fin (L + 1)) = t0 := by apply Fin.ext; dsimp only [t0]; omega
        rw [e1, e2] at h'; exact Ne.symm h'
      have hut := step_two_back_in_next_box_implies_uturn s1 s2 s3 n1 n2 hca hda
      have hnu3 := hnu t (by omega)
      have e_s3 : (⟨t + 3, by omega⟩ : Fin (L + 1)) = s := by apply Fin.ext; dsimp only; omega
      have e_t0 : (⟨t, by omega⟩ : Fin (L + 1)) = t0 := by apply Fin.ext; rfl
      rw [e_t0, e_s3, d1_symm] at hnu3
      omega

/-- Corresponds to `cor:no-uturn` (Local No-U-Turn Characterization):
a corridor walk is `V_□`-realizable if and only if it contains no 3-step U-turn
(`d₁(v_k, v_{k+3}) > 1` for all `k + 3 ≤ L`). -/
theorem vbox_realizable_iff_no_uturn {N M L : Nat} (γ : CorridorWalk N M L) :
    IsRealizable γ (Vbox γ) ↔ NoUTurn γ := by
  rw [intrinsic_iff_realizable]
  constructor
  · rintro ⟨hInd, _⟩
    exact no_uturn_of_locallyInduced_vbox γ hInd
  · intro hnu
    exact ⟨locallyInduced_vbox_of_no_uturn γ hnu, overlapConsistent_vbox_of_no_uturn γ hnu⟩

end VisionSpaces
