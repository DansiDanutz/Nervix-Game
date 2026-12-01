"""Inner spade doors on the salon back wall (salon-local) and the lit gaming room beyond.

A stone arch frames a pair of open burgundy leather doors with gold spades and studs. Red
velvet drapes with gold rope tie-backs and tassels hang either side, brass lanterns light the
wall, lemon trees in gold pots stand guard, and through the doorway a small gaming room with
a poker table, chandeliers and glowing windows is visible.
"""

import math

from openpoker_common import PI
from openpoker_decor import chandelier, lemon_tree, poker_table, spade, wall_lantern
from openpoker_kit import bbox, place, tag_swap, tube
from openpoker_textiles import drape, swag_with_tails, tieback

DOOR_X = 4.4
WALL_FACE_Y = 9.0
WALL_BACK_Y = 9.8
DOOR_W = 2.2
DOOR_APEX = 3.6
LEAF_W = DOOR_W / 2
LEAF_SPRING = DOOR_APEX - LEAF_W
LEAF_OPEN = math.radians(52.0)
DRAPE_W = 1.15
DRAPE_H = 3.8
LEMONS = ((DOOR_X - 2.1, 8.1), (DOOR_X + 2.05, 8.1))
LANTERN_XS = (DOOR_X - 1.75, DOOR_X + 1.75)
LANTERN_Z = 2.5
LANTERN_SCALE = 1.15
VOUSSOIRS = 11
VISTA_Y = (WALL_BACK_Y, 13.8)
VISTA_X = (DOOR_X - 2.4, DOOR_X + 2.4)
VISTA_H = 3.9

_LEAF_REACH = (LEAF_W * math.cos(LEAF_OPEN), LEAF_W * math.sin(LEAF_OPEN))
OBSTACLES = {
    **{f"lemon_tree_{i + 1}": (x - 0.55, x + 0.55, y - 0.55, y + 0.55) for i, (x, y) in enumerate(LEMONS)},
    "inner_door_leaf_L": (DOOR_X - LEAF_W - 0.06, DOOR_X - LEAF_W + _LEAF_REACH[0] + 0.06,
                          WALL_FACE_Y - _LEAF_REACH[1] - 0.1, WALL_FACE_Y),
    "inner_door_leaf_R": (DOOR_X + LEAF_W - _LEAF_REACH[0] - 0.06, DOOR_X + LEAF_W + 0.06,
                          WALL_FACE_Y - _LEAF_REACH[1] - 0.1, WALL_FACE_Y),
}


def build_inner_doors(f, m):
    before = set(f.coll.objects)
    _surround(f, m)
    for side in (-1.0, 1.0):
        hinge = (DOOR_X + side * LEAF_W, WALL_FACE_Y - 0.05)
        place(f, lambda s=side: _leaf(f, m, -s), hinge, 0.0, side * LEAF_OPEN)
    tag_swap([o for o in f.coll.objects if o not in before], "inner_spade_doors", "inner_spade_doors")
    _drapes(f, m)
    _lanterns(f, m)
    _lemons(f, m)
    _vista(f, m)


def lantern_light_points():
    return [(x, WALL_FACE_Y - 0.36, LANTERN_Z - 0.22 * LANTERN_SCALE) for x in LANTERN_XS]


def vista_light_points():
    return [(DOOR_X, 11.8, 2.6)]


# ---- arch surround ---------------------------------------------------------------------
def _surround(f, m):
    stone, gold = m["marble_cream"], m["gold_bright"]
    y = WALL_FACE_Y - 0.08
    r = LEAF_W + 0.18
    for sx in (-1.0, 1.0):
        x = DOOR_X + sx * r
        bbox(f, "inner_arch_jamb", (0.36, 0.26, LEAF_SPRING - 0.12), (x, y, (LEAF_SPRING - 0.12) / 2), stone,
             bevel=0.03)
        bbox(f, "inner_arch_base", (0.46, 0.34, 0.3), (x, y, 0.15), stone, bevel=0.03)
        bbox(f, "inner_arch_impost", (0.5, 0.36, 0.12), (x, y, LEAF_SPRING - 0.06), stone, bevel=0.02)
    for k in range(VOUSSOIRS):
        a = PI * (k + 0.5) / VOUSSOIRS
        size = (0.36, 0.26, 2 * r * math.sin(PI / (2 * VOUSSOIRS)) + 0.02)
        loc = (DOOR_X + r * math.cos(a), y, LEAF_SPRING + r * math.sin(a))
        bbox(f, "inner_arch_voussoir", size, loc, stone, bevel=0.02, rot=(0, PI / 2 - a, 0))
    bbox(f, "inner_arch_keystone", (0.34, 0.32, 0.5), (DOOR_X, y - 0.03, LEAF_SPRING + r), stone, bevel=0.03)
    place(f, lambda: spade(f, "inner_keystone_spade", 0.12, gold, y=-0.2, z=0.0), (DOOR_X, y), LEAF_SPRING + r)
    ri = r - 0.19
    arc = [(DOOR_X + ri * math.cos(PI * k / 24), y - 0.14, LEAF_SPRING + ri * math.sin(PI * k / 24))
           for k in range(25)]
    tube(f, "inner_arch_gold_bead", arc, 0.02, gold, segs=6)


# ---- leaves ----------------------------------------------------------------------------
def _leaf_outline_round(s):
    c = s * (LEAF_W - 0.02)
    r = LEAF_W - 0.02
    pts = [(0.0, 0.02), (c, 0.02)]
    pts += [(c - s * r + s * r * math.cos(PI / 2 * k / 12), LEAF_SPRING + r * math.sin(PI / 2 * k / 12))
            for k in range(13)]
    pts.append((0.0, LEAF_SPRING))
    pts = _dedupe(pts)
    return pts if s > 0 else list(reversed(pts))


def _dedupe(pts):
    out = []
    for p in pts:
        if not out or abs(out[-1][0] - p[0]) + abs(out[-1][1] - p[1]) > 1e-5:
            out.append(p)
    return out


def _leaf(f, m, s):
    """One leather leaf hinged at x = 0, extending toward s; front faces -Y."""
    gold = m["gold_bright"]
    f.prism("inner_door_leaf", _leaf_outline_round(s), -0.05, 0.05, m["leather"])
    xm = s * LEAF_W / 2
    for y in (-0.06, 0.06):
        frame = [(s * 0.12, y, 0.25), (s * (LEAF_W - 0.12), y, 0.25), (s * (LEAF_W - 0.12), y, LEAF_SPRING),
                 (s * 0.12, y, LEAF_SPRING), (s * 0.12, y, 0.25)]
        tube(f, "inner_door_moulding", frame, 0.016, gold, segs=6)
        place(f, lambda yy=y: spade(f, "inner_door_spade", 0.2, gold, y=yy, z=1.55), (xm, 0.0))
        for z in (0.45, 0.8, 2.3, 2.62):
            for k in range(4):
                x = s * (0.24 + k * (LEAF_W - 0.48) / 3)
                f.sph("inner_door_stud", 0.022, (x, y, z), gold, segs=8, rings=6)
    f.cyl("inner_door_pull_boss", 0.06, 0.03, (s * (LEAF_W - 0.2), -0.07, 1.15), gold, rot=(PI / 2, 0, 0),
          verts=14)
    f.torus("inner_door_pull", 0.09, 0.014, (s * (LEAF_W - 0.2), -0.09, 1.06), gold, rot=(PI / 2, 0, 0))


# ---- drapes, lanterns, lemons ----------------------------------------------------------
def _drape_pair_part(f, m, side):
    drape(f, "inner_drape", m["velvet_red"], DRAPE_W, DRAPE_H, side, tie=0.4, gather=0.3, pleats=6)
    gx = side * (1 - 0.3) * DRAPE_W * 0.5
    tieback(f, m, gx, DRAPE_H * 0.4, 0.34)


def _drapes(f, m):
    y = WALL_FACE_Y - 0.3
    for side in (-1.0, 1.0):
        place(f, lambda s=side: _drape_pair_part(f, m, s), (DOOR_X + side * (LEAF_W + 0.75), y))
    place(f, lambda: swag_with_tails(f, m, DOOR_W + 2.2, 0.35, 1.1, material="velvet_red"), (DOOR_X, y + 0.05),
          DRAPE_H + 0.02)


def _lanterns(f, m):
    for i, x in enumerate(LANTERN_XS):
        parts = place(f, lambda: wall_lantern(f, m, arm=0.36, scale=LANTERN_SCALE), (x, WALL_FACE_Y), LANTERN_Z)
        tag_swap(parts, "wall_lantern", f"inner_lantern_{i + 1}")


def _lemons(f, m):
    for i, (x, y) in enumerate(LEMONS):
        parts = place(f, lambda s=i: lemon_tree(f, m, 1.2, seed=31 + s), (x, y))
        tag_swap(parts, "lemon_tree_gold_pot", f"lemon_tree_{i + 1}")


# ---- the room beyond -------------------------------------------------------------------
def _vista(f, m):
    x0, x1 = VISTA_X
    y0, y1 = VISTA_Y
    xc, yc = (x0 + x1) / 2, (y0 + y1) / 2
    bbox(f, "vista_floor", (x1 - x0, y1 - y0, 0.2), (xc, yc, -0.1), m["marble_cream"], bevel=0.0)
    bbox(f, "vista_ceiling", (x1 - x0, y1 - y0, 0.2), (xc, yc, VISTA_H + 0.1), m["plaster"], bevel=0.0)
    for x in (x0 - 0.1, x1 + 0.1):
        bbox(f, "vista_wall", (0.2, y1 - y0, VISTA_H), (x, yc, VISTA_H / 2), m["plaster"], bevel=0.0)
    bbox(f, "vista_back", (x1 - x0, 0.2, VISTA_H), (xc, y1 + 0.1, VISTA_H / 2), m["lacquer"], bevel=0.0)
    for x in (xc - 1.3, xc + 1.3):
        bbox(f, "vista_window", (1.0, 0.04, 2.4), (x, y1 - 0.02, 1.7), m["window_warm"], bevel=0.0, keep=True)
        tube(f, "vista_window_frame", [(x - 0.5, y1 - 0.05, 0.5), (x - 0.5, y1 - 0.05, 2.9), (x + 0.5, y1 - 0.05, 2.9),
                                       (x + 0.5, y1 - 0.05, 0.5)], 0.025, m["gold_bright"], segs=6)
    bbox(f, "vista_band", (x1 - x0, 0.3, 0.02), (xc, yc, 0.011), m["velvet_burgundy"], bevel=0.0)
    place(f, lambda: poker_table(f, m, 0.85), (xc, 12.0))
    for y in (11.0, 12.9):
        place(f, lambda: chandelier(f, m, r=0.7, drop=0.4), (xc, y), VISTA_H)
