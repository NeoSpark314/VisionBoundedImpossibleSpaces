import VisionSpaces.Model
import VisionSpaces.FiniteMemory

/-!
# Vision-Bounded Impossible Spaces — Exact Small-Grid Trichotomy (`thm:trichotomy`)

This module mirrors `docs/01_foundations/sections/03_structure.tex` (`\label{sec:trichotomy}`):
- **`G_2` (`2 × 2`)**: `g2_no_vbox_walk_len_ge_3` proves no `V_□`-realizable walk of length
  `L ≥ 3` exists in `G_2` (hence `L_max(2) = 2` and no infinite walk exists).
- **`G_3` (`3 × 3`)**: `g3_ccw_realizable`, `g3_cw_realizable`, and `g3_anchored_unique_cycles`
  prove that for every `L ≥ 5`, the anchored `V_□`-realizable walks in `G_3` are *exactly*
  the two orientations (CCW and CW) of the static perimeter 8-cycle (`|W_{V_□}(3, L)| = 2`).
- **`G_4` (`4 × 4`)**: `g4_fig8_prefix_realizable` and `g4_fig8_injective` construct an
  explicit figure-eight pair of cycles `(α, β)` of lengths `8` and `10` sharing the anchored
  state `((0,0), (1,0), (2,0))`, yielding an injection from `{0, 1}^ℕ` into anchored infinite
  `V_□`-realizable walks on `G_4` (uncountably many aperiodic walks and exponential growth).
-/

namespace VisionSpaces

/-! ## Part 1: `G_2` (`2 × 2`) — Maximum Length 2, No Infinite Walks -/

/-- Any 3-step non-backtracking walk in `G_2` must form a 3-step U-turn (`d₁(a, d) = 1`). -/
private theorem g2_three_steps_uturn {a b c d : Tile}
    (ha : inGrid 2 2 a) (hb : inGrid 2 2 b) (hc : inGrid 2 2 c) (hd : inGrid 2 2 d)
    (hab : d1 a b = 1) (hbc : d1 b c = 1) (hcd : d1 c d = 1)
    (hac : c ≠ a) (hbd : d ≠ b) :
    d1 a d = 1 := by
  cases a with | mk ax ay =>
  cases b with | mk bx by_ =>
  cases c with | mk cx cy =>
  cases d with | mk dx dy =>
  simp only [inGrid, d1] at ha hb hc hd hab hbc hcd ⊢
  have hne1 : ¬ (cx = ax ∧ cy = ay) := by
    intro ⟨hx, hy⟩; apply hac; subst hx; subst hy; rfl
  have hne2 : ¬ (dx = bx ∧ dy = by_) := by
    intro ⟨hx, hy⟩; apply hbd; subst hx; subst hy; rfl
  omega

/-- Corresponds to `thm:trichotomy`(1) (`G_2` case):
no `V_□`-realizable corridor walk of length `L ≥ 3` exists in `G_2`. -/
theorem g2_no_vbox_walk_len_ge_3 {L : Nat} (hL : 3 ≤ L) (γ : CorridorWalk 2 2 L) :
    ¬ IsRealizable γ (Vbox γ) := by
  intro hReal
  have hnu : NoUTurn γ := (vbox_realizable_iff_no_uturn γ).mp hReal
  have h03 := hnu 0 hL
  have hab := γ.step_unit 0 (by omega)
  have hbc := γ.step_unit 1 (by omega)
  have hcd := γ.step_unit 2 (by omega)
  have hac : γ.v ⟨2, by omega⟩ ≠ γ.v ⟨0, by omega⟩ := γ.no_foldback 1 (by omega) (by omega)
  have hbd : γ.v ⟨3, by omega⟩ ≠ γ.v ⟨1, by omega⟩ := γ.no_foldback 2 (by omega) (by omega)
  have hut := g2_three_steps_uturn
    (γ.in_grid ⟨0, by omega⟩) (γ.in_grid ⟨1, by omega⟩)
    (γ.in_grid ⟨2, by omega⟩) (γ.in_grid ⟨3, by omega⟩)
    hab hbc hcd hac hbd
  have e3 : (⟨0 + 3, by omega⟩ : Fin (L + 1)) = ⟨3, by omega⟩ := rfl
  rw [e3] at h03
  omega

/-! ## Part 2: `G_3` (`3 × 3`) — Only the Two Perimeter 8-Cycles for All `L ≥ 5` -/

/-- Counterclockwise perimeter 8-cycle in `G_3`, anchored at `(0, 0)`. -/
def g3CCW (t : Nat) : Tile :=
  match t % 8 with
  | 0 => ⟨0, 0⟩
  | 1 => ⟨1, 0⟩
  | 2 => ⟨2, 0⟩
  | 3 => ⟨2, 1⟩
  | 4 => ⟨2, 2⟩
  | 5 => ⟨1, 2⟩
  | 6 => ⟨0, 2⟩
  | _ => ⟨0, 1⟩

/-- Clockwise perimeter 8-cycle in `G_3`, anchored at `(0, 0)`. -/
def g3CW (t : Nat) : Tile :=
  match t % 8 with
  | 0 => ⟨0, 0⟩
  | 1 => ⟨0, 1⟩
  | 2 => ⟨0, 2⟩
  | 3 => ⟨1, 2⟩
  | 4 => ⟨2, 2⟩
  | 5 => ⟨2, 1⟩
  | 6 => ⟨2, 0⟩
  | _ => ⟨1, 0⟩

private theorem g3CCW_inGrid (t : Nat) : inGrid 3 3 (g3CCW t) := by
  unfold g3CCW inGrid
  have h : t % 8 < 8 := Nat.mod_lt t (by omega)
  match hm : t % 8 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 => decide
  | _ + 8 => omega

private theorem g3CCW_step (t : Nat) : d1 (g3CCW t) (g3CCW (t + 1)) = 1 := by
  unfold g3CCW d1
  have h1 : (t + 1) % 8 = (t % 8 + 1) % 8 := by omega
  rw [h1]
  have h : t % 8 < 8 := Nat.mod_lt t (by omega)
  match hm : t % 8 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 => decide
  | _ + 8 => omega

private theorem g3CCW_no_foldback (t : Nat) (h1 : 1 ≤ t) : g3CCW (t + 1) ≠ g3CCW (t - 1) := by
  unfold g3CCW
  have hmod1 : (t + 1) % 8 = ((t - 1) % 8 + 2) % 8 := by omega
  rw [hmod1]
  have h : (t - 1) % 8 < 8 := Nat.mod_lt (t - 1) (by omega)
  match hm : (t - 1) % 8 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 => decide
  | _ + 8 => omega

private theorem g3CCW_no_uturn (t : Nat) : d1 (g3CCW t) (g3CCW (t + 3)) > 1 := by
  unfold g3CCW d1
  have h1 : (t + 3) % 8 = (t % 8 + 3) % 8 := by omega
  rw [h1]
  have h : t % 8 < 8 := Nat.mod_lt t (by omega)
  match hm : t % 8 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 => decide
  | _ + 8 => omega

private theorem g3CW_inGrid (t : Nat) : inGrid 3 3 (g3CW t) := by
  unfold g3CW inGrid
  have h : t % 8 < 8 := Nat.mod_lt t (by omega)
  match hm : t % 8 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 => decide
  | _ + 8 => omega

private theorem g3CW_step (t : Nat) : d1 (g3CW t) (g3CW (t + 1)) = 1 := by
  unfold g3CW d1
  have h1 : (t + 1) % 8 = (t % 8 + 1) % 8 := by omega
  rw [h1]
  have h : t % 8 < 8 := Nat.mod_lt t (by omega)
  match hm : t % 8 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 => decide
  | _ + 8 => omega

private theorem g3CW_no_foldback (t : Nat) (h1 : 1 ≤ t) : g3CW (t + 1) ≠ g3CW (t - 1) := by
  unfold g3CW
  have hmod1 : (t + 1) % 8 = ((t - 1) % 8 + 2) % 8 := by omega
  rw [hmod1]
  have h : (t - 1) % 8 < 8 := Nat.mod_lt (t - 1) (by omega)
  match hm : (t - 1) % 8 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 => decide
  | _ + 8 => omega

private theorem g3CW_no_uturn (t : Nat) : d1 (g3CW t) (g3CW (t + 3)) > 1 := by
  unfold g3CW d1
  have h1 : (t + 3) % 8 = (t % 8 + 3) % 8 := by omega
  rw [h1]
  have h : t % 8 < 8 := Nat.mod_lt t (by omega)
  match hm : t % 8 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 => decide
  | _ + 8 => omega

/-- The length-`L` prefix of the CCW perimeter 8-cycle as a `CorridorWalk 3 3 L`. -/
def g3CCWWalk (L : Nat) : CorridorWalk 3 3 L where
  v t := g3CCW t.val
  in_grid t := g3CCW_inGrid t.val
  step_unit t _ := g3CCW_step t
  no_foldback t h1 _ := g3CCW_no_foldback t h1

/-- The length-`L` prefix of the CW perimeter 8-cycle as a `CorridorWalk 3 3 L`. -/
def g3CWWalk (L : Nat) : CorridorWalk 3 3 L where
  v t := g3CW t.val
  in_grid t := g3CW_inGrid t.val
  step_unit t _ := g3CW_step t
  no_foldback t h1 _ := g3CW_no_foldback t h1

/-- The CCW perimeter 8-cycle is anchored and `V_□`-realizable for every length `L`. -/
theorem g3_ccw_realizable (L : Nat) :
    (g3CCWWalk L).isAnchored ∧ IsRealizable (g3CCWWalk L) (Vbox (g3CCWWalk L)) := by
  refine ⟨rfl, (vbox_realizable_iff_no_uturn _).mpr fun k _ => g3CCW_no_uturn k⟩

/-- The CW perimeter 8-cycle is anchored and `V_□`-realizable for every length `L`. -/
theorem g3_cw_realizable (L : Nat) :
    (g3CWWalk L).isAnchored ∧ IsRealizable (g3CWWalk L) (Vbox (g3CWWalk L)) := by
  refine ⟨rfl, (vbox_realizable_iff_no_uturn _).mpr fun k _ => g3CW_no_uturn k⟩

/-- Key deterministic step lemma on `G_3`: once 3 consecutive tiles match `g3CCW` at
`k, k+1, k+2`, the next valid tile `z` in `G_3` (no fold-back, no U-turn) is uniquely
forced to be `g3CCW (k + 3)`. -/
private theorem g3_ccw_next_forced (k : Nat) (z : Tile)
    (hz : inGrid 3 3 z)
    (hstep : d1 (g3CCW (k + 2)) z = 1)
    (hfb : z ≠ g3CCW (k + 1))
    (hnu : d1 (g3CCW k) z > 1) :
    z = g3CCW (k + 3) := by
  have h1 : (k + 1) % 8 = (k % 8 + 1) % 8 := by omega
  have h2 : (k + 2) % 8 = (k % 8 + 2) % 8 := by omega
  have h3 : (k + 3) % 8 = (k % 8 + 3) % 8 := by omega
  cases z with | mk zx zy =>
  simp only [g3CCW, inGrid, d1, h1, h2, h3] at hz hstep hfb hnu ⊢
  have hm : k % 8 < 8 := Nat.mod_lt k (by omega)
  match hr : k % 8 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 =>
    simp only [hr] at hstep hfb hnu ⊢
    have hzx : zx = (g3CCW (k % 8 + 3)).x := by
      simp only [g3CCW, hr]; omega
    have hzy : zy = (g3CCW (k % 8 + 3)).y := by
      simp only [g3CCW, hr]; omega
    simp only [g3CCW, hr] at hzx hzy
    subst hzx; subst hzy; rfl
  | _ + 8 => omega

/-- Symmetric deterministic step lemma for `g3CW`. -/
private theorem g3_cw_next_forced (k : Nat) (z : Tile)
    (hz : inGrid 3 3 z)
    (hstep : d1 (g3CW (k + 2)) z = 1)
    (hfb : z ≠ g3CW (k + 1))
    (hnu : d1 (g3CW k) z > 1) :
    z = g3CW (k + 3) := by
  have h1 : (k + 1) % 8 = (k % 8 + 1) % 8 := by omega
  have h2 : (k + 2) % 8 = (k % 8 + 2) % 8 := by omega
  have h3 : (k + 3) % 8 = (k % 8 + 3) % 8 := by omega
  cases z with | mk zx zy =>
  simp only [g3CW, inGrid, d1, h1, h2, h3] at hz hstep hfb hnu ⊢
  have hm : k % 8 < 8 := Nat.mod_lt k (by omega)
  match hr : k % 8 with
  | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 =>
    simp only [hr] at hstep hfb hnu ⊢
    have hzx : zx = (g3CW (k % 8 + 3)).x := by
      simp only [g3CW, hr]; omega
    have hzy : zy = (g3CW (k % 8 + 3)).y := by
      simp only [g3CW, hr]; omega
    simp only [g3CW, hr] at hzx hzy
    subst hzx; subst hzy; rfl
  | _ + 8 => omega

/-- On `G_3`, any anchored `NoUTurn` walk of length `L ≥ 5` cannot step onto the center
tile `(1, 1)` at `t = 2` (it dead-ends at length 4). -/
private theorem g3_no_center_at_2 {a b c d e f : Tile}
    (ha : a = ⟨0, 0⟩) (hc : c = ⟨1, 1⟩)
    (hb : inGrid 3 3 b) (hd : inGrid 3 3 d) (he : inGrid 3 3 e) (hf : inGrid 3 3 f)
    (s0 : d1 a b = 1) (s1 : d1 b c = 1) (s2 : d1 c d = 1) (s3 : d1 d e = 1) (s4 : d1 e f = 1)
    (fb2 : d ≠ b) (fb3 : e ≠ c) (fb4 : f ≠ d)
    (u0 : d1 a d > 1) (u1 : d1 b e > 1) (u2 : d1 c f > 1) :
    False := by
  subst ha; subst hc
  cases b with | mk bx by_ =>
  cases d with | mk dx dy =>
  cases e with | mk ex ey =>
  cases f with | mk fx fy =>
  simp only [inGrid, d1] at hb hd he hf s0 s1 s2 s3 s4 u0 u1 u2
  have n2 : ¬ (dx = bx ∧ dy = by_) := by
    intro ⟨h1, h2⟩; apply fb2; subst h1; subst h2; rfl
  have n3 : ¬ (ex = 1 ∧ ey = 1) := by
    intro ⟨h1, h2⟩; apply fb3; subst h1; subst h2; rfl
  have n4 : ¬ (fx = dx ∧ fy = dy) := by
    intro ⟨h1, h2⟩; apply fb4; subst h1; subst h2; rfl
  have hb_cases : (bx = 1 ∧ by_ = 0) ∨ (bx = 0 ∧ by_ = 1) := by
    clear hd he hf s1 s2 s3 s4 fb2 fb3 fb4 u0 u1 u2 n2 n3 n4; omega
  have hd_cases : (dx = 2 ∧ dy = 1) ∨ (dx = 1 ∧ dy = 2) ∨ (dx = 0 ∧ dy = 1) ∨ (dx = 1 ∧ dy = 0) := by
    clear hb he hf s0 s1 s3 s4 fb2 fb3 fb4 u0 u1 u2 n2 n3 n4; omega
  have he_cases : (ex = 0 ∨ ex = 1 ∨ ex = 2) ∧ (ey = 0 ∨ ey = 1 ∨ ey = 2) := by
    clear hb hd hf s0 s1 s2 s3 s4 fb2 fb3 fb4 u0 u1 u2 n2 n3 n4; omega
  rcases hb_cases with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases hd_cases with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
  rcases he_cases with ⟨rfl | rfl | rfl, rfl | rfl | rfl⟩ <;>
  omega

/-- Corresponds to `thm:trichotomy`(2) (`G_3` case):
every anchored `V_□`-realizable walk of length `L ≥ 5` in `G_3` is either the CCW or the CW
perimeter 8-cycle. Combined with `g3_ccw_realizable` and `g3_cw_realizable`, this proves
`|W_{V_□}(3, L)| = 2` for all `L ≥ 5`. -/
theorem g3_anchored_unique_cycles {L : Nat} (hL : 5 ≤ L)
    (γ : CorridorWalk 3 3 L) (hAnc : γ.isAnchored) (hReal : IsRealizable γ (Vbox γ)) :
    (∀ t : Fin (L + 1), γ.v t = g3CCW t.val) ∨
    (∀ t : Fin (L + 1), γ.v t = g3CW t.val) := by
  have hnu : NoUTurn γ := (vbox_realizable_iff_no_uturn γ).mp hReal
  have hv0 : γ.v ⟨0, by omega⟩ = ⟨0, 0⟩ := hAnc
  have hne_center : γ.v ⟨2, by omega⟩ ≠ ⟨1, 1⟩ := fun h2 =>
    g3_no_center_at_2 hv0 h2
      (γ.in_grid ⟨1, by omega⟩) (γ.in_grid ⟨3, by omega⟩)
      (γ.in_grid ⟨4, by omega⟩) (γ.in_grid ⟨5, by omega⟩)
      (γ.step_unit 0 (by omega)) (γ.step_unit 1 (by omega))
      (γ.step_unit 2 (by omega)) (γ.step_unit 3 (by omega))
      (γ.step_unit 4 (by omega))
      (γ.no_foldback 2 (by omega) (by omega))
      (γ.no_foldback 3 (by omega) (by omega))
      (γ.no_foldback 4 (by omega) (by omega))
      (hnu 0 (by omega)) (hnu 1 (by omega)) (hnu 2 (by omega))
  have hinit :
      (γ.v ⟨1, by omega⟩ = ⟨1, 0⟩ ∧ γ.v ⟨2, by omega⟩ = ⟨2, 0⟩) ∨
      (γ.v ⟨1, by omega⟩ = ⟨0, 1⟩ ∧ γ.v ⟨2, by omega⟩ = ⟨0, 2⟩) := by
    have g1 := γ.in_grid ⟨1, by omega⟩
    have g2 := γ.in_grid ⟨2, by omega⟩
    have s0 := γ.step_unit 0 (by omega)
    have s1 := γ.step_unit 1 (by omega)
    have fb1 := γ.no_foldback 1 (by omega) (by omega)
    rw [hv0] at s0 fb1
    generalize h1 : γ.v ⟨1, by omega⟩ = p1 at g1 s0 s1 ⊢
    generalize h2 : γ.v ⟨2, by omega⟩ = p2 at g2 s1 fb1 hne_center ⊢
    cases p1 with | mk x1 y1 =>
    cases p2 with | mk x2 y2 =>
    simp only [inGrid, d1] at g1 g2 s0 s1
    have hfb' : ¬ (x2 = 0 ∧ y2 = 0) := by intro ⟨a, b⟩; apply fb1; subst a; subst b; rfl
    have hnc' : ¬ (x2 = 1 ∧ y2 = 1) := by intro ⟨a, b⟩; apply hne_center; subst a; subst b; rfl
    by_cases hc : x1 = 1
    · left
      have hy1 : y1 = 0 := by omega
      have hx2 : x2 = 2 := by omega
      have hy2 : y2 = 0 := by omega
      subst hc; subst hy1; subst hx2; subst hy2; exact ⟨rfl, rfl⟩
    · right
      have hx1 : x1 = 0 := by omega
      have hy1 : y1 = 1 := by omega
      have hx2 : x2 = 0 := by omega
      have hy2 : y2 = 2 := by omega
      subst hx1; subst hy1; subst hx2; subst hy2; exact ⟨rfl, rfl⟩
  rcases hinit with ⟨hv1, hv2⟩ | ⟨hv1, hv2⟩
  · left
    suffices hall : ∀ (n : Nat) (hn : n ≤ L), γ.v ⟨n, by omega⟩ = g3CCW n by
      intro t; exact hall t.val (by omega)
    intro n
    induction n using Nat.strongRecOn with
    | ind n ih =>
      intro hn
      match n with
      | 0 => exact hv0
      | 1 => exact hv1
      | 2 => exact hv2
      | k + 3 =>
        have hk0 := ih k (by omega) (by omega)
        have hk1 := ih (k + 1) (by omega) (by omega)
        have hk2 := ih (k + 2) (by omega) (by omega)
        have hstep := γ.step_unit (k + 2) hn
        have hfb := γ.no_foldback (k + 2) (by omega) hn
        have hu := hnu k hn
        have e_fb : (⟨k + 2 - 1, by omega⟩ : Fin (L + 1)) = ⟨k + 1, by omega⟩ := by
          apply Fin.ext; dsimp only; omega
        rw [hk2] at hstep
        rw [e_fb, hk1] at hfb
        rw [hk0] at hu
        exact g3_ccw_next_forced k (γ.v ⟨k + 3, by omega⟩) (γ.in_grid _) hstep hfb hu
  · right
    suffices hall : ∀ (n : Nat) (hn : n ≤ L), γ.v ⟨n, by omega⟩ = g3CW n by
      intro t; exact hall t.val (by omega)
    intro n
    induction n using Nat.strongRecOn with
    | ind n ih =>
      intro hn
      match n with
      | 0 => exact hv0
      | 1 => exact hv1
      | 2 => exact hv2
      | k + 3 =>
        have hk0 := ih k (by omega) (by omega)
        have hk1 := ih (k + 1) (by omega) (by omega)
        have hk2 := ih (k + 2) (by omega) (by omega)
        have hstep := γ.step_unit (k + 2) hn
        have hfb := γ.no_foldback (k + 2) (by omega) hn
        have hu := hnu k hn
        have e_fb : (⟨k + 2 - 1, by omega⟩ : Fin (L + 1)) = ⟨k + 1, by omega⟩ := by
          apply Fin.ext; dsimp only; omega
        rw [hk2] at hstep
        rw [e_fb, hk1] at hfb
        rw [hk0] at hu
        exact g3_cw_next_forced k (γ.v ⟨k + 3, by omega⟩) (γ.in_grid _) hstep hfb hu

/-! ## Part 3: `G_4` (`4 × 4`) — Explicit Figure-Eight Giving `2^{ℵ₀}` Infinite Walks -/

/-- Cycle `α` of length 8 on `G_4` (inner `3 × 3` loop). -/
def g4Alpha : Nat → Tile
  | 0 => ⟨0, 0⟩
  | 1 => ⟨1, 0⟩
  | 2 => ⟨2, 0⟩
  | 3 => ⟨2, 1⟩
  | 4 => ⟨2, 2⟩
  | 5 => ⟨1, 2⟩
  | 6 => ⟨0, 2⟩
  | _ => ⟨0, 1⟩

/-- Cycle `β` of length 10 on `G_4` (extended `4 × 3` loop). -/
def g4Beta : Nat → Tile
  | 0 => ⟨0, 0⟩
  | 1 => ⟨1, 0⟩
  | 2 => ⟨2, 0⟩
  | 3 => ⟨3, 0⟩
  | 4 => ⟨3, 1⟩
  | 5 => ⟨3, 2⟩
  | 6 => ⟨2, 2⟩
  | 7 => ⟨1, 2⟩
  | 8 => ⟨0, 2⟩
  | _ => ⟨0, 1⟩

/-- Length of block `c` (`false ↦ α` of length 8, `true ↦ β` of length 10). -/
def g4BlockLen (c : Bool) : Nat := if c then 10 else 8

private theorem g4BlockLen_bounds (c : Bool) : 8 ≤ g4BlockLen c ∧ g4BlockLen c ≤ 10 := by
  cases c <;> decide

/-- Tile at offset `r` inside block `c`. -/
def g4BlockTile (c : Bool) (r : Nat) : Tile := if c then g4Beta r else g4Alpha r

/-- Tile at offset `r` inside the concatenation of two consecutive blocks `c₁ ++ c₂`. -/
def g4TwoBlockTile (c₁ c₂ : Bool) (r : Nat) : Tile :=
  if r < g4BlockLen c₁ then g4BlockTile c₁ r else g4BlockTile c₂ (r - g4BlockLen c₁)

/-- Decompose global step `t` into `(blockIndex, offsetInBlock)` for bitstring `b`. -/
def g4Locate (b : Nat → Bool) (k t : Nat) : Nat × Nat :=
  if t < g4BlockLen (b k) then
    (k, t)
  else
    g4Locate b (k + 1) (t - g4BlockLen (b k))
termination_by t
decreasing_by
  have hb := g4BlockLen_bounds (b k)
  omega

/-- Infinite walk on `G_4` encoded by `b : ℕ → Bool` via concatenating `α` and `β`. -/
def g4Fig8Tile (b : Nat → Bool) (t : Nat) : Tile :=
  let loc := g4Locate b 0 t
  g4BlockTile (b loc.1) loc.2

private theorem g4Locate_offset_lt (b : Nat → Bool) (k t : Nat) :
    (g4Locate b k t).2 < g4BlockLen (b (g4Locate b k t).1) := by
  induction t using Nat.strongRecOn generalizing k with
  | ind t ih =>
    unfold g4Locate
    split
    · rename_i hlt; exact hlt
    · rename_i hge
      have hb := g4BlockLen_bounds (b k)
      exact ih (t - g4BlockLen (b k)) (by omega) (k + 1)

/-- Stepping forward by `δ ≤ 3` from global step `t` lands in the same or next block. -/
private theorem g4Locate_shift (b : Nat → Bool) (k t δ : Nat) (hδ : δ ≤ 3) :
    let loc := g4Locate b k t
    let loc' := g4Locate b k (t + δ)
    g4BlockTile (b loc'.1) loc'.2 =
      g4TwoBlockTile (b loc.1) (b (loc.1 + 1)) (loc.2 + δ) := by
  induction t using Nat.strongRecOn generalizing k with
  | ind t ih =>
    unfold g4Locate
    split
    · rename_i hlt
      dsimp only
      by_cases h2 : t + δ < g4BlockLen (b k)
      · simp [h2, g4TwoBlockTile]
      · have hrem : t + δ - g4BlockLen (b k) < g4BlockLen (b (k + 1)) := by
          have hb1 := g4BlockLen_bounds (b k)
          have hb2 := g4BlockLen_bounds (b (k + 1))
          omega
        simp only [h2, ↓reduceIte, g4TwoBlockTile]
        unfold g4Locate
        simp [hrem]
    · rename_i hge
      have hb := g4BlockLen_bounds (b k)
      have hge' : ¬ (t + δ < g4BlockLen (b k)) := by omega
      simp only [hge', ↓reduceIte]
      have hsub : t + δ - g4BlockLen (b k) = (t - g4BlockLen (b k)) + δ := by omega
      rw [hsub]
      exact ih (t - g4BlockLen (b k)) (by omega) (k + 1)

/-- Finite verification of all 4 block transitions `(c₁, c₂) ∈ {α, β}²`:
every tile is in `G_4`, every step has `d₁ = 1`, no fold-back, and no 3-step U-turn. -/
private theorem g4TwoBlock_valid (c₁ c₂ : Bool) (r : Nat) (hr : r < g4BlockLen c₁) :
    inGrid 4 4 (g4TwoBlockTile c₁ c₂ r) ∧
    d1 (g4TwoBlockTile c₁ c₂ r) (g4TwoBlockTile c₁ c₂ (r + 1)) = 1 ∧
    g4TwoBlockTile c₁ c₂ (r + 2) ≠ g4TwoBlockTile c₁ c₂ r ∧
    d1 (g4TwoBlockTile c₁ c₂ r) (g4TwoBlockTile c₁ c₂ (r + 3)) > 1 := by
  have hcheck : ∀ (a b : Bool) (i : Fin 10),
      i.val < g4BlockLen a →
      (0 ≤ (g4TwoBlockTile a b i.val).x ∧ (g4TwoBlockTile a b i.val).x < 4 ∧
       0 ≤ (g4TwoBlockTile a b i.val).y ∧ (g4TwoBlockTile a b i.val).y < 4) ∧
      d1 (g4TwoBlockTile a b i.val) (g4TwoBlockTile a b (i.val + 1)) = 1 ∧
      g4TwoBlockTile a b (i.val + 2) ≠ g4TwoBlockTile a b i.val ∧
      d1 (g4TwoBlockTile a b i.val) (g4TwoBlockTile a b (i.val + 3)) > 1 := by
    decide
  have hb := g4BlockLen_bounds c₁
  exact hcheck c₁ c₂ ⟨r, by omega⟩ hr

/-- Length-`L` prefix of the figure-eight walk `g4Fig8Tile b` as a `CorridorWalk 4 4 L`. -/
def g4Fig8Walk (b : Nat → Bool) (L : Nat) : CorridorWalk 4 4 L where
  v t := g4Fig8Tile b t.val
  in_grid t := by
    unfold g4Fig8Tile
    have h0 := g4Locate_shift b 0 t.val 0 (by omega)
    simp only [Nat.add_zero] at h0
    rw [h0]
    exact (g4TwoBlock_valid _ _ _ (g4Locate_offset_lt b 0 t.val)).1
  step_unit t _ := by
    unfold g4Fig8Tile
    have h0 := g4Locate_shift b 0 t 0 (by omega)
    have h1 := g4Locate_shift b 0 t 1 (by omega)
    simp only [Nat.add_zero] at h0
    rw [h0, h1]
    exact (g4TwoBlock_valid _ _ _ (g4Locate_offset_lt b 0 t)).2.1
  no_foldback t h1 _ := by
    unfold g4Fig8Tile
    have h0 := g4Locate_shift b 0 (t - 1) 0 (by omega)
    have h2 := g4Locate_shift b 0 (t - 1) 2 (by omega)
    have heq : t - 1 + 2 = t + 1 := by omega
    simp only [Nat.add_zero] at h0
    rw [heq] at h2
    rw [h0, h2]
    exact (g4TwoBlock_valid _ _ _ (g4Locate_offset_lt b 0 (t - 1))).2.2.1

/-- Corresponds to `thm:trichotomy`(3) (`G_4` figure-eight realizability):
for every infinite bitstring `b : ℕ → Bool` and every `L`, the length-`L` prefix of the
figure-eight walk is anchored and `V_□`-realizable. -/
theorem g4_fig8_prefix_realizable (b : Nat → Bool) (L : Nat) :
    (g4Fig8Walk b L).isAnchored ∧ IsRealizable (g4Fig8Walk b L) (Vbox (g4Fig8Walk b L)) := by
  constructor
  · unfold CorridorWalk.isAnchored g4Fig8Walk g4Fig8Tile
    dsimp only
    unfold g4Locate
    have hb := g4BlockLen_bounds (b 0)
    have hpos : 0 < g4BlockLen (b 0) := by omega
    simp only [hpos, ↓reduceIte]
    unfold g4BlockTile g4Alpha g4Beta
    cases b 0 <;> rfl
  · rw [vbox_realizable_iff_no_uturn]
    intro k _
    unfold g4Fig8Walk g4Fig8Tile
    dsimp only
    have h0 := g4Locate_shift b 0 k 0 (by omega)
    have h3 := g4Locate_shift b 0 k 3 (by omega)
    simp only [Nat.add_zero] at h0
    rw [h0, h3]
    exact (g4TwoBlock_valid _ _ _ (g4Locate_offset_lt b 0 k)).2.2.2

/-- Cumulative start index of block `k` in `g4Fig8Tile b`. -/
def g4BlockStart (b : Nat → Bool) : Nat → Nat
  | 0 => 0
  | k + 1 => g4BlockStart b k + g4BlockLen (b k)

private theorem g4BlockStart_shift (b : Nat → Bool) (d m : Nat) :
    g4BlockStart (fun j => b (m + j)) (d + 1) =
      g4BlockLen (b m) + g4BlockStart (fun j => b ((m + 1) + j)) d := by
  induction d with
  | zero =>
    simp [g4BlockStart]
  | succ d ih =>
    rw [g4BlockStart, ih]
    rw [g4BlockStart]
    have hidx : m + (d + 1) = (m + 1) + d := by omega
    rw [hidx]
    omega

/-- Helper: `g4Locate b 0 (g4BlockStart b k + r) = (k, r)` for `r < g4BlockLen (b k)`. -/
private theorem g4Locate_blockStart_zero (b : Nat → Bool) :
    ∀ (k r : Nat), r < g4BlockLen (b k) → g4Locate b 0 (g4BlockStart b k + r) = (k, r) := by
  have hgen : ∀ (d m r : Nat), r < g4BlockLen (b (m + d)) →
      g4Locate b m (g4BlockStart (fun j => b (m + j)) d + r) = (m + d, r) := by
    intro d
    induction d with
    | zero =>
      intro m r hr
      simp only [g4BlockStart, Nat.zero_add, Nat.add_zero] at hr ⊢
      unfold g4Locate
      simp [hr]
    | succ d ih =>
      intro m r hr
      rw [g4BlockStart_shift]
      unfold g4Locate
      have hnot : ¬ (g4BlockLen (b m) + g4BlockStart (fun j => b ((m + 1) + j)) d + r <
          g4BlockLen (b m)) := by omega
      simp only [hnot, ↓reduceIte]
      have hsub : g4BlockLen (b m) + g4BlockStart (fun j => b ((m + 1) + j)) d + r -
          g4BlockLen (b m) = g4BlockStart (fun j => b ((m + 1) + j)) d + r := by omega
      rw [hsub]
      have hidx : m + 1 + d = m + (d + 1) := by omega
      have hr' : r < g4BlockLen (b ((m + 1) + d)) := by rw [hidx]; exact hr
      rw [ih (m + 1) r hr', hidx]
  intro k r hr
  have h0 := hgen k 0 r (by simpa using hr)
  simpa using h0

/-- Corresponds to `thm:trichotomy`(3) (`G_4` uncountability / injectivity):
distinct infinite bitstrings `b₁ ≠ b₂` produce distinct infinite `V_□`-realizable walks on `G_4`. -/
theorem g4_fig8_injective (b₁ b₂ : Nat → Bool)
    (heq : ∀ t : Nat, g4Fig8Tile b₁ t = g4Fig8Tile b₂ t) :
    ∀ k : Nat, b₁ k = b₂ k := by
  intro k
  induction k using Nat.strongRecOn with
  | ind k ih =>
    have hstart : g4BlockStart b₁ k = g4BlockStart b₂ k := by
      clear heq
      induction k with
      | zero => rfl
      | succ k' ihk =>
        simp only [g4BlockStart]
        rw [ihk (fun j hj => ih j (by omega)), ih k' (by omega)]
    have hb1 := g4BlockLen_bounds (b₁ k)
    have hb2 := g4BlockLen_bounds (b₂ k)
    have h3_1 : 3 < g4BlockLen (b₁ k) := by omega
    have h3_2 : 3 < g4BlockLen (b₂ k) := by omega
    have htile := heq (g4BlockStart b₁ k + 3)
    unfold g4Fig8Tile at htile
    rw [g4Locate_blockStart_zero b₁ k 3 h3_1] at htile
    rw [hstart, g4Locate_blockStart_zero b₂ k 3 h3_2] at htile
    dsimp only [g4BlockTile, g4Alpha, g4Beta] at htile
    cases h1 : b₁ k <;> cases h2 : b₂ k <;> simp_all

end VisionSpaces
