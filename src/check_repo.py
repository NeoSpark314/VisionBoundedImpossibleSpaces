"""Automated repository consistency and quality checker.

Verifies invariants across LaTeX docs, Lean 4 proofs, and generated artifacts:
1. Every identifier in `\\leanref{...}` across `docs/**/*.tex` exists as a declaration
   or module filename in `lean/VisionSpaces/`.
2. Zero `sorry` tokens appear in non-comment Lean 4 code under `lean/VisionSpaces/`.
3. Every `\\input{../figures/generated/...}` in `docs/**/*.tex` resolves to a file.
4. When LaTeX `.log` files exist: zero undefined reference/citation warnings, and
   `cheatsheet.pdf` fits strictly on 1 page.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS_DIR = ROOT / "docs"
LEAN_DIR = ROOT / "lean" / "VisionSpaces"
GEN_DIR = DOCS_DIR / "figures" / "generated"

LOG_FILES: tuple[Path, ...] = (
    DOCS_DIR / "01_foundations" / "foundations.log",
    DOCS_DIR / "cheatsheet" / "cheatsheet.log",
    DOCS_DIR / "workbook" / "exercises.log",
    DOCS_DIR / "workbook" / "exercise_hints.log",
)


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
    """Verify every \\input{../figures/generated/...} points to an existing generated .tex file."""
    errors: list[str] = []
    pat = re.compile(r"\\input\{\.\./figures/generated/([^}]+)\}")
    checked = 0

    for tex in sorted(DOCS_DIR.rglob("*.tex")):
        text = tex.read_text(encoding="utf-8")
        for m in pat.finditer(text):
            target = m.group(1).strip()
            if not target.endswith(".tex"):
                target += ".tex"
            checked += 1
            if not (GEN_DIR / target).exists():
                errors.append(
                    f"Missing generated file docs/figures/generated/{target} "
                    f"(referenced in {tex.relative_to(ROOT).as_posix()})"
                )
    print(f"  [ok] Checked {checked} generated \\input reference(s)")
    return errors


def check_latex_logs() -> list[str]:
    """Check compiled LaTeX .log files (when present) for undefined refs and 1-page cheatsheet."""
    errors: list[str] = []
    found_logs = 0

    for log_path in LOG_FILES:
        if not log_path.exists():
            continue
        found_logs += 1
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

    if found_logs == 0:
        print("  [skip] No LaTeX .log files present yet (run `python build.py docs` to check logs)")
    else:
        print(f"  [ok] Checked {found_logs} compiled LaTeX log file(s) (0 undefined refs, 1-page cheatsheet)")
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
