"""Unit tests for decomposed arrival plaza obstacles (pure Python, no Blender needed).

Run:  python3 -m unittest discover -s blender/tests -p 'test_arrival_obstacles.py'
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))

from arrival_obstacles import (  # noqa: E402
    DECOMPOSED_OBSTACLE_MESHES,
    EXTRA_OBSTACLE_MESHES,
    decomposed_casino_obstacles,
    portal_to_runtime,
    runtime_to_portal,
)

PLAYER_R = 0.35


def blocked(boxes, x, z, radius=PLAYER_R):
    return any(
        b["minX"] - radius < x < b["maxX"] + radius and b["minZ"] - radius < z < b["maxZ"] + radius
        for b in boxes
    )


class ArrivalObstaclesTest(unittest.TestCase):
    def setUp(self):
        self.boxes = decomposed_casino_obstacles()

    def test_front_casino_stairs_and_doorway_reveal_are_walkable_to_the_doors(self):
        # Walking up the central red carpet (x = 0) from street (-5.5) into the doorway reveal (-8.8).
        for z in (-5.5, -6.2, -6.6, -7.2, -8.0, -8.5, -8.8):
            self.assertFalse(blocked(self.boxes, 0.0, z), f"main stair blocked at (0, {z})")
        # Stopped cleanly by the closed sunburst door leaves at z = -9.2.
        self.assertTrue(blocked(self.boxes, 0.0, -9.2))

    def test_facade_columns_cheeks_and_lemon_trees_block_walking(self):
        for pt in ((-2.55, -7.75), (2.55, -7.75), (-4.15, -7.5), (4.15, -7.5), (-5.7, -6.9), (5.7, -6.9)):
            self.assertTrue(blocked(self.boxes, pt[0], pt[1], radius=0.0), f"facade solid not blocked at {pt}")

    def test_west_perron_red_carpet_stair_is_walkable_and_cheeks_block(self):
        for x in (-6.8, -6.0, -5.2, -4.4, -3.5, -2.5):
            self.assertFalse(blocked(self.boxes, x, -5.8), f"west perron blocked at ({x}, -5.8)")
        self.assertTrue(blocked(self.boxes, -5.0, -4.75, radius=0.0))
        self.assertTrue(blocked(self.boxes, -5.0, -7.15, radius=0.0))

    def test_east_portal_red_carpet_stair_and_landing_are_walkable_up_to_doors(self):
        # Walking straight up the east red carpet (u = 2.5) from v = 3.5 all the way to v = 0.55.
        for v in (3.5, 2.5, 2.0, 1.5, 1.0, 0.6, 0.55):
            rx, rz = portal_to_runtime(2.5, v)
            self.assertFalse(blocked(self.boxes, rx, rz), f"east portal stair blocked at v={v} ({rx:.2f}, {rz:.2f})")

    def test_east_portal_wall_columns_cheeks_and_urns_block_walking(self):
        # Solid wall behind the doors (v = -0.4 across the whole front) blocks everywhere.
        for u in (0.4, 1.0, 1.8, 2.5, 3.2, 4.0, 4.6):
            rx, rz = portal_to_runtime(u, -0.4)
            self.assertTrue(blocked(self.boxes, rx, rz, radius=0.0), f"portal wall gap at u={u}")
        # Columns on the landing block.
        for u in (0.75, 4.25):
            rx, rz = portal_to_runtime(u, 0.5)
            self.assertTrue(blocked(self.boxes, rx, rz, radius=0.0), f"portal column not blocked at u={u}")
        # Stair cheeks and urns block.
        for u in (0.14, 4.86):
            rx, rz = portal_to_runtime(u, 1.5)
            self.assertTrue(blocked(self.boxes, rx, rz, radius=0.0), f"portal cheek not blocked at u={u}")
            ux, uz = portal_to_runtime(u, 2.33)
            self.assertTrue(blocked(self.boxes, ux, uz, radius=0.0), f"portal urn not blocked at u={u}")

    def test_portal_body_boxes_never_spill_onto_landing(self):
        # Every tall wall box (top_y >= 5.0) in the east portal has all 4 corners at v <= 0.05.
        for b in self.boxes:
            if b["top_y"] >= 5.0 and b["minX"] >= 7.0:
                for cx in (b["minX"], b["maxX"]):
                    for cz in (b["minZ"], b["maxZ"]):
                        _, v = runtime_to_portal(cx, cz)
                        self.assertLessEqual(v, 0.05, f"portal wall box {b} spills onto landing (v={v:.3f})")

    def test_mesh_sets_include_stairs_and_arcade_fittings(self):
        self.assertIn("casino_portal_stair", DECOMPOSED_OBSTACLE_MESHES)
        self.assertIn("casino_perron_W", DECOMPOSED_OBSTACLE_MESHES)
        self.assertIn("arcade_shop_fittings", EXTRA_OBSTACLE_MESHES)
        self.assertIn("arcade_goods", EXTRA_OBSTACLE_MESHES)


if __name__ == "__main__":
    unittest.main()
