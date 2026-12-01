# Formalizing Vision-Bounded Impossible Spaces

Mathematical formalization, computational exploration, and (future) Lean 4 verification of dynamically reconfiguring tile grids hidden behind a bounded field of view (VR "impossible spaces").

## Workspace Structure

```text
FormalizeImpossibleCrypt/
├── paper/                  # LaTeX paper source
│   ├── main.tex            # Master document
│   ├── macros.tex          # Shared mathematical notation
│   ├── references.bib      # Bibliography
│   ├── sections/           # Modular paper sections
│   └── figures/            # Compiled/exported figures & TikZ diagrams
├── src/                    # Python verifier, solvers, and figure generators
├── notes/                  # Informal scratchpads and conjecture log
├── lean/                   # (Future) Lean 4 formalization
└── stuff/                  # Early prototype code (historical reference)
```

## Building the Paper

With MiKTeX / TeX Live installed (`latexmk` and `pdflatex` on `PATH`):

```powershell
cd paper
latexmk -pdf main.tex
```

## Verifying the Lean 4 Formalization

With Lean 4 (`elan`/`lake`) installed:

```powershell
lake -d lean build
```
