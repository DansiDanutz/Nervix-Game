"""Carved and cast ornament for the OpenPlayers casino: voussoir arches, the gold fleur crest
and raised gold mouldings.

All shapes are authored in the XZ plane facing -Y (frame-local), from convex pieces only so the
prisms triangulate cleanly in the GLB.
"""

import math

from openpoker_common import PI
from openpoker_kit import bbox, tube

VOUSSOIR_GAP = 0.012           # radians of joint between neighbouring voussoirs
KEYSTONE_RISE = 0.18           # the keystone stands proud of the extrados
KEYSTONE_PROUD = 0.08          # and of the face

# Fleur-de-lis as convex (x, z) pieces in a unit box (height ~1.15, centred on x = 0).
_FLEUR_CENTRE = [(0.0, 1.0), (0.1, 0.82), (0.15, 0.6), (0.11, 0.38), (0.0, 0.26),
                 (-0.11, 0.38), (-0.15, 0.6), (-0.1, 0.82)]
_FLEUR_WING = [[(0.1, 0.32), (0.24, 0.4), (0.3, 0.5), (0.16, 0.5), (0.08, 0.4)],
               [(0.24, 0.4), (0.38, 0.5), (0.43, 0.64), (0.34, 0.6), (0.3, 0.5)],
               [(0.38, 0.5), (0.45, 0.6), (0.44, 0.74), (0.36, 0.7), (0.43, 0.64)],
               [(0.44, 0.74), (0.38, 0.79), (0.32, 0.74), (0.36, 0.7)]]
_FLEUR_BAND = [(-0.26, 0.2), (0.26, 0.2), (0.26, 0.29), (-0.26, 0.29)]
_FLEUR_FOOT = [[(0.0, 0.2), (0.06, 0.08), (0.0, -0.08), (-0.06, 0.08)],
               [(0.08, 0.2), (0.22, 0.12), (0.28, 0.0), (0.2, 0.02), (0.06, 0.14)]]


def _mirror(piece):
    return [(-x, z) for x, z in reversed(piece)]


def fleur(f, name, scale, mat, y=0.0, z=0.0, depth=0.04):
    """Gold fleur-de-lis centred on x = 0, base at z, facing -Y."""
    pieces = [_FLEUR_CENTRE, _FLEUR_BAND, _FLEUR_FOOT[0]]
    for side in (_FLEUR_WING + [_FLEUR_FOOT[1]]):
        pieces += [side, _mirror(side)]
    for k, piece in enumerate(pieces):
        pts = [(x * scale, z + zz * scale) for x, zz in piece]
        f.prism(f"{name}_{k:02d}", pts, y - depth / 2, y + depth / 2, mat)


def fleur_crest(f, m, scale, y=0.0, z=0.0):
    """Fleur inside a raised gold roundel: the casino's banner and door crest."""
    gold = m["gold_bright"]
    cz = z + 0.55 * scale
    f.torus("crest_ring", 0.62 * scale, 0.035 * scale, (0.0, y - 0.01, cz), gold, rot=(PI / 2, 0, 0))
    fleur(f, "crest_fleur", scale * 0.9, gold, y=y - 0.015, z=cz - 0.48 * scale, depth=0.03)


def voussoir_arch(f, name, cx, cz, r_in, r_out, y_face, depth, mats, count=13):
    """Round arch of `count` bevelled voussoirs, the face at y_face and running back by depth.

    `mats` alternates block tones; the keystone is taller and stands proud of the face.
    """
    span = PI / count
    for k in range(count):
        a = (k + 0.5) * span
        key = k == count // 2
        r_top = r_out + (KEYSTONE_RISE if key else 0.0)
        rm = (r_in + r_top) / 2
        chord = 2 * rm * math.sin(span / 2 - VOUSSOIR_GAP)
        proud = KEYSTONE_PROUD if key else 0.0
        bbox(f, f"{name}_voussoir", (r_top - r_in, depth + proud, chord),
             (cx + rm * math.cos(a), y_face + (depth - proud) / 2, cz + rm * math.sin(a)),
             mats[k % len(mats)], bevel=0.03, rot=(0, -a, 0))


def gold_moulding(f, name, pts, m, r=0.025):
    """Raised half-round gold moulding along a polyline of frame-local points."""
    tube(f, name, pts, r, m["gold_bright"], segs=8)


def arch_moulding(f, name, m, cx, cz, r, y, r_tube=0.03, a0=0.0, a1=PI, steps=24):
    pts = [(cx + r * math.cos(a0 + (a1 - a0) * k / steps), y, cz + r * math.sin(a0 + (a1 - a0) * k / steps))
           for k in range(steps + 1)]
    gold_moulding(f, name, pts, m, r_tube)
