"""Imperial double staircase and gallery balustrade for the OpenPlayers reception hall (salon-local).

A wide central flight rises from the hall floor to a half landing; two side flights continue
from the landing to the gallery (z 4.2). Treads are pale stone with a burgundy runner held by
gold stair rods and gold-edged, the bottom steps sweep out in curved curtails; the balustrade is warm stone with a polished gold handrail.
"""

from openpoker_decor import baluster
from openpoker_kit import bbox, ico, lathe, place, tag_swap, tube

GALLERY_TOP = 4.2
GALLERY_FRONT_Y = 5.5
CENTRAL_HALF = 1.8
CENTRAL_Y = (-1.0, 1.6)
LANDING_HALF = 3.4
LANDING_Y = (1.6, 3.0)
LANDING_TOP = 2.1
SIDE_X = (1.9, 3.4)                  # inner and outer |x| of each side flight
SIDE_Y = (3.0, GALLERY_FRONT_Y)
STEPS = 13
RAIL_H = 0.95
BALUSTER_STEP = 0.24
RUNNER_MARGIN = 0.35
RUNNER_EDGE = 0.04
CURTAIL_STEPS = 3                    # bottom steps that flare out with rounded, sweeping ends
CURTAIL_FLARE = 0.32
BALUSTER_SEGS = 18

_FLARE_HALF = CENTRAL_HALF + CURTAIL_STEPS * CURTAIL_FLARE + 0.05
OBSTACLES = {
    "grand_stair_central": (-_FLARE_HALF, _FLARE_HALF, CENTRAL_Y[0] - 0.75, CENTRAL_Y[1]),
    "grand_stair_upper": (-LANDING_HALF - 0.1, LANDING_HALF + 0.1, LANDING_Y[0], SIDE_Y[1]),
}


def build_grand_staircase(f, m):
    before = set(f.coll.objects)
    _flight(f, m, (-CENTRAL_HALF, CENTRAL_HALF), CENTRAL_Y, 0.0, LANDING_TOP, "central")
    _curtail(f, m)
    bbox(f, "stair_landing", (2 * LANDING_HALF, LANDING_Y[1] - LANDING_Y[0], LANDING_TOP),
         (0, sum(LANDING_Y) / 2, LANDING_TOP / 2), m["limestone_pale"], bevel=0.02)
    bbox(f, "stair_landing_runner", (2 * CENTRAL_HALF - 2 * RUNNER_MARGIN, LANDING_Y[1] - LANDING_Y[0], 0.015),
         (0, sum(LANDING_Y) / 2, LANDING_TOP + 0.008), m["velvet_burgundy"], bevel=0.004, keep=True)
    for sx in (-1.0, 1.0):
        xs = tuple(sorted((sx * SIDE_X[0], sx * SIDE_X[1])))
        _flight(f, m, xs, SIDE_Y, LANDING_TOP, GALLERY_TOP, "side")
    _balustrades(f, m)
    tag_swap([o for o in f.coll.objects if o not in before], "grand_staircase", "grand_staircase")


def _flight(f, m, xs, ys, z0, z1, label):
    run = (ys[1] - ys[0]) / STEPS
    rise = (z1 - z0) / STEPS
    width = xs[1] - xs[0]
    xc = (xs[0] + xs[1]) / 2
    for i in range(STEPS):
        y0 = ys[0] + run * i
        top = z0 + rise * (i + 1)
        ym = y0 + run / 2
        bbox(f, f"stair_{label}_tread", (width, run + 0.01, top), (xc, ym, top / 2), m["limestone_pale"],
             bevel=0.012)
        rw = width - 2 * RUNNER_MARGIN
        bbox(f, "stair_runner", (rw, run - 0.01, 0.012), (xc, ym + 0.005, top + 0.006),
             m["velvet_burgundy"], bevel=0.003, keep=True)
        bbox(f, "stair_runner_riser", (rw, 0.012, rise), (xc, y0 - 0.004, top - rise / 2),
             m["velvet_burgundy"], bevel=0.002, keep=True)
        for ex in (xc - rw / 2 - RUNNER_EDGE / 2, xc + rw / 2 + RUNNER_EDGE / 2):
            bbox(f, "stair_runner_edge", (RUNNER_EDGE, run - 0.01, 0.014), (ex, ym + 0.005, top + 0.007),
                 m["gold_bright"], bevel=0.003, keep=True)
        tube(f, "stair_rod", [(xc - rw / 2 - 0.05, y0 + 0.02, top + 0.018),
                              (xc + rw / 2 + 0.05, y0 + 0.02, top + 0.018)], 0.011, m["gold_bright"], segs=6)


def _curtail(f, m):
    """Bottom steps of the central flight swept wider with rounded half-drum ends, like a curved fan."""
    run = (CENTRAL_Y[1] - CENTRAL_Y[0]) / STEPS
    rise = LANDING_TOP / STEPS
    for i in range(CURTAIL_STEPS):
        flare = (CURTAIL_STEPS - i) * CURTAIL_FLARE
        top = rise * (i + 1)
        y0 = CENTRAL_Y[0] + run * i
        r = run / 2 + flare * 0.35
        yc = y0 + run - r
        width = 2 * (CENTRAL_HALF + flare - r)
        bbox(f, "stair_curtail_tread", (width, 2 * r, top), (0, yc, top / 2), m["limestone_pale"], bevel=0.012)
        for sx in (-1.0, 1.0):
            f.cyl("stair_curtail_end", r, top, (sx * width / 2, yc, top / 2), m["limestone_pale"], verts=32)


def _rail_run(f, m, a, b, posts=True):
    """White balusters between floor points a=(x, y, z) and b, gold handrail on top."""
    n = max(2, int(round(((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5 / BALUSTER_STEP)))
    for k in range(n + 1):
        t = k / n
        x, y, z = (a[i] + (b[i] - a[i]) * t for i in range(3))
        place(f, lambda: baluster(f, "stair_baluster", RAIL_H - 0.08, m["white_stone"], segs=BALUSTER_SEGS), (x, y), z)
    tube(f, "stair_handrail", [(a[0], a[1], a[2] + RAIL_H), (b[0], b[1], b[2] + RAIL_H)], 0.04,
         m["gold_bright"], segs=10)
    if a[2] == b[2]:
        bbox(f, "stair_rail_plinth", (abs(b[0] - a[0]) + 0.14, abs(b[1] - a[1]) + 0.14, 0.06),
             ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, a[2] + 0.03), m["white_stone"], bevel=0.01)
    if posts:
        for p in (a, b):
            bbox(f, "stair_newel", (0.2, 0.2, RAIL_H + 0.1), (p[0], p[1], p[2] + (RAIL_H + 0.1) / 2),
                 m["white_stone"], bevel=0.02)
            place(f, lambda: _newel_finial(f, m), (p[0], p[1]), p[2] + RAIL_H + 0.1)


def _newel_finial(f, m):
    lathe(f, "stair_newel_cap", [(0, 0), (0.13, 0), (0.13, 0.04), (0.06, 0.08), (0, 0.08)], (0, 0, 0),
          m["gold_bright"], segs=12)
    ico(f, "stair_newel_ball", 0.07, (0, 0, 0.14), m["gold_bright"], subdiv=2)


def _balustrades(f, m):
    y0, y1 = CENTRAL_Y
    for sx in (-1.0, 1.0):
        x = sx * (CENTRAL_HALF - 0.08)
        _rail_run(f, m, (x, y0 + 0.05, 0.0 + LANDING_TOP / STEPS), (x, y1, LANDING_TOP))
        _rail_run(f, m, (sx * CENTRAL_HALF, LANDING_Y[0] + 0.08, LANDING_TOP),
                  (sx * (LANDING_HALF - 0.08), LANDING_Y[0] + 0.08, LANDING_TOP), posts=False)
        _rail_run(f, m, (sx * (LANDING_HALF - 0.08), LANDING_Y[0] + 0.08, LANDING_TOP),
                  (sx * (LANDING_HALF - 0.08), SIDE_Y[0], LANDING_TOP), posts=False)
        for xi in SIDE_X:
            x = sx * (xi - 0.08 if xi == SIDE_X[1] else xi + 0.08)
            _rail_run(f, m, (x, SIDE_Y[0], LANDING_TOP), (x, SIDE_Y[1], GALLERY_TOP))
    _gallery_front(f, m)


def _gallery_front(f, m):
    """Gallery fascia and balustrade along y = GALLERY_FRONT_Y, open where the side flights land."""
    y = GALLERY_FRONT_Y + 0.08
    spans = ((-5.5, -SIDE_X[1]), (-SIDE_X[0], SIDE_X[0]), (SIDE_X[1], 5.5))
    for x0, x1 in spans:
        bbox(f, "gallery_fascia", (x1 - x0, 0.25, 0.55), ((x0 + x1) / 2, GALLERY_FRONT_Y + 0.12, GALLERY_TOP - 0.2),
             m["white_stone"], bevel=0.02)
        bbox(f, "gallery_fascia_gold", (x1 - x0, 0.03, 0.05), ((x0 + x1) / 2, GALLERY_FRONT_Y - 0.01,
                                                                GALLERY_TOP - 0.3), m["gold_bright"], bevel=0.0)
        _rail_run(f, m, (x0 + 0.1, y, GALLERY_TOP), (x1 - 0.1, y, GALLERY_TOP), posts=True)
