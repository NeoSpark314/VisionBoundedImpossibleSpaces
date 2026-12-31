"""Run from the repository root with python -m trailer.verify."""
import json
from pathlib import Path
from src.floorplans.model import FloorPlan, check_floorplan, visible_set_fp, visible_component

data = json.loads(Path(__file__).with_name("layout.json").read_text())
fp = FloorPlan.from_graph(data["width"], data["height"], list(map(tuple, data["pos"])), data["edges"])
check = check_floorplan(fp)
assert check.valid, check
route = data["route"]
assert all(fp.has_edge(a, b) for a, b in zip(route, route[1:]))
assert fp.pos[1:3] == fp.pos[19:21]
assert len(fp.adj[6]) == 3
boxes = [visible_set_fp(fp, x, "box") for x in route]
assert len(boxes[4]) == len(boxes[5]) == 9 and len(boxes[4] & boxes[5]) == 6
floors = [{fp.pos[y] for y in visible_component(fp, x, boxes[x])} for x in route]
assert (4, 0) in floors[2] - floors[20]
assert (3, 1) in floors[20] - floors[2]
assert all(not {(4, 0), (3, 1)} & boxes[i] for i in range(8, 16))
print(f"Verified {fp.num_vertices} nodes, {fp.num_edges} edges, 9 m return and hidden swap.")
