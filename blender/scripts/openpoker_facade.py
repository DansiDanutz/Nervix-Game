"""A16 facade: the exterior dressing of the OpenPoker casino.

Authored in facade-local coordinates (front face at y = 0, plaza at -y, ground z = 0) and
offset into the district at FACADE_OFFSET. The front wall itself (with the door and loggia
openings) belongs to the salon collection, so this collection adds only exterior pieces.
"""

import math

from openpoker_builder import Frame
from openpoker_common import FACADE, FACADE_OFFSET, PI
from openpoker_entry import build_entry
from openpoker_kit import tag_swap
from openpoker_ornament import KEYSTONE_PROUD, arch_moulding, fleur_crest, gold_moulding, voussoir_arch
from openpoker_swap import apply_swaps

DOOR_X = 1.3          # half width of the door opening
DOOR_SILL = 0.6       # sill height above the plaza (top of the four steps)
DOOR_ARCH_C = 2.9     # arch springing height (door rectangle top)
DOOR_R = 1.3
PORTAL_R = 1.95      # extrados of the portal voussoirs (crown just under the string course)
PORTAL_Y = -0.55     # portal face, proud of the wall
LOGGIA_XS = (-4.6, 0.0, 4.6)
LOGGIA_Z0 = 5.0
LOGGIA_R = 1.2
FRONT_HALF = 7.8      # outer half width of the facade
ROOF_Z = 8.6          # parapet / roof base height in the district frame
THRESHOLD_LOCAL = (0.0, 1.2, DOOR_SILL)   # door plane, inside the 1.2 m reveal


def build_facade(coll, m):
    f = Frame(coll, FACADE_OFFSET)
    before = set(coll.objects)
    _door_surround(f, m)
    _loggia_dressing(f, m)
    _pediment(f, m)
    _roof_and_cornice(f, m)
    tag_swap([o for o in coll.objects if o not in before], "casino_facade", "facade")
    build_entry(f, m)
    _markers(f)
    apply_swaps(coll)
    f.merge_by_material()
    return f



def _door_surround(f, m):
    """Deep portal: a ring of sandstone voussoirs with a proud keystone, ashlar jambs and a gold
    inner moulding, framing the plum door set back in the reveal."""
    tones = (m["sandstone"], m["ashlar"])
    voussoir_arch(f, "fac_portal", 0.0, DOOR_ARCH_C, DOOR_R, PORTAL_R, PORTAL_Y, -PORTAL_Y + 0.05, tones)
    for sx in (-1.0, 1.0):
        x = sx * (DOOR_R + PORTAL_R) / 2
        f.box("fac_portal_jamb", (PORTAL_R - DOOR_R, -PORTAL_Y, DOOR_ARCH_C - DOOR_SILL),
              (x, PORTAL_Y / 2, (DOOR_ARCH_C + DOOR_SILL) / 2), m["ashlar"])
        f.box("fac_portal_impost", (PORTAL_R - DOOR_R + 0.12, -PORTAL_Y + 0.12, 0.16),
              (x, PORTAL_Y / 2 - 0.06, DOOR_ARCH_C - 0.08), m["sandstone"])
        f.box("fac_reveal_side", (0.12, 1.25, DOOR_ARCH_C - DOOR_SILL), (sx * (DOOR_R + 0.06), 0.6,
              (DOOR_ARCH_C + DOOR_SILL) / 2), m["ashlar"])
        gold_moulding(f, "fac_portal_gold_jamb", [(sx * (DOOR_R + 0.02), PORTAL_Y - 0.02, DOOR_SILL + 0.1),
                                                  (sx * (DOOR_R + 0.02), PORTAL_Y - 0.02, DOOR_ARCH_C)], m, 0.035)
    f.ring("fac_reveal_soffit", 0.0, DOOR_ARCH_C, DOOR_R, DOOR_R + 0.12, 0.6, 1.25, m["ashlar"])
    arch_moulding(f, "fac_portal_gold", m, 0.0, DOOR_ARCH_C, DOOR_R + 0.02, PORTAL_Y - 0.02, 0.035)
    arch_moulding(f, "fac_portal_gold_outer", m, 0.0, DOOR_ARCH_C, PORTAL_R + 0.03, PORTAL_Y + 0.02, 0.025)
    fleur_crest(f, m, 0.22, y=PORTAL_Y - KEYSTONE_PROUD - 0.01, z=DOOR_ARCH_C + PORTAL_R - 0.05)


def _loggia_dressing(f, m):
    # Projecting string course under the loggia.
    f.box("fac_string_course", (15.6, 2.1, 0.4), (0, 0.15, 5.15), m["sandstone"])
    f.box("fac_string_course_lip", (15.8, 0.2, 0.12), (0, -0.95, 5.32), m["sandstone"])
    for cx in LOGGIA_XS:
        # Plum curtains tied either side of each open arch.
        for sx in (-1.0, 1.0):
            f.box("fac_curtain", (0.5, 0.2, 2.6), (cx + sx * 1.05, 0.25, 5.95), m["plum"], keep=True)
        # Balustrade across the lower part of each arch.
        for k in range(-3, 4):
            f.cyl("fac_baluster", 0.045, 0.6, (cx + k * 0.3, 0.6, 5.3), m["limestone_pale"], verts=8)
        f.box("fac_loggia_rail", (2.4, 0.14, 0.12), (cx, 0.6, 5.65), m["limestone_pale"])



def _pediment(f, m):
    # Curved pediment: plum half-disc with a gold rim behind it, one centred gold spade.
    _half_disc(f, 2.8, -0.22, m["plum"], "fac_pediment_plum")
    _half_disc(f, 3.0, -0.12, m["gold"], "fac_pediment_gold")
    _spade(f, (0.0, -0.5, 9.9), 1.0, m["gold"])
    f.sph("fac_finial", 0.42, (0, -0.2, 11.8), m["gold"])
    f.cyl("fac_finial_base", 0.22, 0.3, (0, -0.2, 11.35), m["gold"])


def _half_disc(f, radius, yc, material, name):
    # Half disc: a 24-sided fan clipped to the upper half.
    pts = [(radius * math.cos(PI * k / 24.0), radius * math.sin(PI * k / 24.0)) for k in range(25)]
    poly = [(0.0, 0.0)] + pts
    poly = [(x, z + ROOF_Z) for x, z in poly]
    f.prism(name, poly, yc - 0.05, yc + 0.05, material)


def _spade(f, centre, scale, material):
    """Gold spade in the XZ plane facing the plaza (normal -Y), built around `centre`."""
    cx, cy, cz = centre
    tri = [(cx, cz + 0.95 * scale), (cx - 0.6 * scale, cz + 0.05 * scale),
           (cx + 0.6 * scale, cz + 0.05 * scale)]
    f.prism("fac_spade_top", tri, cy - 0.05, cy + 0.05, material)
    for sx in (-1.0, 1.0):
        f.cyl("fac_spade_lobe", 0.34 * scale, 0.1, (cx + sx * 0.32 * scale, cy, cz - 0.02 * scale),
              material, rot=(PI / 2, 0, 0), verts=24)
    f.box("fac_spade_stem", (0.14 * scale, 0.1, 0.6 * scale), (cx, cy, cz - 0.45 * scale), material)
    f.box("fac_spade_foot", (0.6 * scale, 0.1, 0.12 * scale), (cx, cy, cz - 0.62 * scale), material)


def _roof_and_cornice(f, m):
    for sx, ang in ((1.0, 12.0), (-1.0, -12.0)):
        f.box("fac_roof_tile", (5.2, 18.0, 0.35), (sx * 5.3, 9.0, ROOF_Z + 0.2), m["terracotta"],
              rot=(0, math.radians(ang), 0))
    f.box("fac_cornice", (16.2, 0.5, 0.4), (0, -0.25, ROOF_Z - 0.2), m["limestone_pale"])
    for sx in (-1.0, 1.0):
        f.box("fac_cornice_return", (0.3, 4.0, 0.4), (sx * 7.95, 2.0, ROOF_Z - 0.2), m["limestone_pale"])
    # Blank sign surface on the cornice band, centred. No text.
    f.box("fac_sign_board", (5.6, 0.12, 0.36), (0, -0.56, ROOF_Z - 0.2), m["sign"], keep=True)


def _markers(f):
    f.marker("openpoker_facade_threshold", THRESHOLD_LOCAL, "threshold",
             "openpoker_facade_threshold", slot="openpoker-threshold")
    f.marker("openpoker_facade_sign", (0.0, -0.56, ROOF_Z - 0.2), "sign", "openpoker_facade_sign",
             slot="openpoker-facade")
