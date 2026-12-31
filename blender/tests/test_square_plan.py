"""The round square's plan: every plot reachable, nothing overlapping, the kept doors where they are today.

    python3 -m unittest blender/tests/test_square_plan.py
"""

import json
import math
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
sys.path.insert(0, os.path.join(HERE, "..", "scripts"))

import square_plan as plan  # noqa: E402

with open(os.path.join(ROOT, "app/public/slice/manifest.json"), encoding="utf-8") as file:
    LIVE = json.load(file)["runtime_layout"]
with open(os.path.join(ROOT, "shared/contracts/house-plots.json"), encoding="utf-8") as file:
    FROZEN = json.load(file)

PLAYER_R = 0.35


def hits(box, x, z, grow=0.0):
    return box["minX"] - grow < x < box["maxX"] + grow and box["minZ"] - grow < z < box["maxZ"] + grow


class SquarePlan(unittest.TestCase):
    def setUp(self):
        self.plots = {p["id"]: p for p in plan.plots()}
        self.solid = plan.obstacles(LIVE["plaza"]["obstacles"], plan.corner_boxes())

    def test_every_frozen_street_plot_is_kept_and_at_least_six_are_new(self):
        frozen = {p["id"] for p in FROZEN["plots"]}
        self.assertLessEqual(frozen, set(self.plots))
        self.assertGreaterEqual(len(set(self.plots) - frozen), 6)
        self.assertNotIn("slot-11", self.plots, "slot-11 is inside the salon")

    def test_the_kept_plots_do_not_move(self):
        for live in LIVE["plots"]:
            if live["id"] in plan.KEPT:
                self.assertEqual(self.plots[live["id"]]["door"], live["door"])
                self.assertAlmostEqual(self.plots[live["id"]]["yaw"], live["yaw"], 5)

    def test_every_ring_door_faces_the_fountain(self):
        fx, fz = plan.FOUNTAIN
        for plot in self.plots.values():
            if plot["id"] in plan.KEPT:
                continue
            (x, _, z), (ox, oz) = plot["door"], plot["outward"]
            far = math.hypot(fx - x, fz - z)
            self.assertAlmostEqual(((fx - x) * ox + (fz - z) * oz) / far, 1, 4)

    def test_houses_do_not_overlap(self):
        houses = [plan.footprint(p) for p in self.plots.values()]
        for i, a in enumerate(houses):
            for b in houses[i + 1:]:
                self.assertFalse(plan.overlap(a, b), (a, b))

    def test_a_player_can_stand_at_every_door_and_at_the_spawn(self):
        spots = [(p["id"], p["door"][0] + p["outward"][0] * 0.6, p["door"][2] + p["outward"][1] * 0.6) for p in self.plots.values()]
        spots += [("spawn", *plan.SPAWN[:2]), ("casino", 0, -5.2), ("market", 32, 1)]
        for name, x, z in spots:
            blocked = [b for b in self.solid if hits(b, x, z, PLAYER_R)]
            self.assertEqual(blocked, [], name)
            self.assertTrue(hits(plan.BOUNDS, x, z), name)

    def test_no_door_threshold_is_inside_a_wall(self):
        for plot in self.plots.values():
            x, _, z = plot["door"]
            self.assertEqual([b for b in self.solid if hits(b, x, z)], [], plot["id"])

    def test_nothing_tall_stands_between_the_spawn_and_the_casino(self):
        (sx, sz), eye = plan.SPAWN[:2], 4.0  # the camera stands behind the player
        for x, z in plan.HEART_LAMPS:
            for goal in (-plan.CASINO_HALF, 0, plan.CASINO_HALF, plan.SIDE_DOOR[0]):
                t = (sz + eye - z) / (sz + eye - plan.CASINO_DOOR[1])
                self.assertGreater(abs(sx + (goal - sx) * t - x), 0.9, (x, z, goal))

    def test_a_player_can_stand_at_both_casino_doors(self):
        (x, z), (sx, sz) = plan.CASINO_DOOR, plan.SIDE_DOOR
        for spot in ((x, z + 0.6), (x, z + 2.0), (sx + 0.9, sz + 0.9), (sx + 1.6, sz + 1.6)):
            self.assertEqual([b for b in self.solid if hits(b, *spot, PLAYER_R)], [], spot)

    def test_street_furniture_is_solid_and_clear_of_doors_houses_and_the_view_from_the_spawn(self):
        pieces = plan.furniture()
        self.assertTrue({"tree", "trough", "bench", "table", "lamp"} <= {p["kind"] for p in pieces})
        houses = [plan.footprint(p) for p in self.plots.values()]
        for piece in pieces:
            shape, name = plan.ground_of(piece), (piece["kind"], piece["x"], piece["z"])
            self.assertTrue(any(hits(b, piece["x"], piece["z"], 0.01) for b in self.solid), name)
            self.assertFalse(any(plan.overlap(shape, house) for house in houses), name)
            doors = [math.hypot(piece["x"] - p["door"][0], piece["z"] - p["door"][2]) for p in self.plots.values()]
            self.assertGreater(min(doors), 2.0, name)
            in_front = piece["z"] < plan.SPAWN[1] + 6 and abs(piece["x"] - plan.SPAWN[0]) < 5
            self.assertFalse(in_front, name)

    def test_only_sides_that_can_be_seen_are_dressed_and_every_row_end_is(self):
        for end, side in (("slot-13", "left"), ("slot-22", "right"), ("slot-23", "left"), ("slot-15", "right"), ("slot-12", "back")):
            self.assertIn(side, plan.open_sides(end))
        self.assertEqual(plan.open_sides("slot-20"), ())

    def test_the_written_file_matches_the_plan(self):
        with open(plan.OUT, encoding="utf-8") as file:
            self.assertEqual(json.load(file), json.loads(json.dumps(plan.facts())))

    def test_every_door_can_be_walked_to_and_nobody_leaves_the_square(self):
        step = 0.5
        start = (round(plan.SPAWN[0] / step), round(plan.SPAWN[1] / step))
        seen, queue = {start}, [start]
        while queue:
            i, j = queue.pop()
            for n in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                x, z = n[0] * step, n[1] * step
                if n in seen or not hits(plan.BOUNDS, x, z, -PLAYER_R) or any(hits(b, x, z, PLAYER_R) for b in self.solid):
                    continue
                seen.add(n)
                queue.append(n)
        reached = [(i * step, j * step) for i, j in seen]
        goals = {p["id"]: (p["door"][0], p["door"][2]) for p in self.plots.values()}
        for name, (x, z) in {**goals, "casino": (0, -9.7), "market": (32, 1.6)}.items():
            self.assertLess(min(math.hypot(x - a, z - b) for a, b in reached), 2.4, name)
        fx, fz = plan.FOUNTAIN
        for x, z in reached:
            in_ring = math.hypot(x - fx, z - fz) < plan.RING_R + 4.5
            in_street = -13 < x < plan.STREET_END and -10 < z < 5.0
            self.assertTrue(in_ring or in_street, (x, z))


if __name__ == "__main__":
    unittest.main()
