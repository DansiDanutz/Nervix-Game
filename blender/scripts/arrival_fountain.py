"""A01 fountain: wide low octagonal basin with plum + gold frieze panels and gold crests, the
Rodin limestone centrepiece (fluted pedestal, scalloped lower bowl, baluster stem, small upper
bowl, pinecone finial; see arrival_fountain_rodin), gold urns on the platform, transparent teal
water, falling streams, arcing jets and splash. The water is placed from the fit's landmarks.

Mesh names kept for the runtime contract: fountain_basin (collision radius), fountain_tiers
(top_y), fountain_water, fountain_falls, fountain_falls_curtain, fountain_splash, fountain_urn_* (constants in
arrival_fountain_fit).
"""

import math

from arrival_fountain_fit import (BASIN_R, MESH_BASIN, MESH_CURTAIN, MESH_FALLS, MESH_SPLASH, MESH_WATER, POOL_FLOOR,
                                  URN_PREFIX, WALL_T, build_fit, curtain_sheets, landmarks, stream_points,
                                  water_layout)
from arrival_fountain_rodin import build_rodin_tiers
from arrival_props import planter_bush, urn_with_flowers

TAU = 2 * math.pi
OCT = TAU / 16              # 8-sided lathe phase: one flat face looks along +x (toward the camera)
APOTHEM = BASIN_R * math.cos(math.pi / 8)
RIM_TOP = 0.92
POOL_Z = 0.8
FIT = build_fit()
MARKS = landmarks(FIT)
WATER = water_layout(FIT)   # surfaces attached to the fitted landmarks (see arrival_fountain_fit)
LOWER_LIP_R, LOWER_LIP_Z = MARKS.lower_lip_r, MARKS.lower_lip_z
UPPER_LIP_R, UPPER_LIP_Z = MARKS.upper_lip_r, MARKS.upper_lip_z
TOP_Z = MARKS.top_z
LOWER_WATER_Z, LOWER_WATER_R = WATER.lower_z, WATER.lower_r
UPPER_WATER_Z, UPPER_WATER_R = WATER.upper_z, WATER.upper_r
FOAM_LIFT = 0.012                    # splash rings float just above the water they sit on
CROWN_R = WATER.crown_r              # crown arcs land inside the upper bowl
URN_ANGLES = (45.0, 135.0, 225.0, 315.0)
URN_R = 4.2
URN_SIZE = 0.38


def build_fountain(kit, m, platform_top):
    o = (0.0, 0.0, 0.0)
    stone = m["fountain_stone"]
    r_in = (APOTHEM - WALL_T) / math.cos(math.pi / 8)
    kit.lathe(MESH_BASIN, stone,
              [(BASIN_R - 0.06, 0.16), (BASIN_R - 0.06, RIM_TOP - 0.16), (BASIN_R + 0.08, RIM_TOP - 0.12),
               (BASIN_R + 0.1, RIM_TOP), (r_in - 0.04, RIM_TOP), (r_in - 0.04, RIM_TOP - 0.08),
               (r_in, RIM_TOP - 0.1), (r_in, POOL_FLOOR), (0.0, POOL_FLOOR)], o, segs=8, smooth=False,
              cap=False, phase=OCT)
    kit.lathe(MESH_BASIN, stone, [(BASIN_R + 0.02, 0.1), (BASIN_R + 0.02, 0.2)], o, segs=8,
              smooth=False, cap=False, phase=OCT)
    kit.annulus("fountain_pool_floor", m["pool_floor"], 0.0, r_in, POOL_FLOOR + 0.01, segs=8)
    _frieze(kit, m)
    build_rodin_tiers(kit.coll)
    kit.annulus(MESH_WATER, m["water"], 0.0, r_in + 0.01, POOL_Z, segs=8)
    kit.annulus(MESH_WATER, m["water"], 0.0, LOWER_WATER_R, LOWER_WATER_Z, segs=64)
    kit.annulus(MESH_WATER, m["water"], 0.0, UPPER_WATER_R, UPPER_WATER_Z, segs=36)
    _water(kit, m)
    for i, ang in enumerate(URN_ANGLES):
        a = math.radians(ang)
        urn_with_flowers(kit, f"{URN_PREFIX}{i + 1}", m, (URN_R * math.cos(a), URN_R * math.sin(a),
                                                            platform_top), URN_SIZE)
        kit.tag(f"{URN_PREFIX}{i + 1}", arrival_obstacle=True)
    for i, ang in enumerate((22.0, -22.0)):   # brass-rimmed plum pots on the lower step, either side of the sightline
        a = math.radians(ang)
        x, y, z = 4.62 * math.cos(a), 4.62 * math.sin(a), 0.16
        g = f"fountain_planter_{i + 1}"
        kit.lathe(g, m["plum_deep"], [(0.0, 0.0), (0.24, 0.0), (0.31, 0.36), (0.35, 0.48), (0.29, 0.48),
                                      (0.0, 0.44)], (x, y, z), segs=20)
        kit.lathe(g, m["gold"], [(0.34, 0.45), (0.365, 0.48), (0.33, 0.50)], (x, y, z), segs=20, cap=False)
        planter_bush(kit, g, m, x, y, z + 0.44, r=0.38, colour="flower_magenta")
        for k in range(4):
            kit.card(g, m["card_bloom"], (x, y, z + 0.38), 0.9, 0.85, k * math.pi / 4 + 0.2, cell=k)
        kit.tag(g, arrival_obstacle=True)
    kit.tag(MESH_BASIN, arrival_obstacle=True)


def _face_frame(k):
    """Centre direction, tangent and apothem point of octagon face k (k = 0 faces +x)."""
    a = TAU * k / 8
    return (math.cos(a), math.sin(a)), (-math.sin(a), math.cos(a)), a


def _frieze(kit, m):
    """A01: each face carries a plum panel in a gold frame with a gold shell crest."""
    w = 2 * BASIN_R * math.sin(math.pi / 8)
    pw, z0, z1 = w * 0.72, 0.28, RIM_TOP - 0.24
    zc = (z0 + z1) / 2
    for k in range(8):
        (nx, ny), (tx, ty), a = _face_frame(k)
        d = APOTHEM + 0.03
        cx, cy = nx * d, ny * d
        kit.box("fountain_inlay", m["plum"], (0.04, pw, z1 - z0), (cx, cy, zc), rot=(0, 0, a))
        for s in (-1, 1):
            kit.box("fountain_inlay_gold", m["gold"], (0.05, 0.05, z1 - z0 + 0.05),
                    (cx + tx * s * pw / 2, cy + ty * s * pw / 2, zc), rot=(0, 0, a))
        for z in (z0, z1):
            kit.box("fountain_inlay_gold", m["gold"], (0.05, pw + 0.05, 0.05), (cx, cy, z), rot=(0, 0, a))
        _shell(kit, m, (cx + nx * 0.03, cy + ny * 0.03, zc - 0.11), a)
        # corner pilaster at the vertex between faces k and k+1
        va = a + TAU / 16
        kit.box("fountain_basin_piers", m["limestone_pale"], (0.26, 0.3, RIM_TOP - 0.2),
                (math.cos(va) * (BASIN_R - 0.02), math.sin(va) * (BASIN_R - 0.02), (RIM_TOP - 0.2) / 2 + 0.12),
                rot=(0, 0, va))


def _shell(kit, m, base, a):
    """Gold scallop crest: a fan of five ribs over a half disc, facing outward along angle a."""
    bx, by, bz = base
    tx, ty = -math.sin(a), math.cos(a)
    kit.cyl("fountain_inlay_gold", m["gold"], 0.2, 0.03, (bx, by, bz + 0.02), verts=14,
            rot=(0, math.pi / 2, a))
    for j in range(5):
        b = math.radians(-60 + 30 * j)
        kit.box("fountain_inlay_gold", m["gold"], (0.035, 0.035, 0.3),
                (bx + tx * 0.13 * math.sin(b), by + ty * 0.13 * math.sin(b), bz + 0.13 * math.cos(b) + 0.02),
                rot=(0, 0, a))


def _water(kit, m):
    fall = m["water_fall"]
    for k in range(12):   # upper bowl -> lower bowl
        a = TAU * (k + 0.5) / 12
        kit.tube(MESH_FALLS, fall, list(stream_points(UPPER_LIP_R, UPPER_LIP_Z - 0.01, LOWER_WATER_Z, a, 0.18)),
                 0.03, 0.018, sides=5)
    # Review r1: the closed 360 deg curtain hid the lower bowl and pedestal; eight narrow sheets
    # with open gaps between them, drawn faint (the app's "curtain" kind), let the stone read through.
    for quad in curtain_sheets(LOWER_LIP_R, LOWER_LIP_Z - 0.03, POOL_Z):
        kit.poly(MESH_CURTAIN, fall, list(quad))
    for k in range(12):   # lower bowl -> pool
        a = TAU * k / 12
        kit.tube(MESH_FALLS, fall, list(stream_points(LOWER_LIP_R, LOWER_LIP_Z - 0.01, POOL_Z, a, 0.33)),
                 0.06, 0.035, sides=6)
    kit.tube(MESH_FALLS, fall, [(0, 0, TOP_Z - 0.05), (0, 0, TOP_Z + 0.35), (0, 0, TOP_Z + 0.55)], 0.045, 0.02)
    crest = TOP_Z + 0.45
    drop = crest + 0.2 - UPPER_WATER_Z       # the arc rises 0.2 then lands on the upper water
    for k in range(8):    # crown jets arcing back into the upper bowl
        a = TAU * k / 8
        kit.tube(MESH_FALLS, fall,
                 [(CROWN_R * t * math.cos(a), CROWN_R * t * math.sin(a), crest + 0.2 * t - drop * t * t)
                  for t in (0.0, 0.2, 0.4, 0.6, 0.8, 1.0)], 0.025, 0.015, sides=5)
    foam = m["water_foam"]
    kit.annulus(MESH_SPLASH, foam, LOWER_LIP_R + 0.2, LOWER_LIP_R + 0.36, POOL_Z + FOAM_LIFT, segs=48)
    kit.annulus(MESH_SPLASH, foam, UPPER_LIP_R + 0.12, UPPER_LIP_R + 0.26, LOWER_WATER_Z + FOAM_LIFT, segs=36)
    kit.annulus(MESH_SPLASH, foam, CROWN_R - 0.07, CROWN_R + 0.05, UPPER_WATER_Z + FOAM_LIFT, segs=24)
    for k in range(16):   # spray beads where the streams land
        a = TAU * (k + 0.3) / 16
        r = LOWER_LIP_R + 0.28
        kit.blob(MESH_SPLASH, foam, 0.07, (r * math.cos(a), r * math.sin(a), POOL_Z + 0.06), scale=(1, 1, 0.6))
