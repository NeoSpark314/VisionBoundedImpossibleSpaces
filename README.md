# Vision-Bounded Impossible Spaces

A mathematical formalization, pure Lean 4 verification, and interactive WebXR implementation of **vision-bounded impossible spaces** — finite 2D tile grids that dynamically reconfigure outside a walker's bounded field of view ($r = 1$, a $3\times 3$ lantern box) to realize arbitrarily long corridors, branching trees, and rigid multi-tile rooms inside small physical VR play areas.

**[Project Page & PDFs](https://neospark314.github.io/VisionBoundedImpossibleSpaces/)** · **[Play Impossible Descent v0.1 (VR / Desktop)](https://neospark314.github.io/VisionBoundedImpossibleSpaces/game/)** · **[2D Space Explorer](https://neospark314.github.io/VisionBoundedImpossibleSpaces/#explorer)**

## What's Included

- **Mathematical Notes ($r = 1$)** — Three-part LaTeX series auto-compiled to PDF on GitHub Pages:
  - **Part I — Foundations** ([PDF](https://neospark314.github.io/VisionBoundedImpossibleSpaces/papers/01_foundations.pdf)): visibility equivalences, finite-memory collapse, and the $G_2 / G_3 / G_4$ trichotomy.
  - **Part II — Interestingness & Winding** ([PDF](https://neospark314.github.io/VisionBoundedImpossibleSpaces/papers/02_interestingness.pdf)): revisit horizons, cable-safe winding bounds, and maximum-entropy Markov generation.
  - **Part III — Floor Plans** ([PDF](https://neospark314.github.io/VisionBoundedImpossibleSpaces/papers/03_floorplans.pdf)): branching corridor trees, dead-end spurs, and rigid multi-tile rooms.
  - *Part I Companion Study Material:* [1-Page Cheat Sheet](https://neospark314.github.io/VisionBoundedImpossibleSpaces/papers/01_cheatsheet.pdf), [Workbook](https://neospark314.github.io/VisionBoundedImpossibleSpaces/papers/01_exercises.pdf), and [Hints & Solutions](https://neospark314.github.io/VisionBoundedImpossibleSpaces/papers/01_exercise_hints.pdf).
- **Lean 4 Verification** — Core structural theorems formalized across 6 pure Lean 4 modules (`lean/VisionSpaces/`) with zero `sorry`s and automated LaTeX `\leanref` checking.
- **2D Space Explorer** — Interactive browser visualizer for stepping through presets or custom play areas and inspecting out-of-view wall flips, virtual maps, and winding telemetry.
- **Impossible Descent (v0.1 Early Prototype)** — Playable WebXR VR & desktop 3D dungeon built on the same conformance-tested TypeScript engine (`@vision-spaces/engine`).

## Repository Overview

| Directory | Contents |
|---|---|
| `docs/` | LaTeX sources for Parts I–III, cheat sheet, workbook, shared macros, and generated TikZ figures |
| `lean/` | Pure Lean 4 formalization (`VisionSpaces`), zero `sorry`s |
| `src/` | Python computational verification, spectral/LP analysis, conformance exporter, and TikZ figure generator |
| `data/` | Cross-language conformance vectors (`conformance.json`) verified by both Python and TypeScript |
| `web/` | Vite/TypeScript workspace: shared engine (`packages/engine`), landing page & 2D explorer (`apps/explorer`), and *Impossible Descent* (`apps/vr-game`) |

## Quick Start

```powershell
# Run full math/code verification pipeline (figures -> PDFs -> Lean 4 -> Python tests & sync checks)
python build.py all

# Install and run the web apps locally (Node.js 20+)
npm --prefix web install
npm --prefix web run dev        # Landing Page & 2D Explorer (http://localhost:5173)
npm --prefix web run dev:game   # Impossible Descent VR/Desktop (http://localhost:5174)
```

For the full directory layout, prerequisites, individual `build.py` targets, and web workspace details, see [DEVELOPMENT.md](DEVELOPMENT.md) and [web/README.md](web/README.md).

## Authorship & AI Assistance

Conceived, directed, reviewed, and curated by **Holger Dammertz**, developed in collaboration with Google Gemini (AI-assisted proof drafting, LaTeX exposition, Lean 4 formalization, and TypeScript/WebXR implementation). Every core structural theorem is independently checked by the Lean 4 kernel (zero `sorry`s) and cross-verified against an automated Python/TypeScript conformance suite.

## License

- **Code & Lean 4 formalization** (`src/`, `lean/`, `build.py`, `web/`): [MIT License](LICENSE).
- **Mathematical notes, cheat sheet, workbook & diagrams** (`docs/`, `notes/`): [CC BY 4.0](docs/LICENSE) (Creative Commons Attribution 4.0 International).
