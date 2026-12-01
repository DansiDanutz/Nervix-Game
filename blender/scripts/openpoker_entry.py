"""OpenPlayers Casino exterior entry, in facade-local coordinates (front face y = 0, plaza at -y).

Dresses the arched door opening with:
  * a closed plum double door with a gold sunburst fanlight, set deep in the reveal;
  * a landing at sill height and a wide flight of sandstone steps with a plum runner trimmed in
    gold and gold stair rods (the lower half of the flight lives in openpoker_plaza, below the
    district ground, for the trailer shots);
  * plum porphyry columns with gold bases and capitals on tall sandstone plinths, carrying the
    string course either side of the portal;
  * a plum velvet swag with tails and a tassel hung inside the portal arch;
  * ornate brass wall lanterns, plum banners with the gold fleur crest, cascading bougainvillea,
    gold urns, a lemon tree and the "OpenPlayers Casino" gold sign text.
Each stand-in group is tagged for openpoker_swap.
"""

import math

import bpy

from openpoker_common import PI
from openpoker_decor import column, spade, urn_with_bougainvillea, wall_lantern
from openpoker_foliage import lemon_tree, wall_cascade
from openpoker_kit import bbox, place, tag_swap, tube
from openpoker_textiles import banner, swag_with_tails

DOOR_HALF = 1.3
DOOR_SILL = 0.6
DOOR_SPRING = 2.9
DOOR_Y = 0.7                  # door plane, deep in the 1.2 m reveal
LANDING_Y = -1.5              # landing front edge (the landing runs back to the wall)
STEP_RISE = 0.15
STEP_RUN = 0.34
UPPER_STEPS = 4               # risers from the sill (0.6) down to the district ground (0)
STAIR_HALF = 3.4              # half width of the top tread; lower treads flare
STAIR_FLARE = 0.12
RUNNER_HALF = 0.85
COLUMN_X = 2.55
COLUMN_Y = -0.75
COLUMN_TOP = 4.95             # under the string course
COLUMN_PLINTH = 1.1
SWAG_Z = 4.0
SWAG_Y = 0.35
LANTERN_XS = (3.55, 6.1)
LANTERN_Z = 2.9
LANTERN_ARM = 0.36
LANTERN_SCALE = 1.25
BANNER_XS = (2.45, 6.8)
BANNER_Z = 5.45                 # round 4: full-height upper-storey banners,
BANNER_H = 2.85                 # lip of the string course to under the cornice
CASCADE_XS = (4.85, 7.0)
SIGN_TEXT = "OpenPlayers Casino"
SIGN_Z = 8.4
SIGN_SIZE = 0.3
SIGN_CURVE_RES = 3  # glyph curve samples per segment; 12 (default) made 35k triangles


def build_entry(f, m):
    _stairs(f, m)
    _door(f, m)
    _columns(f, m)
    _swag(f, m)
    _lanterns(f, m)
    _banners(f, m)
    _greenery(f, m)
    _sign_text(f, m)


def lantern_points():
    """Facade-local flame centres of the entry lanterns (for matching point lights)."""
    return [(sx * x, -0.02 - LANTERN_ARM, LANTERN_Z - 0.3 * LANTERN_SCALE)
            for x in LANTERN_XS for sx in (-1.0, 1.0)]


# ---- stairs ----------------------------------------------------------------------------
def flight(f, m, first, count, top_z, front_y, floor_z=0.0, prefix="entry"):
    """Steps `first`..`first + count - 1` of the flight, descending from (front_y, top_z).

    Step k (0-based from the top) has its tread top at top_z - k * STEP_RISE and its nosing at
    front_y - k * STEP_RUN; treads flare wider toward the bottom. Each tread is a solid block
    down to floor_z, so the flight reads solid from the side.
    """
    stone, gold, cloth = m["sandstone"], m["gold_bright"], m["velvet_burgundy"]
    for k in range(first, first + count):
        top = top_z - (k - first) * STEP_RISE
        y_front = front_y - (k - first) * STEP_RUN
        half = STAIR_HALF + STAIR_FLARE * k
        ym = y_front + STEP_RUN / 2
        bbox(f, f"{prefix}_step_{k}", (2 * half, STEP_RUN + 0.03, top - floor_z + 0.02),
             (0, ym, (top + floor_z) / 2 - 0.01), stone, bevel=0.025)
        _runner_step(f, cloth, gold, top, y_front, ym, prefix)


def _runner_step(f, cloth, gold, top, y_front, ym, prefix):
    bbox(f, f"{prefix}_runner_tread", (2 * RUNNER_HALF, STEP_RUN - 0.01, 0.016),
         (0, ym + 0.005, top + 0.008), cloth, bevel=0.004, keep=True)
    bbox(f, f"{prefix}_runner_riser", (2 * RUNNER_HALF, 0.016, STEP_RISE),
         (0, y_front - 0.024, top - STEP_RISE / 2), cloth, bevel=0.003, keep=True)
    for sx in (-1.0, 1.0):
        bbox(f, f"{prefix}_runner_edge", (0.06, STEP_RUN - 0.01, 0.02),
             (sx * (RUNNER_HALF - 0.03), ym + 0.005, top + 0.012), gold, bevel=0.005)
    tube(f, f"{prefix}_stair_rod", [(-RUNNER_HALF - 0.07, y_front + 0.03, top + 0.022),
                                     (RUNNER_HALF + 0.07, y_front + 0.03, top + 0.022)], 0.016, gold, segs=8)
    for sx in (-1.0, 1.0):
        tube(f, f"{prefix}_rod_eye", [(sx * (RUNNER_HALF + 0.08), y_front + 0.03, top + 0.01),
                                       (sx * (RUNNER_HALF + 0.08), y_front + 0.03, top + 0.05)],
             0.02, gold, segs=8)


def _landing(f, m):
    depth = -LANDING_Y
    bbox(f, "entry_landing", (2 * STAIR_HALF + 1.0, depth, DOOR_SILL), (0, LANDING_Y / 2, DOOR_SILL / 2),
         m["sandstone"], bevel=0.03)
    bbox(f, "entry_landing_runner", (2 * RUNNER_HALF, depth + DOOR_Y, 0.016),
         (0, (LANDING_Y + DOOR_Y) / 2, DOOR_SILL + 0.008), m["velvet_burgundy"], bevel=0.004, keep=True)
    for sx in (-1.0, 1.0):
        bbox(f, "entry_runner_edge", (0.06, depth + DOOR_Y, 0.02),
             (sx * (RUNNER_HALF - 0.03), (LANDING_Y + DOOR_Y) / 2, DOOR_SILL + 0.012), m["gold_bright"],
             bevel=0.005)


def _stairs(f, m):
    before = set(f.coll.objects)
    _landing(f, m)
    flight(f, m, 0, UPPER_STEPS - 1, DOOR_SILL - STEP_RISE, LANDING_Y - STEP_RUN)
    for sx in (-1.0, 1.0):
        x = sx * (STAIR_HALF + 0.75)
        bbox(f, "entry_cheek", (0.9, 1.4, 1.05), (x, -1.0, 0.525), m["ashlar"], bevel=0.03)
        bbox(f, "entry_cheek_cap", (1.04, 1.54, 0.1), (x, -1.0, 1.1), m["sandstone"], bevel=0.03)
    tag_swap([o for o in f.coll.objects if o not in before], "casino_entry_stairs", "entry_stairs")
    for i, sx in enumerate((-1.0, 1.0)):
        x = sx * (STAIR_HALF + 0.75)
        urn_parts = place(f, lambda s=i: urn_with_bougainvillea(f, m, 1.05, seed=11 + s), (x, -1.0), 1.15)
        tag_swap(urn_parts, "gold_urn_bougainvillea", f"entry_urn_{i}")


# ---- door ------------------------------------------------------------------------------
def _leaf_outline(side):
    """(x, z) outline of one leaf: the rectangle plus its quarter of the round head."""
    pts = [(0.0, DOOR_SILL), (side * DOOR_HALF, DOOR_SILL)]
    for k in range(13):
        a = PI * k / 24.0
        pts.append((side * DOOR_HALF * math.cos(a), DOOR_SPRING + DOOR_HALF * math.sin(a)))
    return pts if side < 0 else list(reversed(pts))


def _door_fan(f, m, side, y):
    gold = m["gold_bright"]
    for k in range(1, 6):
        a = PI / 2 * k / 6
        tube(f, "entry_door_ray", [(side * 0.3 * math.cos(a), y, DOOR_SPRING + 0.3 * math.sin(a)),
                                   (side * (DOOR_HALF - 0.1) * math.cos(a), y,
                                    DOOR_SPRING + (DOOR_HALF - 0.1) * math.sin(a))], 0.018, gold, segs=6)
    hub = [(side * 0.3 * math.cos(PI / 2 * k / 6), y, DOOR_SPRING + 0.3 * math.sin(PI / 2 * k / 6))
           for k in range(7)]
    tube(f, "entry_door_hub", hub, 0.03, gold, segs=8)


def _door_leaf(f, m, side):
    gold = m["gold_bright"]
    f.prism("entry_door_leaf", _leaf_outline(side), DOOR_Y, DOOR_Y + 0.12, m["lacquer"])
    y = DOOR_Y - 0.02
    arc = [(side * (DOOR_HALF - 0.08) * math.cos(PI * k / 16), y,
            DOOR_SPRING + (DOOR_HALF - 0.08) * math.sin(PI * k / 16)) for k in range(9)]
    frame = [(0.04 * side, y, DOOR_SILL + 0.08), (side * (DOOR_HALF - 0.08), y, DOOR_SILL + 0.08)] + arc
    tube(f, "entry_door_frame", frame, 0.035, gold, segs=8)
    tube(f, "entry_door_transom", [(0.04 * side, y, DOOR_SPRING), (side * (DOOR_HALF - 0.08), y, DOOR_SPRING)],
         0.03, gold, segs=8)
    _door_fan(f, m, side, y)
    for xf in (0.35, 0.8):
        tube(f, "entry_door_mullion", [(side * xf, y, DOOR_SILL + 0.12), (side * xf, y, DOOR_SPRING - 0.04)],
             0.018, gold, segs=6)
    scroll = [(side * (0.15 + 0.55 * t), y, 1.75 + 0.25 * math.sin(PI * t) - 0.15 * t) for t in
              (0.0, 0.2, 0.4, 0.6, 0.8, 1.0)]
    tube(f, "entry_door_scroll", scroll, 0.018, gold, segs=6)
    x_ring = side * 0.26
    f.cyl("entry_door_boss", 0.09, 0.04, (x_ring, y - 0.01, 2.0), gold, rot=(PI / 2, 0, 0), verts=16)
    f.torus("entry_door_ring", 0.15, 0.022, (x_ring, y - 0.05, 1.86), gold, rot=(PI / 2, 0, 0))


def _door(f, m):
    before = set(f.coll.objects)
    for side in (-1.0, 1.0):
        _door_leaf(f, m, side)
    tube(f, "entry_door_meeting", [(0, DOOR_Y - 0.03, DOOR_SILL), (0, DOOR_Y - 0.03, DOOR_SPRING + DOOR_HALF)],
         0.035, m["gold_bright"], segs=8)
    tag_swap([o for o in f.coll.objects if o not in before], "casino_sunburst_door", "entry_door")


# ---- columns, swag, lanterns, banners, greenery -----------------------------------------
def _columns(f, m):
    for i, sx in enumerate((-1.0, 1.0)):
        parts = place(f, lambda: column(f, m, COLUMN_TOP - DOOR_SILL, r=0.3, plinth=COLUMN_PLINTH,
                                        stone="sandstone"), (sx * COLUMN_X, COLUMN_Y), DOOR_SILL)
        tag_swap(parts, "column_burgundy_gold", f"entry_column_{i}")


def _swag(f, m):
    place(f, lambda: swag_with_tails(f, m, 2.5, 0.5, 1.5), (0.0, SWAG_Y), SWAG_Z)


def _lanterns(f, m):
    for x in LANTERN_XS:
        for sx in (-1.0, 1.0):
            parts = place(f, lambda: wall_lantern(f, m, arm=LANTERN_ARM, scale=LANTERN_SCALE),
                          (sx * x, -0.02), LANTERN_Z)
            tag_swap(parts, "wall_lantern", f"entry_lantern_{sx * x:+.2f}")


def _banners(f, m):
    for x in BANNER_XS:
        for sx in (-1.0, 1.0):
            parts = place(f, lambda: banner(f, m, 1.15, BANNER_H, emblem=0.36, motif="fleur"), (sx * x, -0.08), BANNER_Z)
            tag_swap(parts, "casino_banner", f"entry_banner_{sx * x:+.2f}")


def _greenery(f, m):
    for i, x in enumerate(CASCADE_XS):
        for j, sx in enumerate((-1.0, 1.0)):
            place(f, lambda s=i * 2 + j: wall_cascade(f, "entry_cascade", m, 1.5, 1.7, seed=31 + s),
                  (sx * x, -0.9), 4.45)
    place(f, lambda: lemon_tree(f, m, 1.0, seed=17), (STAIR_HALF + 2.3, -1.6), 0.0)
    place(f, lambda: lemon_tree(f, m, 0.9, seed=19), (-STAIR_HALF - 2.3, -1.6), 0.0)


# ---- sign ------------------------------------------------------------------------------
def _sign_text(f, m):
    """Gold extruded lettering, converted from a font curve into a mesh (no FONT objects ship)."""
    cu = bpy.data.curves.new("entry_sign_text_curve", "FONT")
    cu.body = SIGN_TEXT
    cu.size = SIGN_SIZE
    cu.extrude = 0.02
    cu.bevel_depth = 0.004
    cu.resolution_u = SIGN_CURVE_RES
    cu.bevel_resolution = 0
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    tmp = bpy.data.objects.new("entry_sign_text_tmp", cu)
    f.coll.objects.link(tmp)
    tmp.location = f.p((0.0, -0.66, SIGN_Z))
    tmp.rotation_euler = (PI / 2, 0.0, 0.0)
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(deps))
    me.name = "entry_sign_text"
    me.materials.clear()
    me.materials.append(m["gold_bright"])
    text = bpy.data.objects.new("entry_sign_text", me)
    text.matrix_world = tmp.matrix_world.copy()
    f.coll.objects.link(text)
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.data.curves.remove(cu)
    for sx in (-1.0, 1.0):
        place(f, lambda: spade(f, "entry_sign_spade", 0.13, m["gold_bright"], y=-0.66, z=SIGN_Z - 0.02),
              (sx * 2.45, 0.0))
    return text
