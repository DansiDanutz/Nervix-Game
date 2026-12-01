"""Fidelity round 1 skyline layers (A01 top band): terraced hillside with olive rows, a cascading
waterfall below the summit temple, distant mountain ranges and warm pink-gold clouds.
Everything here is far scenery: never an obstacle, never lightmapped (see arrival_bake.py).
"""

import math
import random

from arrival_skyline import HILL_X0, TEMPLE, hill_height

TERRACE_XS = (-84.0, -96.0, -108.0, -121.0)
WATERFALL = (-114.0, 32.5)           # cascades beneath the summit temple shoulder, cleanly framed left of casino dome
CLOUD_SEED = 77


def build_skyline_far(kit, m):
    _terraces(kit, m)
    _olive_scatter(kit, m)
    _waterfall(kit, m)
    _mountains(kit, m)
    _clouds(kit, m)


def _terraces(kit, m):
    """Dry-stone retaining walls along the contours (lines of constant x) with sunlit olive rows."""
    for x in TERRACE_XS:
        y = -110.0
        while y < 110.0:
            y1 = y + 6.0
            z0, z1 = hill_height(x, y), hill_height(x, y1)
            kit.poly("hill_terraces", m["terrace"], [(x + 0.3, y, z0 - 1.6), (x + 0.3, y1, z1 - 1.6),
                                                     (x + 0.3, y1, z1 + 1.1), (x + 0.3, y, z0 + 1.1)])
            kit.poly("hill_terraces", m["haze_stone"], [(x + 0.3, y, z0 + 1.1), (x + 0.3, y1, z1 + 1.1),
                                                        (x - 1.5, y1, z1 + 1.3), (x - 1.5, y, z0 + 1.3)])
            y = y1


def _olive_scatter(kit, m):
    """Sunlit Mediterranean olive hedgerows hugging the terrace walls (A12): low wide overlapping
    canopies so groves blend organically into the slope instead of reading as isolated round dots."""
    rng = random.Random(4242)
    wx, wy = WATERFALL
    for x in TERRACE_XS:
        for k in range(34):
            y = -108.0 + k * 6.4 + rng.uniform(-1.5, 1.5)
            xx = x - 1.8 - rng.uniform(0.0, 2.2)
            if math.hypot(xx - wx, y - wy) < 14.0:
                continue
            z = hill_height(xx, y)
            r = rng.uniform(1.15, 1.85)
            kit.blob("hill_olives", m["hill_olive"], r, (xx, y, z + r * 0.45), scale=(1.15, 1.55, 0.52), subdiv=1)
            kit.blob("hill_olives", m["hill_olive_sun"], r * 0.78,
                     (xx + r * 0.35, y + r * 0.4, z + r * 0.68), scale=(1.05, 1.35, 0.48), subdiv=1)
    for k in range(42):   # soft sunlit scrub groves between the terraces
        xx = rng.uniform(-155.0, HILL_X0 - 8.0)
        y = rng.uniform(-125.0, 125.0)
        if math.hypot(xx - wx, y - wy) < 14.0:
            continue
        z = hill_height(xx, y)
        r = rng.uniform(1.2, 2.0)
        kit.blob("hill_olives", m["hill_olive"], r, (xx, y, z + r * 0.42), scale=(1.2, 1.5, 0.5), subdiv=1)
        kit.blob("hill_olives", m["hill_olive_sun"], r * 0.75,
                 (xx + r * 0.3, y - r * 0.35, z + r * 0.62), scale=(1.1, 1.3, 0.45), subdiv=1)


def _waterfall(kit, m):
    """A01/A12: graceful two-tier turquoise-white waterfall cascading down a sunlit golden-rose
    sandstone crag directly below the summit temple."""
    wx, wy = WATERFALL
    base = hill_height(wx, wy) - 2.0
    top = base + 12.2
    # Stepped sunlit golden sandstone cliff buttresses framing the falls (reusing textured haze_stone).
    kit.box_mm("hill_crag", m["haze_stone"], wx - 16.0, wx, wy - 4.4, wy + 4.8, base - 3.5, top)
    kit.box_mm("hill_crag", m["haze_stone"], wx - 14.0, wx + 0.9, wy - 9.0, wy - 3.8, base - 3.5, top - 2.2)
    kit.box_mm("hill_crag", m["haze_stone"], wx - 13.0, wx + 1.1, wy + 4.0, wy + 9.4, base - 3.5, top - 3.0)
    kit.box_mm("hill_crag", m["haze_stone_pale"], wx - 11.0, wx + 2.4, wy - 11.8, wy - 7.4, base - 3.5, base + 6.4)
    kit.box_mm("hill_crag", m["haze_stone_pale"], wx - 10.0, wx + 2.2, wy + 7.2, wy + 11.8, base - 3.5, base + 5.6)
    # Mid-cliff terrace shelf splitting the cascade into two distinct drops.
    kit.box_mm("hill_crag", m["haze_stone_pale"], wx - 1.2, wx + 1.6, wy - 5.4, wy + 5.4, base + 5.4, base + 6.3)
    kit.box_mm("hill_crag", m["haze_stone_pale"], wx - 2.0, wx + 0.5, wy - 4.8, wy + 4.8, top - 0.7, top + 0.3)
    # Graceful two-tier animated waterfall ribbons (ar_water_fall / ar_water_foam trigger runtime shaders).
    for z0, z1, w, dx in ((base + 6.2, top + 0.1, 2.7, 0.25), (base - 0.5, base + 5.6, 3.8, 1.75)):
        kit.poly("hill_waterfall", m["water_fall"], [(wx + dx, wy - w / 2, z0), (wx + dx, wy + w / 2, z0),
                                                     (wx + dx, wy + w / 2, z1), (wx + dx, wy - w / 2, z1)])
        for j in range(5):
            yy = wy - w / 2 + (j + 0.5) * w / 5
            kit.tube("hill_waterfall", m["water_foam"], [(wx + dx + 0.1, yy, z1), (wx + dx + 0.16, yy, (z0 + z1) / 2),
                                                         (wx + dx + 0.24, yy, z0)], 0.13, 0.24, sides=5)
        kit.blob("hill_waterfall", m["water_foam"], 1.4, (wx + dx + 0.7, wy, z0 + 0.35), scale=(0.9, 1.8, 0.45), subdiv=1)
    kit.annulus("hill_waterfall_pool", m["water"], 0.0, 4.2, base - 0.2, segs=16, centre=(wx + 3.8, wy))
    # Sunlit olive & cypress pockets perched along the cliff ledges (A12).
    for dy, s in ((-9.8, 0.95), (-6.2, 0.8), (9.6, 0.9), (6.6, 0.75)):
        _cypress_far(kit, m, wx + 0.2, wy + dy, hill_height(wx + 0.2, wy + dy), s)
    for dy, dz in ((-7.4, 5.2), (7.6, 4.6), (-5.2, 9.6), (5.4, 8.8)):
        kit.blob("hill_olives", m["hill_olive_sun"], 1.5, (wx + 1.3, wy + dy, base + dz), scale=(1.0, 1.35, 0.55), subdiv=1)


def _cypress_far(kit, m, x, y, z, s=1.0):
    kit.lathe("hill_crag_trees", m["hill_cypress"],
              [(0.0, 0.0), (0.75 * s, 1.2 * s), (0.9 * s, 3.6 * s), (0.65 * s, 6.8 * s), (0.0, 9.6 * s)],
              (x, y, z - 0.5), segs=7)


def _mountains(kit, m):
    """Two soft rolling lavender-blue Mediterranean mountain ranges rising gently behind the
    hillside so the town reads as part of a wide coastal valley (A01/A12), with smooth broad
    ridges instead of pointy cones."""
    def range_fn(base, amp, f1, f2, ph):
        return lambda x, y: base + amp * (0.58 * (0.5 + 0.5 * math.sin(y / f1 + ph))
                                          + 0.42 * (0.5 + 0.5 * math.sin(y / f2 + 2.1 * ph)))
    near = range_fn(118.0, 68.0, 115.0, 52.0, 0.65)
    far = range_fn(148.0, 82.0, 145.0, 68.0, 2.2)
    kit.grid_surface("mountains", m["mountain"], -620.0, -560.0, -700.0, 700.0, 2, 120,
                     lambda x, y: near(x, y) * (x + 620.0) / 60.0)
    kit.grid_surface("mountains", m["mountain_far"], -820.0, -760.0, -900.0, 900.0, 2, 120,
                     lambda x, y: far(x, y) * (x + 820.0) / 60.0)


def _clouds(kit, m):
    """Step 4: polygonal icosphere cloud blobs retired in favour of the golden-hour cumulus sky
    dome shaders (app/src/scene/skyShader.ts and app/src/render/webgpu/skyNodes.ts)."""
    return None
