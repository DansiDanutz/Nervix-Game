"""Render-only surroundings of the OpenPlayers Casino exterior for the trailer stills.

Nothing here is exported to the GLB: every object is tagged `nervix_render_only` and
`nervix_exterior` and lives in the render collection. In facade-local coordinates (front face
y = 0, district ground z = 0) it adds:

  * the lower six steps of the entrance flight, down to a sunken cobbled plaza at z = -0.9, so
    the full flight has ten risers (the upper four ship in the GLB);
  * an ashlar base course under the facade and raised terraces with urns either side of the
    lower flight;
  * a tiered sandstone fountain in the foreground;
  * a hillside town of plastered houses, terracotta roofs and cypresses beyond the plaza;
  * warm orange point lights in the entry lanterns.
"""

import random

import bpy

from openpoker_builder import Frame
from openpoker_common import FACADE_OFFSET, new_material, srgb
from openpoker_decor import urn_with_bougainvillea
from openpoker_entry import LANDING_Y, STAIR_FLARE, STAIR_HALF, STEP_RUN, UPPER_STEPS, flight, lantern_points
from openpoker_kit import bbox, ico, lathe, place

PLAZA_Z = -0.9
LOWER_STEPS = 6
FRONT_HALF = 7.8
TERRACE_HALF = 10.5
TERRACE_FRONT = LANDING_Y - (UPPER_STEPS - 1 + LOWER_STEPS) * STEP_RUN - 0.1
FOUNTAIN_AT = (-3.8, -10.2)
HILL_FOOT = 11.0
HILL_SLOPE = 0.3
TOWN_SEED = 23
TOWN_HOUSES = 46
CYPRESSES = 22
LANTERN_ENERGY = 160.0
LANTERN_COLOUR = (1.0, 0.45, 0.12)
HOUSE_TONES = ("#E8C9A0", "#DDB27E", "#F0D9B5", "#D8A878", "#E6BE8C")


def _tag(objs):
    for o in objs:
        o["nervix_render_only"] = True
        o["nervix_exterior"] = True
    return objs


def build_plaza(coll, m):
    f = Frame(coll, FACADE_OFFSET)
    before = set(coll.objects)
    lower_half = STAIR_HALF + STAIR_FLARE * (UPPER_STEPS + LOWER_STEPS)
    flight(f, m, UPPER_STEPS - 1, LOWER_STEPS, 0.0, LANDING_Y - UPPER_STEPS * STEP_RUN,
           floor_z=PLAZA_Z, prefix="plaza")
    _base_course(f, m, lower_half)
    _terraces(f, m, lower_half)
    _fountain(f, m)
    _town(f, m)
    _tag([o for o in coll.objects if o not in before])
    _tag(_lantern_lights(coll))


def _base_course(f, m, lower_half):
    h = -PLAZA_Z
    bbox(f, "plaza_base_front", (2 * FRONT_HALF + 0.4, 18.0, h), (0, 9.0, PLAZA_Z / 2), m["ashlar"], bevel=0.02)
    bbox(f, "plaza_under_landing", (2 * lower_half, -LANDING_Y + 1.1, h),
         (0, (LANDING_Y - 1.1) / 2, PLAZA_Z / 2), m["ashlar"], bevel=0.0)
    bbox(f, "plaza_plinth_band", (2 * FRONT_HALF + 0.6, 0.16, 0.14), (0, -0.08, 0.07), m["sandstone"], bevel=0.02)


def _terraces(f, m, lower_half):
    depth = -TERRACE_FRONT
    for i, sx in enumerate((-1.0, 1.0)):
        x0, x1 = lower_half + 0.05, TERRACE_HALF
        x = sx * (x0 + x1) / 2
        bbox(f, "plaza_terrace", (x1 - x0, depth, -PLAZA_Z), (x, TERRACE_FRONT / 2, PLAZA_Z / 2),
             m["ashlar"], bevel=0.03)
        bbox(f, "plaza_terrace_cap", (x1 - x0 + 0.1, 0.5, 0.12), (x, TERRACE_FRONT + 0.2, 0.06),
             m["sandstone"], bevel=0.03)
        bbox(f, "plaza_terrace_paving", (x1 - x0 - 0.1, depth - 0.4, 0.04), (x, TERRACE_FRONT / 2 + 0.2, 0.02),
             m["cobbles"], bevel=0.0)
        bbox(f, "plaza_stair_cheek", (0.5, depth, 0.5), (sx * (x0 + 0.25), TERRACE_FRONT / 2, 0.25),
             m["sandstone"], bevel=0.03)
        place(f, lambda s=i: urn_with_bougainvillea(f, m, 1.0, seed=31 + s),
              (sx * (x0 + 0.6), TERRACE_FRONT + 0.6), 0.5)


def _water(m):
    mat = bpy.data.materials.get("oc_fountain_water")
    return mat or new_material("oc_fountain_water", srgb("#3E5A5C"), rough=0.04)


def _fountain(f, m):
    stone, water = m["sandstone"], _water(m)
    x, y = FOUNTAIN_AT
    z = PLAZA_Z
    basin = [(0, 0), (2.3, 0), (2.4, 0.1), (2.4, 0.55), (2.55, 0.6), (2.55, 0.7), (2.15, 0.7), (2.1, 0.12),
             (0, 0.12)]
    lathe(f, "casino_fountain_basin", basin, (x, y, z), stone, segs=40)
    lathe(f, "casino_fountain_pool", [(0, 0), (2.12, 0), (2.12, 0.02), (0, 0.02)], (x, y, z + 0.55), water, segs=40)
    shaft = [(0, 0), (0.45, 0), (0.45, 0.15), (0.3, 0.25), (0.22, 0.9), (0.32, 1.0), (0.18, 1.1), (0, 1.1)]
    lathe(f, "casino_fountain_shaft", shaft, (x, y, z + 0.12), stone, segs=24)
    bowl = [(0, 0), (0.15, 0), (0.6, 0.25), (1.05, 0.42), (1.1, 0.5), (0.95, 0.5), (0, 0.32)]
    lathe(f, "casino_fountain_bowl", bowl, (x, y, z + 1.2), stone, segs=32)
    lathe(f, "casino_fountain_bowl_water", [(0, 0), (0.93, 0), (0.93, 0.02), (0, 0.02)], (x, y, z + 1.62), water, segs=32)
    top = [(0, 0), (0.14, 0), (0.1, 0.4), (0.4, 0.55), (0.42, 0.62), (0.08, 0.66), (0.05, 0.95), (0, 1.0)]
    lathe(f, "casino_fountain_top", top, (x, y, z + 1.68), stone, segs=20)
    ico(f, "casino_fountain_finial", 0.09, (x, y, z + 2.72), m["gold_bright"], scale=(1, 1, 1.3))


def house(f, m, rng, x, y, z):
    w, d, h = rng.uniform(2.2, 4.2), rng.uniform(2.2, 3.6), rng.uniform(2.4, 5.2)
    wall = bpy.data.materials.get("oc_town_" + rng.choice(HOUSE_TONES).lstrip("#"))
    bbox(f, "casino_town_house", (w, d, h), (x, y, z + h / 2), wall, bevel=0.03)
    ridge = rng.uniform(0.6, 1.1)
    pts = [(x - w / 2 - 0.15, z + h), (x + w / 2 + 0.15, z + h), (x, z + h + ridge)]
    f.prism("casino_town_roof", pts, y - d / 2 - 0.15, y + d / 2 + 0.15, m["terracotta"])
    for k in range(int(w // 1.1)):
        wx = x - w / 2 + 0.6 + k * 1.1
        if wx < x + w / 2 - 0.4:
            bbox(f, "casino_town_window", (0.35, 0.05, 0.6), (wx, y - d / 2 - 0.02, z + h * 0.62),
                 m["window_warm"] if rng.random() < 0.3 else m["walnut_dark"], bevel=0.0)


def cypress(f, m, x, y, z, h):
    ico(f, "casino_town_cypress", 0.5, (x, y, z + h / 2), m["olive"], scale=(0.7, 0.7, h), subdiv=2)


def _hill_z(x):
    """Ground height of the hillside rising away to the left of the plaza."""
    return PLAZA_Z + max(0.0, -x - HILL_FOOT) * HILL_SLOPE


def town_materials():
    for hexs in HOUSE_TONES:
        if bpy.data.materials.get("oc_town_" + hexs.lstrip("#")) is None:
            new_material("oc_town_" + hexs.lstrip("#"), srgb(hexs), rough=0.9)


def _town(f, m):
    rng = random.Random(TOWN_SEED)
    town_materials()
    for _ in range(TOWN_HOUSES):
        x, y = rng.uniform(-46.0, -11.5), rng.uniform(2.0, 44.0)
        house(f, m, rng, x, y, _hill_z(x) - 0.3)
    for _ in range(CYPRESSES):
        x, y = rng.uniform(-44.0, -11.0), rng.uniform(0.0, 40.0)
        cypress(f, m, x, y, _hill_z(x), rng.uniform(4.0, 7.5))
    f.prism("casino_town_hill", [(-HILL_FOOT, PLAZA_Z - 0.05), (-60.0, PLAZA_Z - 0.05), (-60.0, _hill_z(-60.0) - 0.4),
                          (-HILL_FOOT - 1.0, _hill_z(-HILL_FOOT - 1.0) - 0.25)], -14.0, 50.0, m["clay"])


def _lantern_lights(coll):
    out = []
    ox, oy, oz = FACADE_OFFSET
    for i, (x, y, z) in enumerate(lantern_points()):
        ld = bpy.data.lights.new(f"exterior_lantern_light_{i + 1}", "POINT")
        ld.energy = LANTERN_ENERGY
        ld.color = LANTERN_COLOUR
        ld.shadow_soft_size = 0.12
        lo = bpy.data.objects.new(f"exterior_lantern_light_{i + 1}", ld)
        lo.location = (x + ox, y + oy, z + oz)
        coll.objects.link(lo)
        out.append(lo)
    return out

