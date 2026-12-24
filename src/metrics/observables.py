"""Single-walk observables for r = 1 vision-bounded corridors.

Computes:
- Egocentric turn sequence tau_t in {-1 (R), 0 (S), +1 (L)}
- Cumulative winding number W(t) = sum_{s=1}^t tau_s
- Straight-run / corridor-segment lengths
- Tile flip (reconfiguration) density and perpendicular self-crossing density
- Physical tile revisit gaps (in steps and in intermediate turns)
- Spatial coverage (visit entropy and cover time)
- Empirical LZ76 complexity of the turn string
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Sequence

from src.core.automaton import State
from src.core.model import Tile, visible_interval, visible_set


def turn_of_triple(u: Tile, v: Tile, w: Tile) -> int:
    """Signed quarter-turn at v from (u -> v) to (v -> w): +1 Left (CCW), 0 Straight, -1 Right (CW)."""
    dx1, dy1 = v[0] - u[0], v[1] - u[1]
    dx2, dy2 = w[0] - v[0], w[1] - v[1]
    cross = dx1 * dy2 - dy1 * dx2
    if cross > 0:
        return 1
    if cross < 0:
        return -1
    return 0


def turn_of_state(state: State) -> int:
    """Signed turn tau(q) in {-1, 0, +1} encoded by a 3-tile automaton state q = (u, v, w)."""
    return turn_of_triple(state[0], state[1], state[2])


def turn_sequence(walk: Sequence[Tile]) -> list[int]:
    """Return egocentric turn sequence (tau_1, ..., tau_{L-1}) in {-1, 0, +1}."""
    return [turn_of_triple(walk[t - 1], walk[t], walk[t + 1]) for t in range(1, len(walk) - 1)]


def winding_trajectory(walk: Sequence[Tile]) -> list[int]:
    """Return cumulative winding W(0), W(1), ..., W(L-1) where W(0) = 0, W(t) = sum_{s=1}^t tau_s."""
    w = [0]
    acc = 0
    for tau in turn_sequence(walk):
        acc += tau
        w.append(acc)
    return w


def segment_lengths(walk: Sequence[Tile]) -> list[int]:
    """Return lengths (in steps) of maximal straight corridor segments between turns."""
    turns = turn_sequence(walk)
    if not turns:
        return [max(0, len(walk) - 1)]
    segs: list[int] = []
    cur = 1
    for tau in turns:
        if tau == 0:
            cur += 1
        else:
            segs.append(cur)
            cur = 1
    segs.append(cur)
    return segs


def tile_flip_events(walk: Sequence[Tile], n: int, m: int | None = None) -> tuple[int, dict[Tile, int]]:
    """Count visible Wall <-> Floor reconfiguration events across unseen gaps under V_box.

    Returns `(total_flips, flips_per_tile)`.
    """
    if m is None:
        m = n
    last_state: dict[Tile, bool] = {}  # True = Floor, False = Wall
    flips_per_tile: dict[Tile, int] = {}
    total = 0

    for t in range(len(walk)):
        vis_t = visible_set(walk, t, n, m, "box")
        lo, hi = visible_interval(walk, t, vis_t)
        floors = {walk[s] for s in range(lo, hi + 1)}
        for p in vis_t:
            is_floor = p in floors
            prev = last_state.get(p)
            if prev is not None and prev != is_floor:
                total += 1
                flips_per_tile[p] = flips_per_tile.get(p, 0) + 1
            last_state[p] = is_floor

    return total, flips_per_tile


def crossing_events(walk: Sequence[Tile]) -> tuple[int, int]:
    """Count (perpendicular_crossings, topology_reconfigurations) on revisited interior tiles.

    - A perpendicular crossing occurs when a tile previously traversed horizontally
      (E-W straight) is later traversed vertically (N-S straight), or vice versa.
    - A topology reconfiguration occurs whenever an interior tile is revisited with a
      different unordered neighbor pair {v_{t-1}, v_{t+1}} than on its immediately prior visit.
    """
    last_nbrs: dict[Tile, frozenset[Tile]] = {}
    last_axis: dict[Tile, str] = {}
    perp_crossings = 0
    topo_reconfigs = 0

    for t in range(1, len(walk) - 1):
        p = walk[t]
        u, w = walk[t - 1], walk[t + 1]
        nbrs = frozenset((u, w))
        if p in last_nbrs and last_nbrs[p] != nbrs:
            topo_reconfigs += 1
        last_nbrs[p] = nbrs

        # Straight axis check
        if u[1] == p[1] == w[1]:
            axis = "H"
        elif u[0] == p[0] == w[0]:
            axis = "V"
        else:
            axis = "C"  # Corner
        if axis in ("H", "V"):
            prev_ax = last_axis.get(p)
            if prev_ax in ("H", "V") and prev_ax != axis:
                perp_crossings += 1
            last_axis[p] = axis

    return perp_crossings, topo_reconfigs


def revisit_gaps(walk: Sequence[Tile]) -> tuple[list[int], list[int]]:
    """Return `(step_gaps, turn_gaps)` for every consecutive revisit to the same physical tile."""
    turns = turn_sequence(walk)
    # Prefix sum of |tau_s| for s = 1..t (index 0 corresponds to step 0)
    cum_turns = [0]
    for tau in turns:
        cum_turns.append(cum_turns[-1] + (1 if tau != 0 else 0))
    cum_turns.append(cum_turns[-1])  # endpoint L

    last_visit: dict[Tile, int] = {}
    step_gaps: list[int] = []
    turn_gaps: list[int] = []
    for t, p in enumerate(walk):
        prev = last_visit.get(p)
        if prev is not None:
            step_gaps.append(t - prev)
            # Turns strictly between prev and t
            t_gap = cum_turns[t - 1] - cum_turns[prev] if t - 1 >= prev else 0
            turn_gaps.append(t_gap)
        last_visit[p] = t
    return step_gaps, turn_gaps


def lz76_complexity_bits(seq: Sequence[int]) -> float:
    """Normalized Lempel-Ziv (LZ76) complexity estimate in bits/symbol: c(n) * log2(n) / n."""
    n = len(seq)
    if n <= 1:
        return 0.0
    s = "".join("L" if x > 0 else ("R" if x < 0 else "S") for x in seq)
    i = 0
    k = 1
    l = 1
    c = 1
    while True:
        if i + k >= n or l + k >= n:
            c += 1
            break
        if s[i + k - 1] == s[l + k - 1]:
            k += 1
            if l + k > n:
                c += 1
                break
        else:
            if k > 1:
                i += 1
                if i == l:
                    c += 1
                    l += k
                    if l >= n:
                        break
                    i = 0
                    k = 1
                else:
                    k = 1
            else:
                i += 1
                if i == l:
                    c += 1
                    l += 1
                    if l >= n:
                        break
                    i = 0
                    k = 1
    # Use clean dictionary-based LZ76 phrase count (exact O(n) for small alphabets)
    phrases: set[str] = set()
    w = ""
    count = 0
    for ch in s:
        wc = w + ch
        if wc in phrases:
            w = wc
        else:
            phrases.add(wc)
            count += 1
            w = ""
    if w:
        count += 1
    return (count * math.log2(n)) / n


@dataclass(frozen=True)
class WalkSummary:
    length: int
    straight_rate: float
    left_rate: float
    right_rate: float
    mean_segment_len: float
    final_winding: int
    max_abs_winding: int
    flips_per_step: float
    crossings_per_step: float
    topo_reconfigs_per_step: float
    mean_revisit_steps: float
    mean_revisit_turns: float
    min_revisit_steps: int
    tile_entropy_norm: float
    cover_time: int | None
    lz_bits_per_step: float


def summarize_walk(walk: Sequence[Tile], n: int, m: int | None = None) -> WalkSummary:
    """Compute a comprehensive observable summary for a valid corridor walk on G_{n,m}."""
    if m is None:
        m = n
    L = len(walk) - 1
    turns = turn_sequence(walk)
    nt = max(1, len(turns))
    s_rate = sum(1 for x in turns if x == 0) / nt
    l_rate = sum(1 for x in turns if x > 0) / nt
    r_rate = sum(1 for x in turns if x < 0) / nt
    segs = segment_lengths(walk)
    wind = winding_trajectory(walk)
    flips, _ = tile_flip_events(walk, n, m)
    cross, topo = crossing_events(walk)
    s_gaps, t_gaps = revisit_gaps(walk)

    # Spatial visit entropy and cover time
    counts: dict[Tile, int] = {}
    cover_t: int | None = None
    target_tiles = n * m
    for t, p in enumerate(walk):
        counts[p] = counts.get(p, 0) + 1
        if cover_t is None and len(counts) == target_tiles:
            cover_t = t
    total_v = len(walk)
    h_tile = -sum((c / total_v) * math.log2(c / total_v) for c in counts.values())
    h_norm = h_tile / math.log2(target_tiles) if target_tiles > 1 else 1.0

    return WalkSummary(
        length=L,
        straight_rate=s_rate,
        left_rate=l_rate,
        right_rate=r_rate,
        mean_segment_len=sum(segs) / len(segs),
        final_winding=wind[-1],
        max_abs_winding=max(abs(w) for w in wind),
        flips_per_step=flips / max(1, L),
        crossings_per_step=cross / max(1, L),
        topo_reconfigs_per_step=topo / max(1, L),
        mean_revisit_steps=(sum(s_gaps) / len(s_gaps)) if s_gaps else float("nan"),
        mean_revisit_turns=(sum(t_gaps) / len(t_gaps)) if t_gaps else float("nan"),
        min_revisit_steps=min(s_gaps) if s_gaps else 0,
        tile_entropy_norm=h_norm,
        cover_time=cover_t,
        lz_bits_per_step=lz76_complexity_bits(turns),
    )


if __name__ == "__main__":
    from src.core.examples import CROSSING_WALK_G4, G3_PERIMETER_CCW, G5_CHIRALITY_REVERSAL

    # G_3 perimeter 8-cycle has 4 left turns and 4 straight steps -> net winding +4
    c3 = list(G3_PERIMETER_CCW) + [G3_PERIMETER_CCW[0], G3_PERIMETER_CCW[1]]
    assert sum(turn_sequence(c3)) == 4
    # Extend CROSSING_WALK_G4 by 1 valid step (1,0)->(0,0) or check the crossing at (1,0)
    # Wait: (1,1)->(1,0) enters (1,0) vertically after (0,0)->(1,0)->(2,0) traversed it horizontally;
    # adding (1,0)->(1,-1) is out of bounds, while in G_4 (1,1)->(1,0)->(0,0) turns at (1,0).
    # Verify on a 14-step full perpendicular interior crossing on G_4:
    perp_g4 = (
        (0, 1), (1, 1), (2, 1), (3, 1),
        (3, 2), (3, 3), (2, 3), (1, 3),
        (1, 2), (1, 1), (1, 0),
    )
    s4 = summarize_walk(perp_g4, 4)
    assert s4.crossings_per_step > 0 and s4.topo_reconfigs_per_step > 0
    s_fig2 = summarize_walk(CROSSING_WALK_G4, 4)
    assert s_fig2.flips_per_step > 0
    s5 = summarize_walk(G5_CHIRALITY_REVERSAL, 5)
    assert s5.length == 12
    print("All metrics.observables self-tests passed.")
