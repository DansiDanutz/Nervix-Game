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


def call_args(fn, name):
    """Literal positional and keyword args of every call to `name` inside fn."""
    out = []
    for n in ast.walk(fn):
        if isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == name:
            out.append(([ast.literal_eval(a) for a in n.args if isinstance(a, ast.Constant)],
                        {k.arg: ast.literal_eval(k.value) for k in n.keywords if isinstance(k.value, ast.Constant)}))
    return out


def material_call(fn, key):
    """The call expression assigned to dict key `key` in fn's `out = {...}`."""
    for n in ast.walk(fn):
        if isinstance(n, ast.Dict):
            for k, v in zip(n.keys, n.values):
                if isinstance(k, ast.Constant) and k.value == key and isinstance(v, ast.Call):
                    return v.func.id, [ast.literal_eval(a) for a in v.args if isinstance(a, ast.Constant)], \
                        {kw.arg: ast.literal_eval(kw.value) for kw in v.keywords if isinstance(kw.value, ast.Constant)}
    raise KeyError(key)


class MaterialsTest(unittest.TestCase):
    """The rebuilt slice uses the r1 stone, roof and cobble textures and metal/clay factors main ships."""

    def setUp(self):
        self.lib = function(parse("arrival_matlib.py"), "build_fid_materials")
        self.base = function(parse("arrival_materials.py"), "_base_materials")

    def test_walls_and_roofs_use_the_shipped_generators(self):
        used = calls(self.lib)
        self.assertIn("make_rubble", used)
        self.assertIn("make_roof_tiles", used)
        self.assertNotIn("make_sandstone", used)
        self.assertNotIn("make_barrel_tiles", used)

    def test_cobbles_use_the_shipped_sett_sizes(self):
        got = {a[0]: (a[2], k["cells"], k["grout"]) for a, k in call_args(self.lib, "make_cobbles")}
        self.assertEqual(got, {"ar_cobble_warm.png": (13, 18, 0.07),
                               "ar_cobble_plum.png": (31, 16, 0.07),
                               "ar_cobble_cream.png": (41, 10, 0.05)})

    def test_roof_tiles_keep_the_shipped_factors(self):
        fn, args, kw = material_call(self.lib, "roof")
        self.assertEqual((fn, args[1:], kw.get("normal_strength")), ("_image_material", [0.7, 2.0], 0.9))

    def test_metals_and_clay_keep_the_shipped_factors(self):
        self.assertEqual(material_call(self.lib, "gold")[1], ["ar_gold", "#E7B54E", 0.22, 1.0])
        self.assertEqual(material_call(self.lib, "brass")[1], ["ar_brass", "#C2913E", 0.30, 1.0])
        self.assertEqual(material_call(self.lib, "clay")[:2], ("_flat", ["ar_clay_pot", "#B86A3E", 0.65]))

    def test_teal_keeps_the_shipped_colours(self):
        self.assertEqual(material_call(self.base, "teal")[1], ["ar_teal", "#2F7F78", 0.60])
        self.assertEqual(material_call(self.base, "teal_light")[1][:2], ["ar_teal_awning", "#3C978C"])


if __name__ == "__main__":
    unittest.main()
