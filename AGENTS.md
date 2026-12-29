# AGENTS.md — Working Conventions for This Repository

This repository develops a rigorous, readable mathematical formalization of **Vision-Bounded Impossible Spaces**, paired with Lean 4 proofs, Python computational exploration, and (under `web/`) a Vite interactive explorer and WebXR VR game sharing a TypeScript engine.

## 1. Core Principles

- **Clarity + rigor**: Write idiomatic, textbook-clean mathematics that is easy to read and formally precise.
- **Learning-oriented collaboration**: This project is as much about learning how to read, write, and verify idiomatic mathematics (and Lean 4) as it is about studying the construct itself. Explain notation choices, standard literature conventions, and proof intuition clearly rather than skipping steps.
- **No game branding in the theory**: Keep `docs/`, `lean/`, and `src/` clean of game-specific titles (use *Vision-Bounded Impossible Spaces* and the Lean namespace `VisionSpaces`).
- **Three-layer workflow**:
  1. **Explore & falsify** in Python (`src/`) on small grids before attempting proofs.
  2. **Write human-readable math** in LaTeX (`docs/`) with clear definitions, examples, and proofs.
  3. **Machine-verify** in Lean 4 (`lean/`) with zero `sorry`s.

## 2. Mathematical & LaTeX Conventions

- **Terminology**: Call numbered clauses inside a `definition` **conditions** or **properties** (e.g., *Condition (C2)*), not *axioms*.
- **Explicit variable binding**: Introduce and type all symbols (e.g., *For $u = (u_x, u_y), v = (v_x, v_y) \in \mathbb{Z}^2$, ...*) before using them in displayed equations.
- **Single source of truth**:
  - Put all shared math macros and theorem environments in `docs/shared/macros.tex`. Never duplicate or redefine macros inside individual documents.
  - Put all shared packages in `docs/shared/preamble.tex` and references in `docs/shared/references.bib` (keep BibTeX entry types accurate—e.g., `@article` for journals like IEEE TVCG, `@inproceedings` for conferences—and cite explicitly named tools/algorithms).
  - Use `xr-hyper` (`\externaldocument[F-]{../01_foundations/foundations}`, `\externaldocument[P1-]{../01_foundations/foundations}`, and `\externaldocument[E-]{exercises}`) in companion docs and follow-up papers so theorem, equation, figure, table, and exercise numbers stay automatically synced instead of being hard-coded.
  - Keep computed counts, spectral radii, and summary tables auto-generated via `src/build_figures.py` under per-paper subdirectories (`docs/figures/generated/01_foundations/`, `docs/figures/generated/02_interestingness/`, `docs/figures/generated/03_floorplans/`) and named canonical walks centralized in `src/core/examples.py`.
- **Readability & layout**:
  - Name papers as a numbered progression (`docs/01_foundations/`, `docs/02_interestingness/`, `docs/03_floorplans/`, ...) with matching prefixed outputs in `out/` (`01_foundations.pdf`, `01_cheatsheet.pdf`, `01_exercises.pdf`, `01_exercise_hints.pdf`, `02_interestingness.pdf`, `03_floorplans.pdf`).
  - Keep papers modular under `sections/` (`01_introduction.tex`, ..., `A_background.tex`), adding concise Appendix A primers when new mathematical machinery is introduced and placing `\clearpage` before `\appendix`.
  - Use the standard comfortable page layout (`1.12in` margins, `\linespread{1.08}`, `\parskip=4pt`, and opt-in `\enabletheoremboxes` for subtle `tcolorbox` frames; keep `cheatsheet.tex` unboxed so it stays strictly 1 page).
  - Structure multi-case proofs with bold lead-ins or `itemize` subcases, and promote reusable sub-arguments to standalone lemmas.
- **Lean cross-references**: Tag verified theorems/propositions with `\leanref{<lean_identifier>}` in LaTeX (checked automatically by `src/check_repo.py`), and reference stable LaTeX `\label{...}` names in docstrings in `lean/VisionSpaces/`.
- **Companion docs & notes**:
  - Keep `docs/cheatsheet/cheatsheet.tex` (strictly 1 page, verified by `src/check_repo.py`) and `docs/workbook/` (`exercises.tex` + separate `exercise_hints.tex`) updated as new sections are finalized.
  - In `notes/*.md` (`conjectures.md`, `future_directions.md`), include stable LaTeX `\label{...}` names alongside theorem numbers so renumberings stay traceable, and write standard Markdown math (`$V_\square$`) rather than custom TeX macros (`\Vbox`).

## 3. Code & Figure Generation Rules

- **Modular Python package layout (`src/`)**: Keep shared theory in `src/core/` (`model.py`, `automaton.py`, `examples.py`, `search.py`), paper-specific metrics/experiments in `src/metrics/`, floor-plan/branching/room theory in `src/floorplans/` (`model.py`, `trees.py`, `rooms.py`, `experiments.py`), and reusable TikZ/SVG renderers in `src/plotting/` (`primitives.py`, `grid_figures.py`, `charts.py`, `floorplan_figures.py`, `svg_preview.py`). Run modules from the repo root via `python -m src.<pkg>.<mod>`.
- **No hand-coded grid math**: Any figure depicting a walk, grid state $C_t$, visibility set $V_t$, or overlap $V_t \cap V_{t+1}$ must be generated by `src/plotting/` + `src/build_figures.py` backed by `src/core/model.py` (`check_walk()`).
- **Pure graphics vs. prose**: Generated TikZ files in `docs/figures/generated/<paper>/*.tex` emit only the standalone `\begin{tikzpicture}...\end{tikzpicture}` graphic (with auto-centered `\matrix` legends); `\begin{figure}`, `\caption`, and `\label` live in the manuscript `.tex` files.
- **Centralized styles**: All TikZ colors, tile styles (`grid/*`), and chart series styles (`plot/*`) live in `docs/shared/tikz_styles.tex`. Both generated figures (`docs/figures/generated/`) and any one-off hand-crafted conceptual diagrams (`docs/figures/manual/`) must use these shared styles.

## 4. Lean 4 Conventions

- Keep `lean/VisionSpaces/` structured 1-to-1 with paper sections (e.g., `Model.lean` $\leftrightarrow$ `02_model.tex`).
- Every committed theorem must compile cleanly with zero `sorry`s and zero warnings via `lake -d lean build`.
- **Accurate verification scope**: Clearly distinguish Lean-verified theorems from analytical or Python-computed results (e.g., Perron--Frobenius asymptotics and quotient eigenvalues in `src/core/automaton.py`, or Parry/tilted chains in `src/metrics/markov.py`); never overstate Lean coverage in headings or tables.
- **Workbook safeguard**: Do not add `dinf_symm` to `Model.lean`, since Workbook Exercise 1.5(b) asks the reader to prove it there.
- **Dependencies**: Start in pure Lean 4 while proofs remain elementary (fast builds, transparent proofs); adopt Mathlib (via `lake exe cache get`) once theorems genuinely need `Finset`/cardinality, pigeonhole, graph theory, or asymptotics, rather than re-inventing standard library infrastructure.

## 5. Web Workspace & VR Game Conventions (`web/`)

Before modifying `web/apps/vr-game/`, consult its contributor docs: [ARCHITECTURE.md](web/apps/vr-game/ARCHITECTURE.md), [INTERACTION_GUIDE.md](web/apps/vr-game/INTERACTION_GUIDE.md), [TESTING.md](web/apps/vr-game/TESTING.md), and [PROCEDURAL_GENERATOR_GUIDE.md](web/apps/vr-game/art/PROCEDURAL_GENERATOR_GUIDE.md).

- **VR-first & single runtime path**: Never teleport or move the tracked VR player rig to resolve collisions. Keep `WebXrRuntime` and `DesktopXrEmulator` behind `IXrRuntime` so gameplay runs one unified codepath.
- **Strict generator purity**: Code under `src/generators/` is 100% pure geometry/data—never import `physics/`, `world/`, `input/`, `scenes/`, Rapier, or WebXR there (enforced by `test/architecture.test.ts`).
- **Physical-by-default wall kits & mechanisms**:
  - Build recessed alcoves via `buildBay()` + `bay.solid()` so cavities and shelves automatically emit Rapier colliders (pass `sealed = true` only for decorative closed bays).
  - Declare animated barriers on `WallMechanism.closures` (automatically mirrored as kinematic Rapier boxes) and breakable wall pieces via `bindFragment()` / `WallMechanism.fragments` (automatically detached into falling rigidbodies in live play).
- **Vision-bounded rendering invariants**: Every dungeon wall, floor, ceiling, and prop uses `MaterialLibrary` with horizontal $r = 1$ lantern fog (`fog: true`, `hasLanternXzFog === true`), zero lights, zero emissive, and obeys `MAX_CORNER_SAFE_RECESS_SUM = 0.46` on `corner_shared`/`one_sided` faces (unlocking deeper sculpted alcoves automatically via `buildBay()` when Condition (C2) proves `backingClearance === "exclusive"`). Reserve `collectibleMetal` for loot and interactive trace feedback (use forged `ironGrate` for wall hardware), keep periodic noise periods in `gpuTextureBaker.ts` exact integers, and batch repeating collectibles/particles (`CoinSystem`, `AmbientDust`, `AmbientWaterDrips`) via `InstancedMesh`.
- **Tactile VR grip & carry invariants**: Keep per-hand `gripCommitted` ownership so a grip squeeze engaging a prop, mechanism, chain, or lantern never falls back to coin force-collecting until the hand opens. Support unified 1/2-hand carrying (`PhysicalGrab.hold` / `holdDual`) and mass-driven heavy props (`massKg * 9.81 > singleHandForce` drags under one hand, lifts with two, no remote pull).
- **Quest 3 procedural audio**: Keep audio 100% procedural via Web Audio with zero external assets. Route new physical contacts through `SoundEngine.playImpact(matA, matB, ...)` and `src/audio/materials.ts` (pre-allocated shared noise buffers, single shared stone-crypt `ConvolverNode`, lightweight `StereoPannerNode` spatialization rather than per-voice HRTF `PannerNode`s). Render & listen to cues offline via `test/audio.html?render=<preset|cues>&auto=1` (saves stereo 16-bit `.wav` + peak/clip stats to `recordings/` via `/__dev/recordings/audio`, readable directly with `read_file`).
- **Visual art iteration**: Use `test/lookdev.html` (`?prop=<id>`, `?wall=<id>`, or `?mode=default|ceilings|quarry|vista|cableway`, auto-saving 6-panel PNGs to `recordings/`) for fast, low-token before/after visual checks; use `preview.html` for interactive single-asset inspection (normals, wireframes, sockets, volumes, pose sliders), and finish with `test/gpuWarmup.html?full` (see [ASSET_HANDOFF_CHECKLIST.md](web/apps/vr-game/art/ASSET_HANDOFF_CHECKLIST.md)).
- **Code & architecture hygiene**: When replacing or consolidating a mode or feature, delete superseded code paths, UI controls, CSS, and stale doc references in the same change rather than leaving dead flags or shims; hoist shared pure helpers instead of duplicating them. Keep coordinators (`WorldPropManager`, `GameApp`) thin by placing new mechanics in focused modules, and keep gameplay simulation PRNGs deterministic (no unseeded `Math.random()`) so recordings replay reliably.

## 6. Verification Before Wrapping Up

Always verify changes using the unified build runner:

```powershell
python build.py all        # figures -> docs (into out/) -> lean -> test (incl. sync checks)
python build.py check web  # repo sync checks + web/ typecheck, Vitest suites & production builds
```

(Or run the relevant subset: `figures`, `docs`, `lean`, `test`, `check`, `web`.) Never commit compiled PDFs, LaTeX aux files, or `out/`.
