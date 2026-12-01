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


PENDANT_PANES = 6


def pendant_lantern(f, m, drop=1.2, s=1.0):
    """Hexagonal brass pendant lantern on a chain, hanging from z = 0 down; glowing bulb inside."""
    brass, glass = m["brass"], m["glass"]
    tube(f, "pendant_chain", [(0, 0, 0), (0, 0, -drop)], 0.014 * s, brass, segs=6)
    lathe(f, "pendant_canopy", [(0, -0.08 * s), (0.12 * s, -0.08 * s), (0.04 * s, 0), (0, 0)], (0, 0, 0), brass,
          segs=16)
    z = -drop
    roof = [(0, 0.2), (0.03, 0.2), (0.06, 0.12), (0.2, 0.02), (0.22, 0), (0.2, -0.02), (0, -0.02)]
    lathe(f, "pendant_roof", [(r * s, z * s) for r, z in reversed(roof)], (0, 0, z - 0.2 * s), brass,
          segs=PENDANT_PANES)
    body_z = z - 0.62 * s
    lathe(f, "pendant_glass", [(0, 0), (0.15 * s, 0), (0.17 * s, 0.4 * s), (0, 0.4 * s)], (0, 0, body_z), glass,
          segs=PENDANT_PANES)
    for k in range(PENDANT_PANES):
        a = 2 * PI * k / PENDANT_PANES
        tube(f, "pendant_rib", [(0.155 * s * math.cos(a), 0.155 * s * math.sin(a), body_z),
                                (0.175 * s * math.cos(a), 0.175 * s * math.sin(a), body_z + 0.4 * s)],
             0.01 * s, brass, segs=4)
    lathe(f, "pendant_base", [(0, -0.12), (0.03, -0.12), (0.08, -0.06), (0.17, 0), (0, 0)],
          (0, 0, body_z), brass, segs=PENDANT_PANES, scale=(s, s, s))
    ico(f, "pendant_bulb", 0.075 * s, (0, 0, body_z + 0.2 * s), m["glow"], scale=(1, 1, 1.3), subdiv=2)
