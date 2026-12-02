# Formalizing Vision-Bounded Impossible Spaces

Mathematical formalization, computational exploration, learning materials, and Lean 4 verification of dynamically reconfiguring tile grids hidden behind a bounded field of view (VR "impossible spaces").

## Workspace Structure

```text
FormalizeImpossibleCrypt/
├── build.py / build.bat        # Unified build runner (figures, docs -> out/, lean, tests)
├── out/                        # Final compiled PDFs (foundations, cheatsheet, exercises, exercise_hints)
├── docs/
│   ├── shared/                 # Single source of truth (preamble, macros, TikZ styles, bib)
│   ├── figures/
│   │   ├── generated/          # Auto-generated TikZ .tex & SVG previews (from src/build_figures.py)
│   │   └── manual/             # Hand-crafted custom TikZ diagrams (using shared tikz_styles.tex)
│   ├── 01_foundations/         # Paper 1: v1 Formalization (single corridor, r = 1)
│   ├── cheatsheet/             # Quick-reference notation & theorem sheet
│   └── workbook/               # Learning exercises (exercises.tex) & separate hints (exercise_hints.tex)
├── src/                        # Python verifier, search scripts, and TikZ/SVG generators
├── lean/                       # Lean 4 formalization (ImpossibleCrypt)
├── notes/                      # Informal scratchpads and conjecture log
└── stuff/                      # Early prototype code (historical reference)
```

## Build & Verification Commands

Use `build.bat` (or `python build.py`) from the workspace root:

```powershell
.\build.bat              # Run everything: figures -> docs (into out/) -> lean -> tests
.\build.bat figures      # Regenerate all TikZ & SVG figures from src/model.py
.\build.bat docs         # Compile all PDFs and copy them into out/
.\build.bat lean         # Verify Lean 4 proofs (lake -d lean build)
.\build.bat test         # Run Python verifier self-tests
.\build.bat clean        # Remove LaTeX auxiliary files and out/
```
