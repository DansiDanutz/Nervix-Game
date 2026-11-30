"""Unit tests for the Poly Haven planter spec (pure Python, no Blender needed).

Run:  python3 -m unittest discover -s blender/tests -p 'test_arrival_*.py'
"""

import hashlib
import json
import math
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.join(HERE, "..", "scripts")
ASSETS = os.path.join(HERE, "..", "assets", "planters")
sys.path.insert(0, SCRIPTS)

from arrival_planter_spec import (  # noqa: E402
    FAMILIES, PLANT_PREFIX, blocks_walking, bush_clumps, glb_stats, olive_clumps, owner_key, variant_name,
)

MAX_VARIANT_TRIS = 1100          # per imported plant mesh
MAX_PLANT_TRIS = 100_000         # every instance placed in the arrival slice
CROWNS, BUSHES = 14, 15          # call-site counts in the arrival modules (upper bound)


def sha256(path):
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


class LockTest(unittest.TestCase):
    def setUp(self):
        with open(os.path.join(ASSETS, "planters.lock.json")) as fh:
            self.lock = json.load(fh)

    def test_every_shipped_file_matches_its_locked_hash(self):
        for name, entry in self.lock["files"].items():
            self.assertEqual(sha256(os.path.join(ASSETS, name)), entry["sha256"], name)

    def test_locked_triangle_counts_match_the_models(self):
        for glb, _, _, _ in FAMILIES.values():
            stats = glb_stats(os.path.join(ASSETS, glb))
            self.assertEqual(self.lock["files"][glb]["tris"], {n: s["tris"] for n, s in stats.items()}, glb)

    def test_every_family_file_is_locked(self):
        for glb, albedo, normal, _ in FAMILIES.values():
            for name in (glb, albedo, normal):
                self.assertIn(name, self.lock["files"])

    def test_sources_are_cc0_poly_haven(self):
        for src in self.lock["sources"].values():
            self.assertEqual(src["licence"], "CC0")
            self.assertTrue(src["url"].startswith("https://dl.polyhaven.org/"))
            self.assertTrue(src["authors"])


class BudgetTest(unittest.TestCase):
    def test_each_variant_exists_and_stays_light(self):
        for kind, (glb, _, _, variants) in FAMILIES.items():
            stats = glb_stats(os.path.join(ASSETS, glb))
            for k in range(len(variants)):
                name = variant_name(kind, k)
                self.assertIn(name, stats, name)
                self.assertLessEqual(stats[name]["tris"], MAX_VARIANT_TRIS, name)
                self.assertGreater(stats[name]["size"][1], 0.0, name)

    def test_all_placed_plants_fit_the_budget(self):
        tris = {}
        for kind, (glb, _, _, _) in FAMILIES.items():
            tris.update({n: s["tris"] for n, s in glb_stats(os.path.join(ASSETS, glb)).items()})
        crown = sum(tris[variant_name(p["kind"], p["variant"])] for p in olive_clumps(0, 0, 0, 1.0, 0.0))
        bush = max(sum(tris[variant_name(p["kind"], p["variant"])] for p in bush_clumps(x, 1.0, 0.6, 0.5, c))
                   for x in range(8) for c in ("flower_magenta", "flower_violet"))
        self.assertLess(CROWNS * crown + BUSHES * bush, MAX_PLANT_TRIS)


class OliveClumpsTest(unittest.TestCase):
    def test_five_olive_clumps_ring_the_trunk_top(self):
        ps = olive_clumps(2.0, -3.0, 0.6, 1.0, 0.0)
        self.assertEqual(len(ps), 5)
        for p in ps:
            self.assertEqual(p["kind"], "olive")
            x, y, z = p["loc"]
            self.assertAlmostEqual(math.hypot(x - 2.0, y + 3.0), 0.45, places=6)
            self.assertGreaterEqual(z, 0.6 + 1.2)
            self.assertLessEqual(z, 0.6 + 1.6)

    def test_clumps_scale_with_the_tree(self):
        small, big = olive_clumps(0, 0, 0, 1.0, 0.3), olive_clumps(0, 0, 0, 2.0, 0.3)
        for a, b in zip(small, big):
            self.assertAlmostEqual(b["scale"], 2 * a["scale"])
            self.assertAlmostEqual(b["loc"][2], 2 * a["loc"][2])

    def test_alternate_clumps_turn_a_quarter_off_their_spoke(self):
        for k, p in enumerate(olive_clumps(1.0, -2.0, 0.0, 1.0, 0.4)):
            spoke = math.atan2(p["loc"][1] + 2.0, p["loc"][0] - 1.0)
            off = (p["yaw"] - spoke) % math.pi
            self.assertAlmostEqual(min(off, math.pi - off), (k % 2) * math.pi / 2, places=6)

    def test_is_deterministic(self):
        self.assertEqual(olive_clumps(1, 2, 3, 1.1, 0.7), olive_clumps(1, 2, 3, 1.1, 0.7))


class BushClumpsTest(unittest.TestCase):
    def test_one_periwinkle_and_two_gazania(self):
        kinds = sorted(p["kind"] for p in bush_clumps(1.0, 2.0, 0.62, 0.42, "flower_magenta"))
        self.assertEqual(kinds, ["gazania", "gazania", "periwinkle"])

    def test_plants_sit_on_the_soil(self):
        for p in bush_clumps(1.0, 2.0, 0.62, 0.42, "flower_magenta"):
            self.assertAlmostEqual(p["loc"][2], 0.62)

    def test_violet_planters_get_the_taller_periwinkle(self):
        def peri(c):
            return next(p for p in bush_clumps(0, 0, 0, 0.42, c) if p["kind"] == "periwinkle")["scale"]
        self.assertGreater(peri("flower_violet"), peri("flower_magenta"))

    def test_variants_are_valid_and_vary_along_a_row(self):
        seen = set()
        for x in range(8):
            for p in bush_clumps(x * 0.8, 1.0, 0.6, 0.42, "flower_magenta"):
                self.assertLess(p["variant"], len(FAMILIES[p["kind"]][3]))
                seen.add((p["kind"], p["variant"]))
        self.assertGreater(len(seen), 4)

    def test_the_two_gazania_of_a_bush_differ(self):
        for x in range(-12, 12):
            for y in range(-12, 12):
                gaz = [p["variant"] for p in bush_clumps(x * 0.7, y * 0.9, 0.6, 0.42) if p["kind"] == "gazania"]
                self.assertNotEqual(gaz[0], gaz[1], (x, y))


class NamingTest(unittest.TestCase):
    def test_variant_names_use_the_plant_prefix(self):
        self.assertEqual(variant_name("gazania", 7), "ph_gazania_h")
        self.assertTrue(variant_name("olive", 0).startswith(PLANT_PREFIX))

    def test_owner_key_prefers_the_plant_owner(self):
        self.assertEqual(owner_key("ph_square_olive_1_003", "square_olive_1"), "square_olive_1")

    def test_owner_key_strips_reimport_suffixes(self):
        self.assertEqual(owner_key("square_olive_1.001", None), "square_olive_1")
        self.assertEqual(owner_key("street_props", ""), "street_props")

    def test_plants_never_block_walking(self):
        self.assertFalse(blocks_walking({"arrival_obstacle": True, "arrival_plant_of": "square_olive_1"}))
        self.assertTrue(blocks_walking({"arrival_obstacle": True}))
        self.assertFalse(blocks_walking({}))

    def test_plants_do_not_inherit_the_obstacle_tag(self):
        with open(os.path.join(SCRIPTS, "arrival_planters.py")) as fh:
            self.assertNotIn('o["arrival_obstacle"]', fh.read())

    def test_export_filters_obstacles_with_blocks_walking(self):
        with open(os.path.join(SCRIPTS, "export_arrival_slice.py")) as fh:
            self.assertIn("blocks_walking(o)", fh.read())

    def test_bake_skips_the_plant_instances(self):
        with open(os.path.join(SCRIPTS, "arrival_bake.py")) as fh:
            src = fh.read()
        start = src.index("SKIP_PREFIX = (")
        self.assertIn('"ph_"', src[start:src.index(")", start)])

    def test_bake_uses_the_scene_sun_without_a_gain(self):
        with open(os.path.join(SCRIPTS, "arrival_bake.py")) as fh:
            src = fh.read()
        self.assertNotIn("BAKE_SUN_GAIN", src)
        self.assertNotIn("sun_gain(", src)


A01_SUN_POSITION = (-33.08, 39.09, 31.27)   # the shipped A01 manifest sun (three.js axes)
A01_SUN_INTENSITY = 4.05


def build_constants():
    import ast
    with open(os.path.join(SCRIPTS, "build_arrival_slice.py")) as fh:
        tree = ast.parse(fh.read())
    out = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            try:
                out[node.targets[0].id] = ast.literal_eval(node.value)
            except ValueError:
                pass
    return out


class SunTest(unittest.TestCase):
    """The rebuilt slice keeps the A01 sun that main ships (a lower sun reddens the gate wall)."""

    def test_sun_matches_the_shipped_a01_manifest(self):
        c = build_constants()
        tx, ty, tz = c["SUN_TRAVEL"]
        n = math.sqrt(tx * tx + ty * ty + tz * tz)
        x, y, z = (-60 * tx / n, -60 * ty / n, -60 * tz / n)
        for got, want in zip((x, z, -y), A01_SUN_POSITION):
            self.assertAlmostEqual(got, want, delta=0.05)
        self.assertAlmostEqual(c["SUN_STRENGTH"] * 0.45, A01_SUN_INTENSITY, places=2)

if __name__ == "__main__":
    unittest.main()
