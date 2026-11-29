"""The arrival view exposure the game ships equals the Blender grade plus the game lift (clarity A2).

Pure Python, no Blender needed.
Run:  python3 -m unittest discover -s blender/tests -p 'test_arrival_*.py'
"""

import ast
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.join(HERE, "..", "scripts")
sys.path.insert(0, SCRIPTS)

import arrival_view as av  # noqa: E402

MANIFEST = os.path.join(HERE, "..", "..", "app", "public", "slice", "manifest.json")


def build_exposure_stops():
    """EXPOSURE from build_arrival_slice.py, read from source (that module needs bpy)."""
    with open(os.path.join(SCRIPTS, "build_arrival_slice.py")) as fh:
        tree = ast.parse(fh.read())
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(getattr(t, "id", None) == "EXPOSURE" for t in node.targets):
            return ast.literal_eval(node.value)
    raise AssertionError("EXPOSURE not found in build_arrival_slice.py")


class ArrivalViewTest(unittest.TestCase):
    def test_manifest_exposure_is_the_grade_plus_the_game_lift(self):
        with open(MANIFEST) as fh:
            shipped = json.load(fh)["runtime_layout"]["plaza"]["lighting"]["view"]["exposure"]
        self.assertEqual(shipped, av.view_exposure(build_exposure_stops()))

    def test_the_lift_is_the_measured_1_6(self):
        self.assertEqual(av.view_exposure(build_exposure_stops()), 1.6)

    def test_rounding_keeps_four_digits(self):
        # 2 ** 0.3 = 1.23114...: a 2-digit round would silently ship 1.23.
        self.assertEqual(av.view_exposure(0.3 - av.GAME_EXPOSURE_LIFT), 1.2311)


if __name__ == "__main__":
    unittest.main()
