"""Pure-TikZ spatial illustrations for Paper 3 (`03_floorplans`).

Every spatial walk, spur, branching tree, and rigid multi-tile room diagram is
verified against `src.floorplans.model.check_floorplan` before emitting TikZ.
"""

from __future__ import annotations

from src.core.model import Tile, d1
from src.floorplans.model import (
    FloorPlan,
    build_room_with_corridors,
    check_floorplan,
    graft_spur,
    room_tiles,
)
from src.plotting.primitives import (
    GENERATED_HEADER,
    boundary_segments,
    draw_grid_tiles,
    path_polyline,
    render_legend,
)


def _draw_x(x: float, y: float, col: str = "red!80!black", r: float = 0.105, indent: str = "    ") -> str:
    return (
        f"{indent}\\draw[{col}, line width=1.2pt] ({x-r:.2f},{y-r:.2f}) -- ({x+r:.2f},{y+r:.2f}) "
        f"({x-r:.2f},{y+r:.2f}) -- ({x+r:.2f},{y-r:.2f});"
    )


def render_universal_collapse_diagram() -> str:
    """Paper 3 Figure 1: Visual proof of Universal r=1 Floor-Plan Collapse:
    (a) Every tile in V_box(phi(x)) cap V_box(phi(y)) satisfies d_1(phi(x), p)<=1 or d_1(phi(y), p)<=1.
    (b) An occluded corner p in V_box(phi(x)) \\ V_occ(phi(x)) forces every neighbor y in N_H(x)
        into the opposite quadrant, giving d_inf(phi(y), p) = 2 > 1.
    """
    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[scale=0.86, every node/.style={font=\footnotesize}]",
    ]

    # --- Panel (a): 2x3 overlap split into B_1(x,1) cap ov and B_1(y,1) cap ov ---
    lines.append(r"  \begin{scope}[xshift=0cm]")
    x_zone = {(1, 0), (1, 1), (1, 2)}
    y_zone = {(2, 0), (2, 1), (2, 2)}
    lines += draw_grid_tiles(
        4,
        3,
        lambda p: "fill=blue!12, draw=black!55, thin"
        if p in x_zone
        else ("fill=teal!14, draw=black!55, thin" if p in y_zone else "grid/fog"),
        indent="    ",
    )
    v_x = {(gx, gy) for gx in range(3) for gy in range(3)}
    v_y = {(gx, gy) for gx in range(1, 4) for gy in range(3)}
    for (x0, y0), (x1, y1) in boundary_segments(v_x, inset=0.05):
        lines.append(f"    \\draw[grid/vis] ({x0:.2f},{y0:.2f}) -- ({x1:.2f},{y1:.2f});")
    for (x0, y0), (x1, y1) in boundary_segments(v_y, inset=0.05):
        lines.append(f"    \\draw[grid/visnext] ({x0:.2f},{y0:.2f}) -- ({x1:.2f},{y1:.2f});")
    lines.append(r"    \draw[thick, black] (1.50,1.50) -- (2.50,1.50);")
    lines.append(r"    \node[grid/player] at (1.50,1.50) {};")
    lines.append(r"    \node[grid/playernext] at (2.50,1.50) {};")
    lines.append(r"    \node[font=\tiny, blue!80!black] at (1.50,1.22) {$\phi(x)$};")
    lines.append(r"    \node[font=\tiny, green!50!black] at (2.50,1.22) {$\phi(y)$};")
    lines.append(r"    \node[font=\tiny, blue!80!black] at (1.50,2.50) {$d_1{\le}1$};")
    lines.append(r"    \node[font=\tiny, teal!75!black] at (2.50,2.50) {$d_1{\le}1$};")
    lines.append(r"    \node[below, align=center] at (2.00,-0.28) {(a) Overlap split for $xy \in E_H$\\{\scriptsize every $p \in V_x \cap V_y$ touches $\phi(x)$ or $\phi(y)$}};")
    lines.append(r"  \end{scope}")

    # --- Panel (b): Occluded corner forces all H-neighbors away ---
    lines.append(r"  \begin{scope}[xshift=6.55cm]")
    walls_b = {(2, 1), (1, 2)}
    allowed_nbrs = {(0, 1), (1, 0)}
    lines += draw_grid_tiles(
        3,
        3,
        lambda p: "grid/wall"
        if p in walls_b
        else ("fill=teal!12, draw=teal!75!black, thin" if p in allowed_nbrs else ("grid/floor" if p == (1, 1) else "grid/fog")),
        indent="    ",
    )
    lines.append(r"    \draw[grid/occ] (2.06,2.06) rectangle (2.94,2.94);")
    for (x0, y0), (x1, y1) in boundary_segments({(gx, gy) for gx in range(3) for gy in range(3)}, inset=0.05):
        lines.append(f"    \\draw[grid/vis] ({x0:.2f},{y0:.2f}) -- ({x1:.2f},{y1:.2f});")
    lines.append(r"    \draw[->, >=Stealth, teal!75!black, line width=1.15pt] (1.42,1.50) -- (0.62,1.50);")
    lines.append(r"    \draw[->, >=Stealth, teal!75!black, line width=1.15pt] (1.50,1.42) -- (1.50,0.62);")
    lines.append(r"    \node[grid/player] at (1.50,1.50) {};")
    lines.append(r"    \node[font=\tiny, blue!80!black] at (1.72,1.28) {$\phi(x)$};")
    lines.append(r"    \node[font=\tiny, red!80!black] at (2.50,2.50) {$p$};")
    lines.append(r"    \node[font=\tiny, teal!75!black] at (0.50,1.76) {$y_1$};")
    lines.append(r"    \node[font=\tiny, teal!75!black] at (1.50,0.24) {$y_2$};")
    lines.append(r"    \node[below, align=center] at (1.50,-0.28) {(b) Occluded corner $p \notin V_x^{\mathrm{occ}}$\\{\scriptsize all $y \in N_H(x)$ satisfy $\dinf{\phi(y)}{p}=2$}};")
    lines.append(r"  \end{scope}")

    lines += render_legend([
        (r"\filldraw[fill=blue!12, draw=black!55, thin] (0,0) rectangle (0.36,0.36);", r"$d_1(\phi(x),p)\le 1$"),
        (r"\filldraw[fill=teal!14, draw=black!55, thin] (0,0) rectangle (0.36,0.36);", r"$d_1(\phi(y),p)\le 1$ / allowed $N_H(x)$"),
        (r"\filldraw[grid/wall] (0,0) rectangle (0.36,0.36); \draw[grid/occ] (0.03,0.03) rectangle (0.33,0.33);", r"Occluded corner $p$"),
    ], y_shift_pt=8)
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_spurs_and_trees_diagram() -> str:
    """Paper 3 Figure 2: Dead-end spurs across local rule, G_4 max depth 2, and G_5 deep spur:
    (a) 1-tile alcove rule on a 5-tile backbone: d_1(u_1, v_{t+-2}) > 1 allowed vs blocked.
    (b) Exact max-depth-2 spur witness on G_4 (3rd step blocked).
    (c) Deep spur (depth 5) grafted onto a valid G_5 corridor backbone.
    """
    # (a) 5-tile backbone in G_{4,3}: ((0,1),(1,1),(2,1),(2,2),(3,2)) at t=1 (v_0=(1,1))
    bb_a = [(0, 1), (1, 1), (2, 1), (2, 2), (3, 2)]
    assert check_floorplan(graft_spur(bb_a, 1, [(1, 0)], 4, 3), "box").valid
    assert not check_floorplan(graft_spur(bb_a, 1, [(1, 2)], 4, 3), "box").valid

    # (b) Exact G_4 max depth 2 spur witness
    bb_b = [(0, 1), (1, 1), (2, 1), (2, 2), (2, 3)]
    spur_b = [(3, 1), (3, 0)]
    assert check_floorplan(graft_spur(bb_b, 2, spur_b, 4, 4), "box").valid
    assert not check_floorplan(graft_spur(bb_b, 2, spur_b + [(2, 0)], 4, 4), "box").valid

    # (c) Deep spur on G_5 escaping junction sight: backbone along bottom row + spur looping top
    bb_c = [(0, 0), (1, 0), (2, 0), (3, 0), (4, 0), (4, 1), (4, 2)]
    spur_c = [(2, 1), (2, 2), (1, 2), (0, 2), (0, 3), (0, 4)]
    assert check_floorplan(graft_spur(bb_c, 2, spur_c, 5, 5), "box").valid

    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[scale=0.72, every node/.style={font=\footnotesize}]",
    ]

    # --- Panel (a): 1-tile alcove rule ---
    lines.append(r"  \begin{scope}[xshift=0cm, yshift=1.0cm]")
    lines += draw_grid_tiles(
        4,
        3,
        lambda p: "grid/floor"
        if p in set(bb_a)
        else ("fill=teal!14, draw=teal!75!black, thin" if p == (1, 0) else ("fill=red!14, draw=red!75!black, thin" if p == (1, 2) else "grid/wall")),
        indent="    ",
    )
    lines.append(f"    \\draw[grid/cycleA] {path_polyline(bb_a, 0.10)};")
    lines.append(r"    \draw[->, >=Stealth, teal!75!black, line width=1.2pt] (1.50,1.40) -- (1.50,0.62);")
    lines.append(r"    \draw[->, >=Stealth, red!75!black, dashed, line width=1.1pt] (1.50,1.60) -- (1.50,2.38);")
    lines.append(_draw_x(2.00, 2.50))
    lines.append(r"    \node[grid/branch] at (1.50,1.50) {};")
    lines.append(r"    \node[font=\tiny, teal!75!black] at (1.50,0.26) {$u_1$};")
    lines.append(r"    \node[font=\tiny, red!80!black] at (1.50,2.76) {$\times$};")
    lines.append(r"    \node[below, align=center] at (2.00,-1.32) {(a) $1$-tile alcove rule\\{\scriptsize $\done{u_1}{v_{t\pm 2}} > 1$}};")
    lines.append(r"  \end{scope}")

    # --- Panel (b): G_4 max depth 2 spur ---
    lines.append(r"  \begin{scope}[xshift=5.35cm, yshift=0.5cm]")
    lines += draw_grid_tiles(
        4,
        4,
        lambda p: "fill=teal!12, draw=teal!75!black, thin"
        if p in set(spur_b)
        else ("fill=red!14, draw=red!75!black, thin" if p == (2, 0) else ("grid/floor" if p in set(bb_b) else "grid/wall")),
        indent="    ",
    )
    lines.append(f"    \\draw[grid/cycleA] {path_polyline(bb_b, 0.10)};")
    lines.append(f"    \\draw[grid/cycleB] {path_polyline([(2, 1)] + spur_b, 0.10)};")
    lines.append(r"    \draw[->, >=Stealth, red!75!black, dashed, line width=1.1pt] (3.40,0.50) -- (2.62,0.50);")
    lines.append(_draw_x(2.50, 1.00))
    lines.append(r"    \node[grid/branch] at (2.50,1.50) {};")
    lines.append(r"    \node[below, align=center] at (2.00,-0.82) {(b) $\SqGrid{4}$: max depth $2$\\{\scriptsize 3rd step hits U-turn}};")
    lines.append(r"  \end{scope}")

    # --- Panel (c): G_5 deep spur ---
    lines.append(r"  \begin{scope}[xshift=10.85cm, yshift=0cm]")
    lines += draw_grid_tiles(
        5,
        5,
        lambda p: "fill=teal!12, draw=teal!75!black, thin"
        if p in set(spur_c)
        else ("grid/floor" if p in set(bb_c) else "grid/wall"),
        indent="    ",
    )
    lines.append(f"    \\draw[grid/cycleA] {path_polyline(bb_c, 0.10)};")
    lines.append(f"    \\draw[grid/cycleB] {path_polyline([(2, 0)] + spur_c, 0.10)};")
    lines.append(r"    \node[grid/branch] at (2.50,0.50) {};")
    lines.append(r"    \node[below, align=center] at (2.50,-0.32) {(c) $\SqGrid{5}$: deep spur ($k \to \infty$)\\{\scriptsize escapes junction sight}};")
    lines.append(r"  \end{scope}")

    lines += render_legend([
        (r"\draw[grid/cycleA] (0,0.18) -- (0.36,0.18);", r"Backbone corridor"),
        (r"\draw[grid/cycleB] (0,0.18) -- (0.36,0.18);", r"Valid dead-end spur"),
        (r"\node[grid/branch] at (0.18,0.18) {};", r"Junction $v_t$"),
        (r"\draw[->, >=Stealth, red!75!black, dashed, line width=1.1pt] (0,0.18) -- (0.36,0.18);", r"Blocked U-turn"),
    ], y_shift_pt=8)
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_binary_tree_diagram() -> str:
    """Paper 3 Figure 3:
    (a) Why strict every-step binary branching fails on all of Z^2 (stem forced straight).
    (b) Verified persistent binary tree junction on G_{5,3} subseteq G_5.
    """
    # (a) T-junction on 3x4: center (1,1), bar (0,1)--(1,1)--(2,1), stem (1,2)
    pos_a = [(0, 1), (1, 1), (2, 1), (1, 2), (1, 3)]
    edges_a = [(0, 1), (1, 2), (1, 3), (3, 4)]
    assert check_floorplan(FloorPlan.from_graph(3, 4, pos_a, edges_a), "box").valid
    assert not check_floorplan(FloorPlan.from_graph(3, 4, pos_a[:4] + [(0, 2)], [(0, 1), (1, 2), (1, 3), (3, 4)]), "box").valid
    assert not check_floorplan(FloorPlan.from_graph(3, 4, pos_a[:4] + [(2, 2)], [(0, 1), (1, 2), (1, 3), (3, 4)]), "box").valid

    # (b) Verified binary tree T-junction on G_{5,3}:
    # incoming along central spine (2,0)->(2,1)->(2,2), splitting West (1,2)->(0,2)->(0,1)->(0,0)
    # and East (3,2)->(4,2)->(4,1)->(4,0)!
    pos_b = [
        (2, 0), (2, 1), (2, 2),       # 0, 1, 2: shared central spine
        (1, 2), (0, 2), (0, 1), (0, 0),  # 3, 4, 5, 6: West branch (CCW lobe)
        (3, 2), (4, 2), (4, 1), (4, 0),  # 7, 8, 9, 10: East branch (CW lobe)
    ]
    edges_b = [
        (0, 1), (1, 2),
        (2, 3), (3, 4), (4, 5), (5, 6),
        (2, 7), (7, 8), (8, 9), (9, 10),
    ]
    assert check_floorplan(FloorPlan.from_graph(5, 3, pos_b, edges_b), "box").valid

    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[scale=0.84, every node/.style={font=\footnotesize}]",
    ]

    # --- Panel (a): Stem forced straight at every T-junction ---
    lines.append(r"  \begin{scope}[xshift=0cm]")
    lines += draw_grid_tiles(
        3,
        4,
        lambda p: "grid/shared"
        if p in {(0, 1), (1, 1), (2, 1), (1, 2)}
        else ("fill=teal!14, draw=teal!75!black, thin" if p == (1, 3) else ("fill=red!14, draw=red!75!black, thin" if p in {(0, 2), (2, 2)} else "grid/wall")),
        indent="    ",
    )
    lines.append(r"    \draw[grid/cycleA/line] (0.50,1.50) -- (2.50,1.50);")
    lines.append(r"    \draw[grid/cycleA] (1.50,1.50) -- (1.50,2.42);")
    lines.append(r"    \draw[->, >=Stealth, teal!75!black, line width=1.25pt] (1.50,2.58) -- (1.50,3.38);")
    lines.append(r"    \draw[->, >=Stealth, red!75!black, dashed, line width=1.1pt] (1.42,2.50) -- (0.62,2.50);")
    lines.append(r"    \draw[->, >=Stealth, red!75!black, dashed, line width=1.1pt] (1.58,2.50) -- (2.38,2.50);")
    lines.append(_draw_x(0.50, 2.00))
    lines.append(_draw_x(2.50, 2.00))
    lines.append(r"    \node[grid/branch] at (1.50,1.50) {};")
    lines.append(r"    \node[font=\tiny, blue!80!black] at (0.50,1.22) {$a$};")
    lines.append(r"    \node[font=\tiny, blue!80!black] at (2.50,1.22) {$b$};")
    lines.append(r"    \node[font=\tiny, blue!80!black] at (1.76,2.24) {$c$};")
    lines.append(r"    \node[font=\tiny, teal!75!black] at (1.50,3.74) {unique};")
    lines.append(r"    \node[below, align=center] at (1.50,-0.28) {(a) T-junction stem forced\\{\scriptsize no every-step branching on $\Z^2$}};")
    lines.append(r"  \end{scope}")

    # --- Panel (b): Verified symmetric binary split on G_{5,3} ---
    lines.append(r"  \begin{scope}[xshift=5.65cm, yshift=0.5cm]")
    spine = {(2, 0), (2, 1), (2, 2)}
    west = {(1, 2), (0, 2), (0, 1), (0, 0)}
    east = {(3, 2), (4, 2), (4, 1), (4, 0)}
    lines += draw_grid_tiles(
        5,
        3,
        lambda p: "grid/shared"
        if p in spine
        else ("fill=blue!8, draw=black!55, thin" if p in west else ("fill=teal!10, draw=black!55, thin" if p in east else "grid/wall")),
        indent="    ",
    )
    lines.append(f"    \\draw[->, >=Stealth, thick, black] {path_polyline([(2,0),(2,1),(2,2)], 0.10)};")
    lines.append(f"    \\draw[grid/cycleA] {path_polyline([(2,2),(1,2),(0,2),(0,1),(0,0)], 0.10)};")
    lines.append(f"    \\draw[grid/cycleB] {path_polyline([(2,2),(3,2),(4,2),(4,1),(4,0)], 0.10)};")
    lines.append(r"    \node[grid/branch] at (2.50,2.50) {};")
    lines.append(r"    \node[below, align=center] at (2.50,-0.78) {(b) Symmetric split in $\Grid{5}{3} \subseteq \SqGrid{5}$\\{\scriptsize both lobes re-enter central spine}};")
    lines.append(r"  \end{scope}")

    lines += render_legend([
        (r"\node[grid/branch] at (0.18,0.18) {};", r"T-junction"),
        (r"\draw[grid/cycleA] (0,0.18) -- (0.36,0.18);", r"Left branch"),
        (r"\draw[grid/cycleB] (0,0.18) -- (0.36,0.18);", r"Right branch"),
        (r"\draw[->, >=Stealth, red!75!black, dashed, line width=1.1pt] (0,0.18) -- (0.36,0.18);", r"Blocked U-turn"),
    ], y_shift_pt=8)
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_room_doorway_and_chirality() -> str:
    """Paper 3 Figure 4:
    (a) Exact doorway clearance rule on a 2x2 room: d_1(c_2, R) > 1 (straight/away ok; wall-hug blocked).
    (b) Why 2x2 pass-through rooms on G_4 cannot reverse chirality (CCW entry & CW exit collide on North wall).
    """
    # (a) 2x2 room at (0,0) in G_4, door (1,1)->(2,1)
    assert check_floorplan(build_room_with_corridors(4, 4, (0, 0), 2, 2, [((1, 1), [(2, 1), (3, 1)])]), "box").valid
    assert check_floorplan(build_room_with_corridors(4, 4, (0, 0), 2, 2, [((1, 1), [(2, 1), (2, 2)])]), "box").valid
    assert not check_floorplan(build_room_with_corridors(4, 4, (0, 0), 2, 2, [((1, 1), [(2, 1), (2, 0)])]), "box").valid

    # (b) G_4 2x2 room at (0,0): CCW entry (0,3)->(0,2)->(0,1) + CW exit (1,1)->(1,2)->(1,3) collides!
    assert check_floorplan(build_room_with_corridors(4, 4, (0, 0), 2, 2, [((0, 1), [(0, 2), (0, 3)])]), "box").valid
    assert check_floorplan(build_room_with_corridors(4, 4, (0, 0), 2, 2, [((1, 1), [(1, 2), (1, 3)])]), "box").valid
    assert not check_floorplan(
        build_room_with_corridors(4, 4, (0, 0), 2, 2, [((0, 1), [(0, 2), (0, 3)]), ((1, 1), [(1, 2), (1, 3)])]),
        "box",
    ).valid

    r22 = set(room_tiles((0, 0), 2, 2))
    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[scale=0.84, every node/.style={font=\footnotesize}]",
    ]

    # --- Panel (a): Doorway clearance rule ---
    lines.append(r"  \begin{scope}[xshift=0cm]")
    lines += draw_grid_tiles(
        4,
        4,
        lambda p: "grid/shared"
        if p in r22
        else (
            "grid/floor"
            if p == (2, 1)
            else ("fill=teal!14, draw=teal!75!black, thin" if p in {(3, 1), (2, 2)} else ("fill=red!14, draw=red!75!black, thin" if p == (2, 0) else "grid/wall"))
        ),
        indent="    ",
    )
    # Remove interior room grid lines softly via room outline
    lines.append(r"    \draw[blue!80!black, line width=1.15pt] (0,0) rectangle (2,2);")
    lines.append(r"    \draw[grid/cycleA] (1.50,1.50) -- (2.42,1.50);")
    lines.append(r"    \draw[->, >=Stealth, teal!75!black, line width=1.2pt] (2.58,1.50) -- (3.38,1.50);")
    lines.append(r"    \draw[->, >=Stealth, teal!75!black, line width=1.2pt] (2.50,1.58) -- (2.50,2.38);")
    lines.append(r"    \draw[->, >=Stealth, red!75!black, dashed, line width=1.15pt] (2.50,1.42) -- (2.50,0.62);")
    lines.append(_draw_x(2.00, 0.50))
    lines.append(r"    \node[font=\tiny, blue!80!black] at (1.50,1.24) {$d$};")
    lines.append(r"    \node[font=\tiny, blue!80!black] at (1.50,0.50) {$p$};")
    lines.append(r"    \node[font=\tiny, black] at (2.76,1.24) {$c_1$};")
    lines.append(r"    \node[font=\tiny, teal!75!black] at (3.50,1.76) {ok};")
    lines.append(r"    \node[font=\tiny, teal!75!black] at (2.50,2.76) {ok};")
    lines.append(r"    \node[font=\tiny, red!80!black] at (2.50,0.24) {wall-hug};")
    lines.append(r"    \node[below, align=center] at (2.00,-0.28) {(a) Doorway clearance rule\\{\scriptsize requires $\done{c_2}{p} > 1$ for all $p \in R$}};")
    lines.append(r"  \end{scope}")

    # --- Panel (b): G_4 chirality-reversal obstruction ---
    lines.append(r"  \begin{scope}[xshift=6.55cm]")
    ccw_in = {(0, 3), (0, 2)}
    cw_out = {(1, 2), (1, 3)}
    lines += draw_grid_tiles(
        4,
        4,
        lambda p: "grid/shared"
        if p in r22
        else ("fill=blue!10, draw=black!55, thin" if p in ccw_in else ("fill=teal!12, draw=black!55, thin" if p in cw_out else "grid/wall")),
        indent="    ",
    )
    lines.append(r"    \draw[blue!80!black, line width=1.15pt] (0,0) rectangle (2,2);")
    lines.append(f"    \\draw[grid/cycleA] {path_polyline([(0,3),(0,2),(0,1)], 0.10)};")
    lines.append(f"    \\draw[grid/cycleB] {path_polyline([(1,1),(1,2),(1,3)], 0.10)};")
    lines.append(r"    \filldraw[fill=orange!25, draw=red!80!black, line width=1.0pt] (1.00,2.50) circle (0.20);")
    lines.append(_draw_x(1.00, 2.50))
    lines.append(r"    \draw[red!80!black, ->, >=Stealth, thin] (1.00,4.28) node[above, font=\scriptsize] {(C2) clash: $\done{c_1^{\mathrm{in}}}{c_1^{\mathrm{out}}}=1$} -- (1.00,2.74);")
    lines.append(r"    \node[font=\tiny, blue!80!black] at (0.50,0.50) {$R$};")
    lines.append(r"    \node[below, align=center] at (2.00,-0.28) {(b) $\SqGrid{4}$ chirality obstruction\\{\scriptsize CCW entry \& CW exit clash on North wall}};")
    lines.append(r"  \end{scope}")

    lines += render_legend([
        (r"\filldraw[grid/shared] (0,0) rectangle (0.36,0.36);", r"Rigid $2\times 2$ room $R$"),
        (r"\draw[grid/cycleA] (0,0.18) -- (0.36,0.18);", r"CCW corridor"),
        (r"\draw[grid/cycleB] (0,0.18) -- (0.36,0.18);", r"CW exit / valid step"),
        (r"\draw[red!80!black, line width=1.2pt] (0.07,0.07) -- (0.29,0.29) (0.07,0.29) -- (0.29,0.07);", r"(C2) violation"),
    ], y_shift_pt=8)
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_room_macro_gadgets() -> str:
    """Paper 3 Figure 5: Verified rigid room+corridor floor plans on G_5:
    (a) 1-exit terminal 3x3 room (start / final chamber),
    (b) 2-exit pass-through 2x2 room macro-edge,
    (c) 2-exit pass-through 3x3 room macro-edge.
    """
    # (a) 1-exit 3x3 room at (0,0) in G_5, door (2,0) -> (3,0)->(4,0)->(4,1)->(4,2)->(4,3)
    corr_a = [(3, 0), (4, 0), (4, 1), (4, 2), (4, 3)]
    fp_a = build_room_with_corridors(5, 5, (0, 0), 3, 3, [((2, 0), corr_a)])
    assert check_floorplan(fp_a, "box").valid and check_floorplan(fp_a, "occ").valid

    # (b) 2-exit pass-through 2x2 room at (1,1) in G_5:
    # entry (0,0)->(0,1)->door (1,1); exit door (2,2)->(2,3)->(2,4)->(3,4)
    in_b = [(0, 1), (0, 0)]
    out_b = [(2, 3), (2, 4), (3, 4)]
    fp_b = build_room_with_corridors(5, 5, (1, 1), 2, 2, [((1, 1), in_b), ((2, 2), out_b)])
    assert check_floorplan(fp_b, "box").valid and check_floorplan(fp_b, "occ").valid

    # (c) 2-exit pass-through 3x3 room at (0,0) in G_5:
    # entry (0,4)->(0,3)->door (0,2); exit door (2,0)->(3,0)->(4,0)->(4,1)
    in_c = [(0, 3), (0, 4)]
    out_c = [(3, 0), (4, 0), (4, 1)]
    fp_c = build_room_with_corridors(5, 5, (0, 0), 3, 3, [((0, 2), in_c), ((2, 0), out_c)])
    assert check_floorplan(fp_c, "box").valid and check_floorplan(fp_c, "occ").valid

    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[scale=0.68, every node/.style={font=\footnotesize}]",
    ]
    spacing = 6.35

    # --- Panel (a): 1-exit 3x3 room ---
    r_a = set(room_tiles((0, 0), 3, 3))
    lines.append(r"  \begin{scope}[xshift=0cm]")
    lines += draw_grid_tiles(
        5, 5,
        lambda p: "grid/shared" if p in r_a else ("grid/floor" if p in set(corr_a) else "grid/wall"),
        indent="    ",
    )
    lines.append(r"    \draw[blue!80!black, line width=1.15pt] (0,0) rectangle (3,3);")
    lines.append(f"    \\draw[grid/cycleB] {path_polyline([(2,0)] + corr_a, 0.10)};")
    lines.append(r"    \node[font=\scriptsize, blue!80!black] at (1.50,1.50) {$3{\times}3$};")
    lines.append(r"    \node[below, align=center] at (2.50,-0.32) {(a) $1$-exit $3{\times}3$ room\\{\scriptsize terminal (start / final)}};")
    lines.append(r"  \end{scope}")

    # --- Panel (b): 2-exit pass-through 2x2 room ---
    r_b = set(room_tiles((1, 1), 2, 2))
    lines.append(f"  \\begin{{scope}}[xshift={spacing:.2f}cm]")
    lines += draw_grid_tiles(
        5, 5,
        lambda p: "grid/shared" if p in r_b else ("grid/floor" if p in set(in_b) | set(out_b) else "grid/wall"),
        indent="    ",
    )
    lines.append(r"    \draw[blue!80!black, line width=1.15pt] (1,1) rectangle (3,3);")
    lines.append(f"    \\draw[grid/cycleA] {path_polyline([(0,0),(0,1),(1,1)], 0.10)};")
    lines.append(f"    \\draw[grid/cycleB] {path_polyline([(2,2)] + out_b, 0.10)};")
    lines.append(r"    \node[font=\scriptsize, blue!80!black, fill=blue!10, inner sep=1.5pt, rounded corners=1pt] at (2.00,2.00) {$2{\times}2$};")
    lines.append(r"    \node[below, align=center] at (2.50,-0.32) {(b) Pass-through $2{\times}2$\\{\scriptsize macro-edge $q_{\mathrm{in}} \xrightarrow{R} q_{\mathrm{out}}$}};")
    lines.append(r"  \end{scope}")

    # --- Panel (c): 2-exit pass-through 3x3 room ---
    r_c = set(room_tiles((0, 0), 3, 3))
    lines.append(f"  \\begin{{scope}}[xshift={2*spacing:.2f}cm]")
    lines += draw_grid_tiles(
        5, 5,
        lambda p: "grid/shared" if p in r_c else ("grid/floor" if p in set(in_c) | set(out_c) else "grid/wall"),
        indent="    ",
    )
    lines.append(r"    \draw[blue!80!black, line width=1.15pt] (0,0) rectangle (3,3);")
    lines.append(f"    \\draw[grid/cycleA] {path_polyline([(0,4),(0,3),(0,2)], 0.10)};")
    lines.append(f"    \\draw[grid/cycleB] {path_polyline([(2,0)] + out_c, 0.10)};")
    lines.append(r"    \node[font=\scriptsize, blue!80!black] at (1.50,1.50) {$3{\times}3$};")
    lines.append(r"    \node[below, align=center] at (2.50,-0.32) {(c) Pass-through $3{\times}3$\\{\scriptsize $176$ gadgets on $\SqGrid{5}$}};")
    lines.append(r"  \end{scope}")

    lines += render_legend([
        (r"\filldraw[grid/shared] (0,0) rectangle (0.36,0.36);", r"Rigid room $R$"),
        (r"\draw[grid/cycleA] (0,0.18) -- (0.36,0.18);", r"Incoming corridor $q_{\mathrm{in}}$"),
        (r"\draw[grid/cycleB] (0,0.18) -- (0.36,0.18);", r"Outgoing corridor $q_{\mathrm{out}}$"),
    ], y_shift_pt=8)
    lines.append(r"\end{tikzpicture}")
    return "\n".join(lines) + "\n"


def render_macro_automaton_pipeline() -> str:
    """Paper 3 Figure 6: End-to-end room-corridor macro-automaton architecture
    combining Papers 1-3 (start room, corridor SFT / G_N^{(W_max)}, pass-through
    room macro-edges with winding shift Delta W, O(L) alcoves/spurs, and bounded BFS
    steering into a 1-exit final room).
    """
    lines = [
        GENERATED_HEADER,
        r"\begin{tikzpicture}[every node/.style={font=\footnotesize}]",
        # Row 1 (center): Start Room -> Corridor SFT -> Final Room
        r"  \node[grid/state, draw=teal!75!black, fill=teal!8, minimum width=2.45cm, minimum height=1.05cm, align=center] (start) at (0, 0) {\textbf{$1$-exit Start}\\[-1pt]{\scriptsize $R_{\mathrm{start}} \to q_{\mathrm{out}}$}};",
        r"  \node[grid/state, minimum width=3.55cm, minimum height=1.25cm, align=center] (corr) at (5.15, 0) {\textbf{Corridor Automaton}\\[-1pt]{\scriptsize $\TransGraph{N}$ or $\TransGraph{N}^{(W_{\max})}$}\\[-1pt]{\scriptsize Parry / tilted, $O(1)$/step}};",
        r"  \node[grid/state, draw=orange!85!black, fill=orange!10, minimum width=2.45cm, minimum height=1.05cm, align=center] (final) at (10.55, 0) {\textbf{$1$-exit Final}\\[-1pt]{\scriptsize $q_{\mathrm{in}} \to R_{\mathrm{end}}$}};",
        # Row 0 (top): 2-exit Pass-Through Room macro-edges
        r"  \node[grid/state, draw=blue!75!black, fill=blue!5, minimum width=3.95cm, minimum height=0.95cm, align=center] (rooms) at (5.15, 2.35) {\textbf{$2$-exit Pass-Through Rooms}\\[-1pt]{\scriptsize rigid $2{\times}2,\, 2{\times}3,\, 3{\times}3$ macro-edges}};",
        # Row 2 (bottom): O(L) Post-Hoc Alcoves & Spurs
        r"  \node[draw=black!45, fill=black!2, rounded corners=3pt, minimum width=4.15cm, minimum height=0.80cm, align=center, font=\scriptsize] (spurs) at (5.15, -1.95) {\textbf{Post-hoc Alcoves \& Deep Spurs}\\$O(L)$ grafting ($\done{u_1}{v_{t\pm 2}} > 1$) or side chambers};",
        # Main horizontal arrows
        r"  \draw[->, >=Stealth, plot/c2] (start.east) -- node[above, font=\scriptsize] {enter SCC} (corr.west);",
        r"  \draw[->, >=Stealth, plot/c3] (corr.east) -- node[above, font=\scriptsize, align=center] {BFS steer\\[-1pt]$\le 4\text{--}5$ steps} node[below, font=\scriptsize, black!70] {$|W|\le W_{\max}$} (final.west);",
        # Bidirectional curved macro-edges between Corridor Automaton and Pass-Through Rooms
        r"  \draw[->, >=Stealth, plot/c1] (corr.north west) to[bend left=22] node[left, font=\scriptsize, align=right] {macro-entry\\[-1pt]$(q_{\mathrm{in}}, w)$} (rooms.south west);",
        r"  \draw[->, >=Stealth, plot/c2] (rooms.south east) to[bend left=22] node[right, font=\scriptsize, align=left] {macro-exit\\[-1pt]$(q_{\mathrm{out}}, w{+}\Delta W)$} (corr.north east);",
        # Downward dashed annotation arrow to post-hoc alcoves/spurs
        r"  \draw[->, >=Stealth, black!60, dashed, thick] (corr.south) -- node[right, font=\scriptsize] {backbone walk} (spurs.north);",
        r"\end{tikzpicture}",
    ]
    return "\n".join(lines) + "\n"
