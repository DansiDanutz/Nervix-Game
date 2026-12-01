"""Turned and assembled props for the OpenPlayers casino: columns, lanterns, urns, chandeliers,
lemon trees, poker tables, chairs, desk props and the gold spade emblem.

Every builder authors around the frame-local origin (floor z = 0, front facing -Y) and is
positioned with openpoker_kit.place().
"""

import math
import random

from openpoker_common import PI
from openpoker_kit import bbox, ico, lathe, tube

LEMON_LEAF_CLUSTERS = 34
BLOOM_CLUSTERS = 34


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
    lathe(f, "col_base", base, (0, 0, plinth), gold, segs=24)
    cap_h, abacus = 0.5, 0.12
    shaft_h = height - plinth - 0.26 - cap_h - abacus
    lathe(f, "col_shaft", [(0, 0), (r, 0), (0.97 * r, shaft_h * 0.6), (0.9 * r, shaft_h), (0, shaft_h)],
          (0, 0, plinth + 0.26), m[shaft], segs=24)
    cap = [(0, 0), (0.95 * r, 0), (1.0 * r, 0.05), (0.92 * r, 0.1), (1.05 * r, 0.22),
           (1.3 * r, 0.38), (1.5 * r, 0.46), (1.5 * r, cap_h), (0, cap_h)]
    z_cap = plinth + 0.26 + shaft_h
    lathe(f, "col_capital", cap, (0, 0, z_cap), gold, segs=24)
    bbox(f, "col_abacus", (3.3 * r, 3.3 * r, abacus), (0, 0, z_cap + cap_h + abacus / 2), gold, bevel=0.015)


def baluster(f, name, height, m, segs=8):
    h = height
    prof = [(0, 0), (0.06, 0), (0.06, 0.05 * h), (0.035, 0.12 * h), (0.075, 0.42 * h), (0.04, 0.68 * h),
            (0.03, 0.78 * h), (0.055, 0.88 * h), (0.055, h), (0, h)]
    return lathe(f, name, prof, (0, 0, 0), m, segs=segs)


def wall_lantern(f, m, arm=0.32, scale=1.0):
    """Brass lantern on a scrolled bracket; the wall is at +Y, the body hangs at y = -arm."""
    s = scale
    brass = m["brass"]
    tube(f, "lantern_arm", [(0, 0.02, 0.0), (0, -arm * 0.5, 0.05 * s), (0, -arm, 0.0)], 0.018 * s, brass)
    bbox(f, "lantern_plate", (0.14 * s, 0.03, 0.24 * s), (0, 0.02, 0), brass, bevel=0.008)
    y = -arm
    lathe(f, "lantern_cap", [(0, 0), (0.15 * s, 0), (0.16 * s, 0.03 * s), (0.05 * s, 0.14 * s),
                             (0.02 * s, 0.22 * s), (0, 0.24 * s)], (0, y, -0.06 * s), brass, segs=8)
    lathe(f, "lantern_glass", [(0, 0), (0.1 * s, 0), (0.13 * s, 0.32 * s), (0, 0.32 * s)],
          (0, y, -0.38 * s), m["glow"], segs=6)
    for k in range(6):
        a = 2 * PI * k / 6
        tube(f, "lantern_frame", [(0.1 * s * math.cos(a), y + 0.1 * s * math.sin(a), -0.38 * s),
                                  (0.135 * s * math.cos(a), y + 0.135 * s * math.sin(a), -0.06 * s)],
             0.008 * s, brass, segs=4)
    lathe(f, "lantern_foot", [(0, 0), (0.11 * s, 0), (0.12 * s, 0.04 * s), (0, 0.05 * s)],
          (0, y, -0.43 * s), brass, segs=8)
    ico(f, "lantern_drop", 0.03 * s, (0, y, -0.47 * s), brass)


# ---- vessels and plants ----------------------------------------------------------------
def urn(f, name, m, s=1.0):
    prof = [(0, 0), (0.22, 0), (0.22, 0.04), (0.12, 0.08), (0.1, 0.16), (0.2, 0.24), (0.34, 0.4),
            (0.36, 0.5), (0.3, 0.6), (0.24, 0.66), (0.3, 0.7), (0.32, 0.74), (0.0, 0.74)]
    lathe(f, name, [(r * s, z * s) for r, z in prof], (0, 0, 0), m["gold_bright"], segs=20)
    return 0.74 * s


def bougainvillea(f, name, m, top, radius, seed, trail=True):
    """A loose dome of magenta flower clusters and leaves above `top`, spilling over the rim."""
    rng = random.Random(seed)
    for k in range(BLOOM_CLUSTERS):
        a = rng.uniform(0, 2 * PI)
        rr = radius * math.sqrt(rng.uniform(0, 1))
        z = top + radius * 0.55 * math.sqrt(max(0.0, 1 - (rr / radius) ** 2)) + rng.uniform(-0.05, 0.08)
        mat = m["leaf"] if k % 4 == 3 else (m["bougainvillea"] if k % 3 else m["bougainvillea_deep"])
        sz = radius * rng.uniform(0.17, 0.27)
        ico(f, f"{name}_bloom", sz, (rr * math.cos(a), rr * math.sin(a), z), mat,
            scale=(1, 1, 0.8), subdiv=2)
    if not trail:
        return
    for k in range(6):
        a = 2 * PI * (k + rng.uniform(-0.2, 0.2)) / 6
        for j in range(3):
            rr = radius * (0.85 + 0.12 * j)
            ico(f, f"{name}_trail", radius * (0.2 - 0.04 * j),
                (rr * math.cos(a), rr * math.sin(a), top - 0.12 - 0.16 * j),
                m["bougainvillea"] if j % 2 == 0 else m["leaf"], subdiv=1)


def urn_with_bougainvillea(f, m, s=1.0, seed=3):
    top = urn(f, "urn", m, s)
    bougainvillea(f, "bougainvillea", m, top, 0.42 * s, seed)


def tall_vase_with_bougainvillea(f, m, s=1.0, seed=5):
    prof = [(0, 0), (0.18, 0), (0.18, 0.05), (0.1, 0.1), (0.2, 0.35), (0.24, 0.6), (0.14, 0.9),
            (0.12, 1.0), (0.2, 1.1), (0, 1.1)]
    lathe(f, "vase", [(r * s, z * s) for r, z in prof], (0, 0, 0), m["gold_bright"], segs=20)
    bougainvillea(f, "vase_bloom", m, 1.1 * s, 0.45 * s, seed)


def lemon_tree(f, m, s=1.0, seed=9):
    prof = [(0, 0), (0.3, 0), (0.3, 0.05), (0.26, 0.1), (0.36, 0.25), (0.42, 0.55), (0.44, 0.62),
            (0.4, 0.66), (0.0, 0.66)]
    lathe(f, "lemon_pot", [(r * s, z * s) for r, z in prof], (0, 0, 0), m["gold_bright"], segs=24)
    tube(f, "lemon_trunk", [(0, 0, 0.6 * s), (0.03, 0.02, 1.1 * s), (0, 0, 1.6 * s)], 0.05 * s, m["walnut"])
    rng = random.Random(seed)
    for k in range(LEMON_LEAF_CLUSTERS):
        a = rng.uniform(0, 2 * PI)
        rr = 0.5 * s * math.sqrt(rng.uniform(0, 1))
        z = (1.78 + 0.4 * math.sqrt(max(0.0, 1 - (rr / (0.5 * s)) ** 2)) * rng.uniform(-1, 1)) * s
        ico(f, "lemon_leaves", rng.uniform(0.13, 0.2) * s, (rr * math.cos(a), rr * math.sin(a), z),
            m["lemon"], scale=(1, 1, 0.85), subdiv=2)
    for k in range(14):
        a = 2 * PI * k / 14 + rng.uniform(-0.2, 0.2)
        rr = rng.uniform(0.45, 0.6) * s
        ico(f, "lemon_fruit", 0.06 * s, (rr * math.cos(a), rr * math.sin(a),
                                         (1.5 + rng.uniform(0, 0.55)) * s),
            m["lemon_fruit"], scale=(1, 1, 1.25), subdiv=2)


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
                crystal, scale=(1, 1, 1.6), subdiv=1)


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
          m["walnut"], segs=40)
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
def service_bell(f, m):
    lathe(f, "bell_base", [(0, 0), (0.07, 0), (0.07, 0.015), (0.06, 0.02), (0, 0.02)], (0, 0, 0),
          m["walnut_dark"], segs=16)
    lathe(f, "bell_dome", [(0.055, 0), (0.055, 0.01), (0.05, 0.035), (0.035, 0.06), (0.012, 0.07),
                           (0.008, 0.085), (0.012, 0.09), (0, 0.092)], (0, 0, 0.02), m["gold_bright"],
          segs=16)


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
