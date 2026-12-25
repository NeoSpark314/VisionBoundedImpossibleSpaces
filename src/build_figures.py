"""Single reproducible entrypoint to regenerate all generated figures, tables, and macros.

Outputs:
- Paper 1 (`01_foundations`): docs/figures/generated/01_foundations/
- Paper 2 (`02_interestingness`): docs/figures/generated/02_interestingness/
"""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np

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
    G5_ZERO_WINDING_CYCLE,
    OVERLAP_WALK,
    TURN_WALK,
)
from src.floorplans.rooms import analyze_rooms, max_steer_bounded_winding
from src.floorplans.trees import (
    alcove_opportunity_stats,
    binary_tree_winning_set,
    exact_max_spur_depth,
)
from src.metrics.markov import (
    build_bounded_winding_policy,
    build_tilted_policy,
    max_min_tile_uniformity,
    parry_policy,
    sample_bounded_winding_walk,
    window_heuristic_spectral_radius,
)
from src.metrics.observables import summarize_walk, turn_of_state, winding_trajectory
from src.plotting.charts import (
    Series2D,
    render_grouped_bars,
    render_growth_comparison,
    render_xy_chart,
)
from src.plotting.floorplan_figures import (
    render_binary_tree_diagram,
    render_macro_automaton_pipeline,
    render_room_doorway_and_chirality,
    render_room_macro_gadgets,
    render_spurs_and_trees_diagram,
    render_universal_collapse_diagram,
)
from src.plotting.grid_figures import (
    render_bounded_winding_product,
    render_egocentric_turns_and_horizon,
    render_figure_eight,
    render_filmstrip,
    render_no_uturn_and_automaton,
    render_overlap_comparison,
    render_small_grids_g2_g3,
    render_tile_heatmap_panels,
    render_uniform_cascade_diagram,
    render_visibility_comparison,
    render_z2_parry_diagram,
    render_zero_winding_cycle,
)
from src.plotting.primitives import GENERATED_HEADER
from src.plotting.svg_preview import render_3d_spacetime_svg, render_filmstrip_svg

GEN_ROOT = Path("docs/figures/generated")
P1_OUT_DIR = GEN_ROOT / "01_foundations"
P2_OUT_DIR = GEN_ROOT / "02_interestingness"
P3_OUT_DIR = GEN_ROOT / "03_floorplans"


def _fmt_int_tex(val: int) -> str:
    """Format an integer with LaTeX thousands separators (e.g., 103{,}354)."""
    return f"{val:,d}".replace(",", "{,}")


# ---------------------------------------------------------------------------
# Paper 1 (01_foundations)
# ---------------------------------------------------------------------------

def render_automaton_table_tex(ns: tuple[int, ...] = (2, 3, 4, 5)) -> str:
    """Generate the pure tabular body for Paper 1 Table 1 directly from core.automaton."""
    lines = [
        GENERATED_HEADER,
        r"\small",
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
        counts = count_anchored_walks(gn, 60 if n == 4 else 20)
        w = word[n]
        lines.append(f"\\newcommand{{\\valG{w}States}}{{{gn.num_states}}}")
        lines.append(f"\\newcommand{{\\valG{w}Edges}}{{{gn.num_edges}}}")
        if sccs:
            lines.append(f"\\newcommand{{\\valG{w}SCC}}{{{len(sccs[0])}}}")
        lines.append(f"\\newcommand{{\\valG{w}CountTwenty}}{{{_fmt_int_tex(counts[20])}}}")
        if lam > 1.0:
            lines.append(f"\\newcommand{{\\valLambda{w}}}{{{lam:.4f}}}")
            lines.append(f"\\newcommand{{\\valLambda{w}Six}}{{{lam:.6f}}}")
        if n == 4:
            c4 = counts[60] / (lam ** 60)
            lines.append(f"\\newcommand{{\\valCFour}}{{{c4:.4f}}}")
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

    (P1_OUT_DIR / "no_uturn_and_automaton.tex").write_text(
        render_no_uturn_and_automaton(), encoding="utf-8"
    )
    (P1_OUT_DIR / "small_grids_g2_g3.tex").write_text(
        render_small_grids_g2_g3(), encoding="utf-8"
    )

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


# ---------------------------------------------------------------------------
# Paper 2 (02_interestingness)
# ---------------------------------------------------------------------------

def build_paper2_figures() -> None:
    P2_OUT_DIR.mkdir(parents=True, exist_ok=True)

    g4 = build_transition_graph(4)
    g5 = build_transition_graph(5)
    g6 = build_transition_graph(6)
    p4 = parry_policy(g4)
    p5 = parry_policy(g5)
    p6 = parry_policy(g6)
    c5 = p5.comp

    # 1. Exact Z^2 2-state Parry diagram
    (P2_OUT_DIR / "z2_parry_chain.tex").write_text(render_z2_parry_diagram(), encoding="utf-8")

    # 1b. Egocentric turn rule + sharp revisit horizon diagram (Sections 2.1-2.2)
    (P2_OUT_DIR / "egocentric_turns_and_horizon.tex").write_text(
        render_egocentric_turns_and_horizon(), encoding="utf-8"
    )

    # 1c. Layered bounded-winding product automaton schematic (Section 4.2)
    (P2_OUT_DIR / "bounded_winding_product.tex").write_text(
        render_bounded_winding_product(), encoding="utf-8"
    )

    # 2. Verified G_{5,3} 16-step zero-winding cycle + winding profile
    (P2_OUT_DIR / "g5_zero_winding_cycle.tex").write_text(
        render_zero_winding_cycle(G5_ZERO_WINDING_CYCLE, n=5, m=3),
        encoding="utf-8",
    )

    # 3. Stationary tile-usage heatmaps across G_4, G_5, G_6
    fig_heat = render_tile_heatmap_panels(
        [
            (4, 4, p4.tile_distribution(), r"(a) $\SqGrid{4}$ (uniform $6.25\%$)"),
            (5, 5, p5.tile_distribution(), r"(b) $\SqGrid{5}$ (uniform $4.00\%$)"),
            (6, 6, p6.tile_distribution(), r"(c) $\SqGrid{6}$ (uniform $2.78\%$)"),
        ],
        base_color="blue!75!black",
        value_fmt="{:.1f}",
        scale_percent=True,
        scale=0.68,
        legend_label=r"Stationary visit probability $\pi_{\mathrm{tile}}(p)$ (\% per tile)",
    )
    (P2_OUT_DIR / "tile_heatmaps.tex").write_text(fig_heat, encoding="utf-8")

    # 3b. Corner Domino Cascade proof illustration + LP uniformity ceiling vs Parry corner decay
    (P2_OUT_DIR / "uniform_coverage_cascade.tex").write_text(
        render_uniform_cascade_diagram(),
        encoding="utf-8",
    )

    unif_ns = [4, 5, 6, 7, 8]
    parry_min_pct: dict[int, float] = {}
    lp_min_pct: dict[int, float] = {}
    for n_u in unif_ns:
        gn_u = build_transition_graph(n_u)
        comp_u = nontrivial_sccs(gn_u)[0]
        pol_u = parry_policy(gn_u, comp_u)
        unif_val = 1.0 / (n_u * n_u)
        parry_min_pct[n_u] = 100.0 * min(pol_u.tile_distribution().values()) / unif_val
        lp_min, _ = max_min_tile_uniformity(gn_u, comp_u)
        lp_min_pct[n_u] = 100.0 * lp_min / unif_val

    fig_unif = render_xy_chart(
        series=[
            Series2D(
                label=r"LP theoretical ceiling $\max \min_p \pi_{\mathrm{tile}}(p) / (1/N^2)$",
                xs=[float(n_u) for n_u in unif_ns],
                ys=[lp_min_pct[n_u] for n_u in unif_ns],
                style="plot/c2",
                mark=True,
            ),
            Series2D(
                label=r"Unbiased Parry measure $\min_p \pi_{\mathrm{tile}}(p) / (1/N^2)$",
                xs=[float(n_u) for n_u in unif_ns],
                ys=[parry_min_pct[n_u] for n_u in unif_ns],
                style="plot/c1",
                mark=True,
            ),
        ],
        xlabel=r"Grid side length $N$ ($\SqGrid{N}$)",
        ylabel=r"Minimum tile share (\% of uniform $1/N^2$)",
        width=10.6,
        height=4.8,
        xlim=(3.7, 8.3),
        ylim=(10.0, 106.0),
        xticks=[4, 5, 6, 7, 8],
        yticks=[20, 40, 60, 80, 100],
        show_legend=True,
        annotations=[
            f"\\draw[red!70!black, dashed, thin] (0,{(100.0-10.0)/96.0*4.8:.4f}) -- (10.6,{(100.0-10.0)/96.0*4.8:.4f});",
            f"\\node[red!70!black, font=\\scriptsize, above left] at (10.55,{(100.0-10.0)/96.0*4.8:.4f}) {{$100\\%$ exact uniformity (impossible for all finite $N$)}};",
        ],
    )
    (P2_OUT_DIR / "uniformity_ceiling.tex").write_text(fig_unif, encoding="utf-8")

    # 4. Winding trajectories W(t) over t = 0..200: G_4 Parry vs G_5 Parry vs G_5^(4) bounded
    L_traj = 200
    w_g4 = winding_trajectory(p4.sample_walk(L_traj, seed=11))
    w_g5 = winding_trajectory(p5.sample_walk(L_traj, seed=17))
    w_g5_bw = winding_trajectory(sample_bounded_winding_walk(g5, w_max=4, length=L_traj, seed=23))
    xs_t = [float(t) for t in range(len(w_g4))]
    y_max_traj = max(85.0, float(max(w_g4) + 5))
    y_min_traj = min(-20.0, float(min(w_g5) - 5))
    plot_w, plot_h = 10.2, 5.2

    def _ty_traj(y: float) -> float:
        return ((y - y_min_traj) / (y_max_traj - y_min_traj)) * plot_h

    # Shaded [-4, +4] cable-safe band (behind curves) and G_4 linear lower bound (t - 4) / 3
    y_band_lo = _ty_traj(-4.0)
    y_band_hi = _ty_traj(4.0)
    y_lb_0 = _ty_traj(-4.0 / 3.0)
    y_lb_end = _ty_traj((L_traj - 4.0) / 3.0)
    traj_bg = [
        f"\\fill[teal!14] (0,{y_band_lo:.4f}) rectangle ({plot_w:.4f},{y_band_hi:.4f});",
    ]
    traj_annotations = [
        f"\\draw[red!70!black, dashed, thin] (0,{y_lb_0:.4f}) -- ({plot_w:.4f},{y_lb_end:.4f});",
        f"\\node[red!70!black, font=\\scriptsize, right] at ({plot_w + 0.10:.2f},{y_lb_end:.4f}) {{$\\frac{{k-4}}{{3}}$ bound}};",
        f"\\node[teal!70!black, font=\\scriptsize, right] at ({plot_w + 0.10:.2f},{(y_band_lo + y_band_hi)/2:.4f}) {{$|W| \\le 4$}};",
    ]
    fig_traj = render_xy_chart(
        series=[
            Series2D(
                label=r"$\SqGrid{4}$ Parry (forced spin)",
                xs=xs_t,
                ys=[float(w) for w in w_g4],
                style="plot/c4",
            ),
            Series2D(
                label=r"$\SqGrid{5}$ Parry (zero drift)",
                xs=xs_t,
                ys=[float(w) for w in w_g5],
                style="plot/c1",
            ),
            Series2D(
                label=r"$\TransGraph{5}^{(4)}$ bounded ($|W| \le 4$)",
                xs=xs_t,
                ys=[float(w) for w in w_g5_bw],
                style="plot/c2",
            ),
        ],
        xlabel=r"Turn index $k$",
        ylabel=r"Cumulative winding $W(k)$ (quarter-turns)",
        width=plot_w,
        height=plot_h,
        xlim=(0.0, float(L_traj)),
        ylim=(y_min_traj, y_max_traj),
        xticks=[0, 40, 80, 120, 160, 200],
        show_zero_line=True,
        show_legend=True,
        bg_annotations=traj_bg,
        annotations=traj_annotations,
    )
    (P2_OUT_DIR / "winding_trajectories.tex").write_text(fig_traj, encoding="utf-8")

    # 5. Fixed-window heuristic entropy plateau (K = 3..6 exact, cliff at K = 7)
    ks = [3, 4, 5, 6, 7, 8, 9]
    h_w4: list[float] = []
    h_w5: list[float] = []
    for K in ks:
        _, l4 = window_heuristic_spectral_radius(4, window=K)
        _, l5 = window_heuristic_spectral_radius(5, window=K)
        h_w4.append(math.log2(l4) if l4 > 0 else 0.0)
        h_w5.append(math.log2(l5) if l5 > 0 else 0.0)

    fig_win = render_grouped_bars(
        categories=[f"$K={K}$" for K in ks],
        groups=[
            (r"$\SqGrid{4}$ ($h_{\mathrm{exact}} = 0.362$ bits)", h_w4, "plot/bar1"),
            (r"$\SqGrid{5}$ ($h_{\mathrm{exact}} = 0.625$ bits)", h_w5, "plot/bar2"),
        ],
        xlabel=r"Non-adjacency horizon $K$ ($\done{v_i}{v_j} > 1$ for $2 \le |j-i| \le K$)",
        ylabel=r"Topological entropy $h_N^{(K)}$ (bits/step)",
        width=10.6,
        height=4.7,
        ymax=0.72,
    )
    (P2_OUT_DIR / "window_entropy_loss.tex").write_text(fig_win, encoding="utf-8")

    # 6. Tilted Perron-Frobenius Pareto frontier (Entropy vs Mean Straight-Segment Length)
    rew_straight = lambda s1, s2: 1.0 if turn_of_state(s2) == 0 else 0.0
    betas = [-2.0, -1.5, -1.0, -0.5, 0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0]
    pareto_series: list[Series2D] = []
    g5_beta0: tuple[float, float] = (0.0, 0.0)
    g5_beta1: tuple[float, float] = (0.0, 0.0)
    g5_beta1_tile_h: float = 0.0
    for n, gn, pol_base, style, lbl in (
        (4, g4, p4, "plot/c4", r"$\SqGrid{4}$"),
        (5, g5, p5, "plot/c1", r"$\SqGrid{5}$"),
        (6, g6, p6, "plot/c2", r"$\SqGrid{6}$"),
    ):
        xs_p: list[float] = []
        ys_p: list[float] = []
        for b in betas:
            tp = build_tilted_policy(gn, pol_base.comp, edge_reward_fn=rew_straight, beta=b)
            seg = tp.mean_segment_length()
            xs_p.append(seg)
            ys_p.append(tp.entropy_bits)
            if n == 5 and b == 0.0:
                g5_beta0 = (seg, tp.entropy_bits)
            if n == 5 and b == 1.0:
                g5_beta1 = (seg, tp.entropy_bits)
                g5_beta1_tile_h = tp.tile_entropy_norm()
        pareto_series.append(Series2D(label=lbl, xs=xs_p, ys=ys_p, style=style, mark=True, mark_every=1))

    # Annotate beta=0 and beta=+1 on G_5
    pw_p, ph_p = 10.8, 5.2
    x0_p, x1_p = 1.4, 3.8
    y0_p, y1_p = 0.0, 0.85

    def _px(x: float) -> float:
        return ((x - x0_p) / (x1_p - x0_p)) * pw_p

    def _py(y: float) -> float:
        return ((y - y0_p) / (y1_p - y0_p)) * ph_p

    pareto_ann = [
        f"\\draw[black!65, ->, >=Stealth, thin] ({_px(g5_beta0[0])-0.25:.3f},{_py(g5_beta0[1])-0.68:.3f}) "
        f"node[below, font=\\scriptsize, black] {{$\\beta=0$ (Parry max)}} -- ({_px(g5_beta0[0]):.3f},{_py(g5_beta0[1])-0.09:.3f});",
        f"\\draw[black!65, ->, >=Stealth, thin] ({_px(g5_beta1[0])+0.35:.3f},{_py(g5_beta1[1])-0.65:.3f}) "
        f"node[below, font=\\scriptsize, black] {{$\\beta=+1$ ($90\\%$ $h$)}} -- ({_px(g5_beta1[0])+0.02:.3f},{_py(g5_beta1[1])-0.09:.3f});",
    ]
    fig_pareto = render_xy_chart(
        series=pareto_series,
        xlabel=r"Mean straight-segment length $\mathbb{E}[\ell_{\mathrm{seg}}]$ (steps)",
        ylabel=r"Shannon entropy rate $H(P^{(\beta)})$ (bits/step)",
        width=pw_p,
        height=ph_p,
        xlim=(x0_p, x1_p),
        ylim=(y0_p, y1_p),
        xticks=[1.5, 2.0, 2.5, 3.0, 3.5],
        yticks=[0.0, 0.2, 0.4, 0.6, 0.8],
        show_legend=True,
        annotations=pareto_ann,
    )
    (P2_OUT_DIR / "tilted_pareto.tex").write_text(fig_pareto, encoding="utf-8")

    # 7. Bounded-winding automaton capacity curve h_N(W_max) / h_N(inf)
    w_caps = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16]
    bw_data: dict[int, dict[int, tuple[int, float, float, float]]] = {5: {}, 6: {}}
    for n, gn, pol_base in ((5, g5, p5), (6, g6, p6)):
        h_inf = pol_base.entropy_bits
        for wm in w_caps:
            res = build_bounded_winding_policy(gn, w_max=wm, comp=pol_base.comp)
            if res is None:
                bw_data[n][wm] = (0, 0.0, 0.0, 0.0)
            else:
                sz, lam, _, _, _ = res
                h = math.log2(lam)
                bw_data[n][wm] = (sz, lam, h, 100.0 * h / h_inf)

    fig_bw = render_xy_chart(
        series=[
            Series2D(
                label=r"$\TransGraph{5}^{(W_{\max})}$",
                xs=[float(w) for w in w_caps],
                ys=[bw_data[5][w][3] for w in w_caps],
                style="plot/c1",
                mark=True,
            ),
            Series2D(
                label=r"$\TransGraph{6}^{(W_{\max})}$",
                xs=[float(w) for w in w_caps],
                ys=[bw_data[6][w][3] for w in w_caps],
                style="plot/c2",
                mark=True,
            ),
            Series2D(
                label=r"$\TransGraph{4}^{(W_{\max})}$ (acyclic)",
                xs=[float(w) for w in w_caps],
                ys=[0.0 for _ in w_caps],
                style="plot/c4, dashed",
                mark=True,
            ),
        ],
        xlabel=r"Winding cap $W_{\max}$ (quarter-turns; $4 = \pm 360^\circ$)",
        ylabel=r"Retained entropy $h_N(W_{\max}) / h_N(\infty)$ (\%)",
        width=10.8,
        height=5.0,
        xlim=(0.5, 16.5),
        ylim=(-4.0, 105.0),
        xticks=[1, 2, 4, 6, 8, 10, 12, 16],
        yticks=[0, 20, 40, 60, 80, 100],
        show_legend=True,
        annotations=[
            f"\\draw[black!35, dashed, thin] (0,{(100.0+4.0)/109.0*5.0:.4f}) -- (10.8,{(100.0+4.0)/109.0*5.0:.4f});",
        ],
    )
    (P2_OUT_DIR / "bounded_winding_capacity.tex").write_text(fig_bw, encoding="utf-8")

    # 8. Auto-generated Paper 2 tables & numeric macros
    # Non-local seeded Monte Carlo averages (L = 1500, 10 trials)
    mc_stats: dict[int, dict[str, float]] = {}
    for n, pol in ((4, p4), (5, p5), (6, p6)):
        sums = [summarize_walk(pol.sample_walk(1500, seed=100 + k), n) for k in range(10)]
        mc_stats[n] = {
            "flips": float(np.mean([s.flips_per_step for s in sums])),
            "cross": float(np.mean([s.crossings_per_step for s in sums])),
            "revisit_steps": float(np.mean([s.mean_revisit_steps for s in sums])),
            "revisit_turns": float(np.mean([s.mean_revisit_turns for s in sums])),
            "cover": float(np.mean([s.cover_time for s in sums if s.cover_time is not None])),
        }

    tbl1_lines = [
        GENERATED_HEADER,
        r"\small",
        r"\renewcommand{\arraystretch}{1.15}",
        r"\begin{tabular}{@{}lrrrrrrrr@{}}",
        r"\toprule",
        r"\textbf{Grid} & $h_{\mathrm{top}}$ (bits) & $p_{\mathsf{S}}$ & $\mathbb{E}[\ell_{\mathrm{seg}}]$ & $\mathbb{E}[\tau]$ & $\sigma_W^2$ & $\widehat{H}_{\mathrm{tile}}$ & Flips/step & Revisit (steps) \\",
        r"\midrule",
    ]
    for n, pol in ((4, p4), (5, p5), (6, p6)):
        _, p_s, _ = pol.turn_rates()
        drift = pol.mean_winding_drift()
        drift_str = f"$+{abs(drift):.4f}$" if n == 4 else "$0$"
        var_w = pol.asymptotic_winding_variance()
        mc = mc_stats[n]
        tbl1_lines.append(
            f"$\\SqGrid{{{n}}}$ & ${pol.entropy_bits:.4f}$ & ${p_s:.4f}$ & ${pol.mean_segment_length():.3f}$ & "
            f"{drift_str} & ${var_w:.3f}$ & ${pol.tile_entropy_norm():.4f}$ & "
            f"${mc['flips']:.3f}$ & ${mc['revisit_steps']:.1f}$ \\\\"
        )
    lam_inf = 1.0 + math.sqrt(2.0)
    var_inf = (math.sqrt(2.0) - 1.0) / 2.0
    tbl1_lines.append(
        f"$\\Z^2$ & ${math.log2(lam_inf):.4f}$ & $0.5000$ & $2.000$ & $0$ & ${var_inf:.3f}$ & --- & --- & $\\infty$ \\\\"
    )
    tbl1_lines += [r"\bottomrule", r"\end{tabular}"]
    (P2_OUT_DIR / "parry_summary_table.tex").write_text("\n".join(tbl1_lines) + "\n", encoding="utf-8")

    # Table 2: Bounded-winding automaton capacities
    tbl2_lines = [
        GENERATED_HEADER,
        r"\small",
        r"\renewcommand{\arraystretch}{1.15}",
        r"\begin{tabular}{@{}rrrrrrr@{}}",
        r"\toprule",
        r"$W_{\max}$ & \textbf{Angle} & $\SqGrid{5}$ SCC & $\lambda_5(W_{\max})$ & $h_5$ (\% max) & $\lambda_6(W_{\max})$ & $h_6$ (\% max) \\",
        r"\midrule",
    ]
    for wm in (1, 2, 3, 4, 6, 8, 12, 16):
        sz5, l5, _, pct5 = bw_data[5][wm]
        _, l6, _, pct6 = bw_data[6][wm]
        l5_s = "$0$" if l5 == 0 else f"${l5:.4f}$"
        l6_s = "$0$" if l6 == 0 else f"${l6:.4f}$"
        tbl2_lines.append(
            f"${wm}$ & $\\pm {wm*90}^\\circ$ & ${sz5}$ & {l5_s} & ${pct5:.1f}\\%$ & {l6_s} & ${pct6:.1f}\\%$ \\\\"
        )
    tbl2_lines.append(
        f"$\\infty$ & unbounded & ${len(c5)}$ & ${p5.lam:.4f}$ & $100.0\\%$ & ${p6.lam:.4f}$ & $100.0\\%$ \\\\"
    )
    tbl2_lines += [r"\bottomrule", r"\end{tabular}"]
    (P2_OUT_DIR / "bounded_winding_table.tex").write_text("\n".join(tbl2_lines) + "\n", encoding="utf-8")

    # Computed values macro file for Paper 2
    loss7_4 = (1.0 - h_w4[4] / p4.entropy_bits) * 100.0
    loss7_5 = (1.0 - h_w5[4] / p5.entropy_bits) * 100.0
    loss9_4 = (1.0 - h_w4[6] / p4.entropy_bits) * 100.0
    loss9_5 = (1.0 - h_w5[6] / p5.entropy_bits) * 100.0
    t4_dist = p4.tile_distribution()
    t5_dist = p5.tile_distribution()
    t6_dist = p6.tile_distribution()
    macros_lines = [
        GENERATED_HEADER,
        "% Single source of truth for Paper 2 exact Markov & experiment numbers.",
        f"\\newcommand{{\\pTwoHInf}}{{{math.log2(lam_inf):.4f}}}",
        f"\\newcommand{{\\pTwoHFour}}{{{p4.entropy_bits:.4f}}}",
        f"\\newcommand{{\\pTwoHFive}}{{{p5.entropy_bits:.4f}}}",
        f"\\newcommand{{\\pTwoHSix}}{{{p6.entropy_bits:.4f}}}",
        f"\\newcommand{{\\pTwoDriftFour}}{{{abs(p4.mean_winding_drift()):.4f}}}",
        f"\\newcommand{{\\pTwoVarFour}}{{{p4.asymptotic_winding_variance():.4f}}}",
        f"\\newcommand{{\\pTwoVarFive}}{{{p5.asymptotic_winding_variance():.4f}}}",
        f"\\newcommand{{\\pTwoVarSix}}{{{p6.asymptotic_winding_variance():.4f}}}",
        f"\\newcommand{{\\pTwoCornerFour}}{{{t4_dist[(0,0)]*100:.2f}}}",
        f"\\newcommand{{\\pTwoCornerFive}}{{{t5_dist[(0,0)]*100:.2f}}}",
        f"\\newcommand{{\\pTwoCornerSix}}{{{t6_dist[(0,0)]*100:.2f}}}",
        f"\\newcommand{{\\pTwoRatioFour}}{{{max(t4_dist.values())/min(t4_dist.values()):.2f}}}",
        f"\\newcommand{{\\pTwoRatioFive}}{{{max(t5_dist.values())/min(t5_dist.values()):.2f}}}",
        f"\\newcommand{{\\pTwoRatioSix}}{{{max(t6_dist.values())/min(t6_dist.values()):.2f}}}",
        f"\\newcommand{{\\pTwoLossSevenFour}}{{{loss7_4:.1f}}}",
        f"\\newcommand{{\\pTwoLossSevenFive}}{{{loss7_5:.1f}}}",
        f"\\newcommand{{\\pTwoLossNineFour}}{{{loss9_4:.1f}}}",
        f"\\newcommand{{\\pTwoLossNineFive}}{{{loss9_5:.1f}}}",
        f"\\newcommand{{\\pTwoBWTwoFivePct}}{{{bw_data[5][2][3]:.1f}}}",
        f"\\newcommand{{\\pTwoBWTwoSixPct}}{{{bw_data[6][2][3]:.1f}}}",
        f"\\newcommand{{\\pTwoBWFourFivePct}}{{{bw_data[5][4][3]:.1f}}}",
        f"\\newcommand{{\\pTwoBWFourSixPct}}{{{bw_data[6][4][3]:.1f}}}",
        f"\\newcommand{{\\pTwoBWEightFivePct}}{{{bw_data[5][8][3]:.1f}}}",
        f"\\newcommand{{\\pTwoBWEightSixPct}}{{{bw_data[6][8][3]:.1f}}}",
        f"\\newcommand{{\\pTwoBWFourFiveLam}}{{{bw_data[5][4][1]:.4f}}}",
        f"\\newcommand{{\\pTwoBWFourSixLam}}{{{bw_data[6][4][1]:.4f}}}",
        f"\\newcommand{{\\pTwoBWFiveFourStates}}{{{bw_data[5][4][0]}}}",
        f"\\newcommand{{\\pTwoSegFive}}{{{p5.mean_segment_length():.3f}}}",
        f"\\newcommand{{\\pTwoBetaOneSegFive}}{{{g5_beta1[0]:.3f}}}",
        f"\\newcommand{{\\pTwoBetaOneSegGainFive}}{{{100.0*(g5_beta1[0]/p5.mean_segment_length() - 1.0):.1f}}}",
        f"\\newcommand{{\\pTwoBetaOneTileHFive}}{{{g5_beta1_tile_h:.4f}}}",
        f"\\newcommand{{\\pTwoBetaOneHFive}}{{{g5_beta1[1]:.4f}}}",
        f"\\newcommand{{\\pTwoBetaOnePctFive}}{{{100.0*g5_beta1[1]/p5.entropy_bits:.1f}}}",
        f"\\newcommand{{\\pTwoRevFour}}{{{mc_stats[4]['revisit_steps']:.1f}}}",
        f"\\newcommand{{\\pTwoRevFive}}{{{mc_stats[5]['revisit_steps']:.1f}}}",
        f"\\newcommand{{\\pTwoRevSix}}{{{mc_stats[6]['revisit_steps']:.1f}}}",
        f"\\newcommand{{\\pTwoFlipsFour}}{{{mc_stats[4]['flips']:.2f}}}",
        f"\\newcommand{{\\pTwoFlipsFive}}{{{mc_stats[5]['flips']:.2f}}}",
        f"\\newcommand{{\\pTwoFlipsSix}}{{{mc_stats[6]['flips']:.2f}}}",
        f"\\newcommand{{\\pTwoCoverFour}}{{{mc_stats[4]['cover']:.0f}}}",
        f"\\newcommand{{\\pTwoCoverFive}}{{{mc_stats[5]['cover']:.0f}}}",
        f"\\newcommand{{\\pTwoCoverSix}}{{{mc_stats[6]['cover']:.0f}}}",
        f"\\newcommand{{\\pTwoUnifCapFour}}{{{lp_min_pct[4]:.1f}}}",
        f"\\newcommand{{\\pTwoUnifCapFive}}{{{lp_min_pct[5]:.1f}}}",
        f"\\newcommand{{\\pTwoUnifCapSix}}{{{lp_min_pct[6]:.1f}}}",
        f"\\newcommand{{\\pTwoUnifCapEight}}{{{lp_min_pct[8]:.1f}}}",
        f"\\newcommand{{\\pTwoParryMinFour}}{{{parry_min_pct[4]:.1f}}}",
        f"\\newcommand{{\\pTwoParryMinFive}}{{{parry_min_pct[5]:.1f}}}",
        f"\\newcommand{{\\pTwoParryMinSix}}{{{parry_min_pct[6]:.1f}}}",
        f"\\newcommand{{\\pTwoParryMinEight}}{{{parry_min_pct[8]:.1f}}}",
    ]
    (P2_OUT_DIR / "p2_computed_values.tex").write_text("\n".join(macros_lines) + "\n", encoding="utf-8")
    print(f"Generated Paper 2 figures, tables, and macros in {P2_OUT_DIR}")


def build_paper3_figures() -> None:
    P3_OUT_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Pure-TikZ spatial illustrations (all verified by check_floorplan)
    (P3_OUT_DIR / "universal_collapse_overlap.tex").write_text(
        render_universal_collapse_diagram(), encoding="utf-8"
    )
    (P3_OUT_DIR / "spurs_and_trees.tex").write_text(
        render_spurs_and_trees_diagram(), encoding="utf-8"
    )
    (P3_OUT_DIR / "binary_tree_g53.tex").write_text(
        render_binary_tree_diagram(), encoding="utf-8"
    )
    (P3_OUT_DIR / "room_doorway_and_chirality.tex").write_text(
        render_room_doorway_and_chirality(), encoding="utf-8"
    )
    (P3_OUT_DIR / "room_macro_gadgets.tex").write_text(
        render_room_macro_gadgets(), encoding="utf-8"
    )
    (P3_OUT_DIR / "macro_automaton_pipeline.tex").write_text(
        render_macro_automaton_pipeline(), encoding="utf-8"
    )

    # 2. Table 1: Spurs, alcoves, and infinite binary trees across small grids
    grids_p3 = [(3, 3), (4, 3), (4, 4), (5, 3), (5, 4), (5, 5), (6, 6)]
    t1_lines = [
        GENERATED_HEADER,
        r"\small",
        r"\setlength{\tabcolsep}{5pt}",
        r"\renewcommand{\arraystretch}{1.15}",
        r"\begin{tabular}{@{}lrrrrr@{}}",
        r"\toprule",
        r"\textbf{Grid} & \textbf{Valid $2$-paths} & \textbf{Parry alcove} & \textbf{Max spur} & \textbf{Bin.\ tree} & \textbf{Branching} \\",
        r"\midrule",
    ]
    alc_map = {}
    sp_map = {}
    bt_map = {}
    for n, m in grids_p3:
        alc = alcove_opportunity_stats(n, m)
        sp = exact_max_spur_depth(n, m)
        w_bin, b_bin = binary_tree_winning_set(n, m)
        alc_map[(n, m)] = alc
        sp_map[(n, m)] = sp
        bt_map[(n, m)] = (len(w_bin), len(b_bin))
        g_lbl = rf"$\SqGrid{{{n}}}$" if n == m else rf"$\Grid{{{n}}}{{{m}}}$"
        depth_s = r"$\infty$" if sp.unbounded else f"${sp.max_depth}$"
        t1_lines.append(
            f"{g_lbl} & ${alc.valid_2paths}/{alc.total_2paths}$ & ${alc.parry_rate*100:.2f}\\%$ & "
            f"{depth_s} & ${len(w_bin)}$ & ${len(b_bin)}$ \\\\"
        )
    t1_lines += [r"\bottomrule", r"\end{tabular}"]
    (P3_OUT_DIR / "spur_tree_table.tex").write_text("\n".join(t1_lines) + "\n", encoding="utf-8")

    # 3. Table 2: Rigid multi-tile room thresholds (1-exit, 2-exit, max steer to final)
    t2_lines = [
        GENERATED_HEADER,
        r"\small",
        r"\setlength{\tabcolsep}{5pt}",
        r"\renewcommand{\arraystretch}{1.15}",
        r"\begin{tabular}{@{}lccc@{}}",
        r"\toprule",
        r"\textbf{Grid} & \textbf{$2{\times}2$ (1/2-exit / steer)} & \textbf{$2{\times}3$ (1/2-exit / steer)} & \textbf{$3{\times}3$ (1/2-exit / steer)} \\",
        r"\midrule",
    ]
    ra_map = {}
    for n, m in grids_p3:
        g_lbl = rf"$\SqGrid{{{n}}}$" if n == m else rf"$\Grid{{{n}}}{{{m}}}$"
        cells = []
        for rw, rh in ((2, 2), (2, 3), (3, 3)):
            ra = analyze_rooms(n, m, rw, rh)
            ra_map[(n, m, rw, rh)] = ra
            if ra.one_exit_starts == 0:
                cells.append(r"$0 \; / \; 0 \; / \; \text{---}$")
            else:
                cells.append(f"${ra.one_exit_starts} \\; / \\; {len(ra.passthrough_gadgets)} \\; / \\; {ra.max_steer_to_final}$")
        t2_lines.append(f"{g_lbl} & " + " & ".join(cells) + r" \\")
    t2_lines += [r"\bottomrule", r"\end{tabular}"]
    (P3_OUT_DIR / "room_thresholds_table.tex").write_text("\n".join(t2_lines) + "\n", encoding="utf-8")

    # 4. Bounded-winding steering on G_5^{(2)}, G_5^{(4)}, and G_6^{(4)}
    bw5_22_w2 = max_steer_bounded_winding(5, 2, 2, w_max=2)
    bw5_22 = max_steer_bounded_winding(5, 2, 2, w_max=4)
    bw5_33 = max_steer_bounded_winding(5, 3, 3, w_max=4)
    bw6_22 = max_steer_bounded_winding(6, 2, 2, w_max=4)
    bw6_33 = max_steer_bounded_winding(6, 3, 3, w_max=4)
    ra6_44 = analyze_rooms(6, 6, 4, 4)
    assert bw5_22_w2 and bw5_22 and bw5_33 and bw6_22 and bw6_33

    # 5. Paper 3 computed numeric macros
    p3_macros = [
        GENERATED_HEADER,
        "% Single source of truth for Paper 3 exact floor-plan invariants.",
        f"\\newcommand{{\\pThreeAlcFourPct}}{{{alc_map[(4,4)].parry_rate*100:.2f}}}",
        f"\\newcommand{{\\pThreeAlcFivePct}}{{{alc_map[(5,5)].parry_rate*100:.2f}}}",
        f"\\newcommand{{\\pThreeAlcSixPct}}{{{alc_map[(6,6)].parry_rate*100:.2f}}}",
        f"\\newcommand{{\\pThreeBinFiveThree}}{{{bt_map[(5,3)][0]}}}",
        f"\\newcommand{{\\pThreeBinFiveThreeBr}}{{{bt_map[(5,3)][1]}}}",
        f"\\newcommand{{\\pThreeBinFive}}{{{bt_map[(5,5)][0]}}}",
        f"\\newcommand{{\\pThreeBinFiveBr}}{{{bt_map[(5,5)][1]}}}",
        f"\\newcommand{{\\pThreeBinSix}}{{{bt_map[(6,6)][0]}}}",
        f"\\newcommand{{\\pThreeRoomFourOne}}{{{ra_map[(4,4,2,2)].one_exit_starts}}}",
        f"\\newcommand{{\\pThreeRoomFourTwo}}{{{len(ra_map[(4,4,2,2)].passthrough_gadgets)}}}",
        f"\\newcommand{{\\pThreeRoomFourSteer}}{{{ra_map[(4,4,2,2)].max_steer_to_final}}}",
        f"\\newcommand{{\\pThreeRoomFiveTwoTwoOne}}{{{ra_map[(5,5,2,2)].one_exit_starts}}}",
        f"\\newcommand{{\\pThreeRoomFiveTwoTwoTwo}}{{{len(ra_map[(5,5,2,2)].passthrough_gadgets)}}}",
        f"\\newcommand{{\\pThreeRoomFiveTwoTwoSteer}}{{{ra_map[(5,5,2,2)].max_steer_to_final}}}",
        f"\\newcommand{{\\pThreeRoomFiveThreeOne}}{{{ra_map[(5,5,3,3)].one_exit_starts}}}",
        f"\\newcommand{{\\pThreeRoomFiveThreeTwo}}{{{len(ra_map[(5,5,3,3)].passthrough_gadgets)}}}",
        f"\\newcommand{{\\pThreeRoomFiveThreeSteer}}{{{ra_map[(5,5,3,3)].max_steer_to_final}}}",
        f"\\newcommand{{\\pThreeRoomSixTwoTwoTwo}}{{{_fmt_int_tex(len(ra_map[(6,6,2,2)].passthrough_gadgets))}}}",
        f"\\newcommand{{\\pThreeRoomSixThreeTwo}}{{{len(ra_map[(6,6,3,3)].passthrough_gadgets)}}}",
        f"\\newcommand{{\\pThreeRoomSixFourOne}}{{{ra6_44.one_exit_starts}}}",
        f"\\newcommand{{\\pThreeRoomSixFourTwo}}{{{len(ra6_44.passthrough_gadgets)}}}",
        f"\\newcommand{{\\pThreeBWFiveTwoStates}}{{{bw5_22_w2[0]}}}",
        f"\\newcommand{{\\pThreeBWFiveFourStates}}{{{bw5_22[0]}}}",
        f"\\newcommand{{\\pThreeBWFiveSteerTwo}}{{{bw5_22[1]}}}",
        f"\\newcommand{{\\pThreeBWFiveSteerThree}}{{{bw5_33[1]}}}",
        f"\\newcommand{{\\pThreeBWSixSteerTwo}}{{{bw6_22[1]}}}",
        f"\\newcommand{{\\pThreeBWSixSteerThree}}{{{bw6_33[1]}}}",
    ]
    (P3_OUT_DIR / "p3_computed_values.tex").write_text("\n".join(p3_macros) + "\n", encoding="utf-8")
    print(f"Generated Paper 3 figures, tables, and macros in {P3_OUT_DIR}")


def main() -> None:
    build_paper1_figures()
    build_paper2_figures()
    build_paper3_figures()


if __name__ == "__main__":
    main()
