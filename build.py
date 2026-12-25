"""Unified build runner for Vision-Bounded Impossible Spaces.

Targets:
  python build.py all        # figures -> docs -> lean -> test (default)
  python build.py figures    # regenerate TikZ & SVG figures via src.build_figures
  python build.py export     # regenerate cross-language conformance vectors in data/
  python build.py docs       # compile all LaTeX documents and copy PDFs to out/
  python build.py lean       # verify Lean 4 proofs via lake build
  python build.py test       # run Python core/metrics self-tests and repo sync checks
  python build.py check      # run Lean/LaTeX sync and log hygiene checks
  python build.py web        # typecheck, test, and build the web/ workspace (engine, explorer, vr-game)
  python build.py clean      # remove LaTeX auxiliary files and out/
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OUT_DIR = ROOT / "out"

# Ordered list of (source .tex relative to ROOT, output PDF filename in out/)
DOC_TARGETS: list[tuple[Path, str]] = [
    (Path("docs/01_foundations/foundations.tex"), "01_foundations.pdf"),
    (Path("docs/02_interestingness/interestingness.tex"), "02_interestingness.pdf"),
    (Path("docs/03_floorplans/floorplans.tex"), "03_floorplans.pdf"),
    (Path("docs/cheatsheet/cheatsheet.tex"), "01_cheatsheet.pdf"),
    (Path("docs/workbook/exercises.tex"), "01_exercises.pdf"),
    (Path("docs/workbook/exercise_hints.tex"), "01_exercise_hints.pdf"),
]

AUX_EXTS = {
    ".aux", ".bbl", ".blg", ".fdb_latexmk", ".fls", ".log", ".out", ".synctex.gz", ".toc"
}


def find_tool(name: str, fallback_dirs: list[Path]) -> str:
    found = shutil.which(name)
    if found:
        return found
    for d in fallback_dirs:
        cand = d / (f"{name}.exe" if os.name == "nt" else name)
        if cand.exists():
            return str(cand)
    raise FileNotFoundError(
        f"Could not find '{name}' on PATH or in standard install locations."
    )


def run_step(cmd: list[str], cwd: Path = ROOT, label: str = "") -> None:
    if label:
        print(f"\n==> {label}")
    print("   ", " ".join(cmd))
    res = subprocess.run(cmd, cwd=cwd)
    if res.returncode != 0:
        sys.exit(res.returncode)


def build_figures() -> None:
    run_step([sys.executable, "-m", "src.build_figures"], label="Generating TikZ & SVG figures")


def build_export() -> None:
    run_step([sys.executable, "-m", "src.export.conformance"], label="Exporting cross-language conformance vectors")


def build_docs() -> None:
    latexmk = find_tool(
        "latexmk",
        [Path.home() / "AppData/Local/Programs/MiKTeX/miktex/bin/x64"],
    )
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for tex_rel, pdf_name in DOC_TARGETS:
        tex_path = ROOT / tex_rel
        run_step(
            [latexmk, "-cd", "-pdf", "-interaction=nonstopmode", str(tex_path)],
            label=f"Compiling {tex_rel.as_posix()}",
        )
        built_pdf = tex_path.with_suffix(".pdf")
        dest_pdf = OUT_DIR / pdf_name
        shutil.copy2(built_pdf, dest_pdf)
        print(f"    -> copied to out/{pdf_name}")


def build_lean() -> None:
    lake = find_tool("lake", [Path.home() / ".elan/bin"])
    run_step([lake, "-d", "lean", "build"], label="Verifying Lean 4 formalization")


def build_check() -> None:
    run_step([sys.executable, "-m", "src.check_repo"], label="Running repository sync & hygiene checks")


def build_web() -> None:
    npm = find_tool("npm", [Path("C:/Program Files/nodejs")])
    run_step([npm, "--prefix", "web", "run", "typecheck"], label="Typechecking web workspace")
    run_step([npm, "--prefix", "web", "test"], label="Running web test suites")
    run_step([npm, "--prefix", "web", "run", "build"], label="Building web apps (explorer + vr-game)")


def build_test() -> None:
    run_step([sys.executable, "-m", "src.core.model"], label="Running core.model self-tests")
    run_step([sys.executable, "-m", "src.core.automaton"], label="Running core.automaton self-tests")
    run_step([sys.executable, "-m", "src.metrics.observables"], label="Running metrics.observables self-tests")
    run_step([sys.executable, "-m", "src.metrics.markov"], label="Running metrics.markov self-tests")
    run_step([sys.executable, "-m", "src.floorplans.model"], label="Running floorplans.model self-tests")
    run_step([sys.executable, "-m", "src.floorplans.trees"], label="Running floorplans.trees self-tests")
    run_step([sys.executable, "-m", "src.floorplans.rooms"], label="Running floorplans.rooms self-tests")
    run_step([sys.executable, "-m", "src.export.conformance"], label="Running export.conformance self-tests")
    build_check()


def clean() -> None:
    print("\n==> Cleaning LaTeX build artifacts and out/")
    removed = 0
    for tex_rel, _ in DOC_TARGETS:
        folder = (ROOT / tex_rel).parent
        for item in folder.iterdir():
            if item.is_file() and (item.suffix in AUX_EXTS or item.suffix == ".pdf"):
                item.unlink()
                removed += 1
    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
        print("    removed out/")
    print(f"    removed {removed} LaTeX artifact file(s)")


def main() -> None:
    targets = sys.argv[1:] or ["all"]
    for t in targets:
        if t == "all":
            build_figures()
            build_docs()
            build_lean()
            build_test()
        elif t == "figures":
            build_figures()
        elif t == "export":
            build_export()
        elif t == "docs":
            build_docs()
        elif t == "lean":
            build_lean()
        elif t == "test":
            build_test()
        elif t == "check":
            build_check()
        elif t == "web":
            build_web()
        elif t == "clean":
            clean()
        else:
            print(f"Unknown target: {t}")
            print("Valid targets: all, figures, export, docs, lean, test, check, web, clean")
            sys.exit(2)
    print("\nAll requested targets completed successfully.")


if __name__ == "__main__":
    main()
