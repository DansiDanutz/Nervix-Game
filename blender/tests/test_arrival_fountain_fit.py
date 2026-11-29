"""Unit tests for the Rodin fountain fit (pure Python, no Blender needed).

The fit maps the Rodin centrepiece (source units, Z up, centred on the origin) into the A01 basin
with a non-uniform, piecewise-in-z scale, and derives the bowl lips the water is attached to.

Run:  python3 -m unittest discover -s blender/tests -p 'test_arrival_*.py'
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))

from arrival_fountain_fit import (  # noqa: E402
    BASIN_R, POOL_FLOOR, SOURCE, WALL_T, FountainFit, build_fit, landmarks, piecewise,
)

LIP_CLEARANCE = 0.6    # the lower lip keeps this much open water to the basin wall
MAX_TOP = 3.6          # the centrepiece stays a plaza fountain, not a monument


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

    def test_stem_is_squashed_more_than_the_bowls(self):
        self.assertLess(self.fit.section_z_scale("stem"), self.fit.section_z_scale("lower"))
        self.assertLess(self.fit.section_z_scale("stem"), self.fit.section_z_scale("upper"))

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


if __name__ == "__main__":
    unittest.main()
