"""Render-only sunlit street seen through the open salon entrance in the trailer interiors.

Salon-local (entrance wall y = -7.0 .. -8.2, door x -1.3 .. 1.3, floor z = 0). Nothing here is
exported: every object is tagged `nervix_render_only` and `nervix_salon_backdrop`, so the trailer
shows it only for the interior shots. It adds a cobbled street running away from the door with
plastered houses, terracotta roofs, shuttered windows, bougainvillea and cypresses either side,
and a hillside town closing the view.
"""

import random

import bpy

from openpoker_builder import Frame
from openpoker_common import new_material, set_box_projection_uv, srgb
from openpoker_foliage import wall_cascade
from openpoker_kit import bbox, ico, place
from openpoker_plaza import HOUSE_TONES, cypress, town_materials

STREET_SEED = 41
STREET_Y = (-8.3, -46.0)
STREET_HALF = 4.2
HOUSE_STEP = 3.6
FAR_ROW_Y = -40.0
FAR_HOUSES = 9
SHUTTER = "#5E7F6E"
STREET_LIGHT_AT = (0.0, -22.0, 16.0)
STREET_LIGHT_SIZE = 36.0
STREET_LIGHT_ENERGY = 60000.0
STREET_LIGHT_COLOUR = (1.0, 0.74, 0.48)


def _tag(objs):
    for o in objs:
        o["nervix_render_only"] = True
        o["nervix_salon_backdrop"] = True
    return objs


def _shutter(m):
    mat = bpy.data.materials.get("oc_town_shutter")
    if mat is None:
        mat = new_material("oc_town_shutter", srgb(SHUTTER), rough=0.7)
    return mat


def _window(f, m, at, face, z):
    """A warm or dark window with two green shutters on a wall facing +-X (face) at x = at[0]."""
    x, y = at
    lit = m["window_warm"] if (int(y * 7 + z * 3) % 3 == 0) else m["walnut_dark"]
    bbox(f, "street_window", (0.06, 0.5, 0.8), (x + face * 0.02, y, z), lit, bevel=0.0)
    for dy in (-0.38, 0.38):
        bbox(f, "street_shutter", (0.05, 0.25, 0.85), (x + face * 0.04, y + dy, z), _shutter(m), bevel=0.01)


def _side_house(f, m, rng, side, y):
    """House on one side of the street, its front facing the street (towards x = 0)."""
    w, d, h = rng.uniform(4.0, 6.0), HOUSE_STEP - 0.05, rng.uniform(5.0, 8.5)
    x = side * (STREET_HALF + w / 2)
    wall = bpy.data.materials.get("oc_town_" + rng.choice(HOUSE_TONES).lstrip("#"))
    bbox(f, "street_house", (w, d, h), (x, y, h / 2), wall, bevel=0.04)
    eave = [(x - w / 2 - 0.3, h), (x + w / 2 + 0.3, h), (x, h + rng.uniform(0.8, 1.4))]
    f.prism("street_roof", eave, y - d / 2 - 0.05, y + d / 2 + 0.05, m["terracotta"])
    face, front = -side, side * STREET_HALF
    for z in (1.6, 4.0, 6.4):
        if z < h - 0.8:
            _window(f, m, (front, y), face, z)
    bbox(f, "street_door", (0.06, 1.0, 2.1), (front + face * 0.02, y + 0.8, 1.05), m["walnut"], bevel=0.0)


def _far_row(f, m, rng):
    for k in range(FAR_HOUSES):
        x = -16.0 + k * 4.0 + rng.uniform(-0.6, 0.6)
        h = rng.uniform(6.0, 12.0)
        wall = bpy.data.materials.get("oc_town_" + rng.choice(HOUSE_TONES).lstrip("#"))
        bbox(f, "street_far_house", (3.9, 4.0, h), (x, FAR_ROW_Y, h / 2), wall, bevel=0.04)
        f.prism("street_far_roof", [(x - 2.1, h), (x + 2.1, h), (x, h + 1.1)], FAR_ROW_Y - 2.1, FAR_ROW_Y + 2.1,
                m["terracotta"])
        for z in (2.0, 4.6, 7.2):
            if z < h - 1.0:
                bbox(f, "street_far_window", (0.6, 0.06, 0.9), (x, FAR_ROW_Y + 2.03, z),
                     m["window_warm"] if rng.random() < 0.35 else m["walnut_dark"], bevel=0.0)


def _greenery(f, m, rng):
    for side in (-1.0, 1.0):
        y = -13.0 if side < 0 else -18.5
        place(f, lambda s=side: wall_cascade(f, "street_cascade", m, 3.0, 3.2, seed=int(50 + s * 3)),
              (side * STREET_HALF, y), 5.2, -side * 1.5708)
    for k in range(6):
        side = -1.0 if k % 2 else 1.0
        cypress(f, m, side * (STREET_HALF - 0.7), -24.0 - 3.0 * k, 0.0, rng.uniform(5.0, 7.0))
    ico(f, "street_hill", 1.0, (0.0, -70.0, -6.0), m["olive"], scale=(60.0, 18.0, 16.0), subdiv=2)


def _street_light(coll):
    """Warm overhead fill: the low sun leaves the narrow street in the houses' shadow."""
    ld = bpy.data.lights.new("street_sunfill", "AREA")
    ld.shape, ld.size = "SQUARE", STREET_LIGHT_SIZE
    ld.energy, ld.color = STREET_LIGHT_ENERGY, STREET_LIGHT_COLOUR
    lo = bpy.data.objects.new("street_sunfill", ld)
    lo.location = STREET_LIGHT_AT
    coll.objects.link(lo)
    return lo


def build_street(coll, m):
    f = Frame(coll)
    before = set(coll.objects)
    rng = random.Random(STREET_SEED)
    town_materials()
    length = STREET_Y[0] - STREET_Y[1]
    ground = bbox(f, "street_cobbles", (60.0, length, 0.1), (0.0, (STREET_Y[0] + STREET_Y[1]) / 2, -0.05),
                  m["cobbles"], bevel=0.0, keep=True)
    for side in (-1.0, 1.0):
        y = STREET_Y[0] - 1.9
        while y > FAR_ROW_Y + 4.0:
            _side_house(f, m, rng, side, y)
            y -= HOUSE_STEP
    _far_row(f, m, rng)
    _greenery(f, m, rng)
    bpy.context.view_layer.update()
    set_box_projection_uv(ground)
    _street_light(coll)
    return _tag([o for o in coll.objects if o not in before])
