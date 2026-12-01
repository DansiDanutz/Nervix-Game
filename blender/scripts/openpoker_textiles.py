"""Cloth for the OpenPlayers casino: pleated drapes with tie-backs, swags, tassels and banners.

Cloth is authored as subdivided double-sided sheets (velvet materials have sheen and no
backface culling). Builders work at the frame-local origin, front facing -Y.
"""

import math

from openpoker_common import PI
from openpoker_decor import spade
from openpoker_kit import bbox, grid_mesh, ico, lathe, tube
from openpoker_ornament import fleur_crest


def drape(f, name, m, width, height, side, tie=0.38, gather=0.3, pleats=6, depth=0.07):
    """Curtain hanging from z = height to the floor, drawn toward `side` (-1 left, +1 right).

    The sheet narrows to `gather` of its width at the tie-back height (tie * height) and
    flares a little below it, with sinusoidal pleats across the width.
    """
    tie_v = 1.0 - tie

    def width_at(v):
        if v <= tie_v:
            t = v / tie_v
            return 1.0 - (1.0 - gather) * t * t
        t = (v - tie_v) / (1.0 - tie_v)
        return gather + (0.75 - gather) * math.sin(t * PI / 2)

    def point(u, v):
        wf = width_at(v)
        x = (u - 0.5) * width * wf + side * (1.0 - wf) * width * 0.5
        y = -depth * math.sin(u * pleats * 2 * PI) * (0.5 + 0.5 * wf) - 0.04 * (1 - wf)
        return (x, y, height * (1.0 - v))

    return grid_mesh(f, name, pleats * 6, 24, point, m)


def tieback(f, m, x, z, gather_w, rope=0.025, tassel_s=0.9):
    """Gold rope loop around a gathered drape at (x, z), with a hanging tassel."""
    gold = m["gold_bright"]
    pts = [(x + 0.55 * gather_w * math.cos(2 * PI * k / 12), -0.1 + 0.14 * math.sin(2 * PI * k / 12), z)
           for k in range(13)]
    tube(f, "tieback_rope", pts, rope, gold, segs=8)
    tassel(f, m, (x + 0.1, -0.2, z - 0.05), tassel_s)


def tassel(f, m, top, s=1.0):
    """Gold tassel hanging from `top`: cord, knob and a flared skirt."""
    x, y, z = top
    gold = m["gold_bright"]
    tube(f, "tassel_cord", [(x, y, z), (x, y, z - 0.12 * s)], 0.008 * s, gold, segs=5)
    prof = [(0, 0), (0.07, 0.01), (0.06, 0.12), (0.035, 0.2), (0.05, 0.25), (0.04, 0.3), (0, 0.31)]
    lathe(f, "tassel_body", [(r * s, zz * s) for r, zz in prof], (x, y, z - 0.43 * s), gold, segs=10)


def swag(f, name, m, width, drop, folds=4):
    """A swag hung between (-width/2, 0, 0) and (+width/2, 0, 0) sagging `drop` at the middle."""

    def point(u, v):
        bow = 1.0 - (2 * u - 1) ** 2
        z = -v * (0.18 + drop * bow)
        y = -0.18 * bow * v - 0.05 * math.sin(v * folds * PI) * bow
        return ((u - 0.5) * width * (1 - 0.06 * v), y, z)

    return grid_mesh(f, name, 40, folds * 5, point, m)


def swag_with_tails(f, m, width, drop, tail_h, material="velvet_purple"):
    cloth = m[material]
    swag(f, "swag", cloth, width, drop)
    for sx in (-1.0, 1.0):
        tail = drape(f, "swag_tail", cloth, 0.55, tail_h, -sx, tie=0.0, gather=0.55, pleats=3, depth=0.05)
        tail.location.x += sx * (width / 2 - 0.1)
        tail.location.z -= tail_h
    tube(f, "swag_rod", [(-width / 2 - 0.15, 0.02, 0.05), (width / 2 + 0.15, 0.02, 0.05)], 0.03,
         m["gold_bright"], segs=8)
    for sx in (-1.0, 1.0):
        ico(f, "swag_rod_finial", 0.07, (sx * (width / 2 + 0.2), 0.02, 0.05), m["gold_bright"])
    tassel(f, m, (0.0, -0.22, -0.18 - drop + 0.02), 1.5)


def banner(f, m, width, height, cloth="velvet_burgundy", emblem=0.32, motif="spade"):
    """Hanging banner, bottom point at z = 0, rod at z = height; gold border and a spade or fleur crest."""
    gold = m["gold_bright"]
    w2 = width / 2
    tip = 0.22 * width
    outline = [(-w2, tip), (0.0, 0.0), (w2, tip), (w2, height), (-w2, height)]
    f.prism("banner_cloth", outline, -0.02, 0.02, m[cloth])
    border = [(-w2 + 0.05, tip + 0.05), (0.0, 0.07), (w2 - 0.05, tip + 0.05), (w2 - 0.05, height - 0.06),
              (-w2 + 0.05, height - 0.06), (-w2 + 0.05, tip + 0.05)]
    tube(f, "banner_border", [(x, -0.03, z) for x, z in border], 0.012, gold, segs=5)
    tube(f, "banner_rod", [(-w2 - 0.12, 0.0, height + 0.04), (w2 + 0.12, 0.0, height + 0.04)], 0.03, gold)
    for sx in (-1.0, 1.0):
        ico(f, "banner_finial", 0.055, (sx * (w2 + 0.15), 0.0, height + 0.04), gold)
    if motif == "fleur":
        fleur_crest(f, m, emblem, y=-0.035, z=height * 0.5)
    else:
        spade(f, "banner_spade", emblem, gold, y=-0.035, z=height * 0.58)
    bbox(f, "banner_band", (width - 0.1, 0.01, 0.05), (0, -0.03, height * 0.3), gold, bevel=0.0)
