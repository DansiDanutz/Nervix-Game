"""The deep hazy gaming hall seen through the open inner spade doors (salon-local).

It runs from the back wall (y = 9.8) to y = 20.8 behind the doorway at x = 4.4: polished marble
floor with a plum runner, porphyry columns in two rows, green-baize tables ringed by plum
chairs, rows of brass pendant lanterns and pointed gothic windows glowing warm on the far wall.
The golden-hour world haze softens it with depth.
"""

import math

from openpoker_common import PI
from openpoker_decor import column, table_with_chairs
from openpoker_kit import bbox, place, tube
from openpoker_lantern import pendant_lantern

HALL_X = (1.2, 7.6)
HALL_Y = (9.8, 20.8)
HALL_H = 5.2
HALL_COLUMN_YS = (12.2, 15.6, 19.0)
HALL_COLUMN_DX = 2.1
HALL_TABLES = ((-1.15, 12.9), (1.25, 15.0), (-0.9, 17.6), (1.1, 19.6))
HALL_CHANDELIER_YS = (11.6, 14.4, 17.2, 20.0)
HALL_PENDANT_DX = (-1.1, 1.1)
PENDANT_DROP = 1.6
HALL_WINDOW_DX = (-2.2, 0.0, 2.2)
HALL_WINDOW = (1.0, 2.8, 1.0)       # width, straight height, sill z


def build_vista(f, m, door_x):
    x0, x1 = HALL_X
    y0, y1 = HALL_Y
    xc, yc = (x0 + x1) / 2, (y0 + y1) / 2
    bbox(f, "vista_floor", (x1 - x0, y1 - y0, 0.2), (xc, yc, -0.1), m["marble_cream"], bevel=0.0)
    bbox(f, "vista_ceiling", (x1 - x0, y1 - y0, 0.2), (xc, yc, HALL_H + 0.1), m["plaster"], bevel=0.0)
    for x in (x0 - 0.1, x1 + 0.1):
        bbox(f, "vista_wall", (0.2, y1 - y0, HALL_H), (x, yc, HALL_H / 2), m["ashlar"], bevel=0.0)
    bbox(f, "vista_back", (x1 - x0, 0.2, HALL_H), (xc, y1 + 0.1, HALL_H / 2), m["ashlar"], bevel=0.0)
    bbox(f, "vista_runner", (1.3, y1 - y0 - 0.4, 0.02), (door_x, yc, 0.011), m["plum"], bevel=0.0)
    _columns(f, m, door_x)
    _tables(f, m, door_x)
    _windows(f, m, door_x, y1)
    for y in HALL_CHANDELIER_YS:
        for dx in HALL_PENDANT_DX:
            place(f, lambda: pendant_lantern(f, m, drop=PENDANT_DROP, s=1.3), (door_x + dx, y), HALL_H)


def _columns(f, m, door_x):
    for y in HALL_COLUMN_YS:
        for sx in (-1.0, 1.0):
            place(f, lambda: column(f, m, HALL_H, r=0.22, plinth=0.3, shaft="porphyry", stone="sandstone"),
                  (door_x + sx * HALL_COLUMN_DX, y))


def _tables(f, m, door_x):
    for k, (dx, y) in enumerate(HALL_TABLES):
        place(f, lambda: table_with_chairs(f, m, 0.75, angles=(20, 80, 140, 200, 260, 320)),
              (door_x + dx, y), 0.0, 0.4 * k)


def _gothic_outline(w, h, z0):
    """Closed outline (XZ, centred on x = 0) of a pointed equilateral-arch window, sill at z0."""
    right = [(w / 2, z0 + h)]
    right += [(-w / 2 + w * math.cos(PI * k / 24), z0 + h + w * math.sin(PI * k / 24)) for k in range(1, 9)]
    right[-1] = (0.0, right[-1][1])
    left = [(-x, z) for x, z in reversed(right[:-1])]
    return [(-w / 2, z0), (w / 2, z0)] + right + left


def _windows(f, m, door_x, y_back):
    w, h, z0 = HALL_WINDOW
    for dx in HALL_WINDOW_DX:
        cx = door_x + dx
        outline = [(cx + x, z) for x, z in _gothic_outline(w, h, z0)]
        f.prism("vista_gothic_window", outline, y_back - 0.04, y_back - 0.01, m["window_warm"])
        tube(f, "vista_gothic_frame", [(x, y_back - 0.06, z) for x, z in outline + outline[:1]], 0.035,
             m["gold_bright"], segs=6)
        tube(f, "vista_gothic_mullion", [(cx, y_back - 0.06, z0), (cx, y_back - 0.06, z0 + h + 0.8)], 0.025,
             m["gold_bright"], segs=6)
