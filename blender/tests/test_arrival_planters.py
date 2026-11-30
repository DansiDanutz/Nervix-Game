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
    DENSE_CROWN_BAND, FAMILIES, OLIVE_HALF, PLANT_PREFIX, STREET_CLEARANCE, STREET_WALK_Y, blocks_walking, bush_clumps,
    clump_reach_y, dense_crown, glb_stats, olive_clumps, owner_key, variant_name,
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


SQUARE_OLIVES = ((-11.3, -7.6, 1.1), (11.8, 11.6, 1.0), (-11.8, 6.8, 1.0), (-10.9, -3.6, 0.9))
NEAREST_TRUNK = 1.4              # olive trunks stand at least this far from the street-walk line


class StreetCorridorTest(unittest.TestCase):
    """The street-walk camera runs along Blender y = STREET_WALK_Y; olive leaves keep clear of it
    (dense dark clumps sweeping past the lens flickered the sky band)."""

    def clearance(self, p):
        lo, hi = clump_reach_y(p)
        if lo <= STREET_WALK_Y <= hi:
            return 0.0
        return min(abs(lo - STREET_WALK_Y), abs(hi - STREET_WALK_Y))

    def test_olive_half_extents_match_the_model(self):
        stats = glb_stats(os.path.join(ASSETS, FAMILIES["olive"][0]))[variant_name("olive", 0)]
        # glTF is Y-up: the clump's long side is glTF x, its short horizontal side glTF z.
        self.assertAlmostEqual(OLIVE_HALF[0], max(-stats["min"][0], stats["max"][0]), places=3)
        self.assertAlmostEqual(OLIVE_HALF[1], max(-stats["min"][2], stats["max"][2]), places=3)

    def test_the_square_olives_keep_their_leaves_off_the_street(self):
        for x, y, s in SQUARE_OLIVES:
            for p in olive_clumps(x, y, 0.6 * s, s, 0.0):
                self.assertGreaterEqual(self.clearance(p), STREET_CLEARANCE, (x, y, p))

    def test_any_olive_beside_the_street_keeps_clear(self):
        for side in (-1, 1):
            for d in (NEAREST_TRUNK, 1.7, 2.2, 3.0):
                for s in (0.9, 1.0, 1.1):
                    for seed in (0.0, 0.5, 1.3, 2.9):
                        for p in olive_clumps(0.0, STREET_WALK_Y + side * d, 0.0, s, seed):
                            self.assertGreaterEqual(self.clearance(p), STREET_CLEARANCE, (side, d, s, seed))

    def test_olives_far_from_the_street_keep_the_plain_ring(self):
        far = olive_clumps(10.9, 4.3, 0.66, 1.1, 0.0)
        for k, p in enumerate(far):
            a = 2.4 * k
            self.assertAlmostEqual(p["loc"][1], 4.3 + 0.45 * 1.1 * math.sin(a), places=6)


class _Kit:
    """Records which builders olive_crown calls (no bpy)."""

    def __init__(self):
        self.calls = []
        self.owners = []

    def __getattr__(self, name):
        def record(*a, **k):
            self.calls.append(name)
            self.owners = self.owners + [(name, a[0] if a else None)]
        return record


class StreetsideCrownTest(unittest.TestCase):
    """The sparse Poly Haven branches flickered the street-walk sky band as the camera passed olives
    within a few metres; those keep main's dense card crown, which passed the same walk."""

    def crown(self, y):
        from arrival_props import olive_crown
        kit = _Kit()
        olive_crown(kit, "t", {"wood_dark": 0, "leaf_dark": 1, "card_olive": 2}, 0.0, y, 0.6, s=1.0)
        return kit.calls

    def test_the_two_square_olives_beside_the_street_get_the_dense_crown(self):
        for x, y, s in (SQUARE_OLIVES[0], SQUARE_OLIVES[3]):
            self.assertTrue(dense_crown(y), (x, y))

    def test_olives_away_from_the_street_get_poly_haven_clumps(self):
        for y in (SQUARE_OLIVES[1][1], SQUARE_OLIVES[2][1], -9.0, 4.3):
            self.assertFalse(dense_crown(y), y)

    def test_the_band_covers_every_olive_the_walk_passes_closely(self):
        self.assertGreaterEqual(DENSE_CROWN_BAND, abs(SQUARE_OLIVES[0][1] - STREET_WALK_Y) + 0.2)

    def test_a_streetside_crown_is_main_shipped_blobs_and_no_cards_or_plants(self):
        # main's glb has no olive cards beside the street (square_olive_4 is 1.17 m wide); the 2.1 m
        # cards its code describes reached 0.4 m from the walk line and the camera passed through them
        calls = self.crown(STREET_WALK_Y - 2.6)
        self.assertEqual((calls.count("blob"), calls.count("card"), calls.count("plant")), (5, 0, 0))

    def test_a_streetside_crown_stays_within_main_footprint(self):
        # square_olive_4 (s 0.9) in main's glb spans 1.17 m; every blob edge stays inside that box
        from arrival_props import olive_crown
        blobs = []

        class Rec:
            def blob(self, name, m, r, loc, scale=(1, 1, 1)):
                blobs.append((r * scale[0], loc))

            def __getattr__(self, _):
                return lambda *a, **k: None

        olive_crown(Rec(), "t", {"wood_dark": 0, "leaf_dark": 1}, 0.0, STREET_WALK_Y + 1.4, 0.54, s=0.9)
        for axis in (0, 1):
            lo = min(c[axis] - r for r, c in blobs)
            hi = max(c[axis] + r for r, c in blobs)
            self.assertLessEqual(hi - lo, 1.17, axis)
        self.assertLessEqual(max(c[2] + r * 0.7 for r, c in blobs), 2.07)

    def test_a_streetside_crown_is_not_part_of_the_pot_obstacle(self):
        # the crown cards reach 1 m out at walk height; inside the tagged group they widened the
        # olive's obstacle box to 0.3 m from the walk line and the walker stopped there
        kit = _Kit()
        from arrival_props import olive_crown
        olive_crown(kit, "t", {"wood_dark": 0, "leaf_dark": 1, "card_olive": 2}, 0.0, STREET_WALK_Y - 2.6, 0.6)
        owners = {o for c, o in kit.owners if c in ("blob", "card")}
        self.assertEqual(owners, {"t_crown"})
        self.assertEqual({o for c, o in kit.owners if c == "tube"}, {"t"})

    def test_a_far_crown_is_poly_haven_clumps_and_no_cards(self):
        calls = self.crown(STREET_WALK_Y + 9.0)
        self.assertEqual((calls.count("blob"), calls.count("card"), calls.count("plant")), (0, 0, 1))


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
