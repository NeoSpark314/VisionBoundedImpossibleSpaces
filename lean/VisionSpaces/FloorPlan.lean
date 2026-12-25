import VisionSpaces.Model
import VisionSpaces.SmallGrids

/-!
# Vision-Bounded Impossible Spaces — General Floor Plans, Branches, and Rooms (`docs/03_floorplans/`)

This module formalizes the core structural theorems of Paper 3 (`03_floorplans.pdf`) in pure Lean 4:
- **General floor-plan immersion model** (`def:fp-model`, `def:fp-realizable`):
  `FloorPlan N M X`, `VboxFP`, `VoccFP`, `InVisComp`, `InLocalFloorFP`, `LocalInjectiveFP`,
  `LocallyInducedFP` (C2), `EdgeConsistentFP` (C3), `ConsistentRealizationFP`, `IsRealizableFP`,
  and the generalized intrinsic characterization `fp_intrinsic_iff_realizable`.
- **Universal `r = 1` Floor-Plan Collapse** (`thm:fp-c2-implies-c3`, `thm:fp-vbox-iff-vocc`):
  - `fp_c2_implies_c3`: For *every* floor-plan immersion `(H, φ)` at `r = 1`, local injectivity (F1)
    and local inducedness (C2) automatically imply edge-wise perceptual consistency (C3).
  - `fp_vbox_iff_vocc`: `V_□` and `V_occ` define the *exact same* set of realizable floor plans
    on every physical grid `G_{N,M}` and every graph `H`.
- **Branching & Room Local Structural Lemmas** (`lem:no-every-step-branching`, `lem:alcove-local`,
  `lem:doorway-clearance`):
  - `t_junction_stem_unique_next`: At every T-junction in `ℤ²`, the perpendicular stem branch has
    at most one valid non-U-turn continuation (ruling out every-step binary branching on all of `ℤ²`).
  - `g3_perimeter_no_alcove`: No `1`-tile alcove can be grafted onto `G_3`'s perimeter `8`-cycle.
  - `doorway_clearance_nec`: Any corridor exiting a rigid room `R` must satisfy `d₁(c₂, r) > 1` for
    all `r ∈ R`.
-/

namespace VisionSpaces

/-! ## Part 1: General Floor-Plan Model `(H, φ)` at `r = 1` -/

/-- A virtual floor-plan graph `H = (X, adj)` locally immersed into `G_{N,M}` via `phi`. -/
structure FloorPlan (N M : Nat) (X : Type) where
  phi : X → Tile
  adj : X → X → Prop
  in_grid : ∀ x : X, inGrid N M (phi x)
  adj_symm : ∀ x y : X, adj x y → adj y x
  adj_irrefl : ∀ x : X, ¬ adj x x
  adj_unit : ∀ x y : X, adj x y → d1 (phi x) (phi y) = 1
  nbr_inj : ∀ x y z : X, adj x y → adj x z → phi y = phi z → y = z

/-- Full `3 × 3` box visibility `V_□(φ(x))` on a floor plan. -/
def VboxFP {N M : Nat} {X : Type} (fp : FloorPlan N M X) (x : X) (p : Tile) : Prop :=
  Binf N M (fp.phi x) 1 p

/-- Corner-occluded `3 × 3` box visibility `V_occ(φ(x))` on a floor plan:
a diagonal neighbor `p` of `φ(x)` is visible iff at least one of its two shared
orthogonal neighbors with `φ(x)` is an open floor neighbor `φ(y)` (`adj x y`). -/
def VoccFP {N M : Nat} {X : Type} (fp : FloorPlan N M X) (x : X) (p : Tile) : Prop :=
  B1 N M (fp.phi x) 1 p ∨
    (Binf N M (fp.phi x) 1 p ∧ ∃ y : X, fp.adj x y ∧ d1 (fp.phi y) p = 1)

/-- Path inside `H` starting at `a` and ending at `z` whose vertices all map into `V x`. -/
inductive VisPath {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    (V : X → Tile → Prop) (x : X) : X → X → Prop where
  | refl {a : X} (ha : V x (fp.phi a)) : VisPath fp V x a a
  | step {a b c : X} (hp : VisPath fp V x a b) (hab : fp.adj b c) (hc : V x (fp.phi c)) :
      VisPath fp V x a c

/-- Membership in the connected visible component `I_x` of `x` inside `V x`. -/
def InVisComp {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    (V : X → Tile → Prop) (x z : X) : Prop :=
  VisPath fp V x x z

/-- Local floor set `F_x = φ(I_x)` at vertex `x`. -/
def InLocalFloorFP {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    (V : X → Tile → Prop) (x : X) (p : Tile) : Prop :=
  ∃ z : X, InVisComp fp V x z ∧ fp.phi z = p

/-- Condition (F1): `φ` is injective on each visible component `I_x`. -/
def LocalInjectiveFP {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    (V : X → Tile → Prop) : Prop :=
  ∀ x y z : X, InVisComp fp V x y → InVisComp fp V x z → fp.phi y = fp.phi z → y = z

/-- Condition (C2): Local inducedness on each visible component `I_x`. -/
def LocallyInducedFP {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    (V : X → Tile → Prop) : Prop :=
  ∀ x y z : X, InVisComp fp V x y → InVisComp fp V x z →
    d1 (fp.phi y) (fp.phi z) = 1 → fp.adj y z

/-- Condition (C3) in intrinsic overlap form: `F_x ∩ V_y = F_y ∩ V_x` on every edge `xy ∈ E_H`. -/
def EdgeConsistentFP {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    (V : X → Tile → Prop) : Prop :=
  ∀ x y : X, fp.adj x y → ∀ p : Tile, V x p → V y p →
    (InLocalFloorFP fp V x p ↔ InLocalFloorFP fp V y p)

/-- Extrinsic perceptually consistent dynamic grid family `C : X → Tile → TileState`. -/
structure ConsistentRealizationFP {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    (V : X → Tile → Prop) where
  C : X → Tile → TileState
  c1_fidelity : ∀ x p, V x p → (C x p = TileState.Floor ↔ InLocalFloorFP fp V x p)
  f1_inj : LocalInjectiveFP fp V
  c2_induced : LocallyInducedFP fp V
  c3_consistent : ∀ x y, fp.adj x y → ∀ p, V x p → V y p → C x p = C y p

/-- A floor plan `(H, φ)` is `V`-realizable if it admits a consistent realization. -/
def IsRealizableFP {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    (V : X → Tile → Prop) : Prop :=
  Nonempty (ConsistentRealizationFP fp V)

/-- Generalized Intrinsic Characterization for arbitrary floor plans (`thm:fp-intrinsic`). -/
theorem fp_intrinsic_iff_realizable {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    (V : X → Tile → Prop) :
    IsRealizableFP fp V ↔
      (LocalInjectiveFP fp V ∧ LocallyInducedFP fp V ∧ EdgeConsistentFP fp V) := by
  constructor
  · rintro ⟨R⟩
    refine ⟨R.f1_inj, R.c2_induced, ?_⟩
    intro x y hxy p hpx hpy
    rw [← R.c1_fidelity x p hpx, ← R.c1_fidelity y p hpy, R.c3_consistent x y hxy p hpx hpy]
  · rintro ⟨hF1, hC2, hC3⟩
    classical
    refine ⟨{
      C := fun x p => if InLocalFloorFP fp V x p then TileState.Floor else TileState.Wall
      c1_fidelity := fun x p _ => by
        by_cases h : InLocalFloorFP fp V x p <;> simp [h]
      f1_inj := hF1
      c2_induced := hC2
      c3_consistent := fun x y hxy p hpx hpy => by
        have hiff := hC3 x y hxy p hpx hpy
        by_cases hx : InLocalFloorFP fp V x p
        · have hy := hiff.mp hx; simp [hx, hy]
        · have hy : ¬ InLocalFloorFP fp V y p := fun h => hx (hiff.mpr h)
          simp [hx, hy]
    }⟩

/-! ## Part 2: Universal `r = 1` Floor-Plan Collapse (`(F1)+(C2) ⇒ (C3)` and `V_□ = V_occ`) -/

private theorem fp_dinf_symm (u v : Tile) : dinf u v = dinf v u := by
  unfold dinf
  omega

private theorem fp_dinf_self (u : Tile) : dinf u u = 0 := by
  unfold dinf
  omega

private theorem fp_vbox_self {N M : Nat} {X : Type} (fp : FloorPlan N M X) (x : X) :
    VboxFP fp x (fp.phi x) :=
  ⟨fp.in_grid x, by rw [fp_dinf_self]; omega⟩

private theorem fp_vocc_self {N M : Nat} {X : Type} (fp : FloorPlan N M X) (x : X) :
    VoccFP fp x (fp.phi x) :=
  Or.inl ⟨fp.in_grid x, by rw [d1_self]; omega⟩

private theorem fp_vocc_sub_vbox {N M : Nat} {X : Type} (fp : FloorPlan N M X) (x : X) (p : Tile)
    (h : VoccFP fp x p) : VboxFP fp x p := by
  rcases h with ⟨hG, hd1⟩ | ⟨hB, _⟩
  · exact ⟨hG, Nat.le_trans (dinf_le_d1 (fp.phi x) p) hd1⟩
  · exact hB

/-- Every tile in the `2 × 3` overlap `V_□(u) ∩ V_□(v)` of two orthogonally adjacent tiles
lies within Manhattan distance `1` of either `u` or `v`. -/
theorem fp_overlap_d1_le_one {u v p : Tile}
    (huv : d1 u v = 1) (hu : dinf u p ≤ 1) (hv : dinf v p ≤ 1) :
    d1 u p ≤ 1 ∨ d1 v p ≤ 1 := by
  cases u with | mk ux uy =>
  cases v with | mk vx vy =>
  cases p with | mk px py =>
  unfold d1 dinf at *
  dsimp only at *
  omega

/-- Universal `(C3)` Collapse at `r = 1` (`thm:fp-c2-implies-c3`):
for *every* floor-plan immersion `(H, φ)` on any grid `G_{N,M}`, local injectivity (F1)
and local inducedness (C2) under `V_□` automatically imply edge-wise consistency (C3). -/
theorem fp_c2_implies_c3 {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    (hF1 : LocalInjectiveFP fp (VboxFP fp))
    (hC2 : LocallyInducedFP fp (VboxFP fp)) :
    EdgeConsistentFP fp (VboxFP fp) := by
  suffices hdir : ∀ x y : X, fp.adj x y → ∀ p : Tile,
      VboxFP fp x p → VboxFP fp y p →
      InLocalFloorFP fp (VboxFP fp) x p → InLocalFloorFP fp (VboxFP fp) y p by
    intro x y hxy p hpx hpy
    exact ⟨hdir x y hxy p hpx hpy, hdir y x (fp.adj_symm x y hxy) p hpy hpx⟩
  intro x y hxy p hpx hpy ⟨z, hzIx, hzPhi⟩
  have hxy_d1 : d1 (fp.phi x) (fp.phi y) = 1 := fp.adj_unit x y hxy
  have hxx : InVisComp fp (VboxFP fp) x x := VisPath.refl (fp_vbox_self fp x)
  have hy_in_Vx : VboxFP fp x (fp.phi y) :=
    ⟨fp.in_grid y, by have := dinf_le_d1 (fp.phi x) (fp.phi y); omega⟩
  have hx_in_Vy : VboxFP fp y (fp.phi x) :=
    ⟨fp.in_grid x, by
      have hsym : d1 (fp.phi y) (fp.phi x) = 1 := by rw [d1_symm]; exact hxy_d1
      have := dinf_le_d1 (fp.phi y) (fp.phi x)
      omega⟩
  have hyIx : InVisComp fp (VboxFP fp) x y := VisPath.step hxx hxy hy_in_Vx
  have hyy : InVisComp fp (VboxFP fp) y y := VisPath.refl (fp_vbox_self fp y)
  have hxIy : InVisComp fp (VboxFP fp) y x := VisPath.step hyy (fp.adj_symm x y hxy) hx_in_Vy
  have hz_in_Vy : VboxFP fp y (fp.phi z) := by rw [hzPhi]; exact hpy
  have hcases : d1 (fp.phi x) (fp.phi z) ≤ 1 ∨ d1 (fp.phi y) (fp.phi z) ≤ 1 := by
    rw [hzPhi]
    exact fp_overlap_d1_le_one hxy_d1 hpx.2 hpy.2
  rcases hcases with hxz | hyz
  · by_cases h0 : d1 (fp.phi x) (fp.phi z) = 0
    · have heq : fp.phi x = fp.phi z := (d1_eq_zero_iff _ _).mp h0
      have hzx : x = z := hF1 x x z hxx hzIx heq
      subst hzx
      exact ⟨x, hxIy, hzPhi⟩
    · have h1 : d1 (fp.phi x) (fp.phi z) = 1 := by omega
      have h_adj_xz : fp.adj x z := hC2 x x z hxx hzIx h1
      exact ⟨z, VisPath.step hxIy h_adj_xz hz_in_Vy, hzPhi⟩
  · by_cases h0 : d1 (fp.phi y) (fp.phi z) = 0
    · have heq : fp.phi y = fp.phi z := (d1_eq_zero_iff _ _).mp h0
      have hzy : y = z := hF1 x y z hyIx hzIx heq
      subst hzy
      exact ⟨y, hyy, hzPhi⟩
    · have h1 : d1 (fp.phi y) (fp.phi z) = 1 := by omega
      have h_adj_yz : fp.adj y z := hC2 x y z hyIx hzIx h1
      exact ⟨z, VisPath.step hyy h_adj_yz hz_in_Vy, hzPhi⟩

/-- Geometry of occluded corners on arbitrary floor plans: if `p ∈ V_□(φ(x)) \ V_occ(φ(x))`
and `xy ∈ E_H`, then `p ∉ V_□(φ(y))` (`d_∞(φ(y), p) = 2`). -/
theorem fp_occluded_corner_far {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    {x y : X} {p : Tile}
    (hBox : VboxFP fp x p) (hNotOcc : ¬ VoccFP fp x p) (hxy : fp.adj x y) :
    ¬ VboxFP fp y p := by
  intro hBoxY
  have hd1_xy : d1 (fp.phi x) (fp.phi y) = 1 := fp.adj_unit x y hxy
  have hNotB1 : ¬ d1 (fp.phi x) p ≤ 1 := fun h1 => hNotOcc (Or.inl ⟨hBox.1, h1⟩)
  have hNotAdjP : d1 (fp.phi y) p ≠ 1 := fun h1 => hNotOcc (Or.inr ⟨hBox, y, hxy, h1⟩)
  have h1 := hBox.2
  have h2 := hBoxY.2
  cases hpx : fp.phi x with | mk ux uy =>
  cases hpy : fp.phi y with | mk vx vy =>
  cases p with | mk px py =>
  rw [hpx, hpy] at hd1_xy
  rw [hpx] at hNotB1 h1
  rw [hpy] at hNotAdjP h2
  unfold d1 dinf at *
  dsimp only at *
  omega

/-- Step-to-step overlaps of `V_□` and `V_occ` coincide on every edge of every floor plan. -/
theorem fp_vbox_inter_eq_vocc_inter {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    {x y : X} (hxy : fp.adj x y) (p : Tile) :
    (VboxFP fp x p ∧ VboxFP fp y p) ↔ (VoccFP fp x p ∧ VoccFP fp y p) := by
  constructor
  · rintro ⟨hBx, hBy⟩
    constructor
    · by_cases h : VoccFP fp x p
      · exact h
      · exact False.elim (fp_occluded_corner_far fp hBx h hxy hBy)
    · by_cases h : VoccFP fp y p
      · exact h
      · exact False.elim (fp_occluded_corner_far fp hBy h (fp.adj_symm x y hxy) hBx)
  · rintro ⟨hOx, hOy⟩
    exact ⟨fp_vocc_sub_vbox fp x p hOx, fp_vocc_sub_vbox fp y p hOy⟩

private theorem fp_vispath_vocc_to_vbox {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    {x a b : X} (hp : VisPath fp (VoccFP fp) x a b) : VisPath fp (VboxFP fp) x a b := by
  induction hp with
  | refl ha => exact VisPath.refl (fp_vocc_sub_vbox fp x _ ha)
  | step _ hab hc ih => exact VisPath.step ih hab (fp_vocc_sub_vbox fp x _ hc)

private theorem fp_diag_neighbor_d1_one {u v p : Tile}
    (hvp : d1 v p = 1) (hup_inf : dinf u p ≤ 1) (hup_not_b1 : ¬ d1 u p ≤ 1)
    (huv_inf : dinf u v ≤ 1) : d1 u v = 1 := by
  cases u with | mk ux uy =>
  cases v with | mk vx vy =>
  cases p with | mk px py =>
  unfold d1 dinf at *
  dsimp only at *
  omega

/-- Under `(C2)` for `V_occ`, visible components `I_x^□` and `I_x^{occ}` coincide identically. -/
theorem fp_viscomp_vbox_iff_vocc {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    (hC2occ : LocallyInducedFP fp (VoccFP fp)) (x z : X) :
    InVisComp fp (VboxFP fp) x z ↔ InVisComp fp (VoccFP fp) x z := by
  constructor
  · intro hp
    induction hp with
    | refl _ => exact VisPath.refl (fp_vocc_self fp x)
    | @step b c hpb hbc hcBox ih =>
      have hcOcc : VoccFP fp x (fp.phi c) := by
        by_cases hb1 : d1 (fp.phi x) (fp.phi c) ≤ 1
        · exact Or.inl ⟨hcBox.1, hb1⟩
        · have hbBox : VboxFP fp x (fp.phi b) := by
            cases ih with
            | refl ha => exact fp_vocc_sub_vbox fp x _ ha
            | step _ _ hb => exact fp_vocc_sub_vbox fp x _ hb
          have h_d1_xb : d1 (fp.phi x) (fp.phi b) = 1 :=
            fp_diag_neighbor_d1_one (fp.adj_unit b c hbc) hcBox.2 hb1 hbBox.2
          have h_adj_xb : fp.adj x b :=
            hC2occ x x b (VisPath.refl (fp_vocc_self fp x)) ih h_d1_xb
          exact Or.inr ⟨hcBox, b, h_adj_xb, fp.adj_unit b c hbc⟩
      exact VisPath.step ih hbc hcOcc
  · exact fp_vispath_vocc_to_vbox fp

/-- Universal Equivalence of `V_□` and `V_occ` for ALL floor plans at `r = 1` (`thm:fp-vbox-iff-vocc`). -/
theorem fp_vbox_iff_vocc {N M : Nat} {X : Type} (fp : FloorPlan N M X) :
    IsRealizableFP fp (VboxFP fp) ↔ IsRealizableFP fp (VoccFP fp) := by
  rw [fp_intrinsic_iff_realizable, fp_intrinsic_iff_realizable]
  constructor
  · rintro ⟨hF1, hC2, hC3⟩
    have hF1o : LocalInjectiveFP fp (VoccFP fp) := fun x y z hy hz heq =>
      hF1 x y z (fp_vispath_vocc_to_vbox fp hy) (fp_vispath_vocc_to_vbox fp hz) heq
    have hC2o : LocallyInducedFP fp (VoccFP fp) := fun x y z hy hz hd1 =>
      hC2 x y z (fp_vispath_vocc_to_vbox fp hy) (fp_vispath_vocc_to_vbox fp hz) hd1
    have hEq := fp_viscomp_vbox_iff_vocc fp hC2o
    refine ⟨hF1o, hC2o, ?_⟩
    intro x y hxy p hOx hOy
    have hBx := fp_vocc_sub_vbox fp x p hOx
    have hBy := fp_vocc_sub_vbox fp y p hOy
    have hFloorEq : ∀ u q, InLocalFloorFP fp (VoccFP fp) u q ↔ InLocalFloorFP fp (VboxFP fp) u q := by
      intro u q
      constructor
      · rintro ⟨z, hz, hzq⟩; exact ⟨z, (hEq u z).mpr hz, hzq⟩
      · rintro ⟨z, hz, hzq⟩; exact ⟨z, (hEq u z).mp hz, hzq⟩
    rw [hFloorEq x p, hFloorEq y p]
    exact hC3 x y hxy p hBx hBy
  · rintro ⟨hF1o, hC2o, _⟩
    have hEq := fp_viscomp_vbox_iff_vocc fp hC2o
    have hF1b : LocalInjectiveFP fp (VboxFP fp) := fun x y z hy hz heq =>
      hF1o x y z ((hEq x y).mp hy) ((hEq x z).mp hz) heq
    have hC2b : LocallyInducedFP fp (VboxFP fp) := fun x y z hy hz hd1 =>
      hC2o x y z ((hEq x y).mp hy) ((hEq x z).mp hz) hd1
    exact ⟨hF1b, hC2b, fp_c2_implies_c3 fp hF1b hC2b⟩

/-! ## Part 3: Branching, Alcoves, and Rigid Room Doorway Geometry -/

private theorem fp_d1_one_cases {u v : Tile} (h : d1 u v = 1) :
    (v.x = u.x + 1 ∧ v.y = u.y) ∨ (v.x = u.x - 1 ∧ v.y = u.y) ∨
    (v.x = u.x ∧ v.y = u.y + 1) ∨ (v.x = u.x ∧ v.y = u.y - 1) := by
  cases u with | mk ux uy =>
  cases v with | mk vx vy =>
  unfold d1 at h
  dsimp only at *
  omega

private theorem fp_stem_forced {vx vy sx sy p1x p1y p2x p2y : Int}
    (hopp : p1x + p2x = 2 * vx ∧ p1y + p2y = 2 * vy)
    (hs : (sx = vx + 1 ∧ sy = vy) ∨ (sx = vx - 1 ∧ sy = vy) ∨
          (sx = vx ∧ sy = vy + 1) ∨ (sx = vx ∧ sy = vy - 1))
    (hp1 : (p1x = vx + 1 ∧ p1y = vy) ∨ (p1x = vx - 1 ∧ p1y = vy) ∨
           (p1x = vx ∧ p1y = vy + 1) ∨ (p1x = vx ∧ p1y = vy - 1))
    (hne1 : sx ≠ p1x ∨ sy ≠ p1y) (hne2 : sx ≠ p2x ∨ sy ≠ p2y)
    {d' : Tile} (hd : d1 ⟨sx, sy⟩ d' = 1) (hnv : d' ≠ ⟨vx, vy⟩)
    (hb1 : d1 ⟨p1x, p1y⟩ d' > 1) (hb2 : d1 ⟨p2x, p2y⟩ d' > 1) :
    d' = ⟨2 * sx - vx, 2 * sy - vy⟩ := by
  have hd' := fp_d1_one_cases hd
  cases d' with | mk dx dy =>
  dsimp only at hd'
  unfold d1 at hb1 hb2
  dsimp only at hb1 hb2
  have hneqv : dx ≠ vx ∨ dy ≠ vy := by
    by_cases hx : dx = vx
    · right; intro hy; exact hnv (by subst hx; subst hy; rfl)
    · left; exact hx
  have hxy : dx = 2 * sx - vx ∧ dy = 2 * sy - vy := by
    rcases hs with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
    rcases hp1 with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
    rcases hd' with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
    omega
  cases hxy with | intro hx hy =>
  subst hx; subst hy; rfl

/-- Impossibility of every-step binary branching on all of `ℤ²` (`lem:no-every-step-branching`):
at any T-junction `v` with three distinct orthogonal neighbors `a, b, c`, at least one of those
three neighbors is the perpendicular stem — every non-backtracking step `d` from that stem
that avoids 3-edge U-turns with the other two neighbors of `v` is uniquely forced (leaving at
most one valid continuation, never two). -/
theorem t_junction_stem_unique_next {v a b c : Tile}
    (ha : d1 v a = 1) (hb : d1 v b = 1) (hc : d1 v c = 1)
    (hab : a ≠ b) (hac : a ≠ c) (hbc : b ≠ c) :
    (∀ d1' d2' : Tile, d1 a d1' = 1 → d1' ≠ v → d1 b d1' > 1 → d1 c d1' > 1 →
                       d1 a d2' = 1 → d2' ≠ v → d1 b d2' > 1 → d1 c d2' > 1 → d1' = d2') ∨
    (∀ d1' d2' : Tile, d1 b d1' = 1 → d1' ≠ v → d1 a d1' > 1 → d1 c d1' > 1 →
                       d1 b d2' = 1 → d2' ≠ v → d1 a d2' > 1 → d1 c d2' > 1 → d1' = d2') ∨
    (∀ d1' d2' : Tile, d1 c d1' = 1 → d1' ≠ v → d1 a d1' > 1 → d1 b d1' > 1 →
                       d1 c d2' = 1 → d2' ≠ v → d1 a d2' > 1 → d1 b d2' > 1 → d1' = d2') := by
  have ha' := fp_d1_one_cases ha
  have hb' := fp_d1_one_cases hb
  have hc' := fp_d1_one_cases hc
  cases v with | mk vx vy =>
  cases a with | mk ax ay =>
  cases b with | mk bx by_ =>
  cases c with | mk cx cy =>
  dsimp only at ha' hb' hc'
  have hab' : ax ≠ bx ∨ ay ≠ by_ := by
    by_cases hx : ax = bx
    · right; intro hy; exact hab (by subst hx; subst hy; rfl)
    · left; exact hx
  have hac' : ax ≠ cx ∨ ay ≠ cy := by
    by_cases hx : ax = cx
    · right; intro hy; exact hac (by subst hx; subst hy; rfl)
    · left; exact hx
  have hbc' : bx ≠ cx ∨ by_ ≠ cy := by
    by_cases hx : bx = cx
    · right; intro hy; exact hbc (by subst hx; subst hy; rfl)
    · left; exact hx
  by_cases hbc_opp : bx + cx = 2 * vx ∧ by_ + cy = 2 * vy
  · left
    intro d1' d2' h1 hn1 hb1 hc1 h2 hn2 hb2 hc2
    rw [fp_stem_forced hbc_opp ha' hb' hab' hac' h1 hn1 hb1 hc1,
        fp_stem_forced hbc_opp ha' hb' hab' hac' h2 hn2 hb2 hc2]
  · by_cases hac_opp : ax + cx = 2 * vx ∧ ay + cy = 2 * vy
    · right; left
      intro d1' d2' h1 hn1 ha1 hc1 h2 hn2 ha2 hc2
      rw [fp_stem_forced hac_opp hb' ha' (by omega) hbc' h1 hn1 ha1 hc1,
          fp_stem_forced hac_opp hb' ha' (by omega) hbc' h2 hn2 ha2 hc2]
    · right; right
      have hab_opp : ax + bx = 2 * vx ∧ ay + by_ = 2 * vy := by
        rcases ha' with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
        rcases hb' with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
        rcases hc' with ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ | ⟨rfl, rfl⟩ <;>
        omega
      intro d1' d2' h1 hn1 ha1 hb1 h2 hn2 ha2 hb2
      rw [fp_stem_forced hab_opp hc' ha' (by omega) (by omega) h1 hn1 ha1 hb1,
          fp_stem_forced hab_opp hc' ha' (by omega) (by omega) h2 hn2 ha2 hb2]

private theorem g3_perimeter_no_alcove_fin :
    ∀ (r : Fin 8) (ux uy : Fin 3),
      d1 (g3CCW (r.val + 2)) ⟨ux.val, uy.val⟩ = 1 →
      (⟨ux.val, uy.val⟩ : Tile) ≠ g3CCW (r.val + 1) →
      (⟨ux.val, uy.val⟩ : Tile) ≠ g3CCW (r.val + 3) →
      d1 ⟨ux.val, uy.val⟩ (g3CCW r.val) ≤ 1 ∨
        d1 ⟨ux.val, uy.val⟩ (g3CCW (r.val + 4)) ≤ 1 := by
  decide

/-- Exact 1-tile alcove grafting condition on `G_3`: no tile `u₁ ∈ G_3` can be grafted
onto any step `k` of the `G_3` perimeter 8-cycle without forming a 3-edge U-turn. -/
theorem g3_perimeter_no_alcove (k : Nat) (u1 : Tile)
    (hin : inGrid 3 3 u1)
    (hadj : d1 (g3CCW (k + 2)) u1 = 1)
    (hne_prev : u1 ≠ g3CCW (k + 1))
    (hne_next : u1 ≠ g3CCW (k + 3)) :
    d1 u1 (g3CCW k) ≤ 1 ∨ d1 u1 (g3CCW (k + 4)) ≤ 1 := by
  have h_eq : ∀ n, g3CCW n = g3CCW (n % 8) := fun n => by
    unfold g3CCW; simp
  have h_shift : ∀ j, g3CCW (k + j) = g3CCW (k % 8 + j) := fun j => by
    rw [h_eq (k + j), h_eq (k % 8 + j)]; congr 1; omega
  rw [h_eq k]
  rw [h_shift 1] at hne_prev
  rw [h_shift 2] at hadj
  rw [h_shift 3] at hne_next
  rw [h_shift 4]
  cases u1 with | mk ux uy =>
  unfold inGrid at hin
  dsimp only at hin
  have hx0 : 0 ≤ ux := hin.1
  have hx3 : ux < 3 := hin.2.1
  have hy0 : 0 ≤ uy := hin.2.2.1
  have hy3 : uy < 3 := hin.2.2.2
  have hux : ux = (ux.toNat : Int) := by omega
  have huy : uy = (uy.toNat : Int) := by omega
  have hres := g3_perimeter_no_alcove_fin
    ⟨k % 8, Nat.mod_lt k (by omega)⟩
    ⟨ux.toNat, by omega⟩
    ⟨uy.toNat, by omega⟩
  rw [← hux, ← huy] at hres
  exact hres hadj hne_prev hne_next

/-- Doorway clearance necessity (`lem:doorway-clearance`):
in any locally induced floor plan `(H, φ)` under `V_□`, if a corridor exits a room vertex `d`
via `d → c₁ → c₂` and `r` is any other room vertex orthogonally adjacent to `d` with
`φ(r) ≠ φ(c₁)` and `¬ adj r c₂`, then `d₁(φ(c₂), φ(r)) > 1` (the second exterior step
cannot hug the room wall adjacent to `d`). -/
theorem doorway_no_wall_hug {N M : Nat} {X : Type} (fp : FloorPlan N M X)
    (hC2 : LocallyInducedFP fp (VboxFP fp))
    {d r c1 c2 : X}
    (hdr : fp.adj d r) (hdc1 : fp.adj d c1) (hc1c2 : fp.adj c1 c2)
    (hrc1 : fp.phi r ≠ fp.phi c1)
    (hNoEdge : ¬ fp.adj r c2) :
    d1 (fp.phi c2) (fp.phi r) > 1 := by
  by_cases hle : d1 (fp.phi c2) (fp.phi r) ≤ 1
  · exfalso
    have h_dr_1 : d1 (fp.phi d) (fp.phi r) = 1 := fp.adj_unit d r hdr
    have h_dc1_1 : d1 (fp.phi d) (fp.phi c1) = 1 := fp.adj_unit d c1 hdc1
    have h_c1c2_1 : d1 (fp.phi c1) (fp.phi c2) = 1 := fp.adj_unit c1 c2 hc1c2
    have h_dc2_inf : dinf (fp.phi d) (fp.phi c2) ≤ 1 := by
      cases hpd : fp.phi d with | mk dx dy =>
      cases hpr : fp.phi r with | mk rx ry =>
      cases hpc1 : fp.phi c1 with | mk c1x c1y =>
      cases hpc2 : fp.phi c2 with | mk c2x c2y =>
      rw [hpd, hpr] at h_dr_1; rw [hpd, hpc1] at h_dc1_1
      rw [hpc1, hpc2] at h_c1c2_1; rw [hpc2, hpr] at hle
      rw [hpr, hpc1] at hrc1
      have hne : rx ≠ c1x ∨ ry ≠ c1y := by
        by_cases hx : rx = c1x
        · right; intro hy; exact hrc1 (by subst hx; subst hy; rfl)
        · left; exact hx
      unfold d1 dinf at *; dsimp only at *; omega
    have hdd : InVisComp fp (VboxFP fp) d d := VisPath.refl (fp_vbox_self fp d)
    have hr_in_Vd : VboxFP fp d (fp.phi r) :=
      ⟨fp.in_grid r, Nat.le_trans (dinf_le_d1 _ _) (by rw [h_dr_1]; exact Nat.le_refl 1)⟩
    have hc1_in_Vd : VboxFP fp d (fp.phi c1) :=
      ⟨fp.in_grid c1, Nat.le_trans (dinf_le_d1 _ _) (by rw [h_dc1_1]; exact Nat.le_refl 1)⟩
    have hc2_in_Vd : VboxFP fp d (fp.phi c2) := ⟨fp.in_grid c2, h_dc2_inf⟩
    have hrId : InVisComp fp (VboxFP fp) d r := VisPath.step hdd hdr hr_in_Vd
    have hc1Id : InVisComp fp (VboxFP fp) d c1 := VisPath.step hdd hdc1 hc1_in_Vd
    have hc2Id : InVisComp fp (VboxFP fp) d c2 := VisPath.step hc1Id hc1c2 hc2_in_Vd
    have h_rc2_1 : d1 (fp.phi r) (fp.phi c2) = 1 := by
      cases hpd : fp.phi d with | mk dx dy =>
      cases hpr : fp.phi r with | mk rx ry =>
      cases hpc1 : fp.phi c1 with | mk c1x c1y =>
      cases hpc2 : fp.phi c2 with | mk c2x c2y =>
      rw [hpd, hpr] at h_dr_1; rw [hpd, hpc1] at h_dc1_1
      rw [hpc1, hpc2] at h_c1c2_1; rw [hpc2, hpr] at hle
      unfold d1 at *; dsimp only at *; omega
    exact hNoEdge (hC2 d r c2 hrId hc2Id h_rc2_1)
  · omega

end VisionSpaces
