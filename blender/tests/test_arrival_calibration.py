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


class PbrPavingAndStoneTest(unittest.TestCase):
    """Step 3 PBR materials: A03 fan-cobble paving + CC0 Poly Haven sandstone masonry & clay roof tiles."""

    PBR_DIR = os.path.join(SCRIPTS, "..", "textures", "arrival", "pbr")
    REQUIRED_MAPS = (
        "a03_cobble_warm.jpg",
        "a03_cobble_warm_n.jpg",
        "a03_cobble_plum.jpg",
        "a03_cobble_cream.jpg",
        "sandstone_blocks_05_diffuse.jpg",
        "sandstone_blocks_05_nor_gl.jpg",
        "sandstone_blocks_05_rough.jpg",
        "clay_roof_tiles_02_diffuse.jpg",
        "clay_roof_tiles_02_nor_gl.jpg",
        "clay_roof_tiles_02_rough.jpg",
    )

    def test_required_pbr_maps_exist_on_disk(self):
        for name in self.REQUIRED_MAPS:
            path = os.path.join(self.PBR_DIR, name)
            self.assertTrue(os.path.isfile(path), f"missing PBR map: {name}")

    def test_build_fid_materials_uses_pbr_helper(self):
        fn = function(parse("arrival_matlib.py"), "build_fid_materials")
        pbr_args = [
            ast.literal_eval(n.args[0])
            for n in ast.walk(fn)
            if isinstance(n, ast.Call) and getattr(n.func, "id", None) == "_pbr" and n.args
        ]
        for name in self.REQUIRED_MAPS:
            self.assertIn(name, pbr_args)


class GoldenHourVistaTest(unittest.TestCase):
    """Step 4 golden-hour sky & sunlit Mediterranean hillside vista invariants."""

    def test_polygonal_cloud_blobs_are_retired_in_favour_of_sky_shader(self):
        fn = function(parse("arrival_skyline_far.py"), "_clouds")
        self.assertNotIn("blob", calls(fn))

    def test_vista_uses_sunlit_aerial_haze_materials(self):
        with open(os.path.join(SCRIPTS, "arrival_matlib.py")) as fh:
            src = fh.read()
        for key in ('"haze_stone"', '"haze_stone_pale"', '"hill_roof"', '"hill_cypress"', '"hill_olive"', '"hill_olive_sun"'):
            self.assertIn(key, src)


if __name__ == "__main__":
    unittest.main()
