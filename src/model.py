"""Exact Python mirror of Section 2 (docs/01_foundations/sections/02_model.tex & lean/VisionSpaces/Model.lean).

Provides:
- Grid metrics d1, dinf and bounds checks
- Visibility neighborhoods: 'plus' (V_+), 'box' (V_box), 'occ' (V_occ)
- Visible corridor interval I_t and local floor set F_t(gamma)
- Exact realizability verification via Theorem 2.8 (C2 + overlap consistency)
- Periodic (infinite) walk verification
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Sequence

Tile = tuple[int, int]
VisibilityMode = Literal["plus", "box", "occ"]

DIRS: tuple[Tile, ...] = ((1, 0), (-1, 0), (0, 1), (0, -1))


def d1(u: Tile, v: Tile) -> int:
    return abs(u[0] - v[0]) + abs(u[1] - v[1])


def dinf(u: Tile, v: Tile) -> int:
    return max(abs(u[0] - v[0]), abs(u[1] - v[1]))


def in_grid(n: int, m: int, p: Tile) -> bool:
    return 0 <= p[0] < n and 0 <= p[1] < m


def immediate_neighbors(walk: Sequence[Tile], t: int) -> set[Tile]:
    """Immediate corridor neighbor set N_t(gamma) from Definition 2.4."""
    res: set[Tile] = set()
    if t > 0:
        res.add(walk[t - 1])
    if t + 1 < len(walk):
        res.add(walk[t + 1])
    return res


def visible_set(
    walk: Sequence[Tile], t: int, n: int, m: int, mode: VisibilityMode
) -> set[Tile]:
    """Compute V_t for step t under mode in {'plus', 'box', 'occ'} (Definition 2.4)."""
    vx, vy = walk[t]
    vis: set[Tile] = set()

    if mode == "plus":
        for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):
            p = (vx + dx, vy + dy)
            if in_grid(n, m, p):
                vis.add(p)
        return vis

    if mode == "box":
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                p = (vx + dx, vy + dy)
                if in_grid(n, m, p):
                    vis.add(p)
        return vis

    if mode == "occ":
        # Always include B_1(v_t, 1)
        for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)):
            p = (vx + dx, vy + dy)
            if in_grid(n, m, p):
                vis.add(p)
        # Include diagonal (vx + sx, vy + sy) iff at least one shared orthogonal
        # neighbor (vx + sx, vy) or (vx, vy + sy) belongs to N_t(gamma)
        nbrs = immediate_neighbors(walk, t)
        for sx in (-1, 1):
            for sy in (-1, 1):
                p = (vx + sx, vy + sy)
                if in_grid(n, m, p):
                    if (vx + sx, vy) in nbrs or (vx, vy + sy) in nbrs:
                        vis.add(p)
        return vis

    raise ValueError(f"Unknown visibility mode: {mode}")


def visible_interval(
    walk: Sequence[Tile], t: int, vis_t: set[Tile]
) -> tuple[int, int]:
    """Return inclusive bounds (lo, hi) of I_t (Definition 2.5)."""
    lo = t
    while lo > 0 and walk[lo - 1] in vis_t:
        lo -= 1
    hi = t
    last = len(walk) - 1
    while hi < last and walk[hi + 1] in vis_t:
        hi += 1
    return lo, hi


@dataclass(frozen=True)
class CheckResult:
    valid: bool
    reason: str = "ok"
    step: int | None = None


def check_walk(
    walk: Sequence[Tile],
    n: int,
    m: int | None = None,
    mode: VisibilityMode = "box",
) -> CheckResult:
    """Verify Definition 2.2 (W1, W2) and Theorem 2.8 (C2 + overlap consistency)."""
    if m is None:
        m = n
    if len(walk) == 0:
        return CheckResult(False, "empty walk")

    for t, p in enumerate(walk):
        if not in_grid(n, m, p):
            return CheckResult(False, f"tile {p} out of bounds {n}x{m}", t)

    L = len(walk) - 1
    for t in range(L):
        if d1(walk[t], walk[t + 1]) != 1:
            return CheckResult(False, f"W1 violated between {t} and {t+1}", t)
    for t in range(1, L):
        if walk[t - 1] == walk[t + 1]:
            return CheckResult(False, f"W2 fold-back at step {t}", t)

    vis = [visible_set(walk, t, n, m, mode) for t in range(L + 1)]
    intervals = [visible_interval(walk, t, vis[t]) for t in range(L + 1)]
    floors = [
        {walk[s] for s in range(lo, hi + 1)} for lo, hi in intervals
    ]

    # (C2) Locally induced: no non-consecutive tiles in I_t with d1 <= 1
    for t, (lo, hi) in enumerate(intervals):
        for i in range(lo, hi + 1):
            for j in range(i + 2, hi + 1):
                if d1(walk[i], walk[j]) <= 1:
                    return CheckResult(
                        False,
                        f"C2 violated at t={t}: d1(v_{i}={walk[i]}, v_{j}={walk[j]})={d1(walk[i], walk[j])}",
                        t,
                    )

    # Theorem 2.8 Eq. (1): F_t ∩ V_{t+1} == F_{t+1} ∩ V_t
    for t in range(L):
        lhs = floors[t] & vis[t + 1]
        rhs = floors[t + 1] & vis[t]
        if lhs != rhs:
            diff = lhs ^ rhs
            return CheckResult(
                False,
                f"C3 overlap mismatch at step {t}->{t+1}: differing tiles {sorted(diff)}",
                t,
            )

    return CheckResult(True)


def is_periodic_valid(
    cycle: Sequence[Tile],
    n: int,
    m: int | None = None,
    mode: VisibilityMode = "box",
) -> CheckResult:
    """Check whether repeating `cycle` indefinitely yields a valid infinite walk.

    Testing 3 full copies guarantees every step sees full wrap-around context.
    """
    if len(cycle) < 4:
        return CheckResult(False, "cycle too short")
    if d1(cycle[-1], cycle[0]) != 1:
        return CheckResult(False, "cycle endpoints not adjacent")
    unrolled = list(cycle) * 3
    return check_walk(unrolled, n, m, mode)


if __name__ == "__main__":
    # Self-test against the two examples in paper/sections/02_model.tex
    fig2_walk = [
        (0, 0), (1, 0), (2, 0), (3, 0),
        (3, 1), (3, 2), (3, 3), (2, 3),
        (1, 3), (1, 2), (1, 1), (1, 0),
    ]
    for mode in ("plus", "occ", "box"):
        res = check_walk(fig2_walk, 4, 4, mode)
        assert res.valid, f"Figure 2 walk failed under {mode}: {res}"

    uturn = [(0, 0), (1, 0), (1, 1), (0, 1)]
    assert check_walk(uturn, 2, 2, "plus").valid
    assert not check_walk(uturn, 2, 2, "box").valid
    assert not check_walk(uturn, 2, 2, "occ").valid
    print("All model.py self-tests passed.")
