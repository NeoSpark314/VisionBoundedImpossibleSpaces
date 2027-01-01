# Vision-Bounded Impossible Spaces

Mathematical reports, Lean 4 proofs, and interactive demos for **vision-bounded impossible spaces**: finite 2D tile grids that reconfigure outside a walker's bounded field of view ($r = 1$, a $3\times 3$ lantern box), so that long corridors, branching trees, and rigid rooms fit into small physical VR play areas.

**[Project Page & Reports](https://neospark314.github.io/VisionBoundedImpossibleSpaces/)** · **[Play Impossible Descent (Room-scale VR)](https://neospark314.github.io/VisionBoundedImpossibleSpaces/game/)** · **[2D Space Explorer](https://neospark314.github.io/VisionBoundedImpossibleSpaces/#explorer)**

[![Impossible Descent 0.5.0: the Great Wheel, chain hoist, gear machine, basket and weights, a stone warden, a key chest, chalk, a steadier grip and High textures](trailer/news/v0.5.0.jpg)](https://neospark314.github.io/VisionBoundedImpossibleSpaces/game/)

**New in Impossible Descent 0.5.0:** gates you open with machines worked by hand, stone wardens, key chests, chalk and reworked sound. **[Play it in your headset's browser](https://neospark314.github.io/VisionBoundedImpossibleSpaces/game/)**

## What's Included

- **Mathematical Reports ($r = 1$)** — Three-part LaTeX series, compiled to PDF on GitHub Pages:
  - **Part I — Foundations** ([PDF](https://neospark314.github.io/VisionBoundedImpossibleSpaces/reports/01_foundations.pdf)): visibility equivalences, finite-memory collapse, and the $G_2 / G_3 / G_4$ trichotomy.
  - **Part II — Interestingness & Winding** ([PDF](https://neospark314.github.io/VisionBoundedImpossibleSpaces/reports/02_interestingness.pdf)): revisit horizons, cable-safe winding bounds, and maximum-entropy Markov generation.
  - **Part III — Floor Plans** ([PDF](https://neospark314.github.io/VisionBoundedImpossibleSpaces/reports/03_floorplans.pdf)): branching corridor trees, dead-end spurs, and rigid multi-tile rooms.
  - *Part I companion material:* [1-Page Cheat Sheet](https://neospark314.github.io/VisionBoundedImpossibleSpaces/reports/01_cheatsheet.pdf), [Workbook](https://neospark314.github.io/VisionBoundedImpossibleSpaces/reports/01_exercises.pdf), and [Hints & Solutions](https://neospark314.github.io/VisionBoundedImpossibleSpaces/reports/01_exercise_hints.pdf).
- **Lean 4 Verification** — Core structural theorems formalized in `lean/VisionSpaces/` with zero `sorry`s.
- **2D Space Explorer** — Step through presets or custom play areas in the browser and inspect out-of-view wall flips, virtual maps, and winding.
- **Impossible Descent** — Room-scale WebXR dungeon with a passthrough lobby and a desktop emulator for debugging, built on the same TypeScript engine (Three.js + Rapier3D + procedural masonry kits, physical lantern/hands/mechanisms, and modal Web Audio).

## Quick Start

```powershell
# Full pipeline: figures -> PDFs -> Lean 4 -> Python tests & sync checks
python build.py all

# Web apps (Node.js 20+)
npm --prefix web install
npm --prefix web run dev        # Landing Page & 2D Explorer (http://localhost:5173)
npm --prefix web run dev:game   # Impossible Descent (http://localhost:5174)
.\dev.bat                       # Both apps over HTTPS + LAN for WebXR headset testing
```

For directory layout, prerequisites, build targets, and web workspace details, see [DEVELOPMENT.md](DEVELOPMENT.md) and [web/README.md](web/README.md).

## Authorship & AI Assistance

Conceived, directed, and reviewed by **Holger Dammertz**; developed with Google Gemini (proof drafting, LaTeX, Lean 4 formalization, TypeScript/WebXR). Core theorems are checked by the Lean 4 kernel and cross-checked by a Python/TypeScript conformance suite.

## License

- **Code & Lean 4 formalization** (`src/`, `lean/`, `build.py`, `web/`): [MIT License](LICENSE).
- **Reports, cheat sheet, workbook & diagrams** (`docs/`, `notes/`): [CC BY 4.0](docs/LICENSE).
