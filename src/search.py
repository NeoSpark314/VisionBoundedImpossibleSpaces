"""Exact search & enumeration experiments for Section 2 visibility models.

Investigates:
1. Exact counts |W_V(N, L)| of anchored V-realizable walks for V_box vs V_occ.
2. Shortest separating witness: a walk realizable under V_occ but NOT under V_box
   (quantifying the exact effect of corner occlusion / diagonal touching).
3. Existence of infinite (periodic) walks and genuinely reconfiguring (self-crossing)
   walks on G_2, G_3, G_4.
"""

from __future__ import annotations

from collections import deque
from typing import Sequence

from model import DIRS, Tile, VisibilityMode, check_walk, in_grid, is_periodic_valid


def enumerate_anchored(
    n: int, max_len: int, mode: VisibilityMode
) -> dict[int, list[tuple[Tile, ...]]]:
    """Enumerate all anchored V-realizable walks of length 0..max_len in G_n."""
    by_len: dict[int, list[tuple[Tile, ...]]] = {0: [((0, 0),)]}
    for L in range(1, max_len + 1):
        prev = by_len[L - 1]
        cur: list[tuple[Tile, ...]] = []
        for w in prev:
            x, y = w[-1]
            for dx, dy in DIRS:
                nx, ny = x + dx, y + dy
                if not in_grid(n, n, (nx, ny)):
                    continue
                if L >= 2 and (nx, ny) == w[-2]:
                    continue
                cand = w + ((nx, ny),)
                if check_walk(cand, n, n, mode).valid:
                    cur.append(cand)
        by_len[L] = cur
    return by_len


def find_shortest_occ_not_box(
    n: int, max_len: int = 12
) -> tuple[Tile, ...] | None:
    """BFS for the shortest anchored walk in G_n valid under V_occ but NOT V_box."""
    q: deque[tuple[Tile, ...]] = deque([((0, 0),)])
    while q:
        w = q.popleft()
        L = len(w) - 1
        if L > 0 and not check_walk(w, n, n, "box").valid:
            return w
        if L >= max_len:
            continue
        x, y = w[-1]
        for dx, dy in DIRS:
            nx, ny = x + dx, y + dy
            if not in_grid(n, n, (nx, ny)):
                continue
            if L >= 1 and (nx, ny) == w[-2]:
                continue
            cand = w + ((nx, ny),)
            if check_walk(cand, n, n, "occ").valid:
                q.append(cand)
    return None


def find_shortest_reconfiguring_walk(
    n: int, mode: VisibilityMode, max_len: int = 14
) -> tuple[Tile, ...] | None:
    """Find shortest anchored valid walk in G_n that visits some tile twice
    (i.e. genuine reuse of physical space, not just a static simple path)
    AND is not merely repeating a static induced cycle (changes corridor shape at some tile).
    """
    q: deque[tuple[Tile, ...]] = deque([((0, 0),)])
    while q:
        w = q.popleft()
        L = len(w) - 1
        # Check if w visits some tile twice with a different local neighbor set (true reconfiguration)
        if L >= 4 and len(set(w)) < len(w):
            # Check if some tile appears at i < j with different incident corridor edges
            seen_edges: dict[Tile, set[Tile]] = {}
            reconfigured = False
            for t, tile in enumerate(w):
                nbrs: set[Tile] = set()
                if t > 0:
                    nbrs.add(w[t - 1])
                if t + 1 < len(w):
                    nbrs.add(w[t + 1])
                if tile in seen_edges:
                    if not (nbrs <= seen_edges[tile] or seen_edges[tile] <= nbrs):
                        reconfigured = True
                        break
                else:
                    seen_edges[tile] = nbrs
            if reconfigured:
                return w
        if L >= max_len:
            continue
        x, y = w[-1]
        for dx, dy in DIRS:
            nx, ny = x + dx, y + dy
            if not in_grid(n, n, (nx, ny)):
                continue
            if L >= 1 and (nx, ny) == w[-2]:
                continue
            cand = w + ((nx, ny),)
            if check_walk(cand, n, n, mode).valid:
                q.append(cand)
    return None


def main() -> None:
    print("=== 1. Exact counts |W_V(N, L)| ===")
    for n, max_l in ((2, 6), (3, 10), (4, 10)):
        box_map = enumerate_anchored(n, max_l, "box")
        occ_map = enumerate_anchored(n, max_l, "occ")
        print(f"\nGrid G_{n} (N={n}):")
        print(f"{'L':>3} | {'|W_box|':>8} | {'|W_occ|':>8} | {'diff':>6}")
        print("-" * 35)
        for L in range(max_l + 1):
            cb = len(box_map[L])
            co = len(occ_map[L])
            print(f"{L:>3} | {cb:>8} | {co:>8} | {co - cb:>6}")

    print("\n=== 2. Periodic perimeter cycle check on G_3 ===")
    g3_ring = [(0, 0), (1, 0), (2, 0), (2, 1), (2, 2), (1, 2), (0, 2), (0, 1)]
    for mode in ("box", "occ"):
        print(f"G_3 perimeter 8-cycle under {mode}: {is_periodic_valid(g3_ring, 3, 3, mode)}")

    print("\n=== 3. Shortest walk valid under V_occ but NOT V_box ===")
    for n in (2, 3, 4):
        witness = find_shortest_occ_not_box(n, max_len=12)
        if witness is not None:
            res = check_walk(witness, n, n, "box")
            print(f"G_{n}: length {len(witness)-1}, walk={list(witness)}")
            print(f"     V_box failure reason: {res.reason}")
        else:
            print(f"G_{n}: none found up to length 12")

    print("\n=== 4. Shortest genuinely reconfiguring (crossing) walk ===")
    for n in (3, 4):
        for mode in ("box", "occ"):
            w = find_shortest_reconfiguring_walk(n, mode, max_len=13)
            if w is not None:
                print(f"G_{n} ({mode}): length {len(w)-1}, walk={list(w)}")
            else:
                print(f"G_{n} ({mode}): none found up to length 13")


if __name__ == "__main__":
    main()
