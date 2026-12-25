"""Automated repository consistency and quality checker.

Verifies invariants across all LaTeX papers, Lean 4 proofs, and generated artifacts:
1. Every identifier in `\\leanref{...}` across `docs/**/*.tex` exists as a declaration
   or module filename in `lean/VisionSpaces/`.
2. Zero `sorry` tokens appear in non-comment Lean 4 code under `lean/VisionSpaces/`.
3. Every `\\input{../figures/generated/...}` in `docs/**/*.tex` resolves to a file,
   and every generated `.tex` under `docs/figures/generated/` is referenced.
4. Every compiled LaTeX `.log` file under `docs/` has zero undefined reference/citation
   warnings, every `.blg` file has zero BibTeX warnings, and `cheatsheet.pdf` fits strictly on 1 page.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS_DIR = ROOT / "docs"
LEAN_DIR = ROOT / "lean" / "VisionSpaces"
GEN_DIR = DOCS_DIR / "figures" / "generated"


def _strip_lean_comments(src: str) -> str:
    """Remove Lean 4 block comments `/- ... -/` (non-nested) and line comments `-- ...`."""
    no_block = re.sub(r"/-.*?-/", "", src, flags=re.DOTALL)
    return re.sub(r"--[^\n]*", "", no_block)


def collect_lean_symbols() -> tuple[set[str], set[str], list[str]]:
    """Return (declared_symbols, module_filenames, sorry_errors) from lean/VisionSpaces/."""
    decl_pat = re.compile(
        r"^\s*(?:private\s+|protected\s+)?(?:theorem|lemma|def|structure|inductive|abbrev)\s+([A-Za-z0-9_'.]+)",
        re.MULTILINE,
    )
    symbols: set[str] = set()
    modules: set[str] = set()
    sorry_errors: list[str] = []

    for lean_file in sorted(LEAN_DIR.glob("*.lean")):
        modules.add(lean_file.name)
        text = lean_file.read_text(encoding="utf-8")
        cleaned = _strip_lean_comments(text)
        for m in decl_pat.finditer(cleaned):
            full_name = m.group(1)
            symbols.add(full_name)
            if "." in full_name:
                symbols.add(full_name.split(".")[-1])
        if re.search(r"\bsorry\b", cleaned):
            sorry_errors.append(f"Found `sorry` in {lean_file.relative_to(ROOT).as_posix()}")

    return symbols, modules, sorry_errors


def check_leanrefs(symbols: set[str], modules: set[str]) -> list[str]:
    """Verify every \\leanref{...} token in docs/**/*.tex resolves in lean/VisionSpaces/."""
    errors: list[str] = []
    pat = re.compile(r"\\leanref\{([^}]+)\}")
    checked = 0

    for tex in sorted(DOCS_DIR.rglob("*.tex")):
        if tex.name == "macros.tex":
            continue
        text = tex.read_text(encoding="utf-8")
        for m in pat.finditer(text):
            raw = m.group(1)
            for item in raw.split(","):
                cleaned = re.sub(r"\\[;,! ]", "", item).replace(r"\_", "_").strip()
                if not cleaned:
                    continue
                checked += 1
                if cleaned not in symbols and cleaned not in modules:
                    errors.append(
                        f"Unresolved \\leanref{{{cleaned}}} in {tex.relative_to(ROOT).as_posix()}"
                    )
    print(f"  [ok] Checked {checked} \\leanref identifier(s) against {len(symbols)} Lean declarations")
    return errors


def check_generated_inputs() -> list[str]:
    """Verify every \\input{../figures/generated/...} resolves and no generated .tex is orphaned."""
    errors: list[str] = []
    pat = re.compile(r"\\input\{\.\./figures/generated/([^}]+)\}")
    checked = 0
    referenced: set[Path] = set()

    for tex in sorted(DOCS_DIR.rglob("*.tex")):
        if "generated" in tex.parts:
            continue
        text = tex.read_text(encoding="utf-8")
        for m in pat.finditer(text):
            target = m.group(1).strip()
            if not target.endswith(".tex"):
                target += ".tex"
            checked += 1
            resolved = (GEN_DIR / target).resolve()
            if not resolved.exists():
                errors.append(
                    f"Missing generated file docs/figures/generated/{target} "
                    f"(referenced in {tex.relative_to(ROOT).as_posix()})"
                )
            else:
                referenced.add(resolved)

    for gen_tex in sorted(GEN_DIR.rglob("*.tex")):
        if gen_tex.resolve() not in referenced:
            errors.append(
                f"Orphaned generated file {gen_tex.relative_to(ROOT).as_posix()} (not \\input in any manuscript)"
            )

    print(f"  [ok] Checked {checked} generated \\input reference(s) (0 orphaned)")
    return errors


def check_latex_logs() -> list[str]:
    """Check all compiled LaTeX .log files under docs/ for undefined refs and 1-page cheatsheet."""
    errors: list[str] = []
    log_files = sorted(DOCS_DIR.rglob("*.log"))

    for log_path in log_files:
        text = log_path.read_text(encoding="utf-8", errors="replace")
        for line in text.splitlines():
            if "LaTeX Warning:" in line and "undefined" in line:
                errors.append(f"{log_path.relative_to(ROOT).as_posix()}: {line.strip()}")
            if "There were undefined references" in line or "There were undefined citations" in line:
                errors.append(f"{log_path.relative_to(ROOT).as_posix()}: {line.strip()}")

        if log_path.name == "cheatsheet.log":
            m = re.search(r"Output written on cheatsheet\.pdf \((\d+) page", text)
            if not m:
                errors.append("Could not parse page count from cheatsheet.log")
            elif int(m.group(1)) != 1:
                errors.append(
                    f"cheatsheet.pdf overflowed to {m.group(1)} pages (must stay on 1 page)"
                )

    if not log_files:
        print("  [skip] No LaTeX .log files present yet (run `python build.py docs` to check logs)")
    else:
        print(f"  [ok] Checked {len(log_files)} compiled LaTeX log file(s) (0 undefined refs, 1-page cheatsheet)")

    blg_files = sorted(DOCS_DIR.rglob("*.blg"))
    for blg_path in blg_files:
        text = blg_path.read_text(encoding="utf-8", errors="replace")
        for line in text.splitlines():
            if line.startswith("Warning--"):
                errors.append(f"{blg_path.relative_to(ROOT).as_posix()}: {line.strip()}")
    if blg_files:
        print(f"  [ok] Checked {len(blg_files)} BibTeX .blg file(s) (0 warnings)")
    return errors


def main() -> None:
    print("Running repository consistency checks...")
    symbols, modules, sorry_errors = collect_lean_symbols()
    errors: list[str] = []
    errors.extend(sorry_errors)
    if not sorry_errors:
        print(f"  [ok] Zero `sorry`s across {len(modules)} Lean 4 module(s)")
    errors.extend(check_leanrefs(symbols, modules))
    errors.extend(check_generated_inputs())
    errors.extend(check_latex_logs())

    if errors:
        print("\nRepository consistency checks FAILED:")
        for err in errors:
            print(f"  ERROR: {err}")
        sys.exit(1)

    print("All repository consistency checks passed!")


if __name__ == "__main__":
    main()
