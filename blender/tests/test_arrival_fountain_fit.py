"""Unit tests for the Rodin fountain fit (pure Python, no Blender needed).

The fit maps the Rodin centrepiece (source units, Z up, centred on the origin) into the A01 basin
with a non-uniform, piecewise-in-z scale, and derives the bowl lips the water is attached to.

Run:  python3 -m unittest discover -s blender/tests -p 'test_arrival_*.py'
"""

import ast
import json
import math
import os
import re
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.join(HERE, "..", "scripts")
REPO = os.path.join(HERE, "..", "..")
sys.path.insert(0, SCRIPTS)

from arrival_fountain_fit import (  # noqa: E402
    BASIN_R, CURTAIN_SHEET_DEG, CURTAIN_SHEETS, MESH_BASIN, MESH_CURTAIN, MESH_FALLS, MESH_SPLASH, MESH_TIERS,
    MESH_WATER, POOL_FLOOR, SOURCE, TAU, URN_PREFIX, WALL_T, FountainFit, build_fit, curtain_sheets,
    landmarks, piecewise, stream_points, water_layout,
)

LIP_CLEARANCE = 0.6    # the lower lip keeps this much open water to the basin wall
# Review r1: un-squashing the stem and upper bowl (z/r aspect ~0.75) lifts the finial to ~3.76;
# the cap still keeps the centrepiece a plaza fountain (the arcade cornice is higher).
MAX_TOP = 3.8
MIN_ASPECT = 0.7       # z scale / radial scale of the stem and upper bowl (1.0 = uniform)
MAX_OPEN_FRACTION = 0.7
MIN_OPEN_FRACTION = 0.4
POOL_Z = 0.8
TOP_Y_TOL = 0.01


class PiecewiseTest(unittest.TestCase):
    def test_interpolates_between_knots(self):
        self.assertAlmostEqual(piecewise(((0.0, 0.0), (2.0, 4.0)), 1.0), 2.0)

    def test_clamps_outside_the_knots(self):
        knots = ((0.0, 1.0), (1.0, 3.0))
        self.assertEqual(piecewise(knots, -5.0), 1.0)
        self.assertEqual(piecewise(knots, 5.0), 3.0)


class FitTest(unittest.TestCase):
    def setUp(self):
        self.fit = build_fit()
        self.marks = landmarks(self.fit)

    def test_fit_is_immutable(self):
        self.assertIsInstance(self.fit, FountainFit)
        with self.assertRaises(Exception):
            self.fit.z_knots = ()

    def test_base_sits_on_the_pool_floor(self):
        self.assertAlmostEqual(self.marks.base_z, POOL_FLOOR, places=6)
        self.assertAlmostEqual(self.fit.apply(0.0, 0.0, SOURCE.base_z)[2], POOL_FLOOR, places=6)

    def test_lower_lip_leaves_open_water_to_the_basin_wall(self):
        self.assertLessEqual(self.marks.lower_lip_r, BASIN_R - WALL_T - LIP_CLEARANCE)

    def test_lower_lip_is_a_wide_bowl(self):
        self.assertGreaterEqual(self.marks.lower_lip_r, 2.0)
        self.assertLessEqual(self.marks.lower_lip_r, 2.4)

    def test_top_stays_below_the_cap(self):
        self.assertLessEqual(self.marks.top_z, MAX_TOP)
        self.assertGreater(self.marks.top_z, self.marks.upper_lip_z)

    def test_lips_are_ordered(self):
        m = self.marks
        self.assertLess(m.base_z, m.lower_lip_z)
        self.assertLess(m.lower_lip_z, m.upper_lip_z)
        self.assertLess(m.upper_lip_z, m.top_z)
        self.assertGreater(m.lower_lip_r, m.upper_lip_r)
        self.assertLess(m.lower_inner_r, m.lower_lip_r)
        self.assertLess(m.upper_inner_r, m.upper_lip_r)

    def test_stem_and_upper_bowl_keep_their_proportions(self):
        stem_src = (SOURCE.lower_lip_z + SOURCE.stem_top_z) / 2
        upper_src = (SOURCE.stem_top_z + SOURCE.top_z) / 2
        stem = self.fit.section_z_scale("stem") / self.fit.r_scale(stem_src)
        upper = self.fit.section_z_scale("upper") / self.fit.r_scale(upper_src)
        self.assertGreaterEqual(stem, MIN_ASPECT)
        self.assertGreaterEqual(upper, MIN_ASPECT)

    def test_height_mapping_is_monotonic(self):
        zs = [SOURCE.base_z + (SOURCE.top_z - SOURCE.base_z) * i / 200 for i in range(201)]
        out = [self.fit.apply(0.0, 0.0, z)[2] for z in zs]
        self.assertTrue(all(b > a for a, b in zip(out, out[1:])))

    def test_apply_scales_radially_by_height(self):
        x, y, _ = self.fit.apply(SOURCE.lower_lip_r, 0.0, SOURCE.lower_lip_z)
        self.assertAlmostEqual(x, self.marks.lower_lip_r, places=6)
        self.assertEqual(y, 0.0)

    def test_footprint_fits_inside_the_pool(self):
        pool_r = BASIN_R - WALL_T
        self.assertLess(SOURCE.base_r * self.fit.r_scale(SOURCE.base_z), pool_r - 1.0)


class WaterLayoutTest(unittest.TestCase):
    def setUp(self):
        self.fit = build_fit()
        self.marks = landmarks(self.fit)
        self.water = water_layout(self.fit)

    def test_lower_surface_sits_just_under_the_lower_rim(self):
        w, m = self.water, self.marks
        self.assertLess(w.lower_z, m.lower_lip_z)
        self.assertGreater(w.lower_z, m.lower_lip_z - 0.1)
        self.assertGreater(w.lower_r, m.lower_inner_r)     # edge hides under the rim
        self.assertLess(w.lower_r, m.lower_lip_r)

    def test_upper_surface_brims_inside_the_upper_lip(self):
        w, m = self.water, self.marks
        self.assertAlmostEqual(w.upper_z, m.upper_lip_z, delta=0.05)
        self.assertLess(w.upper_r, m.upper_lip_r)
        self.assertGreater(w.upper_z, m.lower_lip_z)

    def test_crown_lands_inside_the_upper_water(self):
        self.assertLess(self.water.crown_r, self.water.upper_r)
        self.assertGreater(self.water.crown_r, 0.0)

    def test_layout_is_immutable(self):
        with self.assertRaises(Exception):
            self.water.lower_z = 0.0


class StreamTest(unittest.TestCase):
    def test_stream_leaves_the_lip_and_lands_on_the_water(self):
        pts = stream_points(2.3, 1.77, POOL_Z, 0.0, 0.33)
        self.assertAlmostEqual(pts[0][0], 2.3)
        self.assertAlmostEqual(pts[0][2], 1.77)
        self.assertAlmostEqual(pts[-1][0], 2.63)
        self.assertAlmostEqual(pts[-1][2], POOL_Z)
        self.assertTrue(all(b[2] < a[2] for a, b in zip(pts, pts[1:])))

    def test_stream_follows_its_angle(self):
        pts = stream_points(1.0, 1.0, 0.0, math.pi / 2, 0.2)
        self.assertTrue(all(abs(x) < 1e-9 and y > 0 for x, y, _ in pts))


class CurtainTest(unittest.TestCase):
    def setUp(self):
        self.quads = curtain_sheets(2.3, 1.75, POOL_Z)
        self.per_sheet = len(self.quads) // CURTAIN_SHEETS

    def test_sheet_and_quad_count(self):
        self.assertEqual(len(self.quads), CURTAIN_SHEETS * 7 * 3)

    def test_each_sheet_is_narrow(self):
        for s in range(CURTAIN_SHEETS):
            sheet = self.quads[s * self.per_sheet:(s + 1) * self.per_sheet]
            mid = TAU * s / CURTAIN_SHEETS
            offs = [math.remainder(math.atan2(y, x) - mid, TAU) for q in sheet for x, y, _ in q]
            self.assertAlmostEqual(math.degrees(max(offs) - min(offs)), CURTAIN_SHEET_DEG, places=6)

    def test_sheets_are_evenly_spaced_with_open_gaps_between_them(self):
        spans = []
        for s in range(CURTAIN_SHEETS):
            sheet = self.quads[s * self.per_sheet:(s + 1) * self.per_sheet]
            angles = [math.atan2(y, x) % TAU for q in sheet for x, y, _ in q]
            mid = TAU * s / CURTAIN_SHEETS
            offs = [math.remainder(a - mid, TAU) for a in angles]
            spans.append((mid + min(offs), mid + max(offs)))
        gaps = [math.degrees((spans[(i + 1) % len(spans)][0] - spans[i][1]) % TAU) for i in range(len(spans))]
        expected = 360 / CURTAIN_SHEETS - CURTAIN_SHEET_DEG
        self.assertGreater(expected, 0)
        for gap in gaps:
            self.assertAlmostEqual(gap, expected, places=6)

    def test_the_lip_stays_mostly_open(self):
        open_fraction = 1 - CURTAIN_SHEETS * CURTAIN_SHEET_DEG / 360
        self.assertGreaterEqual(open_fraction, MIN_OPEN_FRACTION)
        self.assertLessEqual(open_fraction, MAX_OPEN_FRACTION)

    def test_sheets_hang_from_the_lip_to_the_pool(self):
        zs = [z for q in self.quads for _, _, z in q]
        self.assertAlmostEqual(max(zs), 1.75)
        self.assertAlmostEqual(min(zs), POOL_Z)
        top = [math.hypot(x, y) for q in self.quads for x, y, z in q if abs(z - 1.75) < 1e-9]
        self.assertTrue(all(abs(r - 2.3) < 1e-9 for r in top))


def _read(*parts):
    with open(os.path.join(REPO, *parts), encoding="utf-8") as fh:
        return fh.read()


class NameContractTest(unittest.TestCase):
    def test_names_match_the_runtime_contract(self):
        self.assertEqual((MESH_BASIN, MESH_TIERS, MESH_WATER, MESH_FALLS, MESH_SPLASH, URN_PREFIX),
                         ("fountain_basin", "fountain_tiers", "fountain_water", "fountain_falls",
                          "fountain_splash", "fountain_urn_"))

    def test_export_reads_the_basin_and_tiers(self):
        src = _read("blender", "scripts", "export_arrival_slice.py")
        self.assertIn(f'"{MESH_BASIN}"', src)
        self.assertIn(f'"{MESH_TIERS}"', src)

    def test_bake_skips_the_dynamic_water(self):
        tree = ast.parse(_read("blender", "scripts", "arrival_bake.py"))
        skip = next(ast.literal_eval(n.value) for n in tree.body if isinstance(n, ast.Assign)
                    and any(getattr(t, "id", None) == "SKIP_PREFIX" for t in n.targets))
        for name in (MESH_WATER, MESH_FALLS, MESH_CURTAIN, MESH_SPLASH):
            self.assertTrue(name.startswith(skip), name)
        self.assertFalse(MESH_TIERS.startswith(skip))

    def test_app_shaders_match_the_water_names(self):
        src = _read("app", "src", "scene", "fountainWater.ts")
        rules = [(re.compile(m.group(1), re.I), m.group(2))
                 for m in re.finditer(r'\[/(.+?)/i, "(\w+)"\]', src)]
        def kind(name):
            return next((k for rx, k in rules if rx.search(name)), None)
        self.assertEqual(kind(MESH_WATER), "pool")
        self.assertEqual(kind(MESH_FALLS), "stream")
        self.assertEqual(kind(MESH_CURTAIN), "curtain")
        self.assertEqual(kind(MESH_SPLASH), "foam")


class ManifestTest(unittest.TestCase):
    def test_manifest_top_matches_the_fit(self):
        manifest = json.loads(_read("app", "public", "slice", "manifest.json"))
        top_y = manifest["runtime_layout"]["plaza"]["fountain"]["top_y"]
        self.assertAlmostEqual(top_y, landmarks(build_fit()).top_z, delta=TOP_Y_TOL)


if __name__ == "__main__":
    unittest.main()
