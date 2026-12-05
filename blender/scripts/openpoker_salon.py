"""A17 salon: the walkable interior of the OpenPoker casino.

Authored around the origin (salon-local). Floor top is z = 0, the entrance door plane is
y = -7 (runtime +Z), and the player looks toward +Y (runtime -Z). Interior is roughly
14 m wide (x -7..7) by 16 m deep (y -7..9), ceiling and gallery 7 to 8 m.
"""

import math

from openpoker_builder import Frame
from openpoker_common import PI, SALON, SALON_ENTRANCE_LOCAL
from openpoker_decor import chair, poker_table
from openpoker_desk import HOST_SPOT
from openpoker_inner_doors import OBSTACLES as INNER_DOOR_OBSTACLES
from openpoker_inner_doors import DOOR_X as INNER_DOOR_X
from openpoker_inner_doors import WALL_FACE_Y as INNER_DOOR_Y
from openpoker_inner_doors import build_inner_doors
from openpoker_kit import place, tag_swap
from openpoker_reception import WINDOW_H, WINDOW_W, WINDOW_YS, WINDOW_Z0, build_reception
from openpoker_reception import obstacles as reception_obstacles
from openpoker_stair import OBSTACLES as STAIR_OBSTACLES
from openpoker_stair import build_grand_staircase
from openpoker_swap import apply_swaps

ROOM_X = 7.0
ROOM_Y0, ROOM_Y1 = -7.0, 9.0
RC = (-4.9, 4.6)          # roulette centre (left of the grand staircase)
ROULETTE_SCALE = 0.65
STOOL_R = 1.53
CARD_C = (5.3, -1.6)      # card table centre (alcove, kept inside the wide threshold frame)
CARD_TABLE_R = 0.85
CARD_CHAIR_R = 1.25
OPENPLAYERS_Y = -3.0            # OpenPlayers door centreline on the alcove back wall
# Spawn inside the hall, beside the reception desk: the interior camera boom (3.6 m) then fits
# between the player and the entrance wall, so the first view is the stair hall, not the entrance arch.
SPAWN = (-0.6, -2.8, 0.0)
EXIT = (0.0, -7.6, 0.0)
RECEPTION = HOST_SPOT
ROULETTE = (RC[0], RC[1], 0.0)
CARD_TABLE = (CARD_C[0], CARD_C[1], 0.0)
OPENPLAYERS_DOOR = (6.95, OPENPLAYERS_Y, 0.0)
OPENPLAYERS_SIGN = (6.94, OPENPLAYERS_Y, 3.25)
INNER_DOORS = (INNER_DOOR_X, INNER_DOOR_Y - 0.5, 0.0)   # threshold of the spade doors to the poker hall

WALK_BOUNDS = {"x_min": -6.9, "x_max": 6.9, "z_min": -6.9, "z_max": 8.9}


def stool_positions():
    return [(RC[0] + STOOL_R * math.cos(PI * a / 180.0), RC[1] + STOOL_R * math.sin(PI * a / 180.0))
            for a in (45, 135, 225, 315)]


def chair_positions():
    return [(a, CARD_C[0] + CARD_CHAIR_R * math.cos(math.radians(a)),
             CARD_C[1] + CARD_CHAIR_R * math.sin(math.radians(a))) for a in (30, 90, 270, 330)]


def build_salon(coll, m):
    f = Frame(coll)
    _shell(f, m)
    build_reception(f, m)
    _gallery(f, m)
    build_grand_staircase(f, m)
    _roulette(f, m)
    _alcove(f, m)
    build_inner_doors(f, m)
    _entrance_doors(f, m)
    _markers(f)
    apply_swaps(coll)
    f.merge_by_material()
    return f


def _shell(f, m):
    f.box("salon_ceiling", (14.0, 16.0, 0.4), (0, 1.0, 7.8), m["plaster"])
    left = f.box("salon_wall_left", (0.8, 16.0, 8.0), (-7.4, 1.0, 4.0), m["ashlar"])
    for yc in WINDOW_YS:
        f.cut(left, "y", yc, WINDOW_W, WINDOW_Z0, WINDOW_H, -7.4)
    right = f.box("salon_wall_right", (0.8, 16.0, 8.0), (7.4, 1.0, 4.0), m["ashlar"])
    f.cut(right, "y", OPENPLAYERS_Y, 1.3, 0.0, 2.85, 7.4)
    back = f.box("salon_wall_back", (15.6, 0.8, 8.0), (0, 9.4, 4.0), m["ashlar"])
    f.cut(back, "x", 4.4, 2.2, 0.0, 3.6, 9.4)
    for xc in (-4.4, 0.0, 4.4):
        f.cut(back, "x", xc, 2.2, 4.4, 3.1, 9.4)
        f.box("salon_arch_view", (2.2, 0.1, 3.1), (xc, 10.3, 5.95), m["window_warm"], keep=True)
    front = f.box("salon_wall_front", (15.6, 1.2, 8.6), (0, -7.6, 3.7), m["ashlar"])
    f.cut(front, "x", 0.0, 2.6, 0.0, 3.6, -7.6)
    for xc in (-4.6, 0.0, 4.6):
        f.cut(front, "x", xc, 2.4, 4.4, 2.8, -7.6)
        f.box("salon_loggia_recess", (2.4, 0.1, 2.8), (xc, -7.05, 5.8), m["walnut_dark"])


def _gallery(f, m):
    """Gallery floor behind the grand staircase; its front balustrade comes from openpoker_stair."""
    f.box("salon_gallery_floor", (11.0, 3.5, 0.2), (0, 7.25, 4.1), m["marble_cream"])
    for sx in (-5.4, 5.4):
        f.box("salon_gallery_side_rail", (0.08, 3.5, 0.08), (sx, 7.25, 5.15), m["gold_bright"])
        for y in _frange(5.6, 9.0, 0.22):
            f.cyl("salon_baluster", 0.035, 0.9, (sx, y, 4.65), m["white_stone"], verts=8)


def _frange(a, b, step):
    out, v = [], a
    while v <= b + 1e-9:
        out.append(round(v, 3))
        v += step
    return out


def _roulette(f, m):
    place(f, lambda: _roulette_local(f, m, ROULETTE_SCALE), RC)
    for sx, sy in stool_positions():
        place(f, lambda: _stool(f, m), (sx, sy))


def _roulette_local(f, m, s):
    f.cyl("salon_rug", 3.0 * s, 0.02, (0, 0, 0.01), m["velvet_burgundy"], verts=40)
    f.torus("salon_rug_gold", 2.9 * s, 0.04, (0, 0, 0.03), m["gold_bright"])
    f.cyl("salon_pedestal", 1.1 * s, 0.9, (0, 0, 0.45), m["lacquer"], verts=24)
    f.cyl("salon_pedestal_base", 1.22 * s, 0.08, (0, 0, 0.04), m["gold_bright"], verts=24)
    f.cyl("salon_rim", 1.72 * s, 0.16, (0, 0, 0.97), m["walnut"], verts=36)
    f.torus("salon_rim_round", 1.7 * s, 0.09 * s, (0, 0, 1.05), m["walnut"])
    f.cyl("salon_wheel", 1.3 * s, 0.04, (0, 0, 1.07), m["walnut_dark"], verts=36)
    f.torus("salon_wheel_fret", 1.2 * s, 0.02, (0, 0, 1.1), m["gold_bright"])
    for k in range(37):
        th = 2.0 * PI * k / 37.0
        mat = m["zero"] if k == 0 else (m["red"] if k % 2 else m["black"])
        f.box("salon_pocket", (0.14 * s, 0.12 * s, 0.02), (1.2 * s * math.cos(th), 1.2 * s * math.sin(th), 1.09),
              mat, rot=(0, 0, th))
    f.cyl("salon_spindle_cup", 0.18 * s, 0.08, (0, 0, 1.1), m["gold_bright"], verts=16)
    f.cyl("salon_spindle", 0.08 * s, 0.42 * s, (0, 0, 1.1 + 0.21 * s), m["gold_bright"], verts=12)
    f.sph("salon_spindle_finial", 0.16 * s, (0, 0, 1.1 + 0.45 * s), m["gold_bright"])


def _stool(f, m):
    f.cyl("salon_stool_seat", 0.24, 0.12, (0, 0, 0.66), m["velvet_burgundy"], verts=20)
    f.cyl("salon_stool_post", 0.05, 0.6, (0, 0, 0.33), m["gold_bright"], verts=8)
    f.cyl("salon_stool_foot", 0.2, 0.04, (0, 0, 0.02), m["gold_bright"], verts=16)


def _alcove(f, m):
    plate = f.box("salon_alcove_arch_plate", (0.6, 6.0, 7.6), (4.5, -2.0, 3.8), m["ashlar"])
    f.cut(plate, "y", -2.0, 5.0, 0.0, 6.0, 4.5)
    before = set(f.coll.objects)
    place(f, lambda: poker_table(f, m, CARD_TABLE_R), CARD_C)
    for a, px, py in chair_positions():
        place(f, lambda: chair(f, m), (px, py), 0.0, math.radians(a) - PI / 2)
    tag_swap([o for o in f.coll.objects if o not in before], "poker_table", "alcove_card_table")
    # OpenPlayers house door: walnut leaf set into the alcove back wall, blank sign above it.
    f.box("salon_openplayers_door", (0.1, 1.2, 2.2), (7.35, OPENPLAYERS_Y, 1.1), m["walnut"], keep=True)
    f.box("salon_openplayers_sign", (0.12, 2.0, 0.5), OPENPLAYERS_SIGN, m["sign"], keep=True)


def _entrance_doors(f, m):
    # Burgundy leather leaves, open at 90 degrees and folded flush against the two jambs inside
    # the 1.2 m reveal, so the opening stays clear (2.3 m) and the leaves read from outside.
    for side, name in ((-1.0, "L"), (1.0, "R")):
        f.box(f"salon_door_leaf_{name}", (0.12, 1.15, 2.3), (side * 1.22, -7.6, 1.15), m["plum_wood"], keep=True)
        f.cyl(f"salon_door_handle_{name}", 0.03, 0.3, (side * 1.1, -7.0, 1.1), m["gold_bright"],
              rot=(PI / 2, 0, 0), verts=8)


def _markers(f):
    f.marker("openpoker_salon_spawn", SPAWN, "spawn", "openpoker_salon_spawn", slot="openpoker-salon")
    f.marker("openpoker_salon_exit", EXIT, "exit", "openpoker_salon_exit", slot="openpoker-salon")
    f.marker("openpoker_reception", RECEPTION, "reception", "openpoker_reception", slot="openpoker-host")
    f.marker("openpoker_roulette", ROULETTE, "roulette", "openpoker_roulette", slot="openpoker-roulette")
    f.marker("openpoker_card_table", CARD_TABLE, "card_table", "openpoker_card_table",
             slot="openpoker-cards")
    f.marker("openpoker_openplayers_door", OPENPLAYERS_DOOR, "door", "openpoker_openplayers_door", slot="openplayers-house")
    f.marker("openpoker_openplayers_sign", OPENPLAYERS_SIGN, "sign", "openpoker_openplayers_sign", slot="openplayers-house")
    f.marker("openpoker_inner_doors", INNER_DOORS, "inner_door", "openpoker_inner_doors", slot="openpoker-poker-hall")


def solid_obstacles():
    """Approximate AABBs (salon-local, x0 x1 z0 z1 where z is the Blender y axis) for runtime collision."""
    rr = 1.25 * ROULETTE_SCALE
    boxes = {
        **reception_obstacles(),
        **STAIR_OBSTACLES,
        **INNER_DOOR_OBSTACLES,
        "roulette_pedestal": (RC[0] - rr, RC[0] + rr, RC[1] - rr, RC[1] + rr),
        "alcove_plate_pier_front": (4.2, 4.8, -5.0, -4.5),
        "alcove_plate_pier_back": (4.2, 4.8, 0.5, 1.0),
        "card_table_pedestal": (CARD_C[0] - CARD_TABLE_R, CARD_C[0] + CARD_TABLE_R,
                                CARD_C[1] - CARD_TABLE_R, CARD_C[1] + CARD_TABLE_R),
    }
    for i, (sx, sy) in enumerate(stool_positions()):
        boxes[f"roulette_stool_{i + 1}"] = (sx - 0.25, sx + 0.25, sy - 0.25, sy + 0.25)
    for a, px, py in chair_positions():
        boxes[f"card_chair_{a}"] = (px - 0.27, px + 0.27, py - 0.27, py + 0.27)
    return boxes


SALON_ORIGIN_NOTE = f"entrance local {SALON_ENTRANCE_LOCAL}; salon {SALON} authored around origin"
