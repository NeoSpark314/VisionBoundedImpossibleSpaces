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
        ("plus", r"(a) $\Vplus(v_t) = \Bone{v_t}{1}$"),
        ("box", r"(b) $\Vbox(v_t) = \Binf{v_t}{1}$"),
        ("occ", r"(c) $\Vocc(v_t)$ (corner occluded)"),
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
