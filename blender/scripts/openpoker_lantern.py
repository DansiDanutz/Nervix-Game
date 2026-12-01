"""Ornate wrought-brass wall lantern for the OpenPlayers casino.

The wall is at +Y; a scrolled bracket carries a hexagonal lantern hanging at y = -arm. The
lantern has a pierced crown with a spike finial, seeded-glass panels that glow orange around
a bright candle core, brass corner posts with scrolled ears and a turned drop finial.
"""

import math

from openpoker_common import PI
from openpoker_kit import bbox, ico, lathe, tube

SIDES = 6
SCROLL_TURNS = 1.25


def _spiral(cx, cz, r0, r1, a0, turns, y, steps=18):
    """Points of a flat scroll in the YZ plane (x = 0) used by the bracket curls."""
    pts = []
    for k in range(steps + 1):
        t = k / steps
        a = a0 + 2 * PI * turns * t
        r = r0 + (r1 - r0) * t
        pts.append((0.0, y + r * math.cos(a), cz + r * math.sin(a)))
    return pts


def _bracket(f, m, arm, s):
    brass = m["brass"]
    bbox(f, "lantern_plate", (0.16 * s, 0.03, 0.34 * s), (0, 0.02, -0.04 * s), brass, bevel=0.01)
    for dz in (0.17, -0.25):
        ico(f, "lantern_plate_knob", 0.03 * s, (0, 0.0, dz * s), brass)
    tube(f, "lantern_arm", [(0, 0.02, 0.0), (0, -arm * 0.5, 0.04 * s), (0, -arm, 0.0)], 0.02 * s, brass)
    tube(f, "lantern_arm_scroll",
         [(0, 0.02, -0.22 * s)] + _spiral(0, -0.09 * s, 0.11 * s, 0.03 * s, PI, SCROLL_TURNS,
                                          -arm * 0.45)[1:], 0.012 * s, brass, segs=6)
    tube(f, "lantern_arm_curl", _spiral(0, 0.06 * s, 0.05 * s, 0.015 * s, 0.0, 1.0, -arm * 0.75),
         0.01 * s, brass, segs=6)


def _crown(f, m, y, s):
    brass = m["brass"]
    lathe(f, "lantern_crown", [(0, 0), (0.17 * s, 0), (0.18 * s, 0.03 * s), (0.11 * s, 0.1 * s),
                               (0.05 * s, 0.17 * s), (0.04 * s, 0.22 * s), (0, 0.22 * s)],
          (0, y, -0.1 * s), brass, segs=SIDES)
    lathe(f, "lantern_finial", [(0, 0), (0.03 * s, 0), (0.045 * s, 0.04 * s), (0.02 * s, 0.08 * s),
                                (0.008 * s, 0.17 * s), (0, 0.2 * s)], (0, y, 0.12 * s), brass, segs=8)
    tube(f, "lantern_hanger", [(0, y, 0.0), (0, y, 0.12 * s)], 0.01 * s, brass, segs=5)
    for k in range(SIDES):
        a = 2 * PI * k / SIDES
        c, sn = math.cos(a), math.sin(a)
        tube(f, "lantern_crest", [(0.17 * s * c, y + 0.17 * s * sn, -0.08 * s),
                                  (0.21 * s * c, y + 0.21 * s * sn, -0.02 * s),
                                  (0.16 * s * c, y + 0.16 * s * sn, 0.04 * s)], 0.008 * s, brass, segs=5)


def _body(f, m, y, s):
    brass = m["brass"]
    top, bot = -0.1 * s, -0.5 * s
    lathe(f, "lantern_glass", [(0, 0), (0.115 * s, 0), (0.15 * s, 0.4 * s), (0, 0.4 * s)],
          (0, y, bot), m["glow"], segs=SIDES)
    ico(f, "lantern_core", 0.055 * s, (0, y, -0.28 * s), m["candle"], scale=(1, 1, 1.6))
    for k in range(SIDES):
        a = 2 * PI * k / SIDES
        c, sn = math.cos(a), math.sin(a)
        tube(f, "lantern_post", [(0.12 * s * c, y + 0.12 * s * sn, bot),
                                 (0.155 * s * c, y + 0.155 * s * sn, top)], 0.01 * s, brass, segs=5)
        tube(f, "lantern_ear", _ear(c, sn, y, s), 0.007 * s, brass, segs=4)
    for z, r in ((top, 0.16), (-0.3 * s, 0.14), (bot, 0.125)):
        lathe(f, "lantern_band", [(r * s, -0.012 * s), (r * s + 0.012 * s, 0), (r * s, 0.012 * s),
                                  (r * s - 0.01 * s, 0)], (0, y, z), brass, segs=SIDES * 2)


def _ear(c, sn, y, s):
    """A small C-scroll standing off each corner post at mid height."""
    pts = []
    for k in range(9):
        t = k / 8
        r = (0.155 + 0.05 * math.sin(PI * t)) * s
        pts.append((r * c, y + r * sn, (-0.4 + 0.22 * t) * s))
    return pts


def _foot(f, m, y, s):
    brass = m["brass"]
    lathe(f, "lantern_bowl", [(0, 0), (0.04 * s, 0), (0.09 * s, 0.05 * s), (0.13 * s, 0.09 * s),
                              (0.14 * s, 0.1 * s), (0, 0.1 * s)], (0, y, -0.6 * s), brass, segs=SIDES * 2)
    lathe(f, "lantern_drop", [(0, 0), (0.02 * s, 0.02 * s), (0.035 * s, 0.06 * s), (0.015 * s, 0.1 * s),
                              (0.03 * s, 0.13 * s), (0, 0.15 * s)], (0, y, -0.75 * s), brass, segs=8)


def wall_lantern(f, m, arm=0.32, scale=1.0):
    """Ornate brass lantern on a scrolled bracket; the wall is at +Y, the body at y = -arm."""
    s = scale
    _bracket(f, m, arm, s)
    y = -arm
    _crown(f, m, y, s)
    _body(f, m, y, s)
    _foot(f, m, y, s)


def lantern_glow_offset(arm=0.32, scale=1.0):
    """Frame-local offset of the flame from the bracket root (for a matching point light)."""
    return (0.0, -arm, -0.3 * scale)
