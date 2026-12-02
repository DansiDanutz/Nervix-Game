"""Exact decomposed collision obstacles for the arrival plaza's staircases, casino doorways, and
exterior facade props (pure Python, no Blender imports).

Why this module exists:
  * A whole-mesh AABB around a 45-degree pavilion (casino_portal) or its stair cheeks spills
    metres into empty air and across the red-carpet steps, blocking players 4.5 m from the doors.
  * A whole-mesh AABB around a wall with an arched doorway (casino_shell_front) seals the reveal.
  * Walkable staircases (casino_portal_stair, casino_perron_W) must not be solid AABBs; the client
    elevates the player along their treads (app/src/player/groundHeight.ts).
  * Exterior facade props exported in nervix_openpoker_facade.glb (entry columns, cheek walls,
    urns, potted lemon trees) and untagged solid plaza fittings (arcade shop counters, dense
    bougainvillea) must block walking so players never clip through buildings or stalls.

Every coordinate mirrors the Blender builders verbatim:
  - blender/scripts/arrival_casino.py
  - blender/scripts/arrival_casino_portal.py
  - blender/scripts/openpoker_entry.py (FACADE_OFFSET y = 8.5)
"""

import math

SQRT2 = math.sqrt(2.0)
SQRT1_2 = math.sqrt(0.5)

# Objects in ARRIVAL whose naive whole-object AABB is replaced by exact decomposed boxes below.
DECOMPOSED_OBSTACLE_MESHES = frozenset({
    "casino_shell_front",
    "casino_doors",
    "casino_portal",
    "casino_portal_stair",
    "casino_portal_stair_cheek",
    "casino_perron_W",
})

# Untagged solid objects in ARRIVAL whose connected parts in WALK_BAND should also export obstacles.
EXTRA_OBSTACLE_MESHES = frozenset({
    "arcade_shop_fittings",
    "arcade_goods",
})

# Canted east portal frame (mirrors arrival_casino_portal.py).
PORTAL_ORIGIN = (7.8, 6.6)
PORTAL_WIDTH = 5.0
PORTAL_HEIGHT = 5.6


def portal_to_runtime(u, v):
    """East portal local (u, v) -> runtime (x, z), where runtime z = -blender_y."""
    bx = PORTAL_ORIGIN[0] + (u + v) * SQRT1_2
    by = PORTAL_ORIGIN[1] + (u - v) * SQRT1_2
    return bx, -by


def runtime_to_portal(x, z):
    """Runtime (x, z) -> east portal local (u, v)."""
    dx = x - PORTAL_ORIGIN[0]
    dy = -z - PORTAL_ORIGIN[1]
    return (dx + dy) * SQRT1_2, (dx - dy) * SQRT1_2


def _box(min_x, max_x, min_z, max_z, top_y):
    return {
        "minX": round(min_x, 2),
        "maxX": round(max_x, 2),
        "minZ": round(min_z, 2),
        "maxZ": round(max_z, 2),
        "top_y": round(top_y, 2),
    }


def _portal_square(u, v, half, top_y):
    rx, rz = portal_to_runtime(u, v)
    return _box(rx - half, rx + half, rz - half, rz + half, top_y)


def decomposed_casino_obstacles():
    """Exact runtime obstacle boxes replacing DECOMPOSED_OBSTACLE_MESHES + OpenPoker facade solids."""
    out = []

    # 1. Casino front wall split around the open arched doorway (x -1.3..1.3, z -9.7..-8.5).
    out.append(_box(-7.8, -1.3, -9.7, -8.5, 8.6))
    out.append(_box(1.3, 7.8, -9.7, -8.5, 8.6))
    # Closed sunburst door leaves inside the reveal (openpoker_entry.py DOOR_Y=0.7 at y=8.5 -> z=-9.2).
    out.append(_box(-1.3, 1.3, -9.8, -9.2, 4.2))

    # 2. Solid exterior pieces of nervix_openpoker_facade.glb (openpoker_entry.py, FACADE_OFFSET y=8.5).
    for sx in (-1.0, 1.0):
        # Entry stair cheek walls + gold urns (x = +-4.15, local_y = -1.0 -> z = -7.5).
        cx = sx * 4.15
        out.append(_box(cx - 0.45, cx + 0.45, -8.2, -6.8, 2.2))
        # Burgundy/gold portico columns on sandstone plinths (x = +-2.55, local_y = -0.75 -> z = -7.75).
        px = sx * 2.55
        out.append(_box(px - 0.45, px + 0.45, -8.2, -7.3, 4.95))
        # Potted lemon trees flanking the front stairs (x = +-5.70, local_y = -1.60 -> z = -6.90).
        lx = sx * 5.70
        out.append(_box(lx - 0.5, lx + 0.5, -7.4, -6.4, 2.2))

    # 3. West casino perron cheek walls & lamp posts (leaving the red-carpet stair z -7.0..-4.9 open).
    out.append(_box(-6.65, -3.1, -4.9, -4.6, 1.35))
    out.append(_box(-6.65, -3.1, -7.3, -7.0, 1.35))
    out.append(_box(-6.7, -6.2, -5.0, -4.5, 3.1))
    out.append(_box(-6.7, -6.2, -7.4, -6.9, 3.1))

    # 4. Canted 45-deg east casino portal solid body (v <= 0) via stepped squares flush with v = 0.
    # For a square of half-size h centred at vc, its front-most corner reaches vc + h * sqrt(2).
    front_h = 0.36
    front_v = -front_h * SQRT2 - 0.02   # keeps every corner strictly at v <= -0.02 (zero landing spill)
    for k in range(11):
        u = 0.25 + 0.45 * k
        out.append(_portal_square(u, front_v, front_h, PORTAL_HEIGHT))
    # Interior pavilion fill behind the front row (v_max = -1.70 + 0.75 * sqrt(2) = -0.64 < 0).
    for u in (0.5, 1.5, 2.5, 3.5, 4.5):
        out.append(_portal_square(u, -1.7, 0.75, PORTAL_HEIGHT))
    # Rear tie block connecting the canted pavilion to the casino main body.
    out.append(_box(7.8, 10.0, -13.0, -9.7, 5.2))

    # 5. East portal landing columns (u = 0.75, 4.25; v = 0.50; leaves 2.6 m corridor to the doors).
    for u in (0.75, 4.25):
        out.append(_portal_square(u, 0.5, 0.28, 3.95))

    # 6. East portal stepped stair cheeks & urns (leaves 4.0+ m walkable red-carpet stair u 0.4..4.6).
    for u in (0.14, 4.86):
        for k in range(6):
            v = 0.30 + 0.40 * k
            out.append(_portal_square(u, v, 0.18, 1.3))
        out.append(_portal_square(u, 2.33, 0.26, 1.75))

    return out
