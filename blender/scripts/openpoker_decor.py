"""Turned and assembled props for the OpenPlayers casino: columns, lanterns, urns, chandeliers,
lemon trees, poker tables, chairs, desk props and the gold spade emblem.

Every builder authors around the frame-local origin (floor z = 0, front facing -Y) and is
positioned with openpoker_kit.place().
"""

import math

from openpoker_common import PI
from openpoker_foliage import bougainvillea, lemon_tree  # noqa: F401 (re-exported)
from openpoker_kit import bbox, ico, lathe, tube
from openpoker_lantern import wall_lantern  # noqa: F401 (re-exported)

VASE_STEPS = 4  # samples along a baluster's vase curve (128 stair balusters share it)
COL_ORNAMENT_SEGS = 16  # sides of the gold column bases and capitals


# ---- emblem ----------------------------------------------------------------------------
def spade(f, name, scale, m, y=0.0, z=0.0, depth=0.04):
    """Gold spade in the XZ plane facing -Y, centred on (0, y, z); about 1.6 * scale tall."""
    tri = [(0.0, z + 0.95 * scale), (-0.6 * scale, z + 0.05 * scale), (0.6 * scale, z + 0.05 * scale)]
    f.prism(f"{name}_top", tri, y - depth / 2, y + depth / 2, m)
    for sx in (-1.0, 1.0):
        f.cyl(f"{name}_lobe", 0.34 * scale, depth, (sx * 0.32 * scale, y, z - 0.02 * scale), m,
              rot=(PI / 2, 0, 0), verts=20)
    foot = [(-0.08 * scale, z - 0.3 * scale), (0.08 * scale, z - 0.3 * scale),
            (0.3 * scale, z - 0.65 * scale), (-0.3 * scale, z - 0.65 * scale)]
    f.prism(f"{name}_stem", foot, y - depth / 2, y + depth / 2, m)


# ---- architecture ----------------------------------------------------------------------
def column(f, m, height, r=0.32, plinth=0.35, shaft="marble_burgundy", stone="marble_cream"):
    """Burgundy marble column on a stone plinth, gold Attic base and flared gold capital."""
    gold = m["gold_bright"]
    bbox(f, "col_plinth", (2.9 * r, 2.9 * r, plinth), (0, 0, plinth / 2), m[stone], bevel=0.02)
    base = [(1.32 * r, 0), (1.32 * r, 0.07), (1.18 * r, 0.11), (1.22 * r, 0.16), (1.06 * r, 0.21),
            (1.02 * r, 0.26), (0, 0.26)]
    lathe(f, "col_base", base, (0, 0, plinth), gold, segs=COL_ORNAMENT_SEGS)
    cap_h, abacus = 0.5, 0.12
    shaft_h = height - plinth - 0.26 - cap_h - abacus
    lathe(f, "col_shaft", [(0, 0), (r, 0), (0.97 * r, shaft_h * 0.6), (0.9 * r, shaft_h), (0, shaft_h)],
          (0, 0, plinth + 0.26), m[shaft], segs=24)
    cap = [(0, 0), (0.95 * r, 0), (1.0 * r, 0.05), (0.92 * r, 0.1), (1.05 * r, 0.22),
           (1.3 * r, 0.38), (1.5 * r, 0.46), (1.5 * r, cap_h), (0, cap_h)]
    z_cap = plinth + 0.26 + shaft_h
    lathe(f, "col_capital", cap, (0, 0, z_cap), gold, segs=COL_ORNAMENT_SEGS)
    bbox(f, "col_abacus", (3.3 * r, 3.3 * r, abacus), (0, 0, z_cap + cap_h + abacus / 2), gold, bevel=0.015)


def baluster(f, name, height, m, segs=8):
    h = height
    vase = [(0.036 + 0.044 * math.sin(PI * k / VASE_STEPS), (0.14 + 0.6 * k / VASE_STEPS) * h)
            for k in range(VASE_STEPS + 1)]
    prof = [(0, 0), (0.065, 0), (0.065, 0.05 * h), (0.038, 0.12 * h)] + vase
    prof += [(0.03, 0.78 * h), (0.058, 0.86 * h), (0.062, 0.93 * h), (0.062, h), (0, h)]
    return lathe(f, name, prof, (0, 0, 0), m, segs=segs)


# ---- vessels and plants ----------------------------------------------------------------
def urn(f, name, m, s=1.0):
    belly = [(0.1 + 0.27 * math.sin(PI * k / 12), 0.14 + 0.5 * k / 12) for k in range(1, 12)]
    prof = [(0, 0), (0.22, 0), (0.23, 0.03), (0.2, 0.05), (0.12, 0.08), (0.1, 0.14)] + belly
    prof += [(0.2, 0.65), (0.23, 0.67), (0.31, 0.7), (0.33, 0.73), (0.3, 0.75), (0.0, 0.75)]
    lathe(f, name, [(r * s, z * s) for r, z in prof], (0, 0, 0), m["gold_bright"], segs=36)
    return 0.74 * s


def urn_with_bougainvillea(f, m, s=1.0, seed=3):
    top = urn(f, "urn", m, s)
    bougainvillea(f, "bougainvillea", m, top, 0.42 * s, seed)


def tall_vase_with_bougainvillea(f, m, s=1.0, seed=5):
    prof = [(0, 0), (0.18, 0), (0.18, 0.05), (0.1, 0.1), (0.2, 0.35), (0.24, 0.6), (0.14, 0.9),
            (0.12, 1.0), (0.2, 1.1), (0, 1.1)]
    lathe(f, "vase", [(r * s, z * s) for r, z in prof], (0, 0, 0), m["gold_bright"], segs=20)
    bougainvillea(f, "vase_bloom", m, 1.1 * s, 0.45 * s, seed)


# ---- light -----------------------------------------------------------------------------
def chandelier(f, m, r=0.9, drop=1.0):
    """Gold-and-crystal chandelier hanging from z = 0 (the ceiling) downwards."""
    gold, crystal = m["gold_bright"], m["crystal"]
    tube(f, "chand_chain", [(0, 0, 0), (0, 0, -drop)], 0.02, gold, segs=6)
    lathe(f, "chand_canopy", [(0, -0.12), (0.18, -0.12), (0.05, 0.0), (0, 0)], (0, 0, 0), gold, segs=16)
    z0 = -drop
    stem = [(0, -1.1), (0.05, -1.1), (0.14, -1.0), (0.09, -0.85), (0.12, -0.6), (0.06, -0.4),
            (0.1, -0.2), (0.04, 0), (0, 0)]
    lathe(f, "chand_stem", stem, (0, 0, z0), gold, segs=16)
    _chand_tier(f, m, r, z0 - 0.75, 8, 0.0)
    _chand_tier(f, m, r * 0.55, z0 - 0.35, 6, 0.3)
    ico(f, "chand_ball", 0.11, (0, 0, z0 - 1.25), crystal, subdiv=2)
    for k in range(16):
        a = 2 * PI * k / 16
        for j in range(3):
            rr = r * (1.0 - 0.18 * j)
            ico(f, "chand_drop", 0.035 - 0.006 * j, (rr * math.cos(a), rr * math.sin(a), z0 - 0.85 - 0.11 * j),
                crystal, scale=(1, 1, 1.6), subdiv=0)


def _chand_tier(f, m, r, z, n, phase):
    gold = m["gold_bright"]
    f.torus("chand_ring", r, 0.025, (0, 0, z), gold)
    for k in range(n):
        a = 2 * PI * k / n + phase
        c, s = math.cos(a), math.sin(a)
        tube(f, "chand_arm", [(0.06 * c, 0.06 * s, z - 0.25), (0.5 * r * c, 0.5 * r * s, z - 0.12),
                              (r * c, r * s, z), (r * c, r * s, z + 0.06)], 0.014, gold, segs=6)
        lathe(f, "chand_cup", [(0, 0), (0.05, 0.02), (0.06, 0.05), (0, 0.05)], (r * c, r * s, z + 0.06),
              gold, segs=10)
        f.cyl("chand_candle", 0.018, 0.14, (r * c, r * s, z + 0.18), m["ivory"], verts=8)
        ico(f, "chand_flame", 0.026, (r * c, r * s, z + 0.28), m["candle"], scale=(1, 1, 1.7))


# ---- furniture -------------------------------------------------------------------------
def poker_table(f, m, r=0.9):
    """Round poker table: walnut pedestal, wood rim, burgundy leather rail, gold line, green felt."""
    lathe(f, "poker_base", [(0, 0), (0.45, 0), (0.45, 0.05), (0.2, 0.1), (0.1, 0.2), (0.12, 0.62),
                            (0.3, 0.68), (0, 0.68)], (0, 0, 0), m["walnut_dark"], segs=20)
    lathe(f, "poker_rim", [(0, 0.68), (r, 0.68), (r + 0.03, 0.72), (r, 0.8), (0, 0.8)], (0, 0, 0),
          m["walnut"], segs=28)
    f.torus("poker_rail", r - 0.04, 0.06, (0, 0, 0.83), m["leather"])
    f.torus("poker_gold", r - 0.13, 0.012, (0, 0, 0.805), m["gold_bright"])
    f.cyl("poker_felt", r - 0.1, 0.012, (0, 0, 0.8), m["felt"], verts=40)
    for k in range(5):
        a = 2 * PI * k / 5
        f.cyl("poker_chips", 0.035, 0.05, (0.55 * r * math.cos(a), 0.55 * r * math.sin(a), 0.83),
              m["red"] if k % 2 else m["ivory"], verts=10)


def chair(f, m):
    """Burgundy upholstered chair with gold legs and a gold-framed back; the back is at +Y."""
    gold = m["gold_bright"]
    bbox(f, "chair_seat", (0.48, 0.46, 0.1), (0, 0, 0.47), m["velvet_burgundy"], bevel=0.04)
    for sx in (-0.2, 0.2):
        for sy in (-0.19, 0.19):
            lathe(f, "chair_leg", [(0, 0), (0.018, 0), (0.026, 0.3), (0.022, 0.42), (0, 0.42)],
                  (sx, sy, 0), gold, segs=6)
    bbox(f, "chair_back", (0.44, 0.08, 0.5), (0, 0.22, 0.8), m["velvet_burgundy"], bevel=0.035)
    tube(f, "chair_frame", [(-0.24, 0.24, 0.5), (-0.24, 0.25, 1.0), (0, 0.26, 1.1), (0.24, 0.25, 1.0),
                            (0.24, 0.24, 0.5)], 0.02, gold, segs=6)


def table_with_chairs(f, m, r=0.9, angles=(30, 90, 150, 210, 270, 330), chair_r=None):
    from openpoker_kit import place
    poker_table(f, m, r)
    cr = chair_r or r + 0.35
    for a in angles:
        rad = math.radians(a)
        place(f, lambda: chair(f, m), (cr * math.cos(rad), cr * math.sin(rad)), 0.0, rad - PI / 2)


# ---- desk props ------------------------------------------------------------------------
def service_bell(f, m, s=1.0):
    base = [(0, 0), (0.07, 0), (0.07, 0.015), (0.06, 0.02), (0, 0.02)]
    dome = [(0.055, 0), (0.055, 0.01), (0.05, 0.035), (0.035, 0.06), (0.012, 0.07), (0.008, 0.085),
            (0.012, 0.09), (0, 0.092)]
    lathe(f, "bell_base", [(r * s, z * s) for r, z in base], (0, 0, 0), m["walnut_dark"], segs=24)
    lathe(f, "bell_dome", [(r * s, z * s) for r, z in dome], (0, 0, 0.02 * s), m["gold_bright"], segs=24)


def ledger(f, m):
    for sx in (-1.0, 1.0):
        bbox(f, "ledger_cover", (0.2, 0.28, 0.012), (sx * 0.1, 0, 0.006), m["leather"], bevel=0.004,
             rot=(0, sx * 0.06, 0))
        bbox(f, "ledger_pages", (0.185, 0.26, 0.016), (sx * 0.097, 0, 0.018), m["paper"], bevel=0.003,
             rot=(0, sx * 0.08, 0))
    tube(f, "ledger_pen", [(0.12, -0.05, 0.03), (0.2, 0.08, 0.03)], 0.005, m["gold_bright"], segs=6)


def tablet(f, m):
    bbox(f, "tablet_body", (0.25, 0.18, 0.012), (0, 0, 0.006), m["iron"], bevel=0.006)
    bbox(f, "tablet_screen", (0.225, 0.155, 0.002), (0, 0, 0.013), m["screen"], bevel=0.0)
