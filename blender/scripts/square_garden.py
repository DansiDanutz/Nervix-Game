"""Planting and street furniture after A10 and A11: olive trees, planters, benches, tables and lamp posts.

Where they stand is the plan's (square_plan.furniture), which also makes them solid.
"""

import math

import corner_cafe
import corner_plants
import square_plan as plan
from corner_kit import place
from square_parts import block, facing, turned

RING = [(0.92, 0), (0.95, 0.06), (0.86, 0.14), (0.86, 0.4), (0.94, 0.46), (0.94, 0.56), (0.7, 0.56), (0.7, 0.46), (0.02, 0.46)]
POST = [(0.2, 0), (0.2, 0.3), (0.11, 0.4), (0.08, 0.6), (0.045, 0.72), (0.04, 2.5), (0.09, 2.56), (0.1, 2.64)]


def point(at, x, y, z):
    return tuple((at @ place((x, y, z))).translation)


def lavender(m, at, x, y, z, count, spread):
    """Upright sprigs: a thin stem and a purple head."""
    r = m.random
    for _ in range(count):
        a, out = r.uniform(0, 6.28), spread * math.sqrt(r.random())
        foot = (x + out * math.cos(a), y + out * math.sin(a))
        tip = (foot[0] + r.uniform(-0.05, 0.05), foot[1] + r.uniform(-0.05, 0.05))
        high = z + r.uniform(0.24, 0.36)
        m.tube([point(at, *foot, z), point(at, *tip, high)], 0.008, "leaf_a")
        m.lathe(point(at, *tip, high - 0.04), [(0.012, 0), (0.028, 0.03), (0.022, 0.1), (0.004, 0.14)], "lavender", steps=6)


def tree(m, at):
    """An old olive in a stone ring, with lavender at its foot."""
    r = m.random
    m.lathe(point(at, 0, 0, 0.02), RING, "trim", steps=34)
    m.lathe(point(at, 0, 0, 0.44), [(0.7, 0), (0.7, 0.04), (0.02, 0.07)], "dark", steps=20)
    trunk = [(0, 0, 0.45), (0.1, 0.03, 0.9), (0.02, -0.05, 1.4), (0.08, 0.0, 1.75)]
    m.tube([point(at, *p) for p in trunk], 0.15, "wood")
    for i in range(5):
        a = i * 1.26 + r.uniform(-0.3, 0.3)
        reach, top = r.uniform(0.6, 0.95), r.uniform(2.3, 2.8)
        end = (reach * math.cos(a), reach * math.sin(a), top)
        m.tube([point(at, 0.06, 0, 1.6), point(at, end[0] * 0.55, end[1] * 0.55, 1.95), point(at, *end)], 0.06, "wood")
        for t, lift, size in ((0.45, 1.9, 0.9), (0.95, top - 0.35, 1.0)):
            corner_plants.bunch(m, "olive_branch", corner_plants.OLIVE, point(at, end[0] * t, end[1] * t, lift), 9, (size, size * 1.35))
    corner_plants.bunch(m, "olive_branch", corner_plants.OLIVE, point(at, 0.05, 0, 2.2), 12, (1.1, 1.5))
    for i in range(6):
        a = i * math.pi / 3
        lavender(m, at, 0.5 * math.cos(a), 0.5 * math.sin(a), 0.48, 5, 0.16)


def trough(m, at):
    block(m, at, (0, 0, 0.26), (1.15, 0.4, 0.36), "trim")
    block(m, at, (0, 0, 0.46), (1.25, 0.5, 0.1), "trim")
    for x in (-0.42, 0.42):
        block(m, at, (x, 0, 0.05), (0.2, 0.44, 0.1), "trim")
    corner_plants.bunch(m, "bougainvillea", corner_plants.BOUGAINVILLEA, point(at, -0.25, 0.02, 0.42), 7, (0.55, 0.75))
    corner_plants.bunch(m, "olive_branch", corner_plants.OLIVE, point(at, 0.36, 0.04, 0.42), 5, (0.6, 0.8))
    lavender(m, at, 0.12, -0.08, 0.48, 7, 0.14)


def bench(m, at):
    for x in (-0.62, 0.62):
        block(m, at, (x, 0, 0.21), (0.16, 0.5, 0.42), "trim")
        block(m, at, (x, 0.02, 0.04), (0.24, 0.6, 0.08), "trim")
        block(m, at, (x, 0.24, 0.68), (0.07, 0.06, 0.52), "wood")
    for y in (-0.2, -0.05, 0.1):
        block(m, at, (0, y, 0.45), (1.6, 0.13, 0.05), "wood")
    for z in (0.64, 0.8, 0.94):
        block(m, at, (0, 0.2, z), (1.56, 0.04, 0.12), "wood")


def seat(m, at, x, turn):
    """A plain chair with a teal cushion."""
    chair = turned(at, (x, 0, 0), (0, 0, turn))
    for across, along, high in ((-0.2, -0.2, 0.44), (0.2, -0.2, 0.44), (-0.2, 0.2, 0.95), (0.2, 0.2, 0.95)):
        block(m, chair, (across, along, high / 2), (0.05, 0.05, high), "wood")
    block(m, chair, (0, 0, 0.43), (0.48, 0.48, 0.05), "wood")
    block(m, chair, (0, 0, 0.49), (0.44, 0.44, 0.08), "teal")
    for z in (0.66, 0.78, 0.9):
        block(m, chair, (0, 0.2, z), (0.4, 0.03, 0.06), "wood")


def table(m, at):
    m.lathe(point(at, 0, 0, 0.02), [(0.26, 0), (0.24, 0.06), (0.07, 0.14), (0.09, 0.3), (0.05, 0.5), (0.14, 0.68), (0.46, 0.7), (0.48, 0.73), (0.46, 0.76)], "wood", steps=28)
    m.lathe(point(at, 0, 0, 0.78), [(0.05, 0), (0.09, 0.05), (0.08, 0.12), (0.05, 0.16)], "clay", steps=14)
    lavender(m, at, 0, 0, 0.9, 6, 0.05)
    seat(m, at, -0.78, math.pi / 2)
    seat(m, at, 0.78, -math.pi / 2)


def lamp_post(m, at):
    block(m, at, (0, 0, 0.1), (0.4, 0.4, 0.2), "trim")
    x, y, _ = point(at, 0, 0, 0)
    m.lathe((x, y, 0.15), POST, "iron", steps=14)
    corner_cafe.lantern(m, (x, y, 2.86), 1.5)


BUILD = {"tree": tree, "trough": trough, "bench": bench, "table": table, "lamp": lamp_post}


def build(m):
    for piece in plan.furniture():
        BUILD[piece["kind"]](m, facing(piece["x"], piece["z"], piece["yaw"]))
