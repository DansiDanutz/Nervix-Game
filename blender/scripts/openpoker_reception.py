"""OpenPlayers reception hall dressing (salon-local, floor z = 0, entrance wall at y -7).

Adds the banded marble floor, the burgundy-and-gold columns, the curved reception desk with
its props, crystal chandeliers, tall arched warm-lit windows with velvet drapes, poker tables
with burgundy chairs, gold vases of bougainvillea, wall lanterns and spade banners.
Positions are exported so the slice build can light them and the salon can list obstacles.
"""

import math

from openpoker_common import PI
from openpoker_decor import (chair, chandelier, column, poker_table, service_bell, spade,
                             tall_vase_with_bougainvillea, wall_lantern)
from openpoker_kit import bbox, grid_mesh, place, tag_swap, tube
from openpoker_textiles import banner, drape, tieback
from openpoker_textures import floor_uv

CEILING_Z = 7.6
DESK_C = (-3.7, 0.6)
DESK_R = (1.2, 1.75)
DESK_ANGLES = (200.0, 340.0)
DESK_SEGMENTS = 14
DESK_H = 1.02
DESK_NOSE_R = 0.055
DESK_PANELS = 7
PANEL_H = 0.74
PANEL_FILL = 0.9
DESK_SPADE = 0.24
BELL_SCALE = 2.4
COLUMN_R = 0.34
COLUMN_PLINTH = 0.55
COLUMNS = ((-2.8, -6.3), (2.8, -6.3), (-6.4, -1.5), (-6.4, 2.5), (4.5, -5.35), (4.5, 1.35), (6.4, 3.6))
CHANDELIERS = ((-2.6, -3.4), (2.6, -3.4), (0.0, 1.2))
CHANDELIER_DROP = 0.9
WINDOW_YS = (-3.5, 0.5, 4.5)
WINDOW_W = 1.6
WINDOW_Z0 = 0.9
WINDOW_H = 5.0
WALL_X = 7.0
HALL_TABLES = ((-3.6, -4.3, (30, 90, 150, 210, 330)), (2.6, -2.4, (30, 90, 150, 210, 270, 330)))
TABLE_R = 0.85
CHAIR_R = 1.25
VASES = ((-6.3, -5.9), (6.3, -5.9), (-6.3, 7.4), (-6.3, 0.5))
LANTERNS = (((-WALL_X, -5.4), PI / 2), ((WALL_X, 0.9), -PI / 2), ((WALL_X, 6.4), -PI / 2))
LANTERN_Z = 2.7
LANTERN_ARM = 0.36
LANTERN_SCALE = 1.3
BANNER_XS = (-2.3, 2.3)


def build_reception(f, m):
    _floor(f, m)
    _columns(f, m)
    _desk(f, m)
    _chandeliers(f, m)
    _windows(f, m)
    _tables(f, m)
    _vases(f, m)
    _lanterns(f, m)
    _banners(f, m)


def lantern_light_points():
    """Salon-local centres of every wall lantern glass, for point lights."""
    return [(x + LANTERN_ARM * math.sin(rz), y - LANTERN_ARM * math.cos(rz), LANTERN_Z - 0.22 * LANTERN_SCALE)
            for (x, y), rz in LANTERNS]


def chandelier_light_points():
    return [(x, y, CEILING_Z - CHANDELIER_DROP - 0.75) for x, y in CHANDELIERS]


def obstacles():
    boxes = {"reception_desk": (DESK_C[0] - DESK_R[1] - 0.05, DESK_C[0] + DESK_R[1] + 0.05,
                                DESK_C[1] - DESK_R[1] - 0.05, DESK_C[1] + 0.05)}
    half = 1.45 * COLUMN_R
    for x, y in COLUMNS:
        boxes[f"column_{x:+.1f}_{y:+.1f}"] = (x - half, x + half, y - half, y + half)
    for i, (x, y, angles) in enumerate(HALL_TABLES):
        boxes[f"hall_table_{i + 1}"] = (x - TABLE_R, x + TABLE_R, y - TABLE_R, y + TABLE_R)
        for a in angles:
            cx, cy = x + CHAIR_R * math.cos(math.radians(a)), y + CHAIR_R * math.sin(math.radians(a))
            boxes[f"hall_table_{i + 1}_chair_{a}"] = (cx - 0.27, cx + 0.27, cy - 0.27, cy + 0.27)
    for i, (x, y) in enumerate(VASES):
        boxes[f"pot_{i + 1}"] = (x - 0.3, x + 0.3, y - 0.3, y + 0.3)
    return boxes


# ---- floor -----------------------------------------------------------------------------
def _floor(f, m):
    """Banded marble floor with a planar UV mapped onto the baked 14 x 16 m floor texture."""
    o = bbox(f, "salon_marble_floor", (14.0, 16.0, 0.3), (0, 1.0, -0.15), m["marble_floor"], bevel=0.0,
             keep=True)
    me = o.data
    layer = me.uv_layers.new(name="UVMap").data
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            layer[li].uv = floor_uv(v.x + o.location.x, v.y + o.location.y)
    return o


# ---- columns ---------------------------------------------------------------------------
def _columns(f, m):
    for x, y in COLUMNS:
        parts = place(f, lambda: column(f, m, CEILING_Z, r=COLUMN_R, plinth=COLUMN_PLINTH), (x, y))
        tag_swap(parts, "column_burgundy_gold", f"hall_column_{x:+.1f}_{y:+.1f}")


# ---- reception desk --------------------------------------------------------------------
def _desk_point(r, deg):
    a = math.radians(deg)
    return DESK_C[0] + r * math.cos(a), DESK_C[1] + r * math.sin(a)


def _desk(f, m):
    before = set(f.coll.objects)
    step = (DESK_ANGLES[1] - DESK_ANGLES[0]) / DESK_SEGMENTS
    r_in, r_out = DESK_R
    rm, depth = (r_in + r_out) / 2, r_out - r_in
    for k in range(DESK_SEGMENTS):
        deg = DESK_ANGLES[0] + (k + 0.5) * step
        th = math.radians(deg)
        x, y = _desk_point(rm, deg)
        chord = 2 * r_out * math.sin(math.radians(step) / 2) + 0.01
        bbox(f, "desk_body", (depth, chord, DESK_H - 0.1), (x, y, (DESK_H - 0.1) / 2 + 0.06), m["lacquer"],
             bevel=0.01, rot=(0, 0, th))
        tx, ty = _desk_point(rm + 0.05, deg)
        bbox(f, "desk_top", (depth + 0.2, chord + 0.03, 0.07), (tx, ty, DESK_H), m["plum_wood"], bevel=0.015,
             rot=(0, 0, th))
        bx, by = _desk_point(r_out + 0.02, deg)
        bbox(f, "desk_plinth_gold", (0.06, chord + 0.01, 0.08), (bx, by, 0.04), m["gold_bright"], bevel=0.01,
             rot=(0, 0, th))
    _desk_bands(f, m)
    _desk_panels(f, m)
    tag_swap([o for o in f.coll.objects if o not in before], "reception_desk", "reception_desk")
    _desk_props(f, m)


def _desk_bands(f, m):
    r_out = DESK_R[1]
    nose = [(*_desk_point(r_out + 0.12, DESK_ANGLES[0] + (DESK_ANGLES[1] - DESK_ANGLES[0]) * t / 64), DESK_H)
            for t in range(65)]
    tube(f, "desk_bullnose", nose, DESK_NOSE_R, m["plum_wood"], segs=16)
    for r, z, rad in ((r_out + 0.12, DESK_H - 0.06, 0.02), (r_out + 0.015, DESK_H - 0.12, 0.016),
                      (r_out + 0.03, 0.1, 0.022)):
        pts = [(*_desk_point(r, DESK_ANGLES[0] + (DESK_ANGLES[1] - DESK_ANGLES[0]) * t / 48), z)
               for t in range(49)]
        tube(f, "desk_band", pts, rad, m["gold_bright"], segs=8)


def _arched_frame(f, m, w, h, spade_panel):
    """Wide gold arched frame round a plum panel on a face at y = 0 (front -Y), bottom at z = 0."""
    r = w / 2
    pts = [(-r, -0.02, 0.0), (-r, -0.02, h - r)]
    pts += [(-r * math.cos(PI * k / 12), -0.02, h - r + r * math.sin(PI * k / 12)) for k in range(1, 12)]
    pts += [(r, -0.02, h - r), (r, -0.02, 0.0), (-r, -0.02, 0.0)]
    tube(f, "desk_panel_frame", pts, 0.026, m["gold_bright"], segs=8)
    inner = [(x * 0.82, y, 0.06 + (z - 0.0) * 0.86) for x, y, z in pts]
    tube(f, "desk_panel_bead", inner, 0.01, m["gold_bright"], segs=6)
    bbox(f, "desk_panel_inset", (w - 0.05, 0.02, h - r), (0, -0.006, (h - r) / 2), m["leather"], bevel=0.006)
    f.prism("desk_panel_inset_head", [(-r + 0.025 + (r - 0.025) * (1 - math.cos(PI * k / 10)), h - r +
                                       (r - 0.025) * math.sin(PI * k / 10)) for k in range(11)], -0.016, 0.004,
            m["leather"])
    if spade_panel:
        spade(f, "desk_spade", DESK_SPADE, m["gold_bright"], y=-0.035, z=h * 0.38, depth=0.03)


def _desk_panels(f, m):
    step = (DESK_ANGLES[1] - DESK_ANGLES[0]) / DESK_PANELS
    for k in range(DESK_PANELS):
        deg = DESK_ANGLES[0] + (k + 0.5) * step
        th = math.radians(deg)
        x, y = _desk_point(DESK_R[1] + 0.005, deg)
        w = 2 * DESK_R[1] * math.sin(math.radians(step) / 2) * PANEL_FILL
        place(f, lambda c=(k == DESK_PANELS // 2), ww=w: _arched_frame(f, m, ww, PANEL_H, c), (x, y), 0.17,
              th + PI / 2)


def _desk_props(f, m):
    """Just the big brass service bell on the counter, front and centre."""
    rm = (DESK_R[0] + DESK_R[1]) / 2 + 0.1
    before = set(f.coll.objects)
    x, y = _desk_point(rm, 262.0)
    place(f, lambda: service_bell(f, m, BELL_SCALE), (x, y), DESK_H + 0.035)
    tag_swap([o for o in f.coll.objects if o not in before], "desk_props", "desk_props")


# ---- chandeliers -----------------------------------------------------------------------
def _chandeliers(f, m):
    for i, (x, y) in enumerate(CHANDELIERS):
        parts = place(f, lambda: chandelier(f, m, r=1.0, drop=CHANDELIER_DROP), (x, y), CEILING_Z)
        tag_swap(parts, "chandelier", f"hall_chandelier_{i + 1}")
        f.cyl("ceiling_rose", 0.45, 0.06, (x, y, CEILING_Z - 0.03), m["gold_bright"], verts=24)


# ---- windows ---------------------------------------------------------------------------
def _arched_pane(f, name, x, yc, m):
    r = WINDOW_W / 2
    spring = WINDOW_Z0 + WINDOW_H - r

    def point(u, v):
        dy = (u - 0.5) * WINDOW_W
        top = spring + math.sqrt(max(0.0, r * r - dy * dy))
        return (x, yc + dy, WINDOW_Z0 + v * (top - WINDOW_Z0))

    return grid_mesh(f, name, 16, 8, point, m)


def _windows(f, m):
    x = -WALL_X - 0.3
    gold = m["gold_bright"]
    r = WINDOW_W / 2
    spring = WINDOW_Z0 + WINDOW_H - r
    for yc in WINDOW_YS:
        _arched_pane(f, "salon_window_glow", x, yc, m["window_warm"])
        for dy in (-0.27, 0.27):
            tube(f, "window_mullion", [(x + 0.03, yc + dy, WINDOW_Z0), (x + 0.03, yc + dy, spring + 0.6)], 0.02,
                 gold, segs=6)
        for z in (WINDOW_Z0 + 1.3, WINDOW_Z0 + 2.6, spring):
            tube(f, "window_transom", [(x + 0.03, yc - r, z), (x + 0.03, yc + r, z)], 0.02, gold, segs=6)
        arc = [(x + 0.03, yc - r * math.cos(PI * k / 16), spring + r * math.sin(PI * k / 16)) for k in range(17)]
        tube(f, "window_arch_frame", arc, 0.03, gold, segs=6)
        bbox(f, "window_sill", (0.35, WINDOW_W + 0.3, 0.1), (-WALL_X + 0.1, yc, WINDOW_Z0 - 0.05),
             m["marble_cream"], bevel=0.02)
        for side in (-1.0, 1.0):
            place(f, lambda s=side: _window_drape(f, m, s), (-WALL_X + 0.22, yc + side * (r + 0.25)), 0.0, PI / 2)
        tube(f, "window_drape_rod", [(-WALL_X + 0.2, yc - r - 0.8, WINDOW_Z0 + WINDOW_H + 0.25),
                                     (-WALL_X + 0.2, yc + r + 0.8, WINDOW_Z0 + WINDOW_H + 0.25)], 0.035, gold)


def _window_drape(f, m, side):
    height = WINDOW_Z0 + WINDOW_H + 0.2
    drape(f, "window_drape", m["velvet_burgundy"], 0.95, height, side, tie=0.36, gather=0.32, pleats=5)
    tieback(f, m, side * 0.32, height * 0.36, 0.3)


# ---- tables, vases, lanterns, banners --------------------------------------------------
def _table(f, m, angles):
    poker_table(f, m, TABLE_R)
    for a in angles:
        rad = math.radians(a)
        place(f, lambda: chair(f, m), (CHAIR_R * math.cos(rad), CHAIR_R * math.sin(rad)), 0.0, rad - PI / 2)


def _tables(f, m):
    for i, (x, y, angles) in enumerate(HALL_TABLES):
        parts = place(f, lambda a=angles: _table(f, m, a), (x, y))
        tag_swap(parts, "poker_table", f"hall_table_{i + 1}")


def _vases(f, m):
    for i, (x, y) in enumerate(VASES):
        place(f, lambda s=i: tall_vase_with_bougainvillea(f, m, 1.15, seed=21 + s), (x, y))


def _lanterns(f, m):
    for i, ((x, y), rz) in enumerate(LANTERNS):
        parts = place(f, lambda: wall_lantern(f, m, arm=LANTERN_ARM, scale=LANTERN_SCALE), (x, y), LANTERN_Z, rz)
        tag_swap(parts, "wall_lantern", f"hall_lantern_{i + 1}")


def _banners(f, m):
    for x in BANNER_XS:
        place(f, lambda: banner(f, m, 1.2, 2.6, emblem=0.32), (x, -6.92), 4.3, PI)
