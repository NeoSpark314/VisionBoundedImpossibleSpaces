"""Reusable quantitative pure-TikZ chart engine (`Axes2D`) for Papers 1 and 2.

Supports:
- Linear and log10 y-axes with automatic ticks & light gridlines
- Multi-series line plots, trajectories W(t), and Pareto trade-off frontiers
- Grouped bar charts / histograms
- Auto-centered TikZ \\matrix legends using shared styles in `docs/shared/tikz_styles.tex`
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Sequence

from src.plotting.primitives import GENERATED_HEADER, render_legend


@dataclass(frozen=True)
class Series2D:
    label: str
    xs: Sequence[float]
    ys: Sequence[float]
    style: str = "plot/c1"
    mark: bool = False
    mark_every: int = 1
    end_label: str | None = None
    end_offset: tuple[float, float] = (0.12, 0.0)


def _nice_ticks(lo: float, hi: float, approx: int = 5) -> list[float]:
    if hi <= lo:
        return [lo]
    span = hi - lo
    raw_step = span / max(1, approx)
    exp = math.floor(math.log10(raw_step))
    mag = 10.0**exp
    norm = raw_step / mag
    if norm <= 1.0:
        step = 1.0 * mag
    elif norm <= 2.0:
        step = 2.0 * mag
    elif norm <= 2.5:
        step = 2.5 * mag
    elif norm <= 5.0:
        step = 5.0 * mag
    else:
        step = 10.0 * mag

    start = math.ceil(lo / step - 1e-9) * step
    ticks: list[float] = []
    val = start
    while val <= hi + 1e-9 * step:
        ticks.append(0.0 if abs(val) < 1e-12 else round(val, 10))
        val += step
    return ticks


def _fmt_tick(v: float) -> str:
    if abs(v - round(v)) < 1e-9:
        return str(int(round(v)))
    return f"{v:.3g}"


def render_xy_chart(
    series: Sequence[Series2D],
    xlabel: str,
    ylabel: str,
    width: float = 11.0,
    height: float = 5.4,
    xlim: tuple[float, float] | None = None,
    ylim: tuple[float, float] | None = None,
    xticks: Sequence[float] | None = None,
    yticks: Sequence[float] | None = None,
    y_log10: bool = False,
    show_zero_line: bool = False,
    show_legend: bool = True,
    annotations: Sequence[str] = (),
    bg_annotations: Sequence[str] = (),
    xlabel_below: bool = True,
) -> str:
    """Render a clean pure-TikZ 2D line / scatter / Pareto chart."""
    all_x = [x for s in series for x in s.xs]
    all_y = [y for s in series for y in s.ys if (not y_log10 or y > 0)]
    x0, x1 = xlim if xlim is not None else (min(all_x), max(all_x))
    if y_log10:
        y_lo_exp = int(math.floor(math.log10(min(all_y)))) if ylim is None else int(ylim[0])
        y_hi_exp = int(math.ceil(math.log10(max(all_y)))) if ylim is None else int(ylim[1])
        y0, y1 = float(y_lo_exp), float(y_hi_exp)
    else:
        if ylim is not None:
            y0, y1 = ylim
        else:
            pad = 0.08 * max(1e-9, max(all_y) - min(all_y))
            y0, y1 = min(all_y) - pad, max(all_y) + pad

    def tx(x: float) -> float:
        return ((x - x0) / max(1e-12, x1 - x0)) * width

    def ty(y: float) -> float:
        yv = math.log10(y) if y_log10 else y
        return ((yv - y0) / max(1e-12, y1 - y0)) * height

    xt = list(xticks) if xticks is not None else _nice_ticks(x0, x1, approx=6)
    yt = list(range(int(y0), int(y1) + 1)) if y_log10 else (list(yticks) if yticks is not None else _nice_ticks(y0, y1, approx=5))

    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[every node/.style={font=\footnotesize}]",
    ]
    # Background annotations (drawn behind gridlines and curves)
    for ann in bg_annotations:
        lines.append(f"  {ann}")

    # Light gridlines aligned exactly to ticks
    for xv in xt:
        px = tx(xv)
        lines.append(f"  \\draw[black!12, thin] ({px:.4f},0) -- ({px:.4f},{height:.4f});")
    for yv in yt:
        py = ty(10.0**yv if y_log10 else yv)
        lines.append(f"  \\draw[black!12, thin] (0,{py:.4f}) -- ({width:.4f},{py:.4f});")

    if show_zero_line and not y_log10 and y0 < 0.0 < y1:
        py0 = ty(0.0)
        lines.append(f"  \\draw[black!45, dashed, thin] (0,{py0:.4f}) -- ({width:.4f},{py0:.4f});")

    # Axes
    if xlabel_below:
        lines.append(f"  \\draw[->, >=Stealth, thick] (0,0) -- ({width + 0.30:.2f},0);")
        lines.append(f"  \\node[below=15pt] at ({width / 2:.4f},0) {{{xlabel}}};")
    else:
        lines.append(f"  \\draw[->, >=Stealth, thick] (0,0) -- ({width + 0.35:.2f},0) node[right] {{{xlabel}}};")
    lines.append(f"  \\draw[->, >=Stealth, thick] (0,0) -- (0,{height + 0.35:.2f}) node[above] {{{ylabel}}};")

    for xv in xt:
        px = tx(xv)
        lines.append(f"  \\draw ({px:.4f},0) -- ({px:.4f},-0.10) node[below] {{{_fmt_tick(xv)}}};")
    for yv in yt:
        py = ty(10.0**yv if y_log10 else yv)
        lbl = ("1" if yv == 0 else rf"$10^{{{int(yv)}}}$") if y_log10 else _fmt_tick(yv)
        lines.append(f"  \\draw (0,{py:.4f}) -- (-0.10,{py:.4f}) node[left] {{{lbl}}};")

    # Plot series (clipped to plot box)
    lines.append(r"  \begin{scope}")
    lines.append(f"    \\clip (-0.05,-0.05) rectangle ({width + 0.05:.4f},{height + 0.05:.4f});")
    for s in series:
        pts = [
            (tx(x), ty(y))
            for x, y in zip(s.xs, s.ys)
            if (not y_log10 or y > 0)
        ]
        if len(pts) >= 2:
            poly = " -- ".join(f"({px:.4f},{py:.4f})" for px, py in pts)
            lines.append(f"    \\draw[{s.style}] {poly};")
        if s.mark:
            for k, (px, py) in enumerate(pts):
                if k % max(1, s.mark_every) == 0 or k == len(pts) - 1:
                    lines.append(f"    \\fill[{s.style}, solid] ({px:.4f},{py:.4f}) circle (1.7pt);")
    lines.append(r"  \end{scope}")

    # Optional end labels (outside clip)
    for s in series:
        if s.end_label:
            pts = [(tx(x), ty(y)) for x, y in zip(s.xs, s.ys) if (not y_log10 or y > 0)]
            if pts:
                px, py = pts[-1]
                ox, oy = s.end_offset
                lines.append(
                    f"  \\node[{s.style}, draw=none, right, font=\\scriptsize] "
                    f"at ({px + ox:.4f},{py + oy:.4f}) {{{s.end_label}}};"
                )

    for ann in annotations:
        lines.append(f"  {ann}")

    if show_legend:
        legend_items = [
            (f"\\draw[{s.style}] (0,0.18) -- (0.38,0.18);", s.label)
            for s in series
            if s.label
        ]
        if legend_items:
            lines += render_legend(legend_items, y_shift_pt=8)

    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_growth_comparison(
    series: Sequence[tuple[int, Sequence[int], float, str]],
    max_len: int,
) -> str:
    """Generate Paper 1 Figure 5: semilog plot of |W_{V_box}(N, L)| vs L across N."""
    plot_w = 11.2
    plot_h = 5.6
    max_val = max(max(c for c in counts[: max_len + 1] if c > 0) for _, counts, _, _ in series)
    y_max_exp = int(math.ceil(math.log10(max_val)))

    def tx(L: int) -> float:
        return (L / max_len) * plot_w

    def ty(val: int) -> float:
        return (math.log10(val) / y_max_exp) * plot_h

    chart_series: list[Series2D] = []
    annotations: list[str] = []
    for n, counts, lam, style in series:
        pts = [(L, counts[L]) for L in range(max_len + 1) if counts[L] > 0]
        xs = [float(L) for L, _ in pts]
        ys = [float(c) for _, c in pts]
        col = style.split(",")[0].strip()
        chart_series.append(
            Series2D(
                label="",
                xs=xs,
                ys=ys,
                style=f"{style}, line width=1.25pt",
                mark=True,
                mark_every=1 if len(pts) <= 5 else 5,
            )
        )
        last_L, last_c = pts[-1]
        if n == 2:
            annotations.append(
                f"\\draw[{col}, thin, densely dotted] ({tx(last_L):.4f},{ty(last_c):.4f}) -- ({tx(last_L)+0.55:.4f},{ty(last_c)+1.15:.4f});"
            )
            annotations.append(
                f"\\node[{col}, above, font=\\scriptsize] at ({tx(last_L)+0.60:.4f},{ty(last_c)+1.15:.4f}) "
                f"{{$\\SqGrid{{2}}$ ($L_{{\\max}}=2$)}};"
            )
        elif n == 3:
            annotations.append(
                f"\\node[{col}, right, font=\\scriptsize] at ({tx(last_L)+0.12:.4f},{ty(last_c)+0.24:.4f}) "
                f"{{$\\SqGrid{{3}}$ ($\\lambda_3 = 1$, const.\\ $2$)}};"
            )
        else:
            annotations.append(
                f"\\node[{col}, right, font=\\scriptsize] at ({tx(last_L)+0.12:.4f},{ty(last_c):.4f}) "
                f"{{$\\SqGrid{{{n}}}$ ($\\lambda_{{{n}}} \\approx {lam:.4f}$)}};"
            )

    return render_xy_chart(
        series=chart_series,
        xlabel=r"Walk length $L$",
        ylabel=r"$|\ValidWalks{\Vbox}{N}{L}|$ (log scale)",
        width=plot_w,
        height=plot_h,
        xlim=(0.0, float(max_len)),
        ylim=(0.0, float(y_max_exp)),
        xticks=[float(L) for L in range(0, max_len + 1, 5)],
        y_log10=True,
        show_legend=False,
        annotations=annotations,
        xlabel_below=False,
    )


def render_grouped_bars(
    categories: Sequence[str],
    groups: Sequence[tuple[str, Sequence[float], str]],
    xlabel: str,
    ylabel: str,
    width: float = 10.8,
    height: float = 4.8,
    ymax: float | None = None,
) -> str:
    """Render a clean pure-TikZ grouped bar chart / histogram."""
    n_cat = len(categories)
    n_grp = len(groups)
    all_vals = [v for _, vals, _ in groups for v in vals]
    y_hi = ymax if ymax is not None else max(all_vals) * 1.15
    yt = _nice_ticks(0.0, y_hi, approx=5)
    y_hi = max(y_hi, yt[-1])

    def ty(v: float) -> float:
        return (v / max(1e-12, y_hi)) * height

    slot_w = width / max(1, n_cat)
    bar_w = (slot_w * 0.72) / max(1, n_grp)

    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[every node/.style={font=\footnotesize}]",
    ]
    for yv in yt:
        py = ty(yv)
        lines.append(f"  \\draw[black!12, thin] (0,{py:.4f}) -- ({width:.4f},{py:.4f});")
    lines.append(f"  \\draw[->, >=Stealth, thick] (0,0) -- ({width + 0.30:.2f},0);")
    lines.append(f"  \\node[below=15pt] at ({width / 2:.4f},0) {{{xlabel}}};")
    lines.append(f"  \\draw[->, >=Stealth, thick] (0,0) -- (0,{height + 0.35:.2f}) node[above] {{{ylabel}}};")
    for yv in yt:
        py = ty(yv)
        lines.append(f"  \\draw (0,{py:.4f}) -- (-0.10,{py:.4f}) node[left] {{{_fmt_tick(yv)}}};")

    for c_idx, cat_lbl in enumerate(categories):
        cx = (c_idx + 0.5) * slot_w
        start_x = cx - 0.5 * n_grp * bar_w
        for g_idx, (_, vals, fill_style) in enumerate(groups):
            bx0 = start_x + g_idx * bar_w
            bx1 = bx0 + bar_w * 0.90
            bh = ty(vals[c_idx])
            lines.append(
                f"  \\filldraw[{fill_style}] ({bx0:.4f},0) rectangle ({bx1:.4f},{bh:.4f});"
            )
        lines.append(f"  \\node[below] at ({cx:.4f},-0.08) {{{cat_lbl}}};")

    lines += render_legend([
        (f"\\filldraw[{fill_style}] (0,0) rectangle (0.36,0.36);", g_lbl)
        for g_lbl, _, fill_style in groups
    ], y_shift_pt=10)
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"
