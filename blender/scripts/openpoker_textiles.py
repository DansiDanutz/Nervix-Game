"""Cloth for the OpenPlayers casino: pleated drapes with tie-backs, swags, tassels and banners.

Cloth is authored as subdivided double-sided sheets (velvet materials have sheen and no
backface culling). Builders work at the frame-local origin, front facing -Y.
"""

import math

from openpoker_common import PI
from openpoker_decor import spade
from openpoker_kit import bbox, grid_mesh, ico, lathe, tube
from openpoker_ornament import fleur_crest


FRINGE_DROP = 0.09
FOLD_DEEPEN = 0.6           # pleats get this much deeper toward the hem (soft velvet belly)
DRAPE_COLS_PER_PLEAT = 6    # quads across one pleat; smooth shading carries the curve
DRAPE_ROWS = 14
SWAG_COLS = 28
SWAG_ROWS_PER_FOLD = 4
ROPE_SAMPLES = 18            # points around a tieback loop (three twists)


def drape(f, name, m, width, height, side, tie=0.38, gather=0.3, pleats=6, depth=0.07, fringe=None, seed=0):
    """Curtain hanging from z = height to the floor, drawn toward `side` (-1 left, +1 right).

    The sheet narrows to `gather` of its width at the tie-back height (tie * height) and
    flares a little below it. Pleats are irregular (varying width and depth from `seed`) so
    the folds read as heavy velvet rather than a sine wave. With `fringe` (a gold material) a
    bullion fringe and a cord run along the hem.
    """
    tie_v = 1.0 - tie
    phases = [0.35 * math.sin(seed * 1.7 + k * 2.3) for k in range(4)]

    def width_at(v):
        if v <= tie_v:
            t = v / tie_v
            return 1.0 - (1.0 - gather) * t * t
        t = (v - tie_v) / (1.0 - tie_v)
        return gather + (0.75 - gather) * math.sin(t * PI / 2)

    def fold(u, v):
        warp = u + 0.04 * math.sin(2 * PI * u * 1.5 + phases[0])
        amp = 0.75 + 0.25 * math.sin(2 * PI * u * 1.3 + phases[1]) + 0.15 * math.sin(7.0 * u + phases[2])
        return amp * (1.0 + FOLD_DEEPEN * v) * math.sin(warp * pleats * 2 * PI + phases[3] * v)

    def point(u, v):
        wf = width_at(v)
        x = (u - 0.5) * width * wf + side * (1.0 - wf) * width * 0.5
        y = -depth * fold(u, v) * (0.5 + 0.5 * wf) - 0.04 * (1 - wf) - 0.05 * v * (1 - wf)
        return (x, y, height * (1.0 - v))

    sheet = grid_mesh(f, name, pleats * DRAPE_COLS_PER_PLEAT, DRAPE_ROWS, point, m)
    if fringe is not None:
        _hem_fringe(f, name, point, fringe, pleats * DRAPE_COLS_PER_PLEAT)
    return sheet


def _hem_fringe(f, name, point, gold, nu):
    """Gold bullion fringe hanging below the hem, with a cord along it."""
    def fringe_point(u, v):
        x, y, z = point(u, 1.0)
        return (x, y - 0.012, z + 0.06 - FRINGE_DROP * v)

    grid_mesh(f, f"{name}_fringe", nu, 2, fringe_point, gold)
    cord = [point(k / nu, 1.0) for k in range(nu + 1)]
    tube(f, f"{name}_hem_cord", [(x, y - 0.02, z + 0.06) for x, y, z in cord], 0.016, gold, segs=6)


def tieback(f, m, x, z, gather_w, rope=0.045, tassel_s=1.5):
    """Thick twisted gold rope around a gathered drape at (x, z), with a large hanging tassel."""
    gold = m["gold_bright"]
    for twist in (0.0, PI):
        n = ROPE_SAMPLES
        pts = [(x + 0.55 * gather_w * math.cos(2 * PI * k / n) + 0.35 * rope * math.cos(6 * PI * k / n + twist),
                -0.1 + 0.14 * math.sin(2 * PI * k / n),
                z + 0.35 * rope * math.sin(6 * PI * k / n + twist)) for k in range(n + 1)]
        tube(f, "tieback_rope", pts, rope * 0.7, gold, segs=5)
    tassel(f, m, (x + 0.12, -0.22, z - 0.05), tassel_s)


def tassel(f, m, top, s=1.0):
    """Gold tassel hanging from `top`: cord, knob, waist and a long flared skirt."""
    x, y, z = top
    gold = m["gold_bright"]
    tube(f, "tassel_cord", [(x, y, z), (x, y, z - 0.12 * s)], 0.01 * s, gold, segs=5)
    prof = [(0, 0), (0.075, 0.0), (0.07, 0.06), (0.055, 0.16), (0.03, 0.22), (0.032, 0.25), (0.055, 0.28),
            (0.05, 0.32), (0.03, 0.35), (0, 0.36)]
    lathe(f, "tassel_body", [(r * s, zz * s) for r, zz in prof], (x, y, z - 0.48 * s), gold, segs=12)
    lathe(f, "tassel_skirt_rim", [(0.072 * s, 0), (0.08 * s, 0.01 * s), (0.072 * s, 0.02 * s), (0.06 * s, 0.01 * s)],
          (x, y, z - 0.49 * s), gold, segs=12)


def swag(f, name, m, width, drop, folds=4):
    """A swag hung between (-width/2, 0, 0) and (+width/2, 0, 0) sagging `drop` at the middle."""

    def point(u, v):
        bow = 1.0 - (2 * u - 1) ** 2
        z = -v * (0.18 + drop * bow)
        y = -0.2 * bow * v - 0.07 * math.sin(v * folds * PI + 0.6 * u) * bow
        return ((u - 0.5) * width * (1 - 0.06 * v), y, z)

    return grid_mesh(f, name, SWAG_COLS, folds * SWAG_ROWS_PER_FOLD, point, m)


def swag_with_tails(f, m, width, drop, tail_h, material="velvet_burgundy"):
    cloth = m[material]
    swag(f, "swag", cloth, width, drop)
    hem = [((u - 0.5) * width * 0.94, -0.2 * (1 - (2 * u - 1) ** 2), -(0.18 + drop * (1 - (2 * u - 1) ** 2)))
           for u in (k / 32 for k in range(33))]
    tube(f, "swag_fringe", [(x, y - 0.01, z - 0.03) for x, y, z in hem], 0.03, m["gold_bright"], segs=6)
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
