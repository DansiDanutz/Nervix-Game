"""The rebuilt A01 slice keeps the gate-calibrated values that main ships (pure Python, no Blender).

The r2 script edits (tall 12.6 m arch, sky light 0.45, smoothed 4096 bake) were never shipped in a
built glb; rebuilding with them reddened the street sky band and blurred the far paving.

Run:  python3 -m unittest discover -s blender/tests -p 'test_arrival_*.py'
"""

import ast
import os
import unittest

SCRIPTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")


def parse(name):
    with open(os.path.join(SCRIPTS, name)) as fh:
        return ast.parse(fh.read())


def constants(tree):
    out = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            try:
                out[node.targets[0].id] = ast.literal_eval(node.value)
            except ValueError:
                pass
    return out


def function(tree, name):
    return next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == name)


def calls(fn):
    return {n.func.id if isinstance(n.func, ast.Name) else getattr(n.func, "attr", None)
            for n in ast.walk(fn) if isinstance(n, ast.Call)}


def arg_default(tree, flag):
    for n in ast.walk(tree):
        if isinstance(n, ast.Call) and getattr(n.func, "attr", None) == "add_argument" and n.args \
                and isinstance(n.args[0], ast.Constant) and n.args[0].value == flag:
            return next(ast.literal_eval(k.value) for k in n.keywords if k.arg == "default")
    raise KeyError(flag)


class SkylineTest(unittest.TestCase):
    def setUp(self):
        self.tree = parse("arrival_skyline.py")
        self.c = constants(self.tree)

    def test_the_end_arch_stays_low_in_the_sky_band(self):
        self.assertLessEqual(self.c["ARCH_ATTIC_TOP"], 8.1)

    def test_the_end_arch_is_the_shipped_pierced_three_bay_gate(self):
        self.assertIn("arcade", calls(function(self.tree, "_end_arch")))
        self.assertNotIn("arch_bay", calls(function(self.tree, "_end_arch")))

    def test_sky_fill_is_the_shipped_strength(self):
        self.assertGreaterEqual(self.c["SKY_LIGHT_STRENGTH"], 0.72)


class BakeTest(unittest.TestCase):
    def setUp(self):
        self.tree = parse("arrival_bake.py")

    def test_bake_defaults_are_the_shipped_atlas(self):
        self.assertEqual(arg_default(self.tree, "--size"), 2048)
        self.assertEqual(arg_default(self.tree, "--samples"), 48)

    def test_the_lightmap_is_not_blurred(self):
        self.assertNotIn("_smooth", calls(function(self.tree, "encode")))


if __name__ == "__main__":
    unittest.main()
