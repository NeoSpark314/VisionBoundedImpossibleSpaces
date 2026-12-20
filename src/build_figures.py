"""Single reproducible entrypoint to regenerate all generated figures.

Outputs:
- TikZ figures -> docs/figures/generated/*.tex
- SVG previews -> docs/figures/generated/*.svg
"""

from __future__ import annotations

from pathlib import Path

from automaton import (
    build_transition_graph,
    count_anchored_walks,
    find_minimal_figure_eight,
    spectral_radius,
)
from tikz_gen import (
    render_figure_eight,
    render_filmstrip,
    render_growth_comparison,
    render_overlap_comparison,
    render_visibility_comparison,
)
from visualize import render_3d_spacetime_svg, render_filmstrip_svg

OUT_DIR = Path("docs/figures/generated")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # Figure 1: Three r = 1 visibility neighborhoods at a 90-degree turn
    turn_walk = [(1, 0), (1, 1), (2, 1)]
    fig1 = render_visibility_comparison(
        walk=turn_walk,
        t=1,
        n=3,
        m=3,
        caption=(
            r"Comparison of the three radius-$1$ visibility neighborhoods around a player "
            r"(blue dot) making a $90^\circ$ turn from South to East. White tiles are $\Floor$, "
            r"dark gray tiles are $\Wall$, blue-framed tiles belong to the visible set $V_t$, "
            r"and the red-hatched tile in~(c) is occluded behind two orthogonal walls."
        ),
        label="fig:visibility-models",
    )
    (OUT_DIR / "visibility_models.tex").write_text(fig1, encoding="utf-8")

    # Figure 2: Verified self-crossing V_box walk on G_4
    crossing_walk = [
        (0, 0), (1, 0), (2, 0), (3, 0),
        (3, 1), (3, 2), (3, 3), (2, 3),
        (1, 3), (1, 2), (1, 1), (1, 0),
    ]
    fig2 = render_filmstrip(
        walk=crossing_walk,
        steps=[1, 6, 10, 11],
        n=4,
        m=4,
        mode="box",
        highlight_tile=(1, 0),
        highlight_label=r"$p^\star$",
        caption=(
            r"A $\Vbox$-realizable self-crossing walk of length $L = 11$ in $\SqGrid{4}$: "
            r"$(0,0) \to (1,0) \to (2,0) \to (3,0) \to (3,1) \to (3,2) \to (3,3) \to "
            r"(2,3) \to (1,3) \to (1,2) \to (1,1) \to (1,0)$. "
            r"At~(a), the corridor passes East--West through $p^\star = (1,0)$ with $(1,1)$ as a $\Wall$. "
            r"At~(b), $p^\star$ and its neighbors lie completely outside $\Vbox(v_6)$ (an unseen gap). "
            r"By~(c)--(d), the player returns to the exact same physical tile $p^\star = (1,0)$ along a "
            r"North--South corridor whose former side exits $(0,0)$ and $(2,0)$ have quietly become solid "
            r"$\Wall$s without any visible popping."
        ),
        label="fig:reconfig-filmstrip",
    )
    (OUT_DIR / "reconfig_filmstrip.tex").write_text(fig2, encoding="utf-8")

    # Figure 3: Step-to-step overlap V_t ∩ V_{t+1} under V_box vs V_+
    overlap_walk = [(0, 1), (1, 1), (2, 1), (2, 2)]
    fig3 = render_overlap_comparison(
        walk=overlap_walk,
        t=1,
        n=4,
        m=3,
        caption=(
            r"Geometric comparison of the step-to-step overlap $V_t \cap V_{t+1}$ (teal-hatched) "
            r"when stepping from $v_t$ to $v_{t+1}$. In~(a), $\Vbox$ enforces consistency across a "
            r"$2\times 3$ rectangle (including adjacent walls and the upcoming corner tile). "
            r"In~(b), $\Vplus$ overlaps only on $\{v_t, v_{t+1}\}$—both of which are already "
            r"$\Floor$—causing Proposition~\ref{prop:vplus-degenerate}."
        ),
        label="fig:overlap-consistency",
    )
    (OUT_DIR / "overlap_consistency.tex").write_text(fig3, encoding="utf-8")

    # Figure 4: Minimal anchored figure-eight (alpha, beta) on G_4
    g4 = build_transition_graph(4)
    fig8 = find_minimal_figure_eight(g4, preferred_start=((0, 0), (1, 0), (2, 0)))
    assert fig8 is not None
    shared_state, alpha, beta = fig8
    fig4 = render_figure_eight(
        shared_state=shared_state,
        alpha=alpha,
        beta=beta,
        n=4,
        m=4,
        reconfig_tiles=[(2, 1), (3, 0)],
        caption=(
            r"Minimal anchored figure-eight in the transition graph $\mathcal{G}_4$ on $\SqGrid{4}$, "
            r"branching at the shared 3-tile state $q_0 = ((0,0),(1,0),(2,0))$ (blue). "
            r"In~(a), cycle $\alpha$ (length $8$) turns North at $(2,0)\to(2,1)$ with $(3,0)$ as a $\Wall$. "
            r"In~(b), cycle $\beta$ (length $10$) continues East to $(3,0)$ with $(2,1)$ as a $\Wall$. "
            r"Because both $(2,1)$ and $(3,0)$ leave $\Vbox(v_t)$ along the shared return arc "
            r"$(1,2)\to(0,2)\to(0,1)\to(0,0)$, any sequence in $\{\alpha,\beta\}^{\N}$ is "
            r"$\Vbox$-realizable, proving Theorem~\ref{thm:trichotomy}(3)."
        ),
        label="fig:g4-figure-eight",
    )
    (OUT_DIR / "g4_figure_eight.tex").write_text(fig4, encoding="utf-8")

    # Figure 5: Exact transfer-matrix growth comparison across G_2, G_3, G_4, G_5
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
    fig5 = render_growth_comparison(
        series=series,
        max_len=max_plot_len,
        caption=(
            r"Exact anchored walk counts $|\ValidWalks{\Vbox}{N}{L}| = \mathbf{e}_0^\top A_N^{L-2}\mathbf{1}$ "
            r"on a logarithmic scale for $N \in \{2, 3, 4, 5\}$ and $0 \le L \le 30$, illustrating the "
            r"small-grid trichotomy: finite extinction on $\SqGrid{2}$ ($L_{\max} = 2$), constant periodic "
            r"plateau on $\SqGrid{3}$ ($|\ValidWalks{\Vbox}{3}{L}| = 2$ for $L \ge 5$), and exponential growth "
            r"beginning at $\SqGrid{4}$ ($\lambda_4 \approx 1.2852$, $\lambda_5 \approx 1.5417$)."
        ),
        label="fig:growth-comparison",
    )
    (OUT_DIR / "growth_comparison.tex").write_text(fig5, encoding="utf-8")

    # SVG previews
    render_3d_spacetime_svg(
        crossing_walk,
        n=4,
        out_path=OUT_DIR / "g4_self_crossing_3d.svg",
        title="Self-Crossing V_box Walk on G_4 in 3D Spacetime (x, y, t)",
    )
    render_filmstrip_svg(
        crossing_walk,
        steps=[1, 6, 10, 11],
        n=4,
        mode="box",
        out_path=OUT_DIR / "g4_self_crossing_filmstrip.svg",
    )

    print(f"Successfully generated all TikZ and SVG figures in {OUT_DIR}")


if __name__ == "__main__":
    main()
