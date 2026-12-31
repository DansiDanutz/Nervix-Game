"""Where a player may walk on the corner: solid boxes, the raised cafe floor and the walk limits.

Written in the game's frame (x right, z toward the player, metres): a Blender y becomes z = -y.
"""

import math

import corner_scene
from corner_cafe import DECK, TABLES, TREES
from corner_roof import BACK, FRONT, HALF_W

SLICES = 7  # a round thing becomes this many boxes, so the player slides around it
TABLE_R, CHAIR_REACH, TREE_R, LAMP_R = 0.52, 1.1, 0.36, 0.24
FOUNTAIN_R = corner_scene.POOL_R + 0.35
KERB_TOP = DECK + 0.015


def box(x0, x1, y0, y1):
    return dict(minX=round(x0, 3), maxX=round(x1, 3), minZ=round(-y1, 3), maxZ=round(-y0, 3))


def round_boxes(x, y, radius, slices):
    """Strips across a circle, each as wide as the circle at its middle."""
    deep = 2 * radius / slices
    middles = [-radius + deep * (i + 0.5) for i in range(slices)]
    return [box(x - w, x + w, y + at - deep / 2, y + at + deep / 2) for at in middles for w in (math.sqrt(radius ** 2 - at ** 2),)]


def solids():
    fx, fy = corner_scene.FOUNTAIN
    west, east = corner_scene.LITE_X
    walls = [
        box(-HALF_W - 0.1, HALF_W + 0.1, FRONT - 0.3, BACK),
        box(west, corner_scene.ARCADE_FROM, corner_scene.GARDEN_WALL_Y - 0.4, corner_scene.GARDEN_WALL_Y + 0.6),
        box(corner_scene.ARCADE_FROM, east, corner_scene.ARCADE_Y - 0.35, corner_scene.ARCADE_Y + 0.6),
    ]
    return [
        *({**wall, "tall": True} for wall in walls),  # these also stop the camera
        *round_boxes(fx, fy, FOUNTAIN_R, SLICES),
        *(piece for x, y, r in corner_scene.pots() for piece in round_boxes(x, y, r, 3)),
        *(piece for x, y in TREES for piece in round_boxes(x, y, TREE_R, 3)),
        *(piece for x, y in corner_scene.LAMPS for piece in round_boxes(x, y, LAMP_R, 1)),
        *(piece for x, y in TABLES for piece in (*round_boxes(x, y, TABLE_R, 3), box(x - CHAIR_REACH, x + CHAIR_REACH, y - 0.3, y + 0.25))),
    ]


def walk():
    west, east = corner_scene.LITE_X
    front, back = corner_scene.LITE_Y
    (cx, cy), (rx, ry) = corner_scene.DECK_CENTRE, corner_scene.DECK_RADII
    return dict(bounds=box(west, east, front, back), obstacles=solids(), floors=[dict(x=cx, z=-cy, rx=rx, rz=ry, y=round(KERB_TOP, 3))])
