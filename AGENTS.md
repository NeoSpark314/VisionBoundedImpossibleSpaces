# AGENTS.md — Working Conventions for This Repository

Mathematical formalization of **Vision-Bounded Impossible Spaces**, paired with Lean 4 proofs, Python exploration, and (`web/`) a Vite explorer and WebXR VR game sharing a TypeScript engine.

## 1. Core Principles

- **Clarity + rigor**: Idiomatic, textbook-clean mathematics. Explain notation choices, standard conventions, and proof intuition clearly.
- **No game branding in theory**: Keep `docs/`, `lean/`, and `src/` free of game titles (use *Vision-Bounded Impossible Spaces* and namespace `VisionSpaces`).
- **Three-layer workflow**: (1) explore & falsify in Python (`src/`) on small grids; (2) write LaTeX (`docs/`); (3) machine-verify in Lean 4 (`lean/`) with zero `sorry`s.

## 2. Mathematical & LaTeX Conventions

- Call numbered definition clauses **conditions** or **properties** (e.g., *Condition (C2)*), not *axioms*. Bind and type all symbols before displayed equations.
- **Single source of truth**:
  - Shared macros/theorems in `docs/shared/macros.tex`, packages in `docs/shared/preamble.tex`, bibliography in `docs/shared/references.bib` (accurate BibTeX entry types; cite explicitly named tools/algorithms).
  - Sync cross-document references with `xr-hyper` (`\externaldocument[F-]{../01_foundations/foundations}`, `[P1-]`, `[E-]{exercises}`); never hard-code numbers.
  - Auto-generate computed counts/tables via `src/build_figures.py` under `docs/figures/generated/<paper>/`; centralize canonical walks in `src/core/examples.py`.
- **Layout**: Numbered progression (`docs/01_foundations/`, `02_interestingness/`, `03_floorplans/`, ...) -> prefixed PDFs in `out/`. Keep papers modular under `sections/` with `\clearpage` before `\appendix`. Use `1.12in` margins, `\linespread{1.08}`, `\parskip=4pt`, and opt-in `\enabletheoremboxes` (keep `cheatsheet.tex` unboxed and strictly 1 page). Structure multi-case proofs with bold lead-ins/`itemize` and extract reusable lemmas.
- **Lean & companion docs**: Tag Lean-verified results with `\leanref{<id>}` (checked by `src/check_repo.py`); reference stable LaTeX `\label{...}` names in Lean docstrings and `notes/*.md` (using standard Markdown math `$V_\square$`, not TeX macros). Keep `docs/cheatsheet/cheatsheet.tex` and `docs/workbook/` (`exercises.tex`, `exercise_hints.tex`) in sync.

## 3. Code & Figure Generation (`src/`)

- Package layout: `src/core/` (`model`, `automaton`, `examples`, `search`), `src/metrics/`, `src/floorplans/` (`model`, `trees`, `rooms`, `experiments`), `src/plotting/`. Run via `python -m src.<pkg>.<mod>`.
- **No hand-coded grid math**: Generate all walk/$C_t$/$V_t$/overlap figures via `src/plotting/` + `src/build_figures.py` backed by `check_walk()`.
- Generated TikZ files in `docs/figures/generated/<paper>/*.tex` emit only `\begin{tikzpicture}...\end{tikzpicture}` (prose/captions/labels live in manuscripts). Keep all TikZ styles (`grid/*`, `plot/*`) in `docs/shared/tikz_styles.tex`.

## 4. Lean 4 Conventions (`lean/`)

- Mirror paper sections 1-to-1 (`Model.lean` $\leftrightarrow$ `02_model.tex`). Zero `sorry`s and zero warnings under `lake -d lean build`.
- Clearly separate Lean-verified results from analytical/Python computations; never overstate Lean coverage.
- **Workbook safeguard**: Do not add `dinf_symm` to `Model.lean` (Workbook Exercise 1.5(b)).
- Stay in pure Lean 4 while proofs remain elementary; adopt Mathlib (`lake exe cache get`) only when theorems genuinely need `Finset`, pigeonhole, graph theory, or asymptotics.

## 5. Web Workspace & VR Game (`web/`)

Before editing `web/apps/vr-game/`, consult [ARCHITECTURE.md](web/apps/vr-game/ARCHITECTURE.md), [INTERACTION_GUIDE.md](web/apps/vr-game/INTERACTION_GUIDE.md), [TESTING.md](web/apps/vr-game/TESTING.md), and [PROCEDURAL_GENERATOR_GUIDE.md](web/apps/vr-game/art/PROCEDURAL_GENERATOR_GUIDE.md).

- **VR-first & single runtime**: Never move/teleport the tracked player rig to resolve collisions. Keep `WebXrRuntime` and `DesktopXrEmulator` unified behind `IXrRuntime`.
- **Generator purity**: `src/generators/` is 100% pure geometry/data—never import `physics/`, `world/`, `input/`, `scenes/`, Rapier, or WebXR (`test/architecture.test.ts`).
- **Physical-by-default kits**: Use `buildBay()` + `bay.solid()` for recessed alcoves (`sealed = true` only for decorative closed bays), `MechanismPart.closures` for moving solid barriers, and `bindFragment()` / `MechanismPart.fragments` for breakable wall pieces.
- **Vision-bounded rendering & shader warmup**: All dungeon kits/props use `MaterialLibrary` (`fog: true`, `hasLanternXzFog === true`, zero lights, zero emissive), obey `MAX_CORNER_SAFE_RECESS_SUM = 0.46` (deeper alcoves only when Condition (C2) proves `backingClearance === "exclusive"`), reserve `collectibleMetal` for loot/trace feedback (`ironGrate` for hardware), keep `gpuTextureBaker.ts` noise periods exact integers, and batch repeating loot/particles via `InstancedMesh`. Every new custom `onBeforeCompile` shader on `MaterialLibrary` MUST set a unique `customProgramCacheKey`, register a matching detached probe in `MaterialLibrary.createShaderWarmupProbes()`, and pass `propWarmup.test.ts` + `test/gpuWarmup.html?full` (`extraPrograms === 0`).
- **Tactile VR physicality & audio**: Everything that looks interactive must behave physically with motion, clearance, and sound—reversible controls stay operable in every state and from every reachable side (what opens can be closed or caught mid-motion; automated returns animate with audio rather than snapping). Preserve per-hand `gripCommitted` ownership, unified 1/2-hand carry (`PhysicalGrab`), and mass-driven heavy props. Keep audio 100% procedural Web Audio (`SoundEngine.playImpact`, shared reverb/noise buffers, `StereoPannerNode`); audit cues offline via `test/audio.html?render=<preset|cues>&auto=1` -> `recordings/*.wav`.
- **Token-efficient look-dev**: Use `test/lookdev.html` (`?prop=<id>`, `?wall=<id>`, or `?mode=<name>` with `3×2` hero/cutaway or `4×3` 12-frame sequence grids, auto-saving single `~1800×960` PNGs to `recordings/` via `&auto=1&name=<slug>`) for before/after and reference-image checks in one `read_file` call; keep gameplay sheets faithful to live fog/lighting/animation, use a temporary plain-HTTP Vite port (`--port 5175`) if `dev.bat` runs self-signed HTTPS on `5174`, use `preview.html` for interactive single-asset inspection, and finish with `test/gpuWarmup.html?full` ([ASSET_HANDOFF_CHECKLIST.md](web/apps/vr-game/art/ASSET_HANDOFF_CHECKLIST.md)).
- For Quest benchmarks and rendering performance work, follow [PERFORMANCE.md](web/apps/vr-game/PERFORMANCE.md). New kits and items are measured automatically; everything else needs a case in `test/perf/cases.ts`.
- **Hygiene**: Delete superseded code paths, UI controls, CSS, and stale doc references in the same change. Keep coordinators (`WorldPropManager`, `GameApp`) thin and gameplay simulation PRNGs deterministic (no unseeded `Math.random()`).

## 6. Verification & Commits

```powershell
python build.py all        # figures -> docs (into out/) -> lean -> test (incl. sync checks)
python build.py check web  # repo sync checks + web/ typecheck, Vitest suites & production builds
```

Run the relevant subset (`figures`, `docs`, `lean`, `test`, `check`, `web`). Automatically commit each self-contained, verified milestone with a concise descriptive message. Never commit compiled PDFs, LaTeX aux files, or `out/`.
