"""Export the small-grid witnesses used in the trailer from the research code."""
import json
from pathlib import Path
from collections import deque
from itertools import combinations
from src.floorplans.model import FloorPlan, check_floorplan
from src.floorplans.trees import binary_tree_winning_set

winning, branches = binary_tree_winning_set(5, 3)
stem = [(0, 1), (1, 1), (2, 1)]
root = (stem[1], stem[2], frozenset(stem[:1]))
assert root in branches


def valid_moves(state):
    prev, (x, y), siblings = state
    for u, v in [(x-1, y), (x+1, y), (x, y-1), (x, y+1)]:
        if (u, v) != prev and all(abs(u-a)+abs(v-b) > 1 for a, b in siblings):
            yield (u, v)


def next_fork(start):
    """Keep the intervening corridors in the proof even when the diagram contracts them."""
    queue = deque([(start, [start[1]])])
    seen = {start}
    while queue:
        state, path = queue.popleft()
        if state in branches:
            return state, path
        w, z, _ = state
        for d in valid_moves(state):
            child = (z, d, frozenset([w]))
            if child in winning and child not in seen:
                seen.add(child)
                queue.append((child, path + [d]))
    raise AssertionError(start)


def split(state):
    w, z, _ = state
    for a, b in combinations(valid_moves(state), 2):
        children = [(z, u, frozenset([w, v])) for u, v in [(a, b), (b, a)]]
        if all(child in winning for child in children):
            return children
    raise AssertionError(state)


positions, edges = stem.copy(), [(0, 1), (1, 2)]
frontier = [(root, 2)]
levels = []
shapes, corridors = [], []
# Keep an extra verified generation for the unfinished tips beyond choice eight.
for depth in range(9):
    following = []
    layer = []
    for state, node in frontier:
        for child in split(state):
            fork, path = next_fork(child)
            parent = node
            directions = ""
            for tile in path:
                x, y = positions[parent]
                directions += {(1, 0): "E", (-1, 0): "W", (0, 1): "N", (0, -1): "S"}[tile[0]-x, tile[1]-y]
                edges.append((parent, len(positions)))
                parent = len(positions)
                positions.append(tile)
            following.append((fork, parent))
            if directions not in shapes:
                shapes.append(directions)
            layer.append(shapes.index(directions))
    corridors.append(layer)
    if depth < 8:
        levels.append(len(following))
    frontier = following
check = check_floorplan(FloorPlan.from_graph(5, 3, positions, edges))
assert check.valid, check
print(f"Verified {len(positions)} virtual tiles and {len(frontier)} continuing branches.")
arms = [child[1] for child in split(root)]
Path(__file__).with_name("examples.json").write_text(
    json.dumps(dict(levels=levels, stem=stem, arms=arms, shapes=shapes, corridors=corridors)) + "\n", encoding="utf-8")
