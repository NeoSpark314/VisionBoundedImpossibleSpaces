"""Spatial pure-TikZ grid figures backed by src.core.model.

Includes Paper 1 diagrams (visibility comparison, filmstrip, overlap consistency,
figure-eight) plus Paper 2 spatial diagnostics (tile heatmaps, annotated walks,
and small weighted Markov state diagrams).
"""

from __future__ import annotations

from typing import Mapping, Sequence

from src.core.model import Tile, VisibilityMode, check_walk, is_periodic_valid, visible_interval, visible_set
from src.plotting.primitives import (
    GENERATED_HEADER,
    boundary_segments,
    draw_grid_tiles,
    path_polyline,
    render_legend,
)


def render_visibility_comparison(
    walk: Sequence[Tile],
    t: int,
    n: int,
    m: int,
) -> str:
    """Generate a 3-panel pure-TikZ graphic comparing V_+, V_box, and V_occ at step t."""
    res = check_walk(walk, n, m, "box")
    assert res.valid, f"Walk invalid under box: {res}"

    v_box = visible_set(walk, t, n, m, "box")
    panels: list[tuple[VisibilityMode, str]] = [
        ("plus", r"(a) $V_t^{+} = \Bone{v_t}{1}$"),
        ("box", r"(b) $V_t^{\square} = \Binf{v_t}{1}$"),
        ("occ", r"(c) $V_t^{\mathrm{occ}}$ (corner occluded)"),
    ]

    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[scale=0.82, every node/.style={font=\footnotesize}]",
    ]

    spacing = n + 1.8
    for idx, (mode, subcap) in enumerate(panels):
        vis_t = visible_set(walk, t, n, m, mode)
        lo, hi = visible_interval(walk, t, vis_t)
        floors = {walk[s] for s in range(lo, hi + 1)}
        occluded = (v_box - vis_t) if mode == "occ" else set()

        lines.append(f"\\begin{{scope}}[xshift={idx * spacing:.2f}cm]")
        lines += draw_grid_tiles(n, m, lambda p: "grid/floor" if p in floors else "grid/wall")
        for gx, gy in sorted(vis_t):
            lines.append(
                f"  \\draw[grid/vis] ({gx+0.07:.2f},{gy+0.07:.2f}) rectangle ({gx+0.93:.2f},{gy+0.93:.2f});"
            )
        for gx, gy in sorted(occluded):
            lines.append(
                f"  \\draw[grid/occ] ({gx+0.07:.2f},{gy+0.07:.2f}) rectangle ({gx+0.93:.2f},{gy+0.93:.2f});"
            )
        local_seq = [walk[s] for s in range(lo, hi + 1)]
        lines.append(f"  \\draw[grid/path] {path_polyline(local_seq, 0.22)};")
        vx, vy = walk[t]
        lines.append(f"  \\node[grid/player] at ({vx+0.5:.2f},{vy+0.5:.2f}) {{}};")
        lines.append(f"  \\node[below] at ({n/2:.2f},-0.25) {{{subcap}}};")
        lines.append(r"\end{scope}")

    lines += render_legend([
        (r"\filldraw[grid/floor] (0,0) rectangle (0.36,0.36);", r"$\Floor$"),
        (r"\filldraw[grid/wall] (0,0) rectangle (0.36,0.36);", r"$\Wall$"),
        (
            r"\filldraw[grid/floor] (0,0) rectangle (0.36,0.36); "
            r"\draw[grid/vis] (0.03,0.03) rectangle (0.33,0.33);",
            r"Visible ($p \in V_t$)",
        ),
        (
            r"\filldraw[grid/wall] (0,0) rectangle (0.36,0.36); "
            r"\draw[grid/occ] (0.03,0.03) rectangle (0.33,0.33);",
            r"Occluded",
        ),
    ])
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_filmstrip(
    walk: Sequence[Tile],
    steps: Sequence[int],
    n: int,
    m: int,
    mode: VisibilityMode,
    highlight_tile: Tile | None = None,
    highlight_label: str = r"$p^\star$",
) -> str:
    """Generate a multi-panel pure-TikZ filmstrip showing C_t and V_t at selected steps."""
    res = check_walk(walk, n, m, mode)
    assert res.valid, f"Walk invalid under {mode}: {res}"

    letters = "abcdefghij"
    spacing = n + 1.2
    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[scale=0.62, every node/.style={font=\scriptsize}]",
    ]

    for idx, t in enumerate(steps):
        vis_t = visible_set(walk, t, n, m, mode)
        lo, hi = visible_interval(walk, t, vis_t)
        floors = {walk[s] for s in range(lo, hi + 1)}

        lines.append(f"\\begin{{scope}}[xshift={idx * spacing:.2f}cm]")
        lines += draw_grid_tiles(
            n,
            m,
            lambda p: "grid/fog" if p not in vis_t else ("grid/floor" if p in floors else "grid/wall"),
        )

        if lo > 0:
            trail_pts = " -- ".join(f"({x+0.5:.2f},{y+0.5:.2f})" for x, y in walk[: lo + 1])
            lines.append(f"  \\draw[grid/trail] {trail_pts};")

        for (x0, y0), (x1, y1) in boundary_segments(vis_t, inset=0.05):
            lines.append(f"  \\draw[grid/vis] ({x0:.2f},{y0:.2f}) -- ({x1:.2f},{y1:.2f});")

        if highlight_tile is not None:
            hx, hy = highlight_tile
            if highlight_tile not in vis_t:
                lines.append(
                    f"  \\draw[grid/revisit] ({hx+0.06:.2f},{hy+0.06:.2f}) rectangle ({hx+0.94:.2f},{hy+0.94:.2f});"
                )
            lines.append(
                f"  \\node[grid/highlight-label] at ({hx+0.96:.2f},{hy+0.96:.2f}) {{{highlight_label}}};"
            )

        local_seq = [walk[s] for s in range(lo, hi + 1)]
        if len(local_seq) >= 2:
            trim = 0.0 if t == len(walk) - 1 else 0.25
            lines.append(f"  \\draw[grid/path] {path_polyline(local_seq, trim)};")
        vx, vy = walk[t]
        lines.append(f"  \\node[grid/player] at ({vx+0.5:.2f},{vy+0.5:.2f}) {{}};")
        lines.append(
            f"  \\node[below] at ({n/2:.2f},-0.25) {{({letters[idx]}) $t={t}$, $v_{{{t}}}=({vx},{vy})$}};"
        )
        lines.append(r"\end{scope}")

    lines += render_legend([
        (r"\filldraw[grid/floor] (0,0) rectangle (0.36,0.36);", r"$\Floor$ (visible)"),
        (r"\filldraw[grid/wall] (0,0) rectangle (0.36,0.36);", r"$\Wall$ (visible)"),
        (r"\filldraw[grid/fog] (0,0) rectangle (0.36,0.36);", r"Outside $V_t$ (fog)"),
        (r"\draw[grid/vis] (0,0.02) rectangle (0.36,0.34);", r"Boundary of $V_t$"),
    ])
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_overlap_comparison(
    walk: Sequence[Tile],
    t: int,
    n: int,
    m: int,
) -> str:
    """Generate a 2-panel pure-TikZ graphic comparing V_t ∩ V_{t+1} for V_box vs V_+."""
    res = check_walk(walk, n, m, "box")
    assert res.valid, f"Walk invalid under box: {res}"

    panels: list[tuple[VisibilityMode, str]] = [
        ("box", r"(a) $\Vbox$: 6-tile overlap $\Vbox(v_t)\cap\Vbox(v_{t+1})$"),
        ("plus", r"(b) $\Vplus$: overlap is only $\{v_t, v_{t+1}\}$"),
    ]

    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[scale=0.80, every node/.style={font=\footnotesize}]",
    ]

    spacing = n + 3.0
    walk_set = set(walk)
    for idx, (mode, subcap) in enumerate(panels):
        v0 = visible_set(walk, t, n, m, mode)
        v1 = visible_set(walk, t + 1, n, m, mode)
        ov = v0 & v1

        lines.append(f"\\begin{{scope}}[xshift={idx * spacing:.2f}cm]")
        lines += draw_grid_tiles(n, m, lambda p: "grid/floor" if p in walk_set else "grid/wall")
        for gx, gy in sorted(ov):
            lines.append(
                f"  \\fill[grid/overlap, opacity=0.45] ({gx},{gy}) rectangle ({gx+1},{gy+1});"
            )
        for (x0, y0), (x1, y1) in boundary_segments(v0, inset=0.06):
            lines.append(f"  \\draw[grid/vis] ({x0:.2f},{y0:.2f}) -- ({x1:.2f},{y1:.2f});")
        for (x0, y0), (x1, y1) in boundary_segments(v1, inset=0.06):
            lines.append(f"  \\draw[grid/visnext] ({x0:.2f},{y0:.2f}) -- ({x1:.2f},{y1:.2f});")

        lines.append(f"  \\draw[grid/path] {path_polyline(walk, 0.25)};")
        vx0, vy0 = walk[t]
        vx1, vy1 = walk[t + 1]
        lines.append(
            f"  \\node[grid/player, label={{[blue!80!black, font=\\scriptsize, yshift=1pt]below:$v_t$}}] "
            f"at ({vx0+0.5:.2f},{vy0+0.5:.2f}) {{}};"
        )
        lines.append(
            f"  \\node[grid/playernext, label={{[green!55!black, font=\\scriptsize, yshift=1pt]below:$v_{{t+1}}$}}] "
            f"at ({vx1+0.5:.2f},{vy1+0.5:.2f}) {{}};"
        )
        lines.append(f"  \\node[below] at ({n/2:.2f},-0.35) {{{subcap}}};")
        lines.append(r"\end{scope}")

    lines += render_legend([
        (r"\draw[grid/vis] (0,0.18) -- (0.38,0.18);", r"Boundary of $V_t$"),
        (r"\draw[grid/visnext] (0,0.18) -- (0.38,0.18);", r"Boundary of $V_{t+1}$"),
        (
            r"\fill[grid/overlap, opacity=0.55] (0,0) rectangle (0.36,0.36); "
            r"\draw[black!60, thin] (0,0) rectangle (0.36,0.36);",
            r"Overlap $V_t \cap V_{t+1}$ (must not change)",
        ),
    ])
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_figure_eight(
    shared_state: tuple[Tile, Tile, Tile],
    alpha: Sequence[Tile],
    beta: Sequence[Tile],
    n: int,
    m: int,
    reconfig_tiles: Sequence[Tile],
) -> str:
    """Generate a 3-panel pure-TikZ graphic visualizing a G_N figure-eight (alpha, beta)."""
    for seq in (
        list(alpha) + list(alpha),
        list(alpha) + list(beta),
        list(beta) + list(alpha),
        list(beta) + list(beta),
    ):
        res = check_walk(seq, n, m, "box")
        assert res.valid, f"Figure-eight concatenation invalid: {res}"
    assert is_periodic_valid(alpha, n, m, "box").valid
    assert is_periodic_valid(beta, n, m, "box").valid

    shared_set = set(shared_state)
    reconfig_set = set(reconfig_tiles)

    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[scale=0.76, every node/.style={font=\footnotesize}]",
    ]

    panels: list[tuple[Sequence[Tile], str, str, str]] = [
        (alpha, "grid/cycleA", "grid/cycleA/line", rf"(a) Cycle $\alpha$ (length {len(alpha)})"),
        (beta, "grid/cycleB", "grid/cycleB/line", rf"(b) Cycle $\beta$ (length {len(beta)})"),
    ]
    spacing = n + 1.55

    for idx, (cyc, arrow_style, line_style, subcap) in enumerate(panels):
        cyc_set = set(cyc)
        lines.append(f"\\begin{{scope}}[xshift={idx * spacing:.2f}cm]")
        lines += draw_grid_tiles(
            n,
            m,
            lambda p: "grid/shared" if p in shared_set else ("grid/floor" if p in cyc_set else "grid/wall"),
        )
        for rx, ry in sorted(reconfig_set):
            lines.append(
                f"  \\draw[grid/revisit] ({rx+0.07:.2f},{ry+0.07:.2f}) rectangle ({rx+0.93:.2f},{ry+0.93:.2f});"
            )

        closed = list(cyc) + [cyc[0]]
        pts = [(x + 0.5, y + 0.5) for x, y in closed]
        for k in range(len(cyc)):
            x0, y0 = pts[k]
            x1, y1 = pts[k + 1]
            style = arrow_style if k in (0, 2, 4, len(cyc) - 1) else line_style
            lines.append(f"  \\draw[{style}] ({x0:.2f},{y0:.2f}) -- ({x1:.2f},{y1:.2f});")

        ax0, ay0 = shared_state[0]
        bx0, by0 = shared_state[2]
        lines.append(f"  \\node[grid/player] at ({ax0+0.5:.2f},{ay0+0.5:.2f}) {{}};")
        lines.append(f"  \\node[grid/branch] at ({bx0+0.5:.2f},{by0+0.5:.2f}) {{}};")
        lines.append(f"  \\node[below] at ({n/2:.2f},-0.28) {{{subcap}}};")
        lines.append(r"\end{scope}")

    x_c = 2 * spacing + 1.15
    s0, s1, s2 = shared_state
    lines += [
        f"\\begin{{scope}}[xshift={x_c:.2f}cm]",
        rf"  \node[grid/state, align=center] (q0) at (2.1, 2.0) {{$q_0$\\{{\scriptsize ${s0}\!\to\!{s1}\!\to\!{s2}$}}}};",
        rf"  \draw[grid/cycleA] (q0.north west) .. controls (-0.6, 4.1) and (-0.6, -0.1) .. (q0.south west) node[midway, left, font=\scriptsize, align=center] {{$\alpha$\\($|\alpha|={len(alpha)}$)}};",
        rf"  \draw[grid/cycleB] (q0.north east) .. controls (4.8, 4.1) and (4.8, -0.1) .. (q0.south east) node[midway, right, font=\scriptsize, align=center] {{$\beta$\\($|\beta|={len(beta)}$)}};",
        rf"  \node[below] at (2.1,-0.28) {{(c) Figure-eight in $\TransGraph{{{n}}}$}};",
        r"\end{scope}",
    ]

    rec_str = ", ".join(str(p) for p in reconfig_tiles)
    lines += render_legend([
        (r"\filldraw[grid/shared] (0,0) rectangle (0.36,0.36);", r"Shared state $q_0$"),
        (
            r"\filldraw[grid/floor] (0,0) rectangle (0.36,0.36); "
            r"\draw[grid/revisit] (0.03,0.03) rectangle (0.33,0.33);",
            rf"Reconfigured tiles ${rec_str}$",
        ),
        (r"\node[grid/player] at (0.18,0.18) {};", rf"Anchor ${shared_state[0]}$"),
        (r"\node[grid/branch] at (0.18,0.18) {};", rf"Branch ${shared_state[2]}$"),
    ])
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_tile_heatmap_panels(
    panels: Sequence[tuple[int, int, Mapping[Tile, float], str]],
    base_color: str = "blue!75!black",
    value_fmt: str = "{:.1f}",
    scale_percent: bool = True,
    scale: float = 0.72,
    legend_label: str = r"Relative intensity (normalized per grid to uniform $1/N^2$)",
) -> str:
    """Render side-by-side spatial heatmaps over G_{n,m} with numeric tile annotations.

    Each panel is `(n, m, tile_values, subcaption)`. Shading intensity scales smoothly
    relative to each panel's maximum so both small and large grids remain readable.
    """
    lines = [
        GENERATED_HEADER,
        rf"\begin{{tikzpicture}}[scale={scale:.2f}, every node/.style={{font=\scriptsize}}]",
    ]
    x_cursor = 0.0
    for idx, (n, m, values, subcap) in enumerate(panels):
        vals = [values.get((gx, gy), 0.0) for gx in range(n) for gy in range(m)]
        vmax = max(vals) if vals else 1.0
        if vmax <= 0.0:
            vmax = 1.0
        # Vertically align centers across differing grid heights
        max_h = max(p[1] for p in panels)
        y_off = 0.5 * (max_h - m)

        lines.append(f"\\begin{{scope}}[xshift={x_cursor:.2f}cm, yshift={y_off:.2f}cm]")
        for gx in range(n):
            for gy in range(m):
                v = values.get((gx, gy), 0.0)
                pct = int(round(5 + 78 * (v / vmax)))
                text_col = "white" if pct >= 54 else "black"
                disp = value_fmt.format(v * 100.0 if scale_percent else v)
                lines.append(
                    f"  \\filldraw[fill={base_color}!{pct}!white, draw=black!55, thin] "
                    f"({gx},{gy}) rectangle ({gx+1},{gy+1});"
                )
                lines.append(
                    f"  \\node[text={text_col}, font=\\tiny] at ({gx+0.5:.2f},{gy+0.5:.2f}) {{{disp}}};"
                )
        lines.append(f"  \\node[below, font=\\footnotesize] at ({n/2:.2f},{-0.22 - y_off:.2f}) {{{subcap}}};")
        lines.append(r"\end{scope}")
        x_cursor += n + 1.35

    # Compact colorbar legend below
    lines += render_legend([
        (rf"\filldraw[fill={base_color}!10!white, draw=black!55, thin] (0,0) rectangle (0.36,0.36);", r"Low"),
        (rf"\filldraw[fill={base_color}!45!white, draw=black!55, thin] (0,0) rectangle (0.36,0.36);", r"Medium"),
        (rf"\filldraw[fill={base_color}!82!white, draw=black!55, thin] (0,0) rectangle (0.36,0.36);", r"High"),
        (r"", legend_label),
    ], y_shift_pt=6, col_sep_pt=10)
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_z2_parry_diagram() -> str:
    """Render the exact 2-state Straight (S) / Turn (T) Parry Markov chain on Z^2."""
    import math

    p_same = math.sqrt(2.0) - 1.0
    p_switch = 2.0 - math.sqrt(2.0)
    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[every node/.style={font=\footnotesize}]",
        r"  \node[grid/state, minimum width=2.2cm, align=center] (S) at (0, 0) {\textbf{Straight ($\mathsf{S}$)}\\{\scriptsize $\pi_{\mathsf{S}} = \frac{1}{2}$}};",
        r"  \node[grid/state, draw=teal!75!black, fill=teal!8, minimum width=2.2cm, align=center] (T) at (6.0, 0) {\textbf{Turn ($\mathsf{T}$)}\\{\scriptsize $\pi_{\mathsf{T}} = \frac{1}{2}$}};",
        rf"  \draw[->, >=Stealth, plot/c1] (S) edge[loop left, looseness=6, out=150, in=210] node[left, align=right] {{$\sqrt{{2}}-1$\\($\approx {p_same:.3f}$)}} (S);",
        rf"  \draw[->, >=Stealth, plot/c2] (T) edge[loop right, looseness=6, out=30, in=330] node[right, align=left] {{$\sqrt{{2}}-1$\\($\approx {p_same:.3f}$)\\{{\scriptsize opposite turn}}}} (T);",
        rf"  \draw[->, >=Stealth, plot/c1] (S.north east) to[bend left=22] node[above] {{$2 - \sqrt{{2}} \approx {p_switch:.3f}$ ($\mathsf{{L}}$ or $\mathsf{{R}}$ equally, $\frac{{2-\sqrt{{2}}}}{{2}}$ each)}} (T.north west);",
        rf"  \draw[->, >=Stealth, plot/c2] (T.south west) to[bend left=22] node[below] {{$2 - \sqrt{{2}} \approx {p_switch:.3f}$ (straighten out)}} (S.south east);",
        r"\end{tikzpicture}",
    ]
    return "\n".join(lines) + "\n"


def render_zero_winding_cycle(cycle: Sequence[Tile], n: int = 5, m: int = 3) -> str:
    """Render a 2-panel figure of the G_{5,3} 16-step zero-winding cycle:
    (a) spatial figure-8 S-loop on G_{5,3} (with shared central spine),
    (b) exact cumulative winding profile W(k) in [-2, +2] over k = 0..16.
    """
    from src.metrics.observables import turn_of_triple

    assert is_periodic_valid(cycle, n, m, "box").valid
    L = len(cycle)
    ext = list(cycle) + [cycle[0], cycle[1]]
    w_prof = [0]
    acc = 0
    for k in range(L):
        acc += turn_of_triple(ext[k], ext[k + 1], ext[k + 2])
        w_prof.append(acc)
    assert w_prof[-1] == 0

    cyc_set = set(cycle)
    spine = {(2, 0), (2, 1), (2, 2)}
    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[every node/.style={font=\footnotesize}]",
        # Panel (a): spatial grid
        r"  \begin{scope}[scale=0.92]",
    ]
    lines += draw_grid_tiles(
        n,
        m,
        lambda p: "grid/shared" if p in spine else ("grid/floor" if p in cyc_set else "grid/wall"),
        indent="    ",
    )
    # Draw left CCW lobe (steps 0..4 and 13..15) in blue, right CW lobe (steps 5..12) in teal,
    # slightly offset along the shared central spine so both traversals are visible!
    pts: list[tuple[float, float]] = []
    for k, (x, y) in enumerate(list(cycle) + [cycle[0]]):
        ox = 0.0
        if (x, y) in spine:
            ox = -0.11 if k <= 5 else 0.11
        pts.append((x + 0.5 + ox, y + 0.5))

    for k in range(L):
        x0, y0 = pts[k]
        x1, y1 = pts[k + 1]
        is_cw = 5 <= k <= 12
        style = ("grid/cycleB" if k in (6, 8, 10) else "grid/cycleB/line") if is_cw else (
            "grid/cycleA" if k in (1, 3, 14) else "grid/cycleA/line"
        )
        lines.append(f"    \\draw[{style}] ({x0:.2f},{y0:.2f}) -- ({x1:.2f},{y1:.2f});")

    sx, sy = cycle[0]
    lines.append(f"    \\node[grid/player] at ({sx+0.5:.2f},{sy+0.5:.2f}) {{}};")
    lines.append(rf"    \node[below] at ({n/2:.2f},-0.30) {{(a) Symmetric S-loop in $\Grid{{5}}{{3}} \subseteq \SqGrid{{5}}$}};")
    lines.append(r"  \end{scope}")

    # Panel (b): winding profile W(k) over k = 0..16
    pw, ph = 5.6, 2.76
    x_off = n * 0.92 + 1.45
    lines.append(f"  \\begin{{scope}}[xshift={x_off:.2f}cm]")
    # Shaded [-2, +2] band
    lines.append(f"    \\fill[teal!8] (0,0) rectangle ({pw:.2f},{ph:.2f});")
    for wv in (-2, -1, 0, 1, 2):
        py = ((wv + 2) / 4.0) * ph
        style = "black!45, dashed, thin" if wv == 0 else "black!15, thin"
        lines.append(f"    \\draw[{style}] (0,{py:.3f}) -- ({pw:.2f},{py:.3f});")
        lines.append(f"    \\draw (0,{py:.3f}) -- (-0.08,{py:.3f}) node[left, font=\\scriptsize] {{{wv:+d}}};")
    for kv in (0, 4, 8, 12, 16):
        px = (kv / L) * pw
        lines.append(f"    \\draw[black!12, thin] ({px:.3f},0) -- ({px:.3f},{ph:.2f});")
        lines.append(f"    \\draw ({px:.3f},0) -- ({px:.3f},-0.08) node[below, font=\\scriptsize] {{{kv}}};")
    lines.append(f"    \\draw[->, >=Stealth, thick] (0,0) -- ({pw + 0.30:.2f},0) node[right, font=\\scriptsize] {{$k$}};")
    lines.append(f"    \\draw[->, >=Stealth, thick] (0,0) -- (0,{ph + 0.30:.2f}) node[above, font=\\scriptsize] {{$W(k)$}};")
    poly = " -- ".join(f"({(k/L)*pw:.3f},{((w+2)/4.0)*ph:.3f})" for k, w in enumerate(w_prof))
    lines.append(f"    \\draw[plot/c1] {poly};")
    for k, w in enumerate(w_prof):
        lines.append(f"    \\fill[blue!75!black] ({(k/L)*pw:.3f},{((w+2)/4.0)*ph:.3f}) circle (1.5pt);")
    lines.append(rf"    \node[below] at ({pw/2:.2f},-0.42) {{(b) Cumulative winding $W(k) \in [-2, +2]$}};")
    lines.append(r"  \end{scope}")

    lines += render_legend([
        (r"\draw[grid/cycleA/line] (0,0.18) -- (0.36,0.18);", r"CCW lobe ($\Delta W > 0$)"),
        (r"\draw[grid/cycleB/line] (0,0.18) -- (0.36,0.18);", r"CW lobe ($\Delta W < 0$)"),
        (r"\filldraw[grid/shared] (0,0) rectangle (0.36,0.36);", r"Shared vertical spine"),
        (r"\node[grid/player] at (0.18,0.18) {};", r"Start $(0,1)$"),
    ], y_shift_pt=6)
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_uniform_cascade_diagram() -> str:
    """Render a 2-panel pure-TikZ diagram of the Corner Domino Cascade proof:
    (a) Even grid G_4 (m=2): left/right cascades collide on edge (2,1)--(2,2).
    (b) Odd grid G_5 (m=2): left/right cascades block tile (2,2) on three sides.
    """
    def _draw_x(x: float, y: float, col: str = "red!75!black") -> str:
        r = 0.105
        return (
            f"    \\draw[{col}, line width=1.15pt] ({x-r:.2f},{y-r:.2f}) -- ({x+r:.2f},{y+r:.2f}) "
            f"({x-r:.2f},{y+r:.2f}) -- ({x+r:.2f},{y-r:.2f});"
        )

    def _edge_mid(a: Tile, b: Tile) -> tuple[float, float]:
        return ((a[0] + b[0]) / 2.0 + 0.5, (a[1] + b[1]) / 2.0 + 0.5)

    def _corner_arc(a: Tile, mid: Tile, b: Tile, style: str, offset: tuple[float, float] = (0.0, 0.0)) -> str:
        ox, oy = offset
        return (
            f"    \\draw[{style}, rounded corners=5pt] "
            f"({a[0]+0.5+ox:.2f},{a[1]+0.5+oy:.2f}) -- ({mid[0]+0.5+ox:.2f},{mid[1]+0.5+oy:.2f}) -- ({b[0]+0.5+ox:.2f},{b[1]+0.5+oy:.2f});"
        )

    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[scale=0.88, every node/.style={font=\footnotesize}]",
    ]

    # --- Panel (a): Even grid G_4 ---
    lines.append(r"  \begin{scope}[xshift=0cm, yshift=0.5cm]")
    left_corners_4 = {(0, 0), (1, 1)}
    right_corners_4 = {(3, 0), (2, 1)}
    lines += draw_grid_tiles(
        4,
        4,
        lambda p: "fill=blue!10, draw=black!55, thin"
        if p in left_corners_4
        else ("fill=teal!12, draw=black!55, thin" if p in right_corners_4 else "grid/floor"),
        indent="    ",
    )
    # Saturated corner turns from bottom-left (blue) and bottom-right (teal)
    lines.append(_corner_arc((0, 1), (0, 0), (1, 0), "blue!75!black, line width=1.4pt"))
    lines.append(_corner_arc((1, 2), (1, 1), (2, 1), "blue!75!black, line width=1.4pt", offset=(0.0, 0.07)))
    lines.append(_corner_arc((2, 0), (3, 0), (3, 1), "teal!75!black, line width=1.4pt"))
    lines.append(_corner_arc((1, 1), (2, 1), (2, 2), "teal!75!black, line width=1.4pt", offset=(0.0, -0.07)))

    # Blocked edges (T = 0)
    for a, b in [((1, 0), (1, 1)), ((0, 1), (1, 1)), ((2, 0), (2, 1)), ((3, 1), (2, 1)), ((1, 2), (2, 2))]:
        mx, my = _edge_mid(a, b)
        lines.append(_draw_x(mx, my))

    # Collision highlight on edge (2,1)--(2,2) with clean callout above grid
    cx, cy = _edge_mid((2, 1), (2, 2))
    lines.append(f"    \\filldraw[fill=orange!25, draw=red!80!black, line width=1.1pt] ({cx:.2f},{cy:.2f}) circle (0.22);")
    lines.append(_draw_x(cx, cy, "red!80!black"))
    lines.append(r"    \draw[red!80!black, ->, >=Stealth, thin] (2.50,4.28) node[above, font=\scriptsize] {$T=0$ vs.\ $T=\bar{\pi}$} -- (2.50,2.26);")
    lines.append(r"    \node[below] at (2.00,-0.32) {(a) Even $\SqGrid{4}$: collision on $(2,1)\text{--}(2,2)$};")
    lines.append(r"  \end{scope}")

    # --- Panel (b): Odd grid G_5 ---
    lines.append(r"  \begin{scope}[xshift=6.8cm, yshift=0cm]")
    left_corners_5 = {(0, 0), (1, 1)}
    right_corners_5 = {(4, 0), (3, 1)}
    trapped = (2, 2)
    lines += draw_grid_tiles(
        5,
        5,
        lambda p: "fill=red!18, draw=red!75!black, line width=1.0pt"
        if p == trapped
        else (
            "fill=blue!10, draw=black!55, thin"
            if p in left_corners_5
            else ("fill=teal!12, draw=black!55, thin" if p in right_corners_5 else "grid/floor")
        ),
        indent="    ",
    )
    lines.append(_corner_arc((0, 1), (0, 0), (1, 0), "blue!75!black, line width=1.4pt"))
    lines.append(_corner_arc((1, 2), (1, 1), (2, 1), "blue!75!black, line width=1.4pt"))
    lines.append(_corner_arc((3, 0), (4, 0), (4, 1), "teal!75!black, line width=1.4pt"))
    lines.append(_corner_arc((2, 1), (3, 1), (3, 2), "teal!75!black, line width=1.4pt"))

    # Blocked edges (T = 0)
    for a, b in [
        ((1, 0), (1, 1)), ((0, 1), (1, 1)),
        ((3, 0), (3, 1)), ((4, 1), (3, 1)),
        ((1, 2), (2, 2)), ((2, 1), (2, 2)), ((3, 2), (2, 2)),
    ]:
        mx, my = _edge_mid(a, b)
        lines.append(_draw_x(mx, my))

    # Only North exit available at (2,2)
    lines.append(r"    \node[red!80!black, font=\tiny] at (2.50,2.52) {$(2,2)$};")
    lines.append(r"    \draw[black!55, dashed, ->, >=Stealth, thick] (2.50,2.78) -- (2.50,3.48);")
    lines.append(r"    \node[below] at (2.50,-0.32) {(b) Odd $\SqGrid{5}$: $(2,2)$ blocked on 3 sides};")
    lines.append(r"  \end{scope}")

    lines += render_legend([
        (r"\draw[blue!75!black, line width=1.4pt] (0,0.18) -- (0.36,0.18);", r"Left cascade $\mathcal{L}(k)$ ($T=\bar{\pi}$)"),
        (r"\draw[teal!75!black, line width=1.4pt] (0,0.18) -- (0.36,0.18);", r"Right cascade $\mathcal{R}(k)$ ($T=\bar{\pi}$)"),
        (r"\draw[red!75!black, line width=1.15pt] (0.07,0.07) -- (0.29,0.29) (0.07,0.29) -- (0.29,0.07);", r"Blocked edge ($T=0$, U-turn)"),
    ], y_shift_pt=8)
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_no_uturn_and_automaton() -> str:
    """Render a 3-panel pure-TikZ diagram for Paper 1 Section 3.2:
    (a) Forbidden 3-step U-turn inside V_box(v_t) (violates (C2): d_1(v_t, v_{t+3}) = 1),
    (b) Allowed 3-step continuations (d_1(u, z) = 3 > 1) vs forbidden U-turn,
    (c) Sliding-window state transition q = (u, v, w) -> q' = (v, w, z) in G_N.
    """
    uturn = [(1, 1), (2, 1), (2, 2), (1, 2)]
    assert not check_walk(uturn, 3, 3, "box").valid
    assert check_walk(uturn[:3], 3, 3, "box").valid

    base_q = [(0, 0), (1, 0), (1, 1)]
    assert check_walk(base_q + [(2, 1)], 3, 3, "box").valid
    assert check_walk(base_q + [(1, 2)], 3, 3, "box").valid
    assert not check_walk(base_q + [(0, 1)], 3, 3, "box").valid

    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[scale=0.82, every node/.style={font=\footnotesize}]",
    ]

    # --- Panel (a): Forbidden 3-step U-turn inside V_box(v_t) ---
    vis_a = visible_set(uturn, 0, 3, 3, "box")
    lines.append(r"  \begin{scope}[xshift=0cm]")
    lines += draw_grid_tiles(
        3,
        3,
        lambda p: "fill=red!14, draw=black!65, thin"
        if p == (1, 2)
        else ("grid/floor" if p in set(uturn[:3]) else "grid/wall"),
        indent="    ",
    )
    for (x0, y0), (x1, y1) in boundary_segments(vis_a, inset=0.05):
        lines.append(f"    \\draw[grid/vis] ({x0:.2f},{y0:.2f}) -- ({x1:.2f},{y1:.2f});")
    lines.append(f"    \\draw[grid/path] {path_polyline(uturn[:3], 0.12)};")
    lines.append(r"    \draw[->, >=Stealth, red!75!black, dashed, line width=1.15pt] (2.42,2.50) -- (1.62,2.50);")
    # Red conflict bar between v_t=(1,1) and v_{t+3}=(1,2)
    lines.append(r"    \draw[red!80!black, line width=1.5pt] (1.30,2.00) -- (1.70,2.00);")
    lines.append(r"    \draw[red!80!black, line width=1.2pt] (1.40,1.90) -- (1.60,2.10) (1.40,2.10) -- (1.60,1.90);")
    lines.append(r"    \node[grid/player] at (1.50,1.50) {};")
    lines.append(r"    \node[below, font=\tiny, blue!80!black] at (1.50,1.42) {$v_t$};")
    lines.append(r"    \node[font=\tiny, black] at (2.50,1.22) {$v_{t+1}$};")
    lines.append(r"    \node[font=\tiny, black] at (2.50,2.78) {$v_{t+2}$};")
    lines.append(r"    \node[font=\tiny, red!80!black] at (1.50,2.76) {$v_{t+3}$};")
    lines.append(r"    \node[below, align=center] at (1.50,-0.28) {(a) Forbidden U-turn\\{\scriptsize $\done{v_t}{v_{t+3}}=1$ in $\Vbox(v_t)$}};")
    lines.append(r"  \end{scope}")

    # --- Panel (b): Valid continuations vs forbidden U-turn from q = (u, v, w) ---
    lines.append(r"  \begin{scope}[xshift=5.35cm]")
    lines += draw_grid_tiles(
        3,
        3,
        lambda p: "grid/shared"
        if p in set(base_q)
        else (
            "fill=teal!12, draw=teal!75!black, thin"
            if p in {(2, 1), (1, 2)}
            else ("fill=red!12, draw=red!75!black, thin" if p == (0, 1) else "grid/wall")
        ),
        indent="    ",
    )
    lines.append(f"    \\draw[grid/cycleA] {path_polyline(base_q, 0.10)};")
    lines.append(r"    \draw[->, >=Stealth, teal!75!black, line width=1.2pt] (1.60,1.50) -- (2.38,1.50);")
    lines.append(r"    \draw[->, >=Stealth, teal!75!black, line width=1.2pt] (1.50,1.60) -- (1.50,2.38);")
    lines.append(r"    \draw[->, >=Stealth, red!75!black, dashed, line width=1.1pt] (1.40,1.50) -- (0.64,1.50);")
    lines.append(r"    \draw[red!80!black, line width=1.2pt] (0.40,1.40) -- (0.60,1.60) (0.40,1.60) -- (0.60,1.40);")
    lines.append(r"    \node[font=\scriptsize, blue!80!black] at (0.50,0.26) {$u$};")
    lines.append(r"    \node[font=\scriptsize, blue!80!black] at (1.50,0.26) {$v$};")
    lines.append(r"    \node[font=\scriptsize, blue!80!black] at (1.76,1.24) {$w$};")
    lines.append(r"    \node[font=\scriptsize, teal!75!black] at (2.50,1.76) {$z_1$};")
    lines.append(r"    \node[font=\scriptsize, teal!75!black] at (1.50,2.74) {$z_2$};")
    lines.append(r"    \node[below, align=center] at (1.50,-0.28) {(b) Next step $z$ from $(u,v,w)$\\{\scriptsize $\done{u}{z_i}=3$ ok; $\times$ forbidden}};")
    lines.append(r"  \end{scope}")

    # --- Panel (c): Sliding-window transition in G_N ---
    lines.append(r"  \begin{scope}[xshift=10.35cm]")
    lines.append(r"    \node[grid/state, minimum width=2.7cm, align=center] (q1) at (2.15, 2.35) {$q = (u,\,\mathbf{v},\,\mathbf{w})$};")
    lines.append(r"    \node[grid/state, draw=teal!75!black, fill=teal!8, minimum width=2.7cm, align=center] (q2) at (2.15, 0.65) {$q' = (\mathbf{v},\,\mathbf{w},\,z)$};")
    lines.append(r"    \draw[->, >=Stealth, thick, black!80] (q1.south) -- node[right, font=\scriptsize, align=left] {shift by $1$ tile\\$\done{u}{z} > 1$, $z \neq v$} (q2.north);")
    lines.append(r"    \node[below, align=center] at (2.15,-0.28) {(c) Edge $q \to q'$ in $\TransGraph{N}$\\{\scriptsize order-$3$ SFT sliding window}};")
    lines.append(r"  \end{scope}")

    lines += render_legend([
        (r"\filldraw[grid/shared] (0,0) rectangle (0.36,0.36);", r"Current state $q=(u,v,w)$"),
        (r"\filldraw[fill=teal!12, draw=teal!75!black, thin] (0,0) rectangle (0.36,0.36);", r"Valid $z$ ($\done{u}{z}=3$)"),
        (r"\filldraw[fill=red!12, draw=red!75!black, thin] (0,0) rectangle (0.36,0.36);", r"Forbidden U-turn ($\done{u}{z}=1$)"),
    ], y_shift_pt=8)
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_small_grids_g2_g3() -> str:
    """Render a 3-panel pure-TikZ diagram for Paper 1 Section 3.4 (Theorem trichotomy):
    (a) G_2: forced 3-step U-turn at L = 3 (L_max = 2),
    (b) G_3: turning inward to (1,1) hits a forced dead end at L = 4,
    (c) G_3: unique static perimeter 8-cycle around central pillar (1,1).
    """
    g2_walk = [(0, 0), (1, 0), (1, 1), (0, 1)]
    assert check_walk(g2_walk[:3], 2, 2, "box").valid
    assert not check_walk(g2_walk, 2, 2, "box").valid

    g3_inward = [(0, 0), (1, 0), (1, 1), (2, 1), (2, 2)]
    assert check_walk(g3_inward, 3, 3, "box").valid
    assert not check_walk(g3_inward + [(1, 2)], 3, 3, "box").valid

    g3_cyc = [(0, 0), (1, 0), (2, 0), (2, 1), (2, 2), (1, 2), (0, 2), (0, 1)]
    assert is_periodic_valid(g3_cyc, 3, 3, "box").valid

    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[scale=0.86, every node/.style={font=\footnotesize}]",
    ]

    # --- Panel (a): G_2 forced U-turn ---
    lines.append(r"  \begin{scope}[xshift=0cm, yshift=0.5cm]")
    lines += draw_grid_tiles(
        2,
        2,
        lambda p: "fill=red!14, draw=red!75!black, thin" if p == (0, 1) else "grid/floor",
        indent="    ",
    )
    lines.append(f"    \\draw[grid/path] {path_polyline(g2_walk[:3], 0.10)};")
    lines.append(r"    \draw[->, >=Stealth, red!75!black, dashed, line width=1.15pt] (1.42,1.50) -- (0.62,1.50);")
    lines.append(r"    \draw[red!80!black, line width=1.2pt] (0.40,0.90) -- (0.60,1.10) (0.40,1.10) -- (0.60,0.90);")
    lines.append(r"    \node[grid/player] at (0.50,0.50) {};")
    lines.append(r"    \node[font=\tiny, blue!80!black] at (0.28,0.22) {$v_0$};")
    lines.append(r"    \node[font=\tiny, red!80!black] at (0.50,1.76) {$v_3$};")
    lines.append(r"    \node[below, align=center] at (1.00,-0.78) {(a) $\SqGrid{2}$: forced U-turn\\{\scriptsize $L_{\max}=2$, $\lambda_2=0$}};")
    lines.append(r"  \end{scope}")

    # --- Panel (b): G_3 inward dead end ---
    lines.append(r"  \begin{scope}[xshift=4.35cm]")
    lines += draw_grid_tiles(
        3,
        3,
        lambda p: "fill=red!14, draw=red!75!black, thin"
        if p == (1, 2)
        else ("grid/floor" if p in set(g3_inward) else "grid/wall"),
        indent="    ",
    )
    lines.append(f"    \\draw[grid/path] {path_polyline(g3_inward, 0.10)};")
    lines.append(r"    \draw[->, >=Stealth, red!75!black, dashed, line width=1.15pt] (2.42,2.50) -- (1.62,2.50);")
    lines.append(r"    \draw[red!80!black, line width=1.2pt] (1.40,1.90) -- (1.60,2.10) (1.40,2.10) -- (1.60,1.90);")
    lines.append(r"    \node[grid/player] at (0.50,0.50) {};")
    lines.append(r"    \node[font=\tiny, black] at (1.26,1.26) {$v_2$};")
    lines.append(r"    \node[font=\tiny, red!80!black] at (1.50,2.76) {$v_5$};")
    lines.append(r"    \node[below, align=center] at (1.50,-0.28) {(b) $\SqGrid{3}$: inward turn\\{\scriptsize dead end at $L=4$ ($\done{v_2}{v_5}=1$)}};")
    lines.append(r"  \end{scope}")

    # --- Panel (c): G_3 unique static perimeter 8-cycle ---
    lines.append(r"  \begin{scope}[xshift=9.90cm]")
    lines += draw_grid_tiles(
        3,
        3,
        lambda p: "grid/wall" if p == (1, 1) else "grid/floor",
        indent="    ",
    )
    closed = g3_cyc + [g3_cyc[0]]
    pts = [(x + 0.5, y + 0.5) for x, y in closed]
    for k in range(len(g3_cyc)):
        x0, y0 = pts[k]
        x1, y1 = pts[k + 1]
        style = "grid/cycleA" if k in (0, 2, 4, 6) else "grid/cycleA/line"
        lines.append(f"    \\draw[{style}] ({x0:.2f},{y0:.2f}) -- ({x1:.2f},{y1:.2f});")
    lines.append(r"    \node[grid/player] at (0.50,0.50) {};")
    lines.append(r"    \node[font=\tiny, white] at (1.50,1.50) {$\Wall$};")
    lines.append(r"    \node[below, align=center] at (1.50,-0.28) {(c) $\SqGrid{3}$: static $8$-cycle\\{\scriptsize $|\ValidWalks{\Vbox}{3}{L}|=2$ ($L\ge 5$)}};")
    lines.append(r"  \end{scope}")

    lines += render_legend([
        (r"\node[grid/player] at (0.18,0.18) {};", r"Anchor $v_0=(0,0)$"),
        (r"\draw[grid/cycleA] (0,0.18) -- (0.36,0.18);", r"Valid periodic corridor"),
        (r"\draw[->, >=Stealth, red!75!black, dashed, line width=1.1pt] (0,0.18) -- (0.36,0.18);", r"Forced U-turn (blocked)"),
    ], y_shift_pt=8)
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_egocentric_turns_and_horizon() -> str:
    """Render a 2-panel pure-TikZ diagram for Paper 2 Sections 2.1-2.2:
    (a) Egocentric turns after an L-turn: S and R valid, LL forbidden (d_1 = 1),
    (b) Sharp revisit horizon on the G_3 8-cycle: gaps 2..6 have d_1 > 1; gap 7 hits d_1 = 1; gap 8 revisits.
    """
    from src.metrics.observables import turn_of_triple

    prefix = [(0, 1), (1, 1), (1, 2)]
    assert turn_of_triple(*prefix) == 1
    assert turn_of_triple(prefix[1], prefix[2], (1, 3)) == 0
    assert turn_of_triple(prefix[1], prefix[2], (2, 2)) == -1
    assert turn_of_triple(prefix[1], prefix[2], (0, 2)) == 1
    assert check_walk(prefix + [(1, 3)], 3, 4, "box").valid
    assert check_walk(prefix + [(2, 2)], 3, 4, "box").valid
    assert not check_walk(prefix + [(0, 2)], 3, 4, "box").valid

    cyc8 = [(0, 0), (1, 0), (2, 0), (2, 1), (2, 2), (1, 2), (0, 2), (0, 1)]
    assert is_periodic_valid(cyc8, 3, 3, "box").valid

    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[scale=0.86, every node/.style={font=\footnotesize}]",
    ]

    # --- Panel (a): Egocentric turns after L ---
    lines.append(r"  \begin{scope}[xshift=0cm]")
    lines += draw_grid_tiles(
        3,
        4,
        lambda p: "grid/shared"
        if p in set(prefix)
        else (
            "fill=teal!12, draw=teal!75!black, thin"
            if p in {(1, 3), (2, 2)}
            else ("fill=red!14, draw=red!75!black, thin" if p == (0, 2) else "grid/wall")
        ),
        indent="    ",
    )
    lines.append(f"    \\draw[grid/cycleA] {path_polyline(prefix, 0.10)};")
    # Allowed S -> (1,3) and R -> (2,2)
    lines.append(r"    \draw[->, >=Stealth, teal!75!black, line width=1.25pt] (1.50,2.58) -- (1.50,3.38);")
    lines.append(r"    \draw[->, >=Stealth, teal!75!black, line width=1.25pt] (1.58,2.50) -- (2.38,2.50);")
    # Forbidden L -> (0,2)
    lines.append(r"    \draw[->, >=Stealth, red!75!black, dashed, line width=1.15pt] (1.42,2.50) -- (0.64,2.50);")
    lines.append(r"    \draw[red!80!black, line width=1.2pt] (0.40,1.90) -- (0.60,2.10) (0.40,2.10) -- (0.60,1.90);")
    lines.append(r"    \node[font=\scriptsize, blue!80!black] at (0.50,1.22) {$a$};")
    lines.append(r"    \node[font=\scriptsize, blue!80!black] at (1.50,1.22) {$b$ ($\mathsf{L}$)};")
    lines.append(r"    \node[font=\scriptsize, blue!80!black] at (1.78,2.24) {$c$};")
    lines.append(r"    \node[font=\scriptsize, teal!75!black] at (1.50,3.74) {$\mathsf{S}$ (ok)};")
    lines.append(r"    \node[font=\scriptsize, teal!75!black] at (2.50,2.78) {$\mathsf{R}$ (ok)};")
    lines.append(r"    \node[font=\scriptsize, red!80!black] at (0.50,2.76) {$\mathsf{LL}$ ($\times$)};")
    lines.append(r"    \node[below, align=center] at (1.50,-0.28) {(a) Egocentric turns after $\mathsf{L}$\\{\scriptsize $\mathsf{S},\mathsf{R}$ valid; $\mathsf{LL}$ forbidden ($\done{a}{d}=1$)}};")
    lines.append(r"  \end{scope}")

    # --- Panel (b): Sharp revisit horizon on the 8-cycle ---
    lines.append(r"  \begin{scope}[xshift=7.35cm, yshift=0.5cm]")
    lines += draw_grid_tiles(
        3,
        3,
        lambda p: "grid/wall"
        if p == (1, 1)
        else (
            "fill=orange!18, draw=orange!85!black, line width=1.0pt"
            if p == (0, 1)
            else ("grid/shared" if p == (0, 0) else "grid/floor")
        ),
        indent="    ",
    )
    pts8 = [(x + 0.5, y + 0.5) for x, y in cyc8]
    for k in range(7):
        x0, y0 = pts8[k]
        x1, y1 = pts8[k + 1]
        style = "grid/cycleA" if k in (0, 2, 4, 6) else "grid/cycleA/line"
        lines.append(f"    \\draw[{style}] ({x0:.2f},{y0:.2f}) -- ({x1:.2f},{y1:.2f});")
    # Return step v_7 -> v_8 = v_0 highlighted in orange
    lines.append(r"    \draw[->, >=Stealth, orange!85!black, line width=1.35pt] (0.50,1.40) -- (0.50,0.62);")
    # Step index labels placed cleanly in corners of each tile
    label_offsets = [
        (0.50, 0.24, r"$v_0{=}v_8$"),
        (1.50, 0.24, r"$v_1$"),
        (2.50, 0.24, r"$v_2$"),
        (2.74, 1.50, r"$v_3$"),
        (2.50, 2.76, r"$v_4$"),
        (1.50, 2.76, r"$v_5$"),
        (0.50, 2.76, r"$v_6$"),
        (0.24, 1.50, r"$v_7$"),
    ]
    for lx, ly, lbl in label_offsets:
        lines.append(f"    \\node[font=\\tiny, black!85] at ({lx:.2f},{ly:.2f}) {{{lbl}}};")
    lines.append(r"    \draw[orange!85!black, ->, >=Stealth, thin] (3.30,1.02) node[right, font=\scriptsize, align=left] {gap $7$: $\done{v_0}{v_7}=1$\\gap $8$: $v_8 = v_0$} -- (0.72,1.02);")
    lines.append(r"    \node[below, align=center] at (1.80,-0.78) {(b) Sharp horizon on the $8$-cycle\\{\scriptsize gap $\le 6$: $\done{v_0}{v_j}>1$; gap $7$: $\done{v_0}{v_7}=1$}};")
    lines.append(r"  \end{scope}")

    lines += render_legend([
        (r"\draw[->, >=Stealth, teal!75!black, line width=1.2pt] (0,0.18) -- (0.36,0.18);", r"Allowed turn ($\mathsf{S},\mathsf{R}$)"),
        (r"\draw[->, >=Stealth, red!75!black, dashed, line width=1.1pt] (0,0.18) -- (0.36,0.18);", r"Forbidden $\mathsf{LL}$"),
        (r"\draw[->, >=Stealth, orange!85!black, line width=1.3pt] (0,0.18) -- (0.36,0.18);", r"Sharp gap-$8$ revisit"),
    ], y_shift_pt=8)
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_bounded_winding_product() -> str:
    """Render a clean conceptual pure-TikZ schematic of the layered product automaton
    G_N^{(W_max)} (illustrated for W_max = 2) for Paper 2 Section 4.2.
    """
    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[every node/.style={font=\footnotesize}]",
    ]
    # Five horizontal layers for w = +2, +1, 0, -1, -2
    layer_y = {2: 3.6, 1: 2.7, 0: 1.8, -1: 0.9, -2: 0.0}
    layer_labels = {
        2: r"$w = +2$ ($+180^\circ$)",
        1: r"$w = +1$ ($+90^\circ$)",
        0: r"$w = 0$ ($0^\circ$)",
        -1: r"$w = -1$ ($-90^\circ$)",
        -2: r"$w = -2$ ($-180^\circ$)",
    }
    x_left, x_right = 0.0, 5.2
    for w, y in layer_y.items():
        bg = "teal!7" if w in (2, -2) else ("blue!4" if w == 0 else "gray!5")
        lines.append(f"  \\fill[{bg}, rounded corners=2pt] (-0.85,{y-0.33:.2f}) rectangle (6.20,{y+0.33:.2f});")
        lines.append(f"  \\node[left, font=\\scriptsize, black!80] at (-0.95,{y:.2f}) {{{layer_labels[w]}}};")

    # Boundary cap bars at +W_max and -W_max
    lines.append(r"  \draw[red!70!black, dashed, line width=0.9pt] (-0.85,4.02) -- (6.20,4.02) node[right, font=\scriptsize, red!75!black] {upper cap $+W_{\max}$};")
    lines.append(r"  \draw[red!70!black, dashed, line width=0.9pt] (-0.85,-0.42) -- (6.20,-0.42) node[right, font=\scriptsize, red!75!black] {lower cap $-W_{\max}$};")

    # Nodes on left column (q, w) and right column (q', w')
    for w, y in layer_y.items():
        w_str = f"{w:+d}" if w != 0 else "0"
        lines.append(
            f"  \\node[grid/state, minimum width=1.45cm, inner sep=2.5pt, font=\\scriptsize] (L{w+2}) at ({x_left:.2f},{y:.2f}) {{$(q,{w_str})$}};"
        )
        lines.append(
            f"  \\node[grid/state, draw=teal!75!black, fill=teal!8, minimum width=1.50cm, inner sep=2.5pt, font=\\scriptsize] (R{w+2}) at ({x_right:.2f},{y:.2f}) {{$(q',{w_str})$}};"
        )

    # Interior transitions from (q, 0): L -> +1, S -> 0, R -> -1
    lines.append(r"  \draw[->, >=Stealth, plot/c1] (L2.east) -- node[above, sloped, font=\scriptsize, pos=0.45] {$\mathsf{L}$ ($\tau=+1$)} (R3.west);")
    lines.append(r"  \draw[->, >=Stealth, black!75, line width=1.1pt] (L2.east) -- node[above, font=\scriptsize, pos=0.68] {$\mathsf{S}$ ($\tau=0$)} (R2.west);")
    lines.append(r"  \draw[->, >=Stealth, plot/c2] (L2.east) -- node[below, sloped, font=\scriptsize, pos=0.45] {$\mathsf{R}$ ($\tau=-1$)} (R1.west);")

    # Upper boundary transitions from (q, +2): S -> +2, R -> +1, pruned L -> +3
    lines.append(r"  \draw[->, >=Stealth, black!75, line width=1.0pt] (L4.east) -- node[above, font=\scriptsize, pos=0.50] {$\mathsf{S}$} (R4.west);")
    lines.append(r"  \draw[->, >=Stealth, plot/c2] (L4.east) -- node[below, sloped, font=\scriptsize, pos=0.26] {$\mathsf{R}$} (R3.west);")
    lines.append(r"  \draw[->, >=Stealth, red!75!black, dashed, line width=1.1pt] (L4.north east) -- (2.15,4.28) node[above right, font=\scriptsize, red!75!black] {pruned $\mathsf{L}$ ($w'=+3 > W_{\max}$)};")
    lines.append(r"  \draw[red!80!black, line width=1.15pt] (2.06,4.19) -- (2.24,4.37) (2.06,4.37) -- (2.24,4.19);")

    # Lower boundary transitions from (q, -2): S -> -2, L -> -1, pruned R -> -3
    lines.append(r"  \draw[->, >=Stealth, black!75, line width=1.0pt] (L0.east) -- node[below, font=\scriptsize, pos=0.50] {$\mathsf{S}$} (R0.west);")
    lines.append(r"  \draw[->, >=Stealth, plot/c1] (L0.east) -- node[above, sloped, font=\scriptsize, pos=0.26] {$\mathsf{L}$} (R1.west);")
    lines.append(r"  \draw[->, >=Stealth, red!75!black, dashed, line width=1.1pt] (L0.south east) -- (2.15,-0.68) node[below right, font=\scriptsize, red!75!black] {pruned $\mathsf{R}$ ($w'=-3 < -W_{\max}$)};")
    lines.append(r"  \draw[red!80!black, line width=1.15pt] (2.06,-0.77) -- (2.24,-0.59) (2.06,-0.59) -- (2.24,-0.77);")

    # Pipeline callout on the right
    lines.append(
        r"  \node[draw=black!45, fill=black!2, rounded corners=3pt, align=left, font=\scriptsize, inner sep=5pt] at (8.25, 1.80) "
        r"{\textbf{Generator pipeline}\\[3pt]1.\ Prune $|w'| > W_{\max}$\\2.\ Extract dominant SCC\\3.\ Compute Parry $(P, \pi)$\\[3pt]$\Rightarrow O(1)$/step, $0$ dead ends,\\$\phantom{\Rightarrow\;}$ $|W(k)| \le W_{\max}$ forever};"
    )
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"
