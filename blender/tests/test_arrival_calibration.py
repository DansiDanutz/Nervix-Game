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


def _luma(hex_colour):
    r, g, b = (int(hex_colour[i:i + 2], 16) / 255.0 for i in (1, 3, 5))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


class WarmCobbleReadsAtDistanceTest(unittest.TestCase):
    """The Rodin fountain rebuild lost the far-paving detail main's frame got from black seam
    artefacts; dark grout with slightly lifted stones keeps the setts legible without a darker frame."""

    def warm_call(self):
        fn = function(parse("arrival_matlib.py"), "build_fid_materials")
        return next(n for n in ast.walk(fn) if isinstance(n, ast.Call)
                    and getattr(n.func, "id", None) == "make_cobbles"
                    and ast.literal_eval(n.args[0]) == "ar_cobble_warm.png")

    def test_warm_grout_is_dark(self):
        self.assertLess(_luma(ast.literal_eval(self.warm_call().args[2])), 0.12)

    def test_warm_stones_are_lifted_to_keep_mean_brightness(self):
        gains = {k.arg: ast.literal_eval(k.value) for k in self.warm_call().keywords}
        self.assertAlmostEqual(gains.get("stone_gain", 1.0), 1.12, places=3)

    def test_warm_setts_are_large_enough_to_survive_minification(self):
        kw = {k.arg: ast.literal_eval(k.value) for k in self.warm_call().keywords}
        self.assertLessEqual(kw["cells"], 18)
        self.assertGreaterEqual(kw["grout"], 0.10)

    def test_make_cobbles_accepts_stone_gain(self):
        fn = function(parse("arrival_textures.py"), "make_cobbles")
        self.assertIn("stone_gain", [a.arg for a in fn.args.args])


if __name__ == "__main__":
    unittest.main()
