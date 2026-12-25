import VisionSpaces.Model
import VisionSpaces.FiniteMemory

/-!
# Vision-Bounded Impossible Spaces — Egocentric Turns, Revisit Horizons, and Winding (`docs/02_interestingness/`)

This module mirrors `docs/02_interestingness/sections/02_observables_and_winding.tex`:
- **Egocentric turns & no-same-turn equivalence** (`lem:egocentric-uturn`):
  `no_uturn_iff_no_same_turn` proves that avoiding 3-step U-turns (`d₁(a, d) > 1`) is
  equivalent to forbidding consecutive turns in the same direction (`turn a b c * turn b c d ≠ 1`).
  As an immediate corollary (`winding_abs_bound`), `|2 * W(k)| ≤ k + 1` for every `V_□`-realizable walk.
- **Exact revisit-horizon theorem** (`thm:revisit-horizon`):
  `no_close_approach_le_6` proves that every `V_□`-realizable walk on any grid `G_{N,M}`
  automatically satisfies `d₁(v_i, v_j) > 1` for all `2 ≤ j - i ≤ 6`, and
  `revisit_gap_ge_8` deduces that every physical tile revisit has gap `j - i ≥ 8`
  (showing that every $K$-step non-adjacency horizon $K \le 6$ is redundant at `r = 1`).
- **Winding dichotomy (`G_4` vs. `G_5`)** (`thm:winding-dichotomy`):
  - `g4_ccw_winding_lower_bound` verifies an explicit 9-orbit rotation-invariant integer
    potential `g4CCWPotential ∈ [-4, 0]` proving `3 * W(L) ≥ L - 4` along every walk
    inside `G_4`'s CCW strongly connected component (unavoidable linear spin `≥ 1/3`
    quarter-turn per step).
  - `g5_zero_winding_realizable` and `g5_zero_winding_bounded` verify an explicit
    16-step periodic S-loop in `G_{5,3} ⊆ G_5` with net winding `0` and `|W(t)| ≤ 2`
    for all `t`.
-/

namespace VisionSpaces

/-! ## Part 1: Egocentric Turn Encoding & Cumulative Winding -/

/-- Signed quarter-turn at `v` from `(u → v)` to `(v → w)`:
`+1` for a left (CCW) 90° turn, `0` for straight, `-1` for a right (CW) 90° turn. -/
def turn (u v w : Tile) : Int :=
  (v.x - u.x) * (w.y - v.y) - (v.y - u.y) * (w.x - v.x)

private theorem d1_eq_one_cases' {u v : Tile} (h : d1 u v = 1) :
    (v.x = u.x + 1 ∧ v.y = u.y) ∨
    (v.x = u.x - 1 ∧ v.y = u.y) ∨
    (v.x = u.x ∧ v.y = u.y + 1) ∨
    (v.x = u.x ∧ v.y = u.y - 1) := by
  cases u with | mk ux uy =>
  cases v with | mk vx vy =>
  simp only [d1] at h
  dsimp only
  omega

/-- Every non-backtracking unit-step triple has `turn u v w ∈ {-1, 0, +1}`. -/
theorem turn_range {u v w : Tile}
    (huv : d1 u v = 1) (hvw : d1 v w = 1) (huw : w ≠ u) :
    turn u v w = -1 ∨ turn u v w = 0 ∨ turn u v w = 1 := by
  have c1 := d1_eq_one_cases' huv
  have c2 := d1_eq_one_cases' hvw
  cases u with | mk ux uy =>
  cases v with | mk vx vy =>
  cases w with | mk wx wy =>
  simp only [turn]
  dsimp only at c1 c2
  have hne : ¬ (wx = ux ∧ wy = uy) := by
    intro ⟨hx, hy⟩; apply huw; subst hx; subst hy; rfl
  rcases c1 with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases c2 with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  omega

/-- Corresponds to `lem:egocentric-uturn`: on any 3-step non-backtracking path
`a → b → c → d`, avoiding a 3-step U-turn (`d₁(a, d) > 1`) is equivalent to
forbidding consecutive turns in the same direction (`turn a b c * turn b c d ≠ 1`). -/
theorem no_uturn_iff_no_same_turn {a b c d : Tile}
    (hab : d1 a b = 1) (hbc : d1 b c = 1) (hcd : d1 c d = 1)
    (hac : c ≠ a) (hbd : d ≠ b) :
    d1 a d > 1 ↔ turn a b c * turn b c d ≠ 1 := by
  have c1 := d1_eq_one_cases' hab
  have c2 := d1_eq_one_cases' hbc
  have c3 := d1_eq_one_cases' hcd
  cases a with | mk ax ay =>
  cases b with | mk bx by_ =>
  cases c with | mk cx cy =>
  cases d with | mk dx dy =>
  simp only [d1, turn]
  dsimp only at c1 c2 c3
  have hne1 : ¬ (cx = ax ∧ cy = ay) := by
    intro ⟨hx, hy⟩; apply hac; subst hx; subst hy; rfl
  have hne2 : ¬ (dx = bx ∧ dy = by_) := by
    intro ⟨hx, hy⟩; apply hbd; subst hx; subst hy; rfl
  rcases c1 with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases c2 with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases c3 with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  omega

/-- Turn at interior step `s` (`1 ≤ s < L`) of a corridor walk `γ` (0 outside interior). -/
def walkTurn {N M L : Nat} (γ : CorridorWalk N M L) (s : Nat) : Int :=
  if h : 1 ≤ s ∧ s + 1 ≤ L then
    turn (γ.v ⟨s - 1, by omega⟩) (γ.v ⟨s, by omega⟩) (γ.v ⟨s + 1, by omega⟩)
  else 0

/-- Cumulative winding number `W(k) = ∑_{s=1}^{k} τ_s` after `k` interior turns. -/
def winding {N M L : Nat} (γ : CorridorWalk N M L) : Nat → Int
  | 0 => 0
  | k + 1 => winding γ k + walkTurn γ (k + 1)

/-- Helper: strong bound relating `2 * W(k)` to `k` and the final turn `walkTurn γ k`. -/
private theorem winding_potential_bound {N M L : Nat} (γ : CorridorWalk N M L)
    (hnu : NoUTurn γ) :
    ∀ k : Nat, k + 1 ≤ L →
      (2 * winding γ k ≤ (k : Int) + (if walkTurn γ k = 1 then 1 else 0)) ∧
      (-(k : Int) - (if walkTurn γ k = -1 then 1 else 0) ≤ 2 * winding γ k) := by
  intro k
  induction k with
  | zero =>
    intro _
    simp [winding, walkTurn]
  | succ k ih =>
    intro hk
    have hprev := ih (by omega)
    have hcur_range : walkTurn γ (k + 1) = -1 ∨ walkTurn γ (k + 1) = 0 ∨ walkTurn γ (k + 1) = 1 := by
      unfold walkTurn
      have hcond : 1 ≤ k + 1 ∧ k + 1 + 1 ≤ L := ⟨by omega, by omega⟩
      simp only [hcond, and_self, ↓reduceDIte]
      exact turn_range (γ.step_unit k (by omega)) (γ.step_unit (k + 1) (by omega))
        (γ.no_foldback (k + 1) (by omega) (by omega))
    cases k with
    | zero =>
      rw [show winding γ 1 = 0 + walkTurn γ 1 from rfl]
      rcases hcur_range with h | h | h <;> simp [h]
    | succ m =>
      have hnot_same : walkTurn γ (m + 1) * walkTurn γ (m + 2) ≠ 1 := by
        unfold walkTurn
        have hc1 : 1 ≤ m + 1 ∧ m + 1 + 1 ≤ L := ⟨by omega, by omega⟩
        have hc2 : 1 ≤ m + 2 ∧ m + 2 + 1 ≤ L := ⟨by omega, by omega⟩
        simp only [hc1, hc2, and_self, ↓reduceDIte]
        have h3 := hnu m (by omega)
        have hiff := no_uturn_iff_no_same_turn
          (γ.step_unit m (by omega))
          (γ.step_unit (m + 1) (by omega))
          (γ.step_unit (m + 2) (by omega))
          (γ.no_foldback (m + 1) (by omega) (by omega))
          (γ.no_foldback (m + 2) (by omega) (by omega))
        have heq1 : (⟨m + 1 - 1, by omega⟩ : Fin (L + 1)) = ⟨m, by omega⟩ := rfl
        have heq2 : (⟨m + 2 - 1, by omega⟩ : Fin (L + 1)) = ⟨m + 1, by omega⟩ := rfl
        have heq3 : (⟨m + 3, by omega⟩ : Fin (L + 1)) = ⟨m + 2 + 1, by omega⟩ := rfl
        rw [heq1, heq2]
        rw [heq3] at h3
        exact hiff.mp h3
      have hprev_range : walkTurn γ (m + 1) = -1 ∨ walkTurn γ (m + 1) = 0 ∨ walkTurn γ (m + 1) = 1 := by
        unfold walkTurn
        have hc1 : 1 ≤ m + 1 ∧ m + 1 + 1 ≤ L := ⟨by omega, by omega⟩
        simp only [hc1, and_self, ↓reduceDIte]
        exact turn_range (γ.step_unit m (by omega)) (γ.step_unit (m + 1) (by omega))
          (γ.no_foldback (m + 1) (by omega) (by omega))
      rw [show winding γ (m + 2) = winding γ (m + 1) + walkTurn γ (m + 2) from rfl]
      rcases hprev_range with hp | hp | hp <;> rcases hcur_range with hc | hc | hc
      · simp [hp, hc] at hnot_same
      · simp [hp, hc] at hprev ⊢; omega
      · simp [hp, hc] at hprev ⊢; omega
      · simp [hp, hc] at hprev ⊢; omega
      · simp [hp, hc] at hprev ⊢; omega
      · simp [hp, hc] at hprev ⊢; omega
      · simp [hp, hc] at hprev ⊢; omega
      · simp [hp, hc] at hprev ⊢; omega
      · simp [hp, hc] at hnot_same

/-- Corresponds to `cor:winding-half`: every `V_□`-realizable walk satisfies
`-(k + 1) ≤ 2 * W(k) ≤ k + 1` (at most half a quarter-turn per step). -/
theorem winding_abs_bound {N M L : Nat} (γ : CorridorWalk N M L)
    (hReal : IsRealizable γ (Vbox γ)) (k : Nat) (hk : k + 1 ≤ L) :
    -(k : Int) - 1 ≤ 2 * winding γ k ∧ 2 * winding γ k ≤ (k : Int) + 1 := by
  have hnu := (vbox_realizable_iff_no_uturn γ).mp hReal
  have ⟨hhi, hlo⟩ := winding_potential_bound γ hnu k hk
  constructor
  · split at hlo <;> omega
  · split at hhi <;> omega

/-! ## Part 2: Exact Revisit-Horizon Theorem (`thm:revisit-horizon`) -/

/-- Cardinal step directions for fast finite verification of 5-step lattice walks. -/
private inductive Dir where
  | E | N | W | S
  deriving DecidableEq

private def Dir.dx : Dir → Int
  | .E => 1 | .W => -1 | .N => 0 | .S => 0

private def Dir.dy : Dir → Int
  | .E => 0 | .W => 0 | .N => 1 | .S => -1

private def Dir.opp : Dir → Dir
  | .E => .W | .W => .E | .N => .S | .S => .N

private def Dir.turnVal (d1 d2 : Dir) : Int :=
  d1.dx * d2.dy - d1.dy * d2.dx

private def allDirs : List Dir := [.E, .N, .W, .S]

/-- Decidable check: every 5-step walk `(d0, d1, d2, d3, d4)` with no fold-backs and
no consecutive same-direction turns ends at Manhattan distance `> 1` from the origin. -/
private def fiveStepNoCloseCheck : Bool :=
  allDirs.all fun d0 =>
  allDirs.all fun d1 =>
  allDirs.all fun d2 =>
  allDirs.all fun d3 =>
  allDirs.all fun d4 =>
    if d1 != d0.opp && d2 != d1.opp && d3 != d2.opp && d4 != d3.opp &&
       Dir.turnVal d0 d1 * Dir.turnVal d1 d2 != 1 &&
       Dir.turnVal d1 d2 * Dir.turnVal d2 d3 != 1 &&
       Dir.turnVal d2 d3 * Dir.turnVal d3 d4 != 1 then
      let x := d0.dx + d1.dx + d2.dx + d3.dx + d4.dx
      let y := d0.dy + d1.dy + d2.dy + d3.dy + d4.dy
      x.natAbs + y.natAbs > 1
    else true

private theorem fiveStepNoClose_true : fiveStepNoCloseCheck = true := by decide

private theorem step_to_dir {u v : Tile} (h : d1 u v = 1) :
    ∃ d : Dir, v.x = u.x + d.dx ∧ v.y = u.y + d.dy := by
  rcases d1_eq_one_cases' h with ⟨hx, hy⟩ | ⟨hx, hy⟩ | ⟨hx, hy⟩ | ⟨hx, hy⟩
  · exact ⟨.E, by simp only [Dir.dx]; omega, by simp only [Dir.dy]; omega⟩
  · exact ⟨.W, by simp only [Dir.dx]; omega, by simp only [Dir.dy]; omega⟩
  · exact ⟨.N, by simp only [Dir.dx]; omega, by simp only [Dir.dy]; omega⟩
  · exact ⟨.S, by simp only [Dir.dx]; omega, by simp only [Dir.dy]; omega⟩

private theorem mem_allDirs (d : Dir) : d ∈ allDirs := by
  cases d <;> simp [allDirs]

private theorem dir_no_opp {a b c : Tile} {da db : Dir}
    (hbx : b.x = a.x + da.dx) (hby : b.y = a.y + da.dy)
    (hcx : c.x = b.x + db.dx) (hcy : c.y = b.y + db.dy)
    (hne : c ≠ a) : db ≠ da.opp := by
  intro heq
  apply hne
  cases a with | mk ax ay =>
  cases b with | mk bx by_ =>
  cases c with | mk cx cy =>
  cases da <;> cases db <;>
    simp only [Dir.opp, Dir.dx, Dir.dy] at hbx hby hcx hcy heq
  all_goals try cases heq
  all_goals congr <;> omega

private theorem dir_turn_eq {a b c : Tile} {da db : Dir}
    (hbx : b.x = a.x + da.dx) (hby : b.y = a.y + da.dy)
    (hcx : c.x = b.x + db.dx) (hcy : c.y = b.y + db.dy) :
    turn a b c = Dir.turnVal da db := by
  simp only [turn, Dir.turnVal]
  rw [hcx, hcy, hbx, hby]
  cases da <;> cases db <;> simp only [Dir.dx, Dir.dy] <;> omega

private theorem five_steps_no_close_approach {v0 v1 v2 v3 v4 v5 : Tile}
    (s0 : d1 v0 v1 = 1) (s1 : d1 v1 v2 = 1) (s2 : d1 v2 v3 = 1)
    (s3 : d1 v3 v4 = 1) (s4 : d1 v4 v5 = 1)
    (nb1 : v2 ≠ v0) (nb2 : v3 ≠ v1) (nb3 : v4 ≠ v2) (nb4 : v5 ≠ v3)
    (nu0 : d1 v0 v3 > 1) (nu1 : d1 v1 v4 > 1) (nu2 : d1 v2 v5 > 1) :
    d1 v0 v5 > 1 := by
  rcases step_to_dir s0 with ⟨d0, hx0, hy0⟩
  rcases step_to_dir s1 with ⟨d1_, hx1, hy1⟩
  rcases step_to_dir s2 with ⟨d2, hx2, hy2⟩
  rcases step_to_dir s3 with ⟨d3, hx3, hy3⟩
  rcases step_to_dir s4 with ⟨d4, hx4, hy4⟩
  have ht0 : turn v0 v1 v2 * turn v1 v2 v3 ≠ 1 :=
    (no_uturn_iff_no_same_turn s0 s1 s2 nb1 nb2).mp nu0
  have ht1 : turn v1 v2 v3 * turn v2 v3 v4 ≠ 1 :=
    (no_uturn_iff_no_same_turn s1 s2 s3 nb2 nb3).mp nu1
  have ht2 : turn v2 v3 v4 * turn v3 v4 v5 ≠ 1 :=
    (no_uturn_iff_no_same_turn s2 s3 s4 nb3 nb4).mp nu2
  have ho1 : d1_ ≠ d0.opp := dir_no_opp hx0 hy0 hx1 hy1 nb1
  have ho2 : d2 ≠ d1_.opp := dir_no_opp hx1 hy1 hx2 hy2 nb2
  have ho3 : d3 ≠ d2.opp := dir_no_opp hx2 hy2 hx3 hy3 nb3
  have ho4 : d4 ≠ d3.opp := dir_no_opp hx3 hy3 hx4 hy4 nb4
  rw [dir_turn_eq hx0 hy0 hx1 hy1, dir_turn_eq hx1 hy1 hx2 hy2] at ht0
  rw [dir_turn_eq hx1 hy1 hx2 hy2, dir_turn_eq hx2 hy2 hx3 hy3] at ht1
  rw [dir_turn_eq hx2 hy2 hx3 hy3, dir_turn_eq hx3 hy3 hx4 hy4] at ht2
  have hall := fiveStepNoClose_true
  unfold fiveStepNoCloseCheck at hall
  simp only [List.all_eq_true] at hall
  have hspec := hall d0 (mem_allDirs d0) d1_ (mem_allDirs d1_) d2 (mem_allDirs d2)
    d3 (mem_allDirs d3) d4 (mem_allDirs d4)
  have hcond :
      (d1_ != d0.opp && d2 != d1_.opp && d3 != d2.opp && d4 != d3.opp &&
       Dir.turnVal d0 d1_ * Dir.turnVal d1_ d2 != 1 &&
       Dir.turnVal d1_ d2 * Dir.turnVal d2 d3 != 1 &&
       Dir.turnVal d2 d3 * Dir.turnVal d3 d4 != 1) = true := by
    simp [ho1, ho2, ho3, ho4, ht0, ht1, ht2]
  rw [hcond] at hspec
  simp only [↓reduceIte, decide_eq_true_eq] at hspec
  have hdx : v0.x - v5.x = -(d0.dx + d1_.dx + d2.dx + d3.dx + d4.dx) := by omega
  have hdy : v0.y - v5.y = -(d0.dy + d1_.dy + d2.dy + d3.dy + d4.dy) := by omega
  simp only [d1, hdx, hdy, Int.natAbs_neg]
  exact hspec

private theorem two_steps_d1_eq_two {a b c : Tile}
    (hab : d1 a b = 1) (hbc : d1 b c = 1) (hac : c ≠ a) : d1 a c > 1 := by
  have c1 := d1_eq_one_cases' hab
  have c2 := d1_eq_one_cases' hbc
  cases a with | mk ax ay =>
  cases b with | mk bx by_ =>
  cases c with | mk cx cy =>
  simp only [d1]
  dsimp only at c1 c2
  have hne : ¬ (cx = ax ∧ cy = ay) := by
    intro ⟨hx, hy⟩; apply hac; subst hx; subst hy; rfl
  rcases c1 with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases c2 with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  omega

/-- Parity lemma: along any even-length walk, `d₁(u, v) ≤ 1` forces `u = v`. -/
private theorem d1_even_steps_le_one_eq {u v : Tile}
    (hpar : (u.x - v.x + (u.y - v.y)) % 2 = 0) (h : d1 u v ≤ 1) : u = v := by
  cases u with | mk ux uy =>
  cases v with | mk vx vy =>
  simp only [d1] at h
  dsimp only at hpar
  have : ux = vx ∧ uy = vy := by omega
  rw [this.1, this.2]

private theorem step_parity {u v : Tile} (h : d1 u v = 1) :
    (u.x - v.x + (u.y - v.y)) % 2 = 1 := by
  rcases d1_eq_one_cases' h with ⟨hx, hy⟩ | ⟨hx, hy⟩ | ⟨hx, hy⟩ | ⟨hx, hy⟩ <;> omega

/-- Corresponds to `thm:revisit-horizon`(1): for every `V_□`-realizable walk `γ` on
any grid `G_{N,M}` and every `i, j` with `2 ≤ j - i ≤ 6`, we automatically have
`d₁(v_i, v_j) > 1`. Consequently, any K-step non-adjacency horizon with K ≤ 6 excludes zero valid walks. -/
theorem no_close_approach_le_6 {N M L : Nat} (γ : CorridorWalk N M L)
    (hReal : IsRealizable γ (Vbox γ)) (i j : Fin (L + 1))
    (hlo : i.val + 2 ≤ j.val) (hhi : j.val ≤ i.val + 6) :
    d1 (γ.v i) (γ.v j) > 1 := by
  have hnu : NoUTurn γ := (vbox_realizable_iff_no_uturn γ).mp hReal
  cases i with | mk iv hiLt =>
  cases j with | mk jv hjLt =>
  dsimp only at hlo hhi
  have hjL : jv ≤ L := Nat.le_of_lt_succ hjLt
  have hdiff : jv = iv + 2 ∨ jv = iv + 3 ∨ jv = iv + 4 ∨
               jv = iv + 5 ∨ jv = iv + 6 := by omega
  rcases hdiff with rfl | rfl | rfl | rfl | rfl
  · -- Gap 2
    have nb := γ.no_foldback (iv + 1) (by omega) (by omega)
    have e0 : (⟨iv + 1 - 1, by omega⟩ : Fin (L + 1)) = ⟨iv, hiLt⟩ := Fin.ext rfl
    have e2 : (⟨iv + 1 + 1, by omega⟩ : Fin (L + 1)) = ⟨iv + 2, hjLt⟩ := Fin.ext rfl
    rw [e0, e2] at nb
    exact two_steps_d1_eq_two (γ.step_unit iv (by omega)) (γ.step_unit (iv + 1) (by omega)) nb
  · -- Gap 3
    exact hnu iv (by omega)
  · -- Gap 4: parity + Gap 3
    apply Nat.lt_of_not_ge
    intro hle
    have s0 : d1 (γ.v ⟨iv, hiLt⟩) (γ.v ⟨iv + 1, by omega⟩) = 1 := γ.step_unit iv (by omega)
    have s1 : d1 (γ.v ⟨iv + 1, by omega⟩) (γ.v ⟨iv + 2, by omega⟩) = 1 := γ.step_unit (iv + 1) (by omega)
    have s2 : d1 (γ.v ⟨iv + 2, by omega⟩) (γ.v ⟨iv + 3, by omega⟩) = 1 := γ.step_unit (iv + 2) (by omega)
    have s3 : d1 (γ.v ⟨iv + 3, by omega⟩) (γ.v ⟨iv + 4, hjLt⟩) = 1 := γ.step_unit (iv + 3) (by omega)
    have p0 := step_parity s0
    have p1 := step_parity s1
    have p2 := step_parity s2
    have p3 := step_parity s3
    have heq : γ.v ⟨iv, hiLt⟩ = γ.v ⟨iv + 4, hjLt⟩ :=
      d1_even_steps_le_one_eq (by omega) hle
    have h03 := hnu iv (by omega)
    rw [heq] at h03
    have s3' : d1 (γ.v ⟨iv + 4, hjLt⟩) (γ.v ⟨iv + 3, by omega⟩) = 1 := by
      rw [d1_symm]; exact s3
    omega
  · -- Gap 5
    exact five_steps_no_close_approach
      (γ.step_unit iv (by omega))
      (γ.step_unit (iv + 1) (by omega))
      (γ.step_unit (iv + 2) (by omega))
      (γ.step_unit (iv + 3) (by omega))
      (γ.step_unit (iv + 4) (by omega))
      (γ.no_foldback (iv + 1) (by omega) (by omega))
      (γ.no_foldback (iv + 2) (by omega) (by omega))
      (γ.no_foldback (iv + 3) (by omega) (by omega))
      (γ.no_foldback (iv + 4) (by omega) (by omega))
      (hnu iv (by omega))
      (hnu (iv + 1) (by omega))
      (hnu (iv + 2) (by omega))
  · -- Gap 6: parity + Gap 5
    apply Nat.lt_of_not_ge
    intro hle
    have s0 : d1 (γ.v ⟨iv, hiLt⟩) (γ.v ⟨iv + 1, by omega⟩) = 1 := γ.step_unit iv (by omega)
    have s1 : d1 (γ.v ⟨iv + 1, by omega⟩) (γ.v ⟨iv + 2, by omega⟩) = 1 := γ.step_unit (iv + 1) (by omega)
    have s2 : d1 (γ.v ⟨iv + 2, by omega⟩) (γ.v ⟨iv + 3, by omega⟩) = 1 := γ.step_unit (iv + 2) (by omega)
    have s3 : d1 (γ.v ⟨iv + 3, by omega⟩) (γ.v ⟨iv + 4, by omega⟩) = 1 := γ.step_unit (iv + 3) (by omega)
    have s4 : d1 (γ.v ⟨iv + 4, by omega⟩) (γ.v ⟨iv + 5, by omega⟩) = 1 := γ.step_unit (iv + 4) (by omega)
    have s5 : d1 (γ.v ⟨iv + 5, by omega⟩) (γ.v ⟨iv + 6, hjLt⟩) = 1 := γ.step_unit (iv + 5) (by omega)
    have p0 := step_parity s0
    have p1 := step_parity s1
    have p2 := step_parity s2
    have p3 := step_parity s3
    have p4 := step_parity s4
    have p5 := step_parity s5
    have heq : γ.v ⟨iv, hiLt⟩ = γ.v ⟨iv + 6, hjLt⟩ :=
      d1_even_steps_le_one_eq (by omega) hle
    have h05 : d1 (γ.v ⟨iv, hiLt⟩) (γ.v ⟨iv + 5, by omega⟩) > 1 :=
      five_steps_no_close_approach s0 s1 s2 s3 s4
        (γ.no_foldback (iv + 1) (by omega) (by omega))
        (γ.no_foldback (iv + 2) (by omega) (by omega))
        (γ.no_foldback (iv + 3) (by omega) (by omega))
        (γ.no_foldback (iv + 4) (by omega) (by omega))
        (hnu iv (by omega))
        (hnu (iv + 1) (by omega))
        (hnu (iv + 2) (by omega))
    rw [heq] at h05
    have s5' : d1 (γ.v ⟨iv + 6, hjLt⟩) (γ.v ⟨iv + 5, by omega⟩) = 1 := by
      rw [d1_symm]; exact s5
    omega

/-- Corresponds to `thm:revisit-horizon`(2): every physical tile revisit `v_i = v_j`
(`i < j`) along a `V_□`-realizable walk satisfies `j - i ≥ 8`. -/
theorem revisit_gap_ge_8 {N M L : Nat} (γ : CorridorWalk N M L)
    (hReal : IsRealizable γ (Vbox γ)) (i j : Fin (L + 1))
    (hlt : i.val < j.val) (heq : γ.v i = γ.v j) :
    i.val + 8 ≤ j.val := by
  have hjL : j.val ≤ L := Nat.le_of_lt_succ j.isLt
  apply Nat.le_of_not_lt
  intro hlt8
  have hstep : d1 (γ.v ⟨j.val - 1, by omega⟩) (γ.v j) = 1 := by
    have h := γ.step_unit (j.val - 1) (by omega)
    have ej : (⟨j.val - 1 + 1, by omega⟩ : Fin (L + 1)) = j := Fin.ext (by dsimp; omega)
    rw [ej] at h
    exact h
  rw [← heq, d1_symm] at hstep
  by_cases h1 : j.val = i.val + 1
  · have e1 : (⟨j.val - 1, by omega⟩ : Fin (L + 1)) = i := Fin.ext (by dsimp; omega)
    rw [e1] at hstep
    simp [d1] at hstep
  · by_cases h2 : j.val = i.val + 2
    · have hnb := γ.no_foldback (i.val + 1) (by omega) (by omega)
      have ei : (⟨i.val + 1 - 1, by omega⟩ : Fin (L + 1)) = i := Fin.ext rfl
      have ej : (⟨i.val + 1 + 1, by omega⟩ : Fin (L + 1)) = j := Fin.ext (by dsimp; omega)
      rw [ei, ej] at hnb
      exact hnb heq.symm
    · have hclose := no_close_approach_le_6 γ hReal i ⟨j.val - 1, by omega⟩
        (by dsimp; omega) (by dsimp; omega)
      omega

/-! ## Part 3: Unavoidable Linear Winding on `G_4` (`thm:winding-dichotomy`(2)) -/

/-- 90° counterclockwise rotation `(x, y) ↦ (3 - y, x)` on `G_4`. -/
def rot90G4 (p : Tile) : Tile := ⟨3 - p.y, p.x⟩

/-- 9-orbit rotation-invariant Bellman–Ford potential `φ(u, v, w) ∈ [-4, 0]` on `G_4^CCW`. -/
def g4CCWOrbitPotential (u v w : Tile) : Option Int :=
  match u, v, w with
  | ⟨0, 0⟩, ⟨1, 0⟩, ⟨2, 0⟩ => some (-1)
  | ⟨0, 1⟩, ⟨0, 0⟩, ⟨1, 0⟩ => some (-3)
  | ⟨0, 1⟩, ⟨1, 1⟩, ⟨1, 0⟩ => some 0
  | ⟨0, 1⟩, ⟨1, 1⟩, ⟨2, 1⟩ => some 0
  | ⟨0, 2⟩, ⟨0, 1⟩, ⟨0, 0⟩ => some (-2)
  | ⟨0, 2⟩, ⟨0, 1⟩, ⟨1, 1⟩ => some (-2)
  | ⟨1, 1⟩, ⟨1, 0⟩, ⟨2, 0⟩ => some (-4)
  | ⟨1, 1⟩, ⟨2, 1⟩, ⟨2, 2⟩ => some (-1)
  | ⟨1, 1⟩, ⟨2, 1⟩, ⟨3, 1⟩ => some (-1)
  | _, _, _ => none

/-- Full 36-state potential `φ : V(G_4^CCW) → [-4, 0]` obtained by rotating up to 3 times. -/
def g4CCWPotential (u v w : Tile) : Option Int :=
  g4CCWOrbitPotential u v w
    <|> g4CCWOrbitPotential (rot90G4 u) (rot90G4 v) (rot90G4 w)
    <|> g4CCWOrbitPotential (rot90G4 (rot90G4 u)) (rot90G4 (rot90G4 v)) (rot90G4 (rot90G4 w))
    <|> g4CCWOrbitPotential (rot90G4 (rot90G4 (rot90G4 u))) (rot90G4 (rot90G4 (rot90G4 v))) (rot90G4 (rot90G4 (rot90G4 w)))

private def g4Tiles : List Tile :=
  [0, 1, 2, 3].flatMap fun x => [0, 1, 2, 3].map fun y => ⟨x, y⟩

/-- Exhaustive decidable verification of the Bellman–Ford edge certificate:
for every edge `(u, v, w) → (v, w, z)` inside `G_4^CCW`,
`3 * turn u v w + φ(u, v, w) - φ(v, w, z) ≥ 1`, and `-4 ≤ φ(u, v, w) ≤ 0`. -/
private def g4CCWCertCheck : Bool :=
  g4Tiles.all fun u =>
  g4Tiles.all fun v =>
  g4Tiles.all fun w =>
    match g4CCWPotential u v w with
    | none => true
    | some pu =>
      (-4 ≤ pu && pu ≤ 0) &&
      g4Tiles.all fun z =>
        match g4CCWPotential v w z with
        | none => true
        | some pv =>
          if d1 w z == 1 && z != v && d1 u z > 1 then
            decide (3 * turn u v w + pu - pv ≥ 1)
          else true

private theorem g4CCWCert_true : g4CCWCertCheck = true := by decide

private theorem mem_g4Tiles {p : Tile} (hp : inGrid 4 4 p) : p ∈ g4Tiles := by
  cases p with | mk x y =>
  simp only [inGrid] at hp
  have hx : x = 0 ∨ x = 1 ∨ x = 2 ∨ x = 3 := by omega
  have hy : y = 0 ∨ y = 1 ∨ y = 2 ∨ y = 3 := by omega
  rcases hx with rfl | rfl | rfl | rfl <;>
  rcases hy with rfl | rfl | rfl | rfl <;>
  decide

/-- Single-edge Bellman–Ford potential inequality on `G_4^CCW`. -/
theorem g4_ccw_edge_potential {u v w z : Tile} {pu pv : Int}
    (hu : inGrid 4 4 u) (hv : inGrid 4 4 v) (hw : inGrid 4 4 w) (hz : inGrid 4 4 z)
    (hstep : d1 w z = 1) (hnb : z ≠ v) (hnu : d1 u z > 1)
    (hpu : g4CCWPotential u v w = some pu)
    (hpv : g4CCWPotential v w z = some pv) :
    3 * turn u v w + pu - pv ≥ 1 := by
  have h := g4CCWCert_true
  unfold g4CCWCertCheck at h
  simp only [List.all_eq_true] at h
  have h1 := h u (mem_g4Tiles hu) v (mem_g4Tiles hv) w (mem_g4Tiles hw)
  rw [hpu] at h1
  simp only [Bool.and_eq_true, List.all_eq_true] at h1
  have h2 := h1.2 z (mem_g4Tiles hz)
  rw [hpv] at h2
  simp [hstep, hnb, hnu] at h2
  exact h2

/-- Range of the potential `φ` on `G_4^CCW`: `-4 ≤ φ(u, v, w) ≤ 0`. -/
theorem g4_ccw_potential_bounds {u v w : Tile} {pu : Int}
    (hu : inGrid 4 4 u) (hv : inGrid 4 4 v) (hw : inGrid 4 4 w)
    (hpu : g4CCWPotential u v w = some pu) :
    -4 ≤ pu ∧ pu ≤ 0 := by
  have h := g4CCWCert_true
  unfold g4CCWCertCheck at h
  simp only [List.all_eq_true] at h
  have h1 := h u (mem_g4Tiles hu) v (mem_g4Tiles hv) w (mem_g4Tiles hw)
  rw [hpu] at h1
  simp only [Bool.and_eq_true, decide_eq_true_eq] at h1
  exact h1.1

/-- Corresponds to `thm:winding-dichotomy`(2): every `V_□`-realizable walk `γ` of
length `L ≥ 2` whose 3-tile states stay inside `G_4`'s CCW SCC satisfies the
exact linear lower bound `3 * W(k) ≥ k - 4` (asymptotic spin ≥ 1/3
quarter-turn per step, i.e., at least one full 360° turn every 12 steps). -/
theorem g4_ccw_winding_lower_bound {L : Nat} (γ : CorridorWalk 4 4 L)
    (hReal : IsRealizable γ (Vbox γ))
    (hInSCC : ∀ t : Nat, (ht : t + 2 ≤ L) →
      (g4CCWPotential (γ.v ⟨t, by omega⟩) (γ.v ⟨t + 1, by omega⟩) (γ.v ⟨t + 2, by omega⟩)).isSome) :
    ∀ k : Nat, (hk : k + 2 ≤ L) →
      3 * winding γ k ≥ (k : Int) - 4 := by
  have hnu : NoUTurn γ := (vbox_realizable_iff_no_uturn γ).mp hReal
  suffices htel : ∀ k : Nat, (hk : k + 2 ≤ L) →
      ∀ p0 pk : Int,
        g4CCWPotential (γ.v ⟨0, by omega⟩) (γ.v ⟨1, by omega⟩) (γ.v ⟨2, by omega⟩) = some p0 →
        g4CCWPotential (γ.v ⟨k, by omega⟩) (γ.v ⟨k + 1, by omega⟩) (γ.v ⟨k + 2, by omega⟩) = some pk →
        3 * winding γ k + p0 - pk ≥ (k : Int) by
    intro k hk
    have h0some := hInSCC 0 (by omega)
    have hksome := hInSCC k hk
    cases h0 : g4CCWPotential (γ.v ⟨0, by omega⟩) (γ.v ⟨1, by omega⟩) (γ.v ⟨2, by omega⟩) with
    | none => rw [h0] at h0some; simp at h0some
    | some p0 =>
      cases hkp : g4CCWPotential (γ.v ⟨k, by omega⟩) (γ.v ⟨k + 1, by omega⟩) (γ.v ⟨k + 2, by omega⟩) with
      | none => rw [hkp] at hksome; simp at hksome
      | some pk =>
        have hb0 := g4_ccw_potential_bounds (γ.in_grid _) (γ.in_grid _) (γ.in_grid _) h0
        have hbk := g4_ccw_potential_bounds (γ.in_grid _) (γ.in_grid _) (γ.in_grid _) hkp
        have ht := htel k hk p0 pk h0 hkp
        omega
  intro k
  induction k with
  | zero =>
    intro _ p0 pk h0 hkp
    rw [h0] at hkp
    injection hkp with hEq
    simp [winding, hEq]
  | succ k ih =>
    intro hk p0 pk1 h0 hkp1
    have hksome := hInSCC k (by omega)
    cases hkp : g4CCWPotential (γ.v ⟨k, by omega⟩) (γ.v ⟨k + 1, by omega⟩) (γ.v ⟨k + 2, by omega⟩) with
    | none => rw [hkp] at hksome; simp at hksome
    | some pk =>
      have hprev := ih (by omega) p0 pk h0 hkp
      have hedge := g4_ccw_edge_potential
        (γ.in_grid ⟨k, by omega⟩) (γ.in_grid ⟨k + 1, by omega⟩)
        (γ.in_grid ⟨k + 2, by omega⟩) (γ.in_grid ⟨k + 3, by omega⟩)
        (γ.step_unit (k + 2) (by omega))
        (γ.no_foldback (k + 2) (by omega) (by omega))
        (hnu k (by omega))
        hkp hkp1
      have hwt : walkTurn γ (k + 1) =
          turn (γ.v ⟨k, by omega⟩) (γ.v ⟨k + 1, by omega⟩) (γ.v ⟨k + 2, by omega⟩) := by
        unfold walkTurn
        have hc : 1 ≤ k + 1 ∧ k + 1 + 1 ≤ L := ⟨by omega, by omega⟩
        simp only [hc, and_self, ↓reduceDIte]
        rfl
      rw [show winding γ (k + 1) = winding γ k + walkTurn γ (k + 1) from rfl, hwt]
      omega

/-! ## Part 4: Bounded-Winding Zero-Drift Cycle on `G_5` (`thm:winding-dichotomy`(3)) -/

/-- Explicit shortest zero-winding periodic 16-cycle in `G_{5,3} ⊆ G_5`
(symmetric CCW + CW figure-8 S-loop with net winding `0` and `|W(t)| ≤ 2`). -/
def g5ZeroWind (t : Nat) : Tile :=
  match t % 16 with
  | 0  => ⟨0, 1⟩ | 1  => ⟨0, 0⟩ | 2  => ⟨1, 0⟩ | 3  => ⟨2, 0⟩
  | 4  => ⟨2, 1⟩ | 5  => ⟨2, 2⟩ | 6  => ⟨3, 2⟩ | 7  => ⟨4, 2⟩
  | 8  => ⟨4, 1⟩ | 9  => ⟨4, 0⟩ | 10 => ⟨3, 0⟩ | 11 => ⟨2, 0⟩
  | 12 => ⟨2, 1⟩ | 13 => ⟨2, 2⟩ | 14 => ⟨1, 2⟩ | _  => ⟨0, 2⟩

private theorem g5ZeroWind_inGrid53 (t : Nat) : inGrid 5 3 (g5ZeroWind t) := by
  unfold g5ZeroWind inGrid
  have h : t % 16 < 16 := Nat.mod_lt t (by omega)
  match hm : t % 16 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 => decide
  | _ + 16 => omega

private theorem g5ZeroWind_inGrid55 (t : Nat) : inGrid 5 5 (g5ZeroWind t) := by
  have h := g5ZeroWind_inGrid53 t
  simp only [inGrid] at h ⊢
  omega

private theorem g5ZeroWind_step (t : Nat) : d1 (g5ZeroWind t) (g5ZeroWind (t + 1)) = 1 := by
  unfold g5ZeroWind d1
  have h1 : (t + 1) % 16 = (t % 16 + 1) % 16 := by omega
  rw [h1]
  have h : t % 16 < 16 := Nat.mod_lt t (by omega)
  match hm : t % 16 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 => decide
  | _ + 16 => omega

private theorem g5ZeroWind_no_foldback (t : Nat) : g5ZeroWind (t + 2) ≠ g5ZeroWind t := by
  unfold g5ZeroWind
  have h2 : (t + 2) % 16 = (t % 16 + 2) % 16 := by omega
  rw [h2]
  have h : t % 16 < 16 := Nat.mod_lt t (by omega)
  match hm : t % 16 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 => decide
  | _ + 16 => omega

private theorem g5ZeroWind_no_uturn (t : Nat) : d1 (g5ZeroWind t) (g5ZeroWind (t + 3)) > 1 := by
  unfold g5ZeroWind d1
  have h3 : (t + 3) % 16 = (t % 16 + 3) % 16 := by omega
  rw [h3]
  have h : t % 16 < 16 := Nat.mod_lt t (by omega)
  match hm : t % 16 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 => decide
  | _ + 16 => omega

/-- Prefix of length `L` of the 16-periodic zero-winding cycle in `G_5`. -/
def g5ZeroWindWalk (L : Nat) : CorridorWalk 5 5 L where
  v t := g5ZeroWind t.val
  in_grid t := g5ZeroWind_inGrid55 t.val
  step_unit t _ := g5ZeroWind_step t
  no_foldback t ht _ := by
    have h := g5ZeroWind_no_foldback (t - 1)
    have e1 : t - 1 + 2 = t + 1 := by omega
    rw [e1] at h
    exact h

/-- Corresponds to `thm:winding-dichotomy`(3): every finite prefix of the 16-cycle
`g5ZeroWind` is `V_□`-realizable in `G_5` (in fact in `G_{5,3}`). -/
theorem g5_zero_winding_realizable (L : Nat) :
    IsRealizable (g5ZeroWindWalk L) (Vbox (g5ZeroWindWalk L)) := by
  rw [vbox_realizable_iff_no_uturn]
  intro k _
  exact g5ZeroWind_no_uturn k

/-- Exact cumulative winding of `g5ZeroWind` after `k` interior turns. -/
def g5ZeroWindCum : Nat → Int
  | 0 => 0
  | k + 1 => g5ZeroWindCum k + turn (g5ZeroWind k) (g5ZeroWind (k + 1)) (g5ZeroWind (k + 2))

private theorem g5ZeroWind_turn_period (k : Nat) :
    turn (g5ZeroWind (k + 16)) (g5ZeroWind (k + 17)) (g5ZeroWind (k + 18)) =
    turn (g5ZeroWind k) (g5ZeroWind (k + 1)) (g5ZeroWind (k + 2)) := by
  simp only [g5ZeroWind]
  have h0 : (k + 16) % 16 = k % 16 := by omega
  have h1 : (k + 17) % 16 = (k + 1) % 16 := by omega
  have h2 : (k + 18) % 16 = (k + 2) % 16 := by omega
  rw [h0, h1, h2]

private theorem g5ZeroWind_cum_16 : g5ZeroWindCum 16 = 0 := by decide

private theorem g5ZeroWind_cum_period (k : Nat) :
    g5ZeroWindCum (k + 16) = g5ZeroWindCum k := by
  induction k with
  | zero => exact g5ZeroWind_cum_16
  | succ k ih =>
    rw [show k + 1 + 16 = (k + 16) + 1 by omega]
    rw [show g5ZeroWindCum ((k + 16) + 1) =
        g5ZeroWindCum (k + 16) + turn (g5ZeroWind (k + 16)) (g5ZeroWind (k + 16 + 1)) (g5ZeroWind (k + 16 + 2)) from rfl]
    rw [show g5ZeroWindCum (k + 1) =
        g5ZeroWindCum k + turn (g5ZeroWind k) (g5ZeroWind (k + 1)) (g5ZeroWind (k + 2)) from rfl]
    rw [show k + 16 + 1 = k + 17 by omega, show k + 16 + 2 = k + 18 by omega]
    rw [g5ZeroWind_turn_period, ih]

private theorem g5ZeroWind_cum_mod16 (k : Nat) :
    g5ZeroWindCum k = g5ZeroWindCum (k % 16) := by
  induction k using Nat.strongRecOn with
  | _ k ih =>
    by_cases h : k < 16
    · rw [Nat.mod_eq_of_lt h]
    · have hsub : k = (k - 16) + 16 := by omega
      have hmod : k % 16 = (k - 16) % 16 := by omega
      have h1 : g5ZeroWindCum k = g5ZeroWindCum ((k - 16) + 16) := congrArg g5ZeroWindCum hsub
      rw [h1, g5ZeroWind_cum_period, ih (k - 16) (by omega), hmod]

/-- Corresponds to `thm:winding-dichotomy`(3): the 16-periodic S-loop `g5ZeroWind`
has exact net winding `0` per period and stays strictly bounded by `|W(k)| ≤ 2`
(±180°) for all `k ∈ ℕ`. -/
theorem g5_zero_winding_bounded (k : Nat) :
    -2 ≤ g5ZeroWindCum k ∧ g5ZeroWindCum k ≤ 2 := by
  rw [g5ZeroWind_cum_mod16]
  have h : k % 16 < 16 := Nat.mod_lt k (by omega)
  match hm : k % 16 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 => decide
  | _ + 16 => omega

end VisionSpaces
