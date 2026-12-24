"""Canonical verified corridor walk examples shared across tests, figures, and visualizations."""

from __future__ import annotations

from src.core.model import Tile

# Paper 1 Figure 1: 90-degree South-to-East turn centered at (1, 1) in G_3
TURN_WALK: tuple[Tile, ...] = ((1, 0), (1, 1), (2, 1))

# Paper 1 Figure 2: Self-crossing V_box-realizable walk of length L = 11 in G_4
CROSSING_WALK_G4: tuple[Tile, ...] = (
    (0, 0), (1, 0), (2, 0), (3, 0),
    (3, 1), (3, 2), (3, 3), (2, 3),
    (1, 3), (1, 2), (1, 1), (1, 0),
)
CROSSING_WALK_G4_STEPS: tuple[int, ...] = (1, 6, 10, 11)
CROSSING_WALK_G4_HIGHLIGHT: Tile = (1, 0)

# Paper 1 Figure 3: Step-to-step overlap comparison walk in G_{4,3}
OVERLAP_WALK: tuple[Tile, ...] = ((0, 1), (1, 1), (2, 1), (2, 2))

# G_2 counterexample (valid under V_+, invalid under V_box / V_occ)
UTURN_G2: tuple[Tile, ...] = ((0, 0), (1, 0), (1, 1), (0, 1))

# G_3 counterclockwise perimeter 8-cycle (also alpha in the G_4 figure-eight)
G3_PERIMETER_CCW: tuple[Tile, ...] = (
    (0, 0), (1, 0), (2, 0), (2, 1),
    (2, 2), (1, 2), (0, 2), (0, 1),
)

# G_4 minimal anchored figure-eight at shared state q_0 = ((0,0), (1,0), (2,0))
G4_FIG8_SHARED_STATE: tuple[Tile, Tile, Tile] = ((0, 0), (1, 0), (2, 0))
G4_FIG8_ALPHA: tuple[Tile, ...] = G3_PERIMETER_CCW
G4_FIG8_BETA: tuple[Tile, ...] = (
    (0, 0), (1, 0), (2, 0), (3, 0), (3, 1),
    (3, 2), (2, 2), (1, 2), (0, 2), (0, 1),
)
G4_FIG8_RECONFIG_TILES: tuple[Tile, ...] = ((2, 1), (3, 0))

# G_5 shortest chirality-reversing walk from ((0,0),(1,0),(2,0)) to ((2,0),(1,0),(0,0))
G5_CHIRALITY_REVERSAL: tuple[Tile, ...] = (
    (0, 0), (1, 0), (2, 0), (3, 0), (4, 0),
    (4, 1), (4, 2), (3, 2), (2, 2), (2, 1),
    (2, 0), (1, 0), (0, 0),
)

# G_5 (and G_{5,3}) shortest zero-winding periodic 16-cycle (W = 0, |W(t)| <= 2)
G5_ZERO_WINDING_CYCLE: tuple[Tile, ...] = (
    (1, 0), (2, 0), (2, 1), (2, 2),
    (3, 2), (4, 2), (4, 1), (4, 0),
    (3, 0), (2, 0), (2, 1), (2, 2),
    (1, 2), (0, 2), (0, 1), (0, 0),
)
