"""The street-walk lane (runtime z in [4.65, 5.35], runtime z = -blender y) stays clear of potted olives.

Pure Python: reads the square-olive placements from arrival_dressing._density with ast.
Measured in the exported GLB: a potted olive's obstacle box reaches 1.2 * s from its centre.
"""

import ast
import os
import unittest

SCRIPTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")
LANE_Z = (4.65, 5.35)
OLIVE_REACH_PER_SCALE = 1.2
# The walk camera (3.25 m behind, ~2 m up) sweeps a wider band: crowns there fill the frame dark.
CAMERA_BAND_Z = (3.5, 6.5)
CROWN_REACH_PER_SCALE = 1.65
GATE_TOP_MAX = 8.1   # the low three-bay gate; the r2 12.6 m arch filled the walk's sky band


def _square_olives() -> list:
    with open(os.path.join(SCRIPTS, "arrival_dressing.py")) as fh:
        tree = ast.parse(fh.read())
    fn = next(n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name == "_density")
    for node in ast.walk(fn):
        if isinstance(node, ast.For) and "potted_olive" in ast.unparse(node.body[0]):
            return [tuple(e.value if isinstance(e, ast.Constant) else -e.operand.value for e in t.elts)
                    for t in node.iter.args[0].elts]
    raise AssertionError("square olive loop not found in _density")


class StreetLaneClearTest(unittest.TestCase):
    def test_square_olives_found(self) -> None:
        self.assertGreaterEqual(len(_square_olives()), 4)

    def test_no_square_olive_reaches_the_lane(self) -> None:
        for x, y, s in _square_olives():
            z = -y
            reach = OLIVE_REACH_PER_SCALE * s
            clear = z + reach < LANE_Z[0] or z - reach > LANE_Z[1]
            self.assertTrue(clear, f"olive at blender ({x}, {y}) s={s} spans runtime z "
                                   f"[{z - reach:.2f}, {z + reach:.2f}] across the lane {LANE_Z}")

    def test_no_square_olive_crown_enters_the_camera_band(self) -> None:
        for x, y, s in _square_olives():
            z = -y
            reach = CROWN_REACH_PER_SCALE * s
            clear = z + reach < CAMERA_BAND_Z[0] or z - reach > CAMERA_BAND_Z[1]
            self.assertTrue(clear, f"olive crown at blender ({x}, {y}) s={s} spans runtime z "
                                   f"[{z - reach:.2f}, {z + reach:.2f}] across the camera band {CAMERA_BAND_Z}")


class StreetGateHeightTest(unittest.TestCase):
    def test_end_gate_stays_low(self) -> None:
        with open(os.path.join(SCRIPTS, "arrival_skyline.py")) as fh:
            tree = ast.parse(fh.read())
        consts = {t.id: ast.literal_eval(n.value) for n in tree.body if isinstance(n, ast.Assign)
                  for t in n.targets if isinstance(t, ast.Name) and isinstance(n.value, ast.Constant)}

        def value(arg):
            return consts[arg.id] if isinstance(arg, ast.Name) else ast.literal_eval(arg)

        fn = next(n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name == "_end_arch")
        tops = []
        for node in ast.walk(fn):
            if isinstance(node, ast.Call) and ast.unparse(node.func) == "kit.box_mm":
                tops.append(value(node.args[-1]))
            if isinstance(node, ast.Call) and ast.unparse(node.func) == "kit.arcade":
                tops.append(value(node.args[8]))
        self.assertTrue(tops, "no gate geometry found in _end_arch")
        self.assertLessEqual(max(tops), GATE_TOP_MAX)


if __name__ == "__main__":
    unittest.main()
