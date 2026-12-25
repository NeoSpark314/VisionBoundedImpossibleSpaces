"""Exact general floor-plan model (H, phi) for Vision-Bounded Impossible Spaces at r = 1.

Generalizes `src/core/model.py` from 1D corridor walks to arbitrary connected virtual
floor-plan graphs H = (X, E_H) immersed into a physical grid G_{N,M} via phi : X -> G_{N,M}:
- (F0) Valid local immersion: phi(x) in G_{N,M}, every edge xy in E_H has d_1(phi(x), phi(y)) = 1,
  and distinct neighbors of any vertex map to distinct physical tiles.
- (F1) Local injectivity on visible components: phi restricted to I_x is injective for every x in X.
- (C2) Local inducedness: for every x in X and y, z in I_x, d_1(phi(y), phi(z)) = 1 iff xy_edge(y, z).
- (C3) Perceptual consistency along every edge xy in E_H: F_x & V_y == F_y & V_x.

Run self-tests via:
    python -m src.floorplans.model
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from typing import Iterable, Sequence

from src.core.model import Tile, VisibilityMode, check_walk, d1, dinf, in_grid


@dataclass(frozen=True)
class FloorPlan:
    """A virtual floor-plan graph H = (X, E_H) immersed in physical grid G_{n,m}.

    Vertices are indexed 0 .. len(pos) - 1, with physical coordinate `pos[x] = phi(x)`.
    `edges` stores canonical undirected pairs `(u, v)` with `u < v`.
    """

    n: int
    m: int
    pos: tuple[Tile, ...]
    edges: tuple[tuple[int, int], ...]
    adj: tuple[tuple[int, ...], ...]
    edge_set: frozenset[tuple[int, int]]

    @property
    def num_vertices(self) -> int:
        return len(self.pos)

    @property
    def num_edges(self) -> int:
        return len(self.edges)

    @classmethod
    def from_graph(
        cls,
        n: int,
        m: int,
        pos: Sequence[Tile],
        edges: Iterable[tuple[int, int]],
    ) -> "FloorPlan":
        num_v = len(pos)
        canon: set[tuple[int, int]] = set()
        adj_sets: list[set[int]] = [set() for _ in range(num_v)]
        for u, v in edges:
            if u == v:
                raise ValueError(f"Self-loop ({u}, {v}) not allowed in a floor plan.")
            if not (0 <= u < num_v and 0 <= v < num_v):
                raise ValueError(f"Edge ({u}, {v}) out of vertex range 0..{num_v - 1}.")
            a, b = (u, v) if u < v else (v, u)
            canon.add((a, b))
            adj_sets[a].add(b)
            adj_sets[b].add(a)
        sorted_edges = tuple(sorted(canon))
        adj = tuple(tuple(sorted(s)) for s in adj_sets)
        return cls(
            n=n,
            m=m,
            pos=tuple(pos),
            edges=sorted_edges,
            adj=adj,
            edge_set=frozenset(sorted_edges),
        )

    @classmethod
    def from_walk(cls, walk: Sequence[Tile], n: int, m: int | None = None) -> "FloorPlan":
        """Embed a 1D corridor walk (v_0, ..., v_L) as a path floor plan."""
        if m is None:
            m = n
        edges = [(t, t + 1) for t in range(len(walk) - 1)]
        return cls.from_graph(n=n, m=m, pos=walk, edges=edges)

    def has_edge(self, u: int, v: int) -> bool:
        a, b = (u, v) if u < v else (v, u)
        return (a, b) in self.edge_set


@dataclass(frozen=True)
class FloorPlanCheckResult:
    valid: bool
    reason: str
    vertex: int | None = None
    other_vertex: int | None = None
    tile: Tile | None = None


def visible_set_fp(fp: FloorPlan, x: int, mode: VisibilityMode) -> set[Tile]:
    """Return V_x subseteq G_{n,m} for vertex x of a floor plan under radius-1 `mode`."""
    cx, cy = fp.pos[x]
    if mode == "plus":
        cand = [(cx, cy), (cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)]
        return {p for p in cand if in_grid(fp.n, fp.m, p)}

    if mode == "box":
        return {
            (cx + dx, cy + dy)
            for dx in (-1, 0, 1)
            for dy in (-1, 0, 1)
            if in_grid(fp.n, fp.m, (cx + dx, cy + dy))
        }

    if mode == "occ":
        vis = {
            p
            for p in [(cx, cy), (cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)]
            if in_grid(fp.n, fp.m, p)
        }
        nbr_tiles = {fp.pos[y] for y in fp.adj[x]}
        for sx in (-1, 1):
            for sy in (-1, 1):
                diag = (cx + sx, cy + sy)
                if not in_grid(fp.n, fp.m, diag):
                    continue
                if (cx + sx, cy) in nbr_tiles or (cx, cy + sy) in nbr_tiles:
                    vis.add(diag)
        return vis

    raise ValueError(f"Unknown visibility mode: {mode}")


def visible_component(fp: FloorPlan, x: int, vis_x: set[Tile]) -> set[int]:
    """Return the connected component I_x of x in H[{y in X : phi(y) in V_x}]."""
    if fp.pos[x] not in vis_x:
        return set()
    seen: set[int] = {x}
    q: deque[int] = deque([x])
    while q:
        u = q.popleft()
        for v in fp.adj[u]:
            if v not in seen and fp.pos[v] in vis_x:
                seen.add(v)
                q.append(v)
    return seen


def check_floorplan(
    fp: FloorPlan,
    mode: VisibilityMode = "box",
    require_c3: bool = True,
) -> FloorPlanCheckResult:
    """Verify whether floor plan (H, phi) is realizable under radius-1 visibility `mode`.

    Set `require_c3=False` to test local inducedness (C2) alone (useful for checking
    whether (C3) is independent of (C2) on branching or room topologies).
    """
    if fp.num_vertices == 0:
        return FloorPlanCheckResult(False, "Empty floor plan.")

    # (F0a) Every tile lies inside physical grid G_{n,m}
    for x, p in enumerate(fp.pos):
        if not in_grid(fp.n, fp.m, p):
            return FloorPlanCheckResult(False, f"Vertex {x} at {p} outside G_{fp.n},{fp.m}.", vertex=x, tile=p)

    # (F0b) Every edge in E_H is an orthogonal unit step
    for u, v in fp.edges:
        if d1(fp.pos[u], fp.pos[v]) != 1:
            return FloorPlanCheckResult(
                False,
                f"Edge ({u},{v}) maps to {fp.pos[u]}--{fp.pos[v]} with d1 != 1.",
                vertex=u,
                other_vertex=v,
            )

    # (F0c) Local neighbor injectivity (generalizes non-backtracking W2)
    for x in range(fp.num_vertices):
        seen_nbr: dict[Tile, int] = {}
        for y in fp.adj[x]:
            p = fp.pos[y]
            if p in seen_nbr:
                return FloorPlanCheckResult(
                    False,
                    f"Vertex {x} has two distinct neighbors {seen_nbr[p]}, {y} mapped to same tile {p}.",
                    vertex=x,
                    other_vertex=y,
                    tile=p,
                )
            seen_nbr[p] = y

    vis_sets: list[set[Tile]] = []
    comps: list[set[int]] = []
    floors: list[set[Tile]] = []

    for x in range(fp.num_vertices):
        vx = visible_set_fp(fp, x, mode)
        ix = visible_component(fp, x, vx)
        # (F1) Local injectivity on I_x
        tile_to_v: dict[Tile, int] = {}
        for y in sorted(ix):
            p = fp.pos[y]
            if p in tile_to_v:
                return FloorPlanCheckResult(
                    False,
                    f"Local collision in I_{x}: vertices {tile_to_v[p]} and {y} both map to {p}.",
                    vertex=x,
                    other_vertex=y,
                    tile=p,
                )
            tile_to_v[p] = y

        # (C2) Local inducedness: for y, z in I_x, d1(phi(y), phi(z)) == 1 iff yz in E_H
        ix_list = sorted(ix)
        for idx_a in range(len(ix_list)):
            y = ix_list[idx_a]
            py = fp.pos[y]
            for idx_b in range(idx_a + 1, len(ix_list)):
                z = ix_list[idx_b]
                pz = fp.pos[z]
                if d1(py, pz) == 1 and not fp.has_edge(y, z):
                    return FloorPlanCheckResult(
                        False,
                        f"(C2) violation at vertex {x}: {y} ({py}) and {z} ({pz}) in I_{x} are adjacent without edge.",
                        vertex=x,
                        other_vertex=z,
                        tile=pz,
                    )

        vis_sets.append(vx)
        comps.append(ix)
        floors.append(set(tile_to_v.keys()))

    # (C3) Edge-wise overlap consistency: F_x & V_y == F_y & V_x for every edge (x, y) in E_H
    if require_c3:
        for x, y in fp.edges:
            lhs = floors[x] & vis_sets[y]
            rhs = floors[y] & vis_sets[x]
            if lhs != rhs:
                diff = sorted(lhs ^ rhs)[0]
                return FloorPlanCheckResult(
                    False,
                    f"(C3) popping on edge ({x},{y}) ({fp.pos[x]}--{fp.pos[y]}) at tile {diff}.",
                    vertex=x,
                    other_vertex=y,
                    tile=diff,
                )

    return FloorPlanCheckResult(True, "Valid")


# ---------------------------------------------------------------------------
# Builders for canonical floor-plan operations (spurs & rigid rooms)
# ---------------------------------------------------------------------------

def graft_spur(
    walk: Sequence[Tile],
    branch_idx: int,
    spur_tiles: Sequence[Tile],
    n: int,
    m: int | None = None,
) -> FloorPlan:
    """Attach a dead-end spur `spur_tiles = (u_1, ..., u_k)` to `walk[branch_idx]`."""
    if m is None:
        m = n
    assert 0 <= branch_idx < len(walk)
    assert len(spur_tiles) >= 1
    pos = list(walk) + list(spur_tiles)
    edges = [(t, t + 1) for t in range(len(walk) - 1)]
    base = len(walk)
    edges.append((branch_idx, base))
    for i in range(len(spur_tiles) - 1):
        edges.append((base + i, base + i + 1))
    return FloorPlan.from_graph(n=n, m=m, pos=pos, edges=edges)


def room_tiles(origin: Tile, width: int, height: int) -> list[Tile]:
    """Return the `width * height` tiles of a rigid rectangular room anchored at `origin`."""
    ox, oy = origin
    return [(ox + dx, oy + dy) for dx in range(width) for dy in range(height)]


def build_room_with_corridors(
    n: int,
    m: int,
    origin: Tile,
    width: int,
    height: int,
    corridors: Sequence[tuple[Tile, Sequence[Tile]]],
) -> FloorPlan:
    """Build a floor plan containing one rigid `width x height` room at `origin`
    plus zero or more corridors attached via doorway tiles inside the room.

    Each item in `corridors` is `(door_tile_inside_room, corridor_tiles_outside)` where
    `corridor_tiles_outside[0]` is adjacent to `door_tile_inside_room`.
    """
    r_tiles = room_tiles(origin, width, height)
    r_idx = {p: i for i, p in enumerate(r_tiles)}
    pos: list[Tile] = list(r_tiles)
    edges: list[tuple[int, int]] = []

    # All internal orthogonal adjacencies inside the rigid room are open edges in E_H
    for i, p in enumerate(r_tiles):
        for j in range(i + 1, len(r_tiles)):
            if d1(p, r_tiles[j]) == 1:
                edges.append((i, j))

    # Attach each corridor to its doorway vertex
    for door_tile, corr in corridors:
        if door_tile not in r_idx:
            raise ValueError(f"Doorway tile {door_tile} not in room {origin} ({width}x{height}).")
        if not corr:
            continue
        prev = r_idx[door_tile]
        for tile in corr:
            nxt = len(pos)
            pos.append(tile)
            edges.append((prev, nxt))
            prev = nxt

    return FloorPlan.from_graph(n=n, m=m, pos=pos, edges=edges)


def run_self_tests() -> None:
    """Cross-check FloorPlan.from_walk against src.core.model.check_walk on all short walks."""
    from src.core.examples import CROSSING_WALK_G4, G3_PERIMETER_CCW, G5_ZERO_WINDING_CYCLE, UTURN_G2
    from src.core.model import DIRS

    # 1. Exact agreement with check_walk on canonical examples
    for walk, n, m in [
        (CROSSING_WALK_G4, 4, 4),
        (G3_PERIMETER_CCW, 3, 3),
        (UTURN_G2, 2, 2),
        (G5_ZERO_WINDING_CYCLE, 5, 3),
    ]:
        fp = FloorPlan.from_walk(walk, n, m)
        for mode in ("plus", "box", "occ"):
            r_walk = check_walk(walk, n, m, mode)
            r_fp = check_floorplan(fp, mode)
            assert r_walk.valid == r_fp.valid, (
                f"Mismatch on walk len {len(walk)} mode={mode}: walk={r_walk}, fp={r_fp}"
            )

    # 2. Exhaustive agreement over ALL non-backtracking anchored walks up to length 6 on G_4
    def dfs(walk: list[Tile], max_len: int) -> None:
        fp = FloorPlan.from_walk(walk, 4, 4)
        for mode in ("plus", "box", "occ"):
            assert check_walk(walk, 4, 4, mode).valid == check_floorplan(fp, mode).valid
        if len(walk) - 1 == max_len:
            return
        x, y = walk[-1]
        for dx, dy in DIRS:
            nxt = (x + dx, y + dy)
            if not in_grid(4, 4, nxt):
                continue
            if len(walk) >= 2 and nxt == walk[-2]:
                continue
            walk.append(nxt)
            dfs(walk, max_len)
            walk.pop()

    dfs([(0, 0)], 6)

    # 3. Rigid 2x2 room alone is valid in G_2, G_3, G_4
    r22 = build_room_with_corridors(3, 3, (0, 0), 2, 2, [])
    for mode in ("plus", "box", "occ"):
        assert check_floorplan(r22, mode).valid, f"2x2 room failed under {mode}"

    print("All floorplans.model self-tests passed.")


if __name__ == "__main__":
    run_self_tests()
