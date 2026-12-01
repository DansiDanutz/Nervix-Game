"""OpenPlayers reception desk (salon-local, floor z = 0), round 3.

A curved plum-wood counter on the right of the hall, in front of the grand staircase, its
convex front facing the entrance (-Y). The front is five wide plum-wood panels framed by thick
gold arch mouldings, the centre one carrying a large raised gold spade; a glossy wood-grain top
with a plum bullnose, gold bands top and bottom, and on the counter a domed brass service bell
on a dark wood base, an open ledger and a tablet.
"""

import math

from openpoker_common import PI
from openpoker_decor import ledger, spade, tablet
from openpoker_kit import bbox, lathe, place, tag_swap, tube

DESK_C = (2.0, -1.6)
DESK_R = (1.15, 1.7)
DESK_ANGLES = (200.0, 340.0)
DESK_SEGMENTS = 16
DESK_H = 1.04
DESK_NOSE_R = 0.06
DESK_PANELS = 5
PANEL_H = 0.72
PANEL_Z = 0.16
PANEL_FILL = 0.95
DESK_SPADE = 0.2
SPADE_RELIEF = 0.07
FRAME_R = 0.032
BELL_SCALE = 2.3
BELL_DEG = 266.0
LEDGER_DEG = 296.0
TABLET_DEG = 238.0
HOST_SPOT = (DESK_C[0], DESK_C[1] - 0.55, 0.0)   # where the host stands, behind the counter


def desk_point(r, deg):
    a = math.radians(deg)
    return DESK_C[0] + r * math.cos(a), DESK_C[1] + r * math.sin(a)


def desk_obstacle():
    return {"reception_desk": (DESK_C[0] - DESK_R[1] - 0.05, DESK_C[0] + DESK_R[1] + 0.05,
                               DESK_C[1] - DESK_R[1] - 0.05, DESK_C[1] + 0.05)}


def build_desk(f, m):
    before = set(f.coll.objects)
    _body(f, m)
    _bands(f, m)
    _panels(f, m)
    tag_swap([o for o in f.coll.objects if o not in before], "reception_desk", "reception_desk")
    _props(f, m)


def _body(f, m):
    step = (DESK_ANGLES[1] - DESK_ANGLES[0]) / DESK_SEGMENTS
    r_in, r_out = DESK_R
    rm, depth = (r_in + r_out) / 2, r_out - r_in
    chord = 2 * r_out * math.sin(math.radians(step) / 2) + 0.01
    for k in range(DESK_SEGMENTS):
        deg = DESK_ANGLES[0] + (k + 0.5) * step
        th = math.radians(deg)
        x, y = desk_point(rm, deg)
        bbox(f, "desk_body", (depth, chord, DESK_H - 0.1), (x, y, (DESK_H - 0.1) / 2 + 0.06), m["plum_wood"],
             bevel=0.01, rot=(0, 0, th))
        tx, ty = desk_point(rm + 0.06, deg)
        bbox(f, "desk_top", (depth + 0.22, chord + 0.03, 0.06), (tx, ty, DESK_H), m["lacquer"], bevel=0.012,
             rot=(0, 0, th))
        bx, by = desk_point(r_out + 0.03, deg)
        bbox(f, "desk_plinth_gold", (0.08, chord + 0.01, 0.1), (bx, by, 0.05), m["gold_bright"], bevel=0.012,
             rot=(0, 0, th))


def _arc(r, z, n=64):
    span = DESK_ANGLES[1] - DESK_ANGLES[0]
    return [(*desk_point(r, DESK_ANGLES[0] + span * t / n), z) for t in range(n + 1)]


def _bands(f, m):
    r_out = DESK_R[1]
    tube(f, "desk_bullnose", _arc(r_out + 0.14, DESK_H - 0.005), DESK_NOSE_R, m["lacquer"], segs=16)
    for r, z, rad in ((r_out + 0.15, DESK_H - 0.07, 0.022), (r_out + 0.02, DESK_H - 0.13, 0.02),
                      (r_out + 0.02, PANEL_Z - 0.04, 0.02)):
        tube(f, "desk_band", _arc(r, z, 48), rad, m["gold_bright"], segs=8)


def _arch_outline(w, h, inset=0.0, y=-0.02):
    r = w / 2 - inset
    top = h - inset
    pts = [(-r, y, inset), (-r, y, top - r)]
    pts += [(-r * math.cos(PI * k / 16), y, top - r + r * math.sin(PI * k / 16)) for k in range(1, 16)]
    pts += [(r, y, top - r), (r, y, inset), (-r, y, inset)]
    return pts


def _panel(f, m, w, h, centre):
    """Wide plum-wood panel inside a thick gold arch moulding; front faces -Y, bottom at z = 0."""
    gold = m["gold_bright"]
    tube(f, "desk_panel_frame", _arch_outline(w, h), FRAME_R, gold, segs=10)
    tube(f, "desk_panel_bead", _arch_outline(w, h, inset=0.07, y=-0.012), 0.012, gold, segs=6)
    r = w / 2 - 0.03
    bbox(f, "desk_panel_inset", (w - 0.06, 0.02, h - r), (0, -0.004, (h - r) / 2), m["plum_wood"], bevel=0.008)
    head = [(-r * math.cos(PI * k / 16), h - r + (r - 0.03) * math.sin(PI * k / 16)) for k in range(17)]
    f.prism("desk_panel_inset_head", head, -0.014, 0.006, m["plum_wood"])
    if centre:
        spade(f, "desk_spade", DESK_SPADE, gold, y=-0.04, z=h * 0.5, depth=SPADE_RELIEF)


def _panels(f, m):
    step = (DESK_ANGLES[1] - DESK_ANGLES[0]) / DESK_PANELS
    w = 2 * DESK_R[1] * math.sin(math.radians(step) / 2) * PANEL_FILL
    for k in range(DESK_PANELS):
        deg = DESK_ANGLES[0] + (k + 0.5) * step
        x, y = desk_point(DESK_R[1] + 0.01, deg)
        place(f, lambda c=(k == DESK_PANELS // 2): _panel(f, m, w, PANEL_H, c), (x, y), PANEL_Z,
              math.radians(deg) + PI / 2)


def domed_bell(f, m, s=1.0):
    """Domed brass service bell on a turned dark-wood base, plunger on top."""
    base = [(0, 0), (0.085, 0), (0.088, 0.01), (0.082, 0.026), (0.07, 0.03), (0, 0.03)]
    dome = [(0.064, 0), (0.064, 0.006), (0.062, 0.022), (0.055, 0.04), (0.043, 0.056), (0.026, 0.066),
            (0.0, 0.07)]
    lathe(f, "bell_base", [(r * s, z * s) for r, z in base], (0, 0, 0), m["walnut_dark"], segs=28)
    lathe(f, "bell_dome", [(r * s, z * s) for r, z in dome], (0, 0, 0.03 * s), m["brass"], segs=28)
    lathe(f, "bell_plunger", [(0, 0), (0.008 * s, 0), (0.008 * s, 0.014 * s), (0.016 * s, 0.018 * s),
                              (0.012 * s, 0.026 * s), (0, 0.027 * s)], (0, 0, 0.098 * s), m["brass"], segs=12)


def _props(f, m):
    before = set(f.coll.objects)
    rm = (DESK_R[0] + DESK_R[1]) / 2 + 0.12
    z = DESK_H + 0.03
    place(f, lambda: domed_bell(f, m, BELL_SCALE), desk_point(rm, BELL_DEG), z)
    place(f, lambda: ledger(f, m), desk_point(rm - 0.05, LEDGER_DEG), z, math.radians(LEDGER_DEG) + PI / 2)
    place(f, lambda: tablet(f, m), desk_point(rm - 0.1, TABLET_DEG), z, math.radians(TABLET_DEG) + PI / 2)
    tag_swap([o for o in f.coll.objects if o not in before], "desk_props", "desk_props")
