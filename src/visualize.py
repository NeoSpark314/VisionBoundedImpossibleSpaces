"""Zero-dependency 2D & 3D SVG visualizer for vision-bounded corridor walks.

Generates:
1. 2D filmstrip SVGs showing C_t and V_t across selected steps of a walk.
2. 3D isometric spacetime (x, y, t) SVGs showing how a 2D self-crossing walk
   unfolds into a non-intersecting 3D curve over logical time t.
"""

from __future__ import annotations

from pathlib import Path
from typing import Sequence

from model import Tile, VisibilityMode, visible_interval, visible_set


def render_3d_spacetime_svg(
    walk: Sequence[Tile],
    n: int,
    out_path: Path,
    title: str = "3D Spacetime Trajectory (x, y, t)",
) -> None:
    """Render an isometric 3D spacetime plot (x, y, t) of a walk on G_n to SVG."""
    L = len(walk) - 1
    width, height = 560, 520
    ox, oy = 280.0, 445.0
    sx, sy, st = 46.0, 26.0, 24.0

    def proj(x: float, y: float, t: float) -> tuple[float, float]:
        # Standard isometric projection: x right-up, y left-up, t straight up
        px = ox + (x - y) * sx
        py = oy - (x + y) * sy - t * st
        return px, py

    lines: list[str] = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
        '<rect width="100%" height="100%" fill="#ffffff"/>',
        f'<text x="{width/2}" y="26" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="bold" fill="#1a1a1a">{title}</text>',
    ]

    # Base grid (t = 0)
    for i in range(n + 1):
        x1, y1 = proj(i - 0.5, -0.5, 0)
        x2, y2 = proj(i - 0.5, n - 0.5, 0)
        lines.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="#d0d4dc" stroke-width="1"/>')
        x1, y1 = proj(-0.5, i - 0.5, 0)
        x2, y2 = proj(n - 0.5, i - 0.5, 0)
        lines.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="#d0d4dc" stroke-width="1"/>')

    # Vertical t-axis at origin
    ax0, ay0 = proj(-0.5, -0.5, 0)
    ax1, ay1 = proj(-0.5, -0.5, L + 0.8)
    lines.append(f'<line x1="{ax0:.1f}" y1="{ay0:.1f}" x2="{ax1:.1f}" y2="{ay1:.1f}" stroke="#666" stroke-width="1.2" stroke-dasharray="4,3"/>')
    lines.append(f'<text x="{ax1 - 12:.1f}" y="{ay1 + 4:.1f}" font-family="sans-serif" font-size="12" fill="#444">t</text>')

    # 2D shadow on t = 0 plane
    shadow_pts = " ".join(f"{proj(x, y, 0)[0]:.1f},{proj(x, y, 0)[1]:.1f}" for x, y in walk)
    lines.append(f'<polyline points="{shadow_pts}" fill="none" stroke="#b0b8c8" stroke-width="2.2" stroke-dasharray="5,4"/>')

    # Vertical drop lines for revisited physical tiles
    first_seen: dict[Tile, int] = {}
    for t, tile in enumerate(walk):
        if tile in first_seen:
            t0 = first_seen[tile]
            px0, py0 = proj(tile[0], tile[1], t0)
            px1, py1 = proj(tile[0], tile[1], t)
            lines.append(
                f'<line x1="{px0:.1f}" y1="{py0:.1f}" x2="{px1:.1f}" y2="{py1:.1f}" '
                f'stroke="#e67e22" stroke-width="2" stroke-dasharray="3,3"/>'
            )
            lines.append(
                f'<text x="{px1 + 10:.1f}" y="{(py0+py1)/2:.1f}" font-family="sans-serif" '
                f'font-size="11" fill="#d35400">revisit {tile} (t={t0}→{t})</text>'
            )
        else:
            first_seen[tile] = t

    # 3D trajectory polyline
    pts_3d = " ".join(f"{proj(x, y, t)[0]:.1f},{proj(x, y, t)[1]:.1f}" for t, (x, y) in enumerate(walk))
    lines.append(f'<polyline points="{pts_3d}" fill="none" stroke="#1f5aa6" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>')

    # Nodes with step labels
    for t, (x, y) in enumerate(walk):
        px, py = proj(x, y, t)
        fill = "#e67e22" if walk.count((x, y)) > 1 else "#1f5aa6"
        lines.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="4.5" fill="{fill}" stroke="#fff" stroke-width="1.2"/>')
        if t in (0, 1, 6, 10, L):
            lines.append(
                f'<text x="{px + 8:.1f}" y="{py + 4:.1f}" font-family="sans-serif" '
                f'font-size="11" fill="#222">t={t} {walk[t]}</text>'
            )

    lines.append("</svg>")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(lines), encoding="utf-8")


def render_filmstrip_svg(
    walk: Sequence[Tile],
    steps: Sequence[int],
    n: int,
    mode: VisibilityMode,
    out_path: Path,
) -> None:
    """Render a horizontal 2D filmstrip SVG for selected steps of `walk` on G_n."""
    cell = 34
    pad = 24
    panel_w = n * cell
    width = pad + len(steps) * (panel_w + pad)
    height = n * cell + 72

    lines: list[str] = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
        '<rect width="100%" height="100%" fill="#ffffff"/>',
    ]

    for idx, t in enumerate(steps):
        ox = pad + idx * (panel_w + pad)
        oy = 20
        vis_t = visible_set(walk, t, n, n, mode)
        lo, hi = visible_interval(walk, t, vis_t)
        floors = {walk[s] for s in range(lo, hi + 1)}

        for gx in range(n):
            for gy in range(n):
                # Flip y so (0,0) is bottom-left
                rx = ox + gx * cell
                ry = oy + (n - 1 - gy) * cell
                p = (gx, gy)
                if p not in vis_t:
                    fill = "#e6e8ed"
                elif p in floors:
                    fill = "#ffffff"
                else:
                    fill = "#7d8590"
                stroke = "#1f5aa6" if p in vis_t else "#b8bec8"
                sw = 1.6 if p in vis_t else 0.8
                lines.append(
                    f'<rect x="{rx}" y="{ry}" width="{cell}" height="{cell}" '
                    f'fill="{fill}" stroke="{stroke}" stroke-width="{sw}"/>'
                )

        # Draw local corridor path inside I_t
        local_pts = " ".join(
            f"{ox + walk[s][0]*cell + cell/2:.1f},{oy + (n - 1 - walk[s][1])*cell + cell/2:.1f}"
            for s in range(lo, hi + 1)
        )
        lines.append(f'<polyline points="{local_pts}" fill="none" stroke="#111" stroke-width="2.2"/>')

        # Player dot
        vx, vy = walk[t]
        px = ox + vx * cell + cell / 2
        py = oy + (n - 1 - vy) * cell + cell / 2
        lines.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="5" fill="#1f5aa6"/>')

        # Label
        lines.append(
            f'<text x="{ox + panel_w/2:.1f}" y="{oy + n*cell + 22}" text-anchor="middle" '
            f'font-family="sans-serif" font-size="12" fill="#222">t={t}, v={walk[t]}</text>'
        )

    lines.append("</svg>")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    fig2_walk = [
        (0, 0), (1, 0), (2, 0), (3, 0),
        (3, 1), (3, 2), (3, 3), (2, 3),
        (1, 3), (1, 2), (1, 1), (1, 0),
    ]
    out_dir = Path("paper/figures/generated")
    render_3d_spacetime_svg(
        fig2_walk,
        n=4,
        out_path=out_dir / "g4_self_crossing_3d.svg",
        title="Self-Crossing V_box Walk on G_4 in 3D Spacetime (x, y, t)",
    )
    render_filmstrip_svg(
        fig2_walk,
        steps=[1, 6, 10, 11],
        n=4,
        mode="box",
        out_path=out_dir / "g4_self_crossing_filmstrip.svg",
    )
    print(f"Generated SVGs in {out_dir}")
