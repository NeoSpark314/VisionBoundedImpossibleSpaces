# Formalizing Vision-Bounded Impossible Spaces

Mathematical formalization, computational exploration, learning materials, and Lean 4 verification of dynamically reconfiguring tile grids hidden behind a bounded field of view (VR "impossible spaces").

## Workspace Structure

```text
FormalizeImpossibleCrypt/
├── docs/
│   ├── shared/                 # Single source of truth (preamble, macros, TikZ styles, bib)
│   ├── figures/
│   │   ├── generated/          # Auto-generated TikZ .tex & SVG previews (from src/build_figures.py)
│   │   └── manual/             # Hand-crafted custom TikZ diagrams (using shared tikz_styles.tex)
│   ├── 01_foundations/         # Paper 1: v1 Formalization (single corridor, r = 1)
│   ├── cheatsheet/             # Quick-reference notation & theorem sheet
│   └── workbook/               # Learning exercises & hints
├── src/                        # Python verifier, search scripts, and TikZ/SVG generators
├── lean/                       # Lean 4 formalization (ImpossibleCrypt)
├── notes/                      # Informal scratchpads and conjecture log
└── stuff/                      # Early prototype code (historical reference)
```

## Build & Verification Commands

```powershell
# 1. Regenerate all data-driven TikZ and SVG figures from src/model.py
python src/build_figures.py

# 2. Compile documents (with MiKTeX / TeX Live on PATH)
latexmk -cd -pdf docs/01_foundations/foundations.tex
latexmk -cd -pdf docs/cheatsheet/cheatsheet.tex
latexmk -cd -pdf docs/workbook/exercises.tex

# 3. Verify Lean 4 proofs
lake -d lean build
```
