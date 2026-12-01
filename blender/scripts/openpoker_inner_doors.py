"""Inner spade doors on the salon back wall (salon-local) and the lit gaming room beyond.

A sandstone voussoir arch on ashlar jambs frames a pair of open plum-wood doors with gold
panel mouldings, big gold spades and studs. Plum velvet drapes with fat gold rope tie-backs and
tassels hang either side, brass lanterns light the wall, a lemon tree and a flowering urn stand guard between plum columns,
and through the doorway the deep gaming hall of openpoker_vista is visible.
"""

import math

from openpoker_common import PI
from openpoker_decor import column, lemon_tree, spade, urn_with_bougainvillea, wall_lantern
from openpoker_kit import bbox, place, tag_swap, tube
from openpoker_ornament import voussoir_arch
from openpoker_textiles import drape, tieback
from openpoker_vista import HALL_CHANDELIER_YS, build_vista

DOOR_X = 4.4
WALL_FACE_Y = 9.0
WALL_BACK_Y = 9.8
DOOR_W = 2.2
DOOR_APEX = 3.6
LEAF_W = DOOR_W / 2
LEAF_SPRING = DOOR_APEX - LEAF_W
LEAF_OPEN = math.radians(56.0)   # round 4: leaves read face-on
DRAPE_W = 1.15
DRAPE_H = 4.2
LEMON = (DOOR_X + 1.95, 7.7)
FLOWER_URN = (DOOR_X - 1.95, 7.7)
PORCH_COLUMNS = (DOOR_X - 2.45, DOOR_X + 2.45)
PORCH_COLUMN_Y = 8.6
PORCH_COLUMN_H = 4.7
DRAPE_OFFSET = LEAF_W + 0.62
LANTERN_XS = (DOOR_X - 1.75, DOOR_X + 1.75)
LANTERN_Z = 2.5
LANTERN_SCALE = 1.15
VOUSSOIRS = 13
ARCH_RING = 0.46
JAMB_COURSES = 6
TIEBACK_ROPE = 0.05
TIEBACK_TASSEL = 1.6

_LEAF_REACH = (LEAF_W * math.cos(LEAF_OPEN), LEAF_W * math.sin(LEAF_OPEN))
OBSTACLES = {
    "lemon_tree_1": (LEMON[0] - 0.55, LEMON[0] + 0.55, LEMON[1] - 0.55, LEMON[1] + 0.55),
    "flower_urn_1": (FLOWER_URN[0] - 0.4, FLOWER_URN[0] + 0.4, FLOWER_URN[1] - 0.4, FLOWER_URN[1] + 0.4),
    **{f"porch_column_{i + 1}": (x - 0.4, x + 0.4, PORCH_COLUMN_Y - 0.4, PORCH_COLUMN_Y + 0.4)
       for i, x in enumerate(PORCH_COLUMNS)},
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
    _porch_columns(f, m)
    build_vista(f, m, DOOR_X)


def lantern_light_points():
    return [(x, WALL_FACE_Y - 0.36, LANTERN_Z - 0.22 * LANTERN_SCALE) for x in LANTERN_XS]


def vista_light_points():
    return [(DOOR_X, y, 3.2) for y in HALL_CHANDELIER_YS]


# ---- arch surround ---------------------------------------------------------------------
def _surround(f, m):
    """Ashlar jambs of alternating courses under a bevelled sandstone voussoir arch."""
    stone, block, gold = m["sandstone"], m["ashlar"], m["gold_bright"]
    y = WALL_FACE_Y - 0.08
    r = LEAF_W + 0.04
    course = LEAF_SPRING / JAMB_COURSES
    for sx in (-1.0, 1.0):
        for k in range(JAMB_COURSES):
            w = ARCH_RING + (0.12 if k % 2 else 0.0)
            x = DOOR_X + sx * (r + w / 2)
            bbox(f, "inner_arch_jamb", (w, 0.3, course - 0.02), (x, y, course * (k + 0.5)),
                 (stone, block)[k % 2], bevel=0.03)
        bbox(f, "inner_arch_impost", (ARCH_RING + 0.2, 0.4, 0.12), (DOOR_X + sx * (r + ARCH_RING / 2), y,
                                                                      LEAF_SPRING - 0.06), stone, bevel=0.02)
    voussoir_arch(f, "inner_arch", DOOR_X, LEAF_SPRING, r, r + ARCH_RING, y - 0.15, 0.3, (stone, block),
                  count=VOUSSOIRS)
    place(f, lambda: spade(f, "inner_keystone_spade", 0.14, gold, y=-0.24, z=0.0), (DOOR_X, y),
          LEAF_SPRING + r + ARCH_RING * 0.45)
    arc = [(DOOR_X + (r + 0.02) * math.cos(PI * k / 24), y - 0.17, LEAF_SPRING + (r + 0.02) * math.sin(PI * k / 24))
           for k in range(25)]
    tube(f, "inner_arch_gold_bead", arc, 0.022, gold, segs=8)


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


LEAF_PANELS = ((0.25, 1.0), (1.18, LEAF_SPRING - 0.08))
LEAF_SPADE = 0.36


def _rect(s, y, z0, z1, inset):
    x0, x1 = s * inset, s * (LEAF_W - inset)
    return [(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1), (x0, y, z0)]


def _leaf_panels(f, m, s, y):
    """Raised plum panels in double gold mouldings, a big spade on the upper one, studs between."""
    gold = m["gold_bright"]
    for z0, z1 in LEAF_PANELS:
        tube(f, "inner_door_moulding", _rect(s, y, z0, z1, 0.12), 0.022, gold, segs=8)
        tube(f, "inner_door_bead", _rect(s, y, z0 + 0.06, z1 - 0.06, 0.18), 0.011, gold, segs=6)
        xc, zc = s * LEAF_W / 2, (z0 + z1) / 2
        bbox(f, "inner_door_panel", (LEAF_W - 0.42, 0.03, z1 - z0 - 0.16), (xc, y, zc), m["leather"], bevel=0.012)
    place(f, lambda: spade(f, "inner_door_spade", LEAF_SPADE, gold, y=y * 1.4, z=1.78), (s * LEAF_W / 2, 0.0))
    for k in range(4):
        x = s * (0.24 + k * (LEAF_W - 0.48) / 3)
        f.sph("inner_door_stud", 0.024, (x, y, 1.09), gold, segs=8, rings=6)


def _leaf(f, m, s):
    """One plum-wood leaf hinged at x = 0, extending toward s; front faces -Y."""
    gold = m["gold_bright"]
    f.prism("inner_door_leaf", _leaf_outline_round(s), -0.05, 0.05, m["plum_wood"])
    for y in (-0.06, 0.06):
        _leaf_panels(f, m, s, y)
    edge = [(x, -0.06, z) for x, z in _leaf_outline_round(s) if z > 0.1]
    tube(f, "inner_door_edge_bead", edge, 0.014, gold, segs=6)
    f.cyl("inner_door_pull_boss", 0.07, 0.03, (s * (LEAF_W - 0.2), -0.08, 1.0), gold, rot=(PI / 2, 0, 0),
          verts=16)
    f.torus("inner_door_pull", 0.11, 0.018, (s * (LEAF_W - 0.2), -0.1, 0.9), gold, rot=(PI / 2, 0, 0))


# ---- drapes, lanterns, lemons ----------------------------------------------------------
def _drape_pair_part(f, m, side):
    drape(f, "inner_drape", m["plum"], DRAPE_W, DRAPE_H, side, tie=0.4, gather=0.3, pleats=6,
          fringe=m["gold_bright"], seed=int(side * 3 + 5))
    gx = side * (1 - 0.3) * DRAPE_W * 0.5
    tieback(f, m, gx, DRAPE_H * 0.4, 0.34, rope=TIEBACK_ROPE, tassel_s=TIEBACK_TASSEL)


def _drapes(f, m):
    y = WALL_FACE_Y - 0.3
    for side in (-1.0, 1.0):
        place(f, lambda s=side: _drape_pair_part(f, m, s), (DOOR_X + side * DRAPE_OFFSET, y))
    half = DRAPE_OFFSET + DRAPE_W / 2 + 0.15
    tube(f, "inner_drape_rod", [(DOOR_X - half, y + 0.05, DRAPE_H + 0.03), (DOOR_X + half, y + 0.05, DRAPE_H + 0.03)],
         0.035, m["gold_bright"], segs=10)
    for sx in (-1.0, 1.0):
        f.sph("inner_drape_rod_finial", 0.08, (DOOR_X + sx * (half + 0.06), y + 0.05, DRAPE_H + 0.03),
              m["gold_bright"], segs=12, rings=8)


def _lanterns(f, m):
    for i, x in enumerate(LANTERN_XS):
        parts = place(f, lambda: wall_lantern(f, m, arm=0.36, scale=LANTERN_SCALE), (x, WALL_FACE_Y), LANTERN_Z)
        tag_swap(parts, "wall_lantern", f"inner_lantern_{i + 1}")


def _lemons(f, m):
    """Lemon tree in a gold pot on the right, a flowering bougainvillea urn on the left."""
    parts = place(f, lambda: lemon_tree(f, m, 1.2, seed=31), LEMON)
    tag_swap(parts, "lemon_tree_gold_pot", "lemon_tree_1")
    place(f, lambda: urn_with_bougainvillea(f, m, 1.35, seed=37), FLOWER_URN)


def _porch_columns(f, m):
    """Plum marble columns with gold capitals flanking the doorway."""
    for i, x in enumerate(PORCH_COLUMNS):
        parts = place(f, lambda: column(f, m, PORCH_COLUMN_H, r=0.24, plinth=0.4), (x, PORCH_COLUMN_Y))
        tag_swap(parts, "column_burgundy_gold", f"porch_column_{i + 1}")
