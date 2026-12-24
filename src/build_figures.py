"""Single reproducible entrypoint to regenerate all generated figures, tables, and macros.

Outputs:
- Paper 1 (`01_foundations`): docs/figures/generated/01_foundations/
- Paper 2 (`02_interestingness`): docs/figures/generated/02_interestingness/
"""

from __future__ import annotations

import math
from pathlib import Path

from src.core.automaton import (
    build_transition_graph,
    count_anchored_walks,
    find_minimal_figure_eight,
    nontrivial_sccs,
    spectral_radius,
)
from src.core.examples import (
    CROSSING_WALK_G4,
    CROSSING_WALK_G4_HIGHLIGHT,
    CROSSING_WALK_G4_STEPS,
    G4_FIG8_RECONFIG_TILES,
    G4_FIG8_SHARED_STATE,
    OVERLAP_WALK,
    TURN_WALK,
)
from src.plotting.charts import render_growth_comparison
from src.plotting.grid_figures import (
    render_figure_eight,
    render_filmstrip,
    render_overlap_comparison,
    render_visibility_comparison,
)
from src.plotting.primitives import GENERATED_HEADER
from src.plotting.svg_preview import render_3d_spacetime_svg, render_filmstrip_svg

GEN_ROOT = Path("docs/figures/generated")
P1_OUT_DIR = GEN_ROOT / "01_foundations"


def _fmt_int_tex(val: int) -> str:
    """Format an integer with LaTeX thousands separators (e.g., 103{,}354)."""
    return f"{val:,d}".replace(",", "{,}")


def render_automaton_table_tex(ns: tuple[int, ...] = (2, 3, 4, 5)) -> str:
    """Generate the pure tabular body for Paper 1 Table 1 directly from core.automaton."""
    lines = [
        GENERATED_HEADER,
        r"\renewcommand{\arraystretch}{1.15}",
        r"\begin{tabular}{@{}lrrrrrr@{}}",
        r"\toprule",
        r"\textbf{Grid} & $|V(\TransGraph{N})|$ & $|E(\TransGraph{N})|$ & \textbf{Nontrivial SCCs} & $\lambda_N = \rho(\TransMat{N})$ & $|\ValidWalks{\Vbox}{N}{20}|$ & $|\ValidWalks{\Vbox}{N}{40}|$ \\",
        r"\midrule",
    ]
    for n in ns:
        gn = build_transition_graph(n)
        sccs = nontrivial_sccs(gn)
        scc_str = r"$\emptyset$" if not sccs else "$" + r",\; ".join(str(len(c)) for c in sccs) + "$"
        lam = spectral_radius(gn)
        if lam == 0.0:
            lam_str = "$0$"
        elif abs(lam - 1.0) < 1e-12:
            lam_str = "$1$"
        else:
            lam_str = f"${lam:.6f}\\dots$"
        counts = count_anchored_walks(gn, 40)
        c20 = _fmt_int_tex(counts[20])
        c40 = _fmt_int_tex(counts[40])
        lines.append(
            f"$\\SqGrid{{{n}}}$ & ${gn.num_states}$ & ${gn.num_edges}$ & {scc_str} & {lam_str} & ${c20}$ & ${c40}$ \\\\"
        )
    lines += [
        r"\bottomrule",
        r"\end{tabular}",
    ]
    return "\n".join(lines) + "\n"


def render_computed_values_tex() -> str:
    """Generate shared Paper 1 LaTeX numeric macros from exact core.automaton computations."""
    word = {2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six"}
    lines = [
        GENERATED_HEADER,
        "% Single source of truth for Paper 1 transition-graph invariants and growth rates.",
    ]
    for n in (2, 3, 4, 5, 6):
        gn = build_transition_graph(n)
        sccs = nontrivial_sccs(gn)
        lam = spectral_radius(gn)
        counts = count_anchored_walks(gn, 20)
        w = word[n]
        lines.append(f"\\newcommand{{\\valG{w}States}}{{{gn.num_states}}}")
        lines.append(f"\\newcommand{{\\valG{w}Edges}}{{{gn.num_edges}}}")
        if sccs:
            lines.append(f"\\newcommand{{\\valG{w}SCC}}{{{len(sccs[0])}}}")
        lines.append(f"\\newcommand{{\\valG{w}CountTwenty}}{{{_fmt_int_tex(counts[20])}}}")
        if lam > 1.0:
            lines.append(f"\\newcommand{{\\valLambda{w}}}{{{lam:.4f}}}")
            lines.append(f"\\newcommand{{\\valLambda{w}Six}}{{{lam:.6f}}}")
    silver = 1.0 + math.sqrt(2.0)
    lines.append(f"\\newcommand{{\\valSilverRatio}}{{{silver:.4f}}}")
    lines.append(f"\\newcommand{{\\valSilverRatioLong}}{{{silver:.8f}}}")
    return "\n".join(lines) + "\n"


def build_paper1_figures() -> None:
    P1_OUT_DIR.mkdir(parents=True, exist_ok=True)

    (P1_OUT_DIR / "automaton_table.tex").write_text(render_automaton_table_tex(), encoding="utf-8")
    (P1_OUT_DIR / "computed_values.tex").write_text(render_computed_values_tex(), encoding="utf-8")

    fig1 = render_visibility_comparison(walk=TURN_WALK, t=1, n=3, m=3)
    (P1_OUT_DIR / "visibility_models.tex").write_text(fig1, encoding="utf-8")

    fig2 = render_filmstrip(
        walk=CROSSING_WALK_G4,
        steps=CROSSING_WALK_G4_STEPS,
        n=4,
        m=4,
        mode="box",
        highlight_tile=CROSSING_WALK_G4_HIGHLIGHT,
        highlight_label=r"$p^\star$",
    )
    (P1_OUT_DIR / "reconfig_filmstrip.tex").write_text(fig2, encoding="utf-8")

    fig3 = render_overlap_comparison(walk=OVERLAP_WALK, t=1, n=4, m=3)
    (P1_OUT_DIR / "overlap_consistency.tex").write_text(fig3, encoding="utf-8")

    g4 = build_transition_graph(4)
    fig8 = find_minimal_figure_eight(g4, preferred_start=G4_FIG8_SHARED_STATE)
    assert fig8 is not None
    shared_state, alpha, beta = fig8
    fig4 = render_figure_eight(
        shared_state=shared_state,
        alpha=alpha,
        beta=beta,
        n=4,
        m=4,
        reconfig_tiles=G4_FIG8_RECONFIG_TILES,
    )
    (P1_OUT_DIR / "g4_figure_eight.tex").write_text(fig4, encoding="utf-8")

    max_plot_len = 30
    styles = {
        2: "red!75!black",
        3: "orange!80!black",
        4: "blue!80!black",
        5: "teal!75!black",
    }
    series = []
    for n in (2, 3, 4, 5):
        gn = build_transition_graph(n)
        counts = count_anchored_walks(gn, max_plot_len)
        lam = spectral_radius(gn)
        series.append((n, counts, lam, styles[n]))
    fig5 = render_growth_comparison(series=series, max_len=max_plot_len)
    (P1_OUT_DIR / "growth_comparison.tex").write_text(fig5, encoding="utf-8")

    render_3d_spacetime_svg(
        CROSSING_WALK_G4,
        n=4,
        out_path=P1_OUT_DIR / "g4_self_crossing_3d.svg",
        title="Self-Crossing V_box Walk on G_4 in 3D Spacetime (x, y, t)",
        label_steps=(0, *CROSSING_WALK_G4_STEPS),
    )
    render_filmstrip_svg(
        CROSSING_WALK_G4,
        steps=CROSSING_WALK_G4_STEPS,
        n=4,
        mode="box",
        out_path=P1_OUT_DIR / "g4_self_crossing_filmstrip.svg",
    )
    print(f"Generated Paper 1 figures, tables, macros, and SVGs in {P1_OUT_DIR}")


def main() -> None:
    build_paper1_figures()


if __name__ == "__main__":
    main()
