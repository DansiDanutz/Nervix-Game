"""The round square's walkable first version, built from the approved corner's parts (corner_*.py).

Everything stands in the corner's own Blender frame (its cafe at the origin, y north), so the corner's
modelling code is used unchanged. The plan (square_plan.py) is in the game's frame; `here` converts.
"""

import math

import bpy

import corner_cafe
import corner_plants
import corner_scene
import square_casino_front
import square_garden
import square_houses
import square_plan as plan
from corner_kit import Model, arch, place
from square_parts import block, eave, flat, here, lamp, sheet, turned

RING_BANDS = ((12.0, ("burgundy", "cob_light")), (21.6, ("cob_light", "burgundy")))
LOW_WALL, PIER_EVERY = 2.0, 3.6  # metres: a higher wall is a stone garden wall with piers
BAND_DEEP, PAVED_TO, LANE_Z = 0.28, plan.RING_R + 1.0, (-13.0, 5.4)
GROUND_LOW, GROUND_HIGH = (-45.0, -44.0), (39.0, 20.0)  # game x, and game z turned north: the plain ground's corners
HILLS = ((-45, 95, 48, 15), (18, 120, 60, 21), (75, 100, 45, 15), (-125, 40, 55, 20), (-130, -45, 60, 16), (-60, -130, 60, 14), (30, -140, 65, 17), (125, -60, 55, 15), (140, 40, 50, 18))


def wall(m, start, end, high):
    (x0, y0), (x1, y1) = here(*start), here(*end)
    far, turn = math.hypot(x1 - x0, y1 - y0), math.atan2(y1 - y0, x1 - x0)
    matrix = place(((x0 + x1) / 2, (y0 + y1) / 2, 0), (0, 0, turn))
    tall = high > LOW_WALL
    block(m, matrix, (0, 0, high / 2 - 0.05), (far + 0.3, 0.5, high - 0.1), "stone" if tall else "plaster")
    block(m, matrix, (0, 0, high), (far + 0.5, 0.75, 0.16), "trim", 0.03)
    if tall:
        block(m, matrix, (0, 0, 0.22), (far + 0.3, 0.66, 0.44), "trim", 0.03)
        piers(m, matrix, far, high)
    return matrix, far


def piers(m, matrix, far, high):
    """Cut-stone piers along a garden wall, and climbers between them on both faces."""
    bays = max(1, round(far / PIER_EVERY))
    for i in range(bays + 1):
        x = -far / 2 + far * i / bays
        block(m, matrix, (x, 0, high / 2 + 0.05), (0.5, 0.72, high + 0.1), "trim", 0.03)
        block(m, matrix, (x, 0, high + 0.2), (0.68, 0.9, 0.16), "trim", 0.03)
    for i in range(bays):
        for turn in (0, math.pi):
            x, side = far * ((i + 0.5) / bays - 0.5), turned(matrix, (0, 0, 0), (0, 0, turn))
            lean = m.random.uniform(-0.6, 0.6)
            square_casino_front.climber(m, side, [(-x if turn else x, 0.2), ((-x if turn else x) + lean, high * 0.6), ((-x if turn else x) - lean, high)], 12, 0.5, y=-0.25)


def bougainvillea(m, matrix, far, high):
    for i in range(int(far / 0.75)):
        for side in (0, math.pi):
            at = (-far / 2 + 0.4 + i * 0.75, 0.3 if side else -0.3, high - 0.1 + m.random.uniform(-0.25, 0.1))
            m.card("bougainvillea", corner_plants.BOUGAINVILLEA[i % 3], turned(matrix, at, (m.random.uniform(0.2, 0.8), m.random.uniform(-0.5, 0.5), side)), m.random.uniform(1.2, 1.9))


def arcade(m):
    for (x0, z0), (x1, z1), _, _ in plan.bays():
        (ax, ay), (bx, by) = here(x0, z0), here(x1, z1)
        wide, turn = math.hypot(bx - ax, by - ay), math.atan2(by - ay, bx - ax)
        at = place(((ax + bx) / 2, (ay + by) / 2, 0), (0, 0, turn))
        deep, high = plan.ARCADE_DEEP, 4.3
        m.panel([[(-wide / 2, 0), (wide / 2, 0), (wide / 2, high), (-wide / 2, high)], arch(0, wide - 1.1, 2.1, 0.001)], 0.55, "stone", turned(at, (0, 0.28, 0)))
        block(m, at, (0, deep - 0.1, high / 2), (wide + 0.8, 0.2, high), "plaster")
        block(m, at, (0, 0.2, high + 0.08), (wide + 0.1, 0.85, 0.18), "trim", 0.03)
        for side in (-1, 1):
            block(m, at, (side * wide / 2, 0.26, 2.05), (0.75, 0.75, 0.16), "trim", 0.03)
        sheet(m, [(-wide / 2 - 0.02, -0.35, high + 0.2), (wide / 2 + 0.02, -0.35, high + 0.2), (wide / 2 + 0.45, deep + 0.2, high + 1.3), (-wide / 2 - 0.45, deep + 0.2, high + 1.3)], at)
        eave(m, at, wide, -0.4, high + 0.24, 0.3)
        lamp(m, at, (0, 0.95, 2.3))


def hills(m):
    for x, y, size, high in HILLS:
        m.lathe((x, y, -0.5), [*((size * (1 - t), high * math.sin(t * math.pi / 2)) for t in (k / 10 for k in range(10))), (0.5, high)], "hill", steps=40)


def cypresses(m, spots):
    for bearing, radius, high in spots:
        corner_plants.cypress(m, *here(*plan.at(bearing, radius)), high)


ROUND_STEPS = 120


def annulus(m, x, y, inner, outer, steps=ROUND_STEPS):
    verts = [(x + r * math.cos(a), y + r * math.sin(a), 0.03) for a in (2 * math.pi * i / steps for i in range(steps)) for r in (inner, outer)]
    mesh = bpy.data.meshes.new("disc")
    mesh.from_pydata(verts, [], [(2 * i, 2 * i + 1, (2 * i + 3) % (2 * steps), (2 * i + 2) % (2 * steps)) for i in range(steps)])
    m.add(mesh, "fan_paving")


def lane_edge():
    """Where the street meets the round paving: that paving's own corners, so no gap shows between the two."""
    (x, z), (low, high) = plan.FOUNTAIN, LANE_Z
    turns = [2 * math.pi * i / ROUND_STEPS for i in range(-(ROUND_STEPS // 4), ROUND_STEPS // 4 + 1)]
    corners = [(x, low), *((x + PAVED_TO * math.cos(a), z + PAVED_TO * math.sin(a)) for a in turns)]  # the street starts north of the circle

    def cut(row):
        (ax, az), (bx, bz) = next(pair for pair in zip(corners, corners[1:]) if pair[0][1] <= row <= pair[1][1])
        return ax + (bx - ax) * (row - az) / (bz - az), row

    return [*(c for c in corners if c[1] < high), cut(high)]


def lane(m):
    """The street to the east, cut where the round paving begins: two layers would share one place in the light picture."""
    edge = lane_edge()
    verts = [(*here(across, row), 0.03) for start, row in edge for across in (start, plan.STREET_END + 0.5)]
    mesh = bpy.data.meshes.new("lane")
    mesh.from_pydata(verts, [], [(2 * i + 2, 2 * i + 3, 2 * i + 1, 2 * i) for i in range(len(edge) - 1)])
    m.add(mesh, "fan_paving")


def ground(m):
    """The paving, all seen from above: it gets a light picture of its own."""
    (x0, y0), (x1, y1) = GROUND_LOW, GROUND_HIGH
    dx, dz = plan.CORNER
    low, high = (x0 - dx, y0 + dz), (x1 - dx, y1 + dz)
    flat(m, "joint", [(low[0], low[1], 0.004), (high[0], low[1], 0.004), (high[0], high[1], 0.004), (low[0], high[1], 0.004)])
    lane(m)
    stones, radius = corner_scene.rings(m)
    stones.everywhere = True
    fx, fy = corner_scene.FOUNTAIN
    inner = radius - 0.03
    for start, kinds in (*RING_BANDS, (PAVED_TO, ())):
        annulus(m, fx, fy, inner, start)
        inner = start + BAND_DEEP * len(kinds)
        for k, kind in enumerate(kinds):
            count = round(2 * math.pi * start / 0.6)
            for i in range(count):
                stones.add(corner_scene.wedge(start + BAND_DEEP * k, BAND_DEEP, i, count, 0.5 * k), kind, height=0.042)
    stones.finish()


def heart(m):
    corner_cafe.build(m)
    corner_scene.fountain(m)
    corner_scene.pool_lights()
    corner_scene.planters(m)
    corner_scene.street_lamps(m, [here(x, z) for x, z in plan.HEART_LAMPS])
    first = plan.walls()[0]
    bougainvillea(m, *wall(m, *first), first[2])


def north(m):
    arcade(m)
    for start, end, high in plan.walls()[1:]:
        matrix, far = wall(m, start, end, high)
        if high > 2:
            bougainvillea(m, matrix, far, high)
    hills(m)
    cypresses(m, [(282 + 12 * i, 29.5 + (i % 2) * 1.6, 6.6 + (i % 3)) for i in range(7)] + [(357, 33, 7.4), (83, 27.5, 7.0), (76, 28.5, 6.2), (161, 27.5, 6.4), (193, 27.5, 7.2), (4.5, 29, 6.6), (10.5, 28.2, 7.8), (35, 32.5, 7.4), (39, 33.5, 6.4)])


def houses(m):
    for number, plot in enumerate(plan.plots()):
        square_houses.house(m, plot, number)
    square_garden.build(m)
    for start, end, high in plan.terrace():
        wall(m, start, end, high)


SECTIONS = {"ground": ground, "heart": heart, "north": north, "houses": houses, "casino_front": square_casino_front.build}


def model(name, materials, seed):
    m = Model(f"square_{name}", materials, seed=seed, lite=True)
    SECTIONS[name](m)
    return m
