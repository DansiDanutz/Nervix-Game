"""The round square's walkable first version, built from the approved corner's parts (corner_*.py).

Everything stands in the corner's own Blender frame (its cafe at the origin, y north), so the corner's
modelling code is used unchanged. The plan (square_plan.py) is in the game's frame; `here` converts.
"""

import math

import bpy

import corner_cafe
import corner_plants
import corner_roof
import corner_scene
import square_plan as plan
from corner_kit import Model, arch, place

HOUSE_HIGH, STOREY = 6.0, 3.3
ROOF_SHEET = (6 * 0.27, 6 * 0.36)  # metres one painted tile sheet covers
RING_BANDS = ((12.0, ("burgundy", "cob_light")), (21.6, ("cob_light", "burgundy")))
BAND_DEEP, PAVED_TO, LANE_Z = 0.28, plan.RING_R + 1.0, (-13.0, 5.4)
GROUND_LOW, GROUND_HIGH = (-45.0, -44.0), (39.0, 20.0)  # game x, and game z turned north: the plain ground's corners
HILLS = ((-45, 95, 48, 15), (18, 120, 60, 21), (75, 100, 45, 15), (-125, 40, 55, 20), (-130, -45, 60, 16), (-60, -130, 60, 14), (30, -140, 65, 17), (125, -60, 55, 15), (140, 40, 50, 18))


def here(x, z):
    return x - plan.CORNER[0], plan.CORNER[1] - z


def facing(x, z, yaw):
    """A local frame whose -y looks along the game's `yaw`, standing at game (x, z)."""
    return place((*here(x, z), 0), (0, 0, yaw))


def flat(m, kind, corners):
    mesh = bpy.data.meshes.new(kind)
    mesh.from_pydata(corners, [], [tuple(range(len(corners)))])
    return m.add(mesh, kind)


def sheet(m, corners, matrix):
    """A sloping roof face under the painted tile picture. `corners`: lower left, lower right, upper right, upper left."""
    mesh = bpy.data.meshes.new("slope")
    mesh.from_pydata(corners, [], [(0, 1, 2, 3)])
    (x0, y0, z0), _, _, (_, y1, z1) = corners
    run = math.hypot(y1 - y0, z1 - z0)
    layer = mesh.uv_layers.new(name="UVMap").data
    for loop in mesh.loops:
        x, _, z = corners[loop.vertex_index]
        layer[loop.index].uv = (x / ROOF_SHEET[0], run * (z > z0 + 1e-6) / ROOF_SHEET[1])
    m.add(mesh, "roof", matrix)


def turned(matrix, at, rot=(0, 0, 0)):
    return matrix @ place(at, rot)


def block(m, matrix, at, size, kind, bevel=0.0):
    obj = m.box((0, 0, 0), size, kind, bevel=bevel)
    obj.matrix_world = turned(matrix, at)


def eave(m, matrix, wide, y, z, slope):
    count = round(wide / 0.27)
    for i in range(count):
        corner_roof.tile(m, matrix @ place((-wide / 2 + (i + 0.5) * wide / count, y, z), (slope, 0, 0)), "tile_b")


def lamp(m, matrix, at, size=1.3):
    x, y, z = matrix @ place(at).translation
    corner_cafe.lantern(m, (x, y, z), size)


def wall(m, start, end, high):
    (x0, y0), (x1, y1) = here(*start), here(*end)
    far, turn = math.hypot(x1 - x0, y1 - y0), math.atan2(y1 - y0, x1 - x0)
    matrix = place(((x0 + x1) / 2, (y0 + y1) / 2, 0), (0, 0, turn))
    block(m, matrix, (0, 0, high / 2 - 0.05), (far + 0.3, 0.5, high - 0.1), "plaster")
    block(m, matrix, (0, 0, high), (far + 0.5, 0.75, 0.16), "trim", 0.03)
    return matrix, far


def bougainvillea(m, matrix, far, high):
    for i in range(int(far / 0.75)):
        for side in (0, math.pi):
            at = (-far / 2 + 0.4 + i * 0.75, 0.3 if side else -0.3, high - 0.1 + m.random.uniform(-0.25, 0.1))
            m.card("bougainvillea", corner_plants.BOUGAINVILLEA[i % 3], turned(matrix, at, (m.random.uniform(0.2, 0.8), m.random.uniform(-0.5, 0.5), side)), m.random.uniform(1.2, 1.9))


def house(m, plot, number):
    """One shared shell: a merchant's name and goods load at runtime, never from here."""
    x, _, z = plot["door"]
    at = facing(x, z, plot["yaw"])
    front, wide, deep, high = plan.STEP_OUT, plan.HOUSE_WIDE, plan.HOUSE_DEEP, HOUSE_HIGH + 0.35 * (number % 3)
    half, face, base = wide / 2, "plaster" if number % 2 else "stone", 0.001
    openings = [arch(0, 1.4, 1.75, base), arch(-1.95, 1.0, 1.7, 0.85), arch(1.95, 1.0, 1.7, 0.85)]
    openings += [arch(c, 0.95, STOREY + 1.45, STOREY + 0.35) for c in (-1.7, 0, 1.7)]
    m.panel([[(-half, 0), (half, 0), (half, high), (-half, high)], *openings], 0.35, face, turned(at, (0, front + 0.175, 0)))
    for side in (-1, 1):
        block(m, at, (side * (half - 0.175), front + deep / 2 + 0.17, high / 2), (0.35, deep - 0.35, high), face)
        for i in range(int(high / 0.5)):
            long = 0.5 if i % 2 else 0.34
            block(m, at, (side * (half - long / 2 + 0.03), front + 0.08, 0.27 + i * 0.5), (long, 0.26, 0.46), "trim")
    block(m, at, (0, front + deep - 0.1, high / 2), (wide - 0.7, 0.2, high), face)
    block(m, at, (0, front + 0.02, STOREY), (wide + 0.1, 0.3, 0.2), "trim", 0.03)
    block(m, at, (0, front + 0.02, high - 0.1), (wide + 0.16, 0.4, 0.24), "trim", 0.03)
    block(m, at, (0, front + 0.22, 1.25), (1.4, 0.1, 2.5), "wood", 0.02)
    block(m, at, (0.45, front + 0.13, 1.1), (0.07, 0.08, 0.2), "brass")
    block(m, at, (0, 0.02, 0.05), (1.9, 0.55, 0.1), "trim", 0.02)
    for c, z0, tall in ((-1.95, 0.85, 1.35), (1.95, 0.85, 1.35), (-1.7, STOREY + 0.35, 1.58), (0, STOREY + 0.35, 1.58), (1.7, STOREY + 0.35, 1.58)):
        block(m, at, (c, front + 0.24, z0 + tall / 2), (0.96, 0.03, tall), "glow" if z0 < 1 and c > 0 else "glaze")
        block(m, at, (c, front + 0.18, z0 + tall / 2), (0.05, 0.06, tall), "teal")
        block(m, at, (c, front + 0.18, z0 + tall * 0.55), (0.96, 0.06, 0.05), "teal")
        block(m, at, (c, front - 0.05, z0 - 0.06), (1.25, 0.3, 0.11), "trim", 0.02)
        for side in (-1, 1):
            if z0 > 1:
                block(m, at, (c + side * 0.66, front - 0.03, z0 + 0.6), (0.3, 0.05, 1.2), "teal", 0.01)
    canvas = [(-half + 0.25, front - 1.0, 2.55), (half - 0.25, front - 1.0, 2.55), (half - 0.25, front, 3.1), (-half + 0.25, front, 3.1)]
    mesh = bpy.data.meshes.new("awning")
    drop = [(a, b, c - 0.25) for a, b, c in canvas[:2]]
    mesh.from_pydata([*canvas, *drop], [], [(0, 1, 2, 3), (4, 5, 1, 0)])
    m.add(mesh, "canvas", at)
    block(m, at, (0, front - 0.08, 3.55), (2.6, 0.08, 0.42), "wood", 0.02)  # the empty sign board
    over, top, rise = 0.45, high + 0.02, 1.25
    left, right, near, far_side, middle = -half - over, half + over, front - over, front + deep + over, front + deep / 2
    slope = math.atan2(rise, middle - near)
    sheet(m, [(left, near, top), (right, near, top), (right, middle, top + rise), (left, middle, top + rise)], at)
    sheet(m, [(left, -far_side, top), (right, -far_side, top), (right, -middle, top + rise), (left, -middle, top + rise)], at @ place((0, 0, 0), (0, 0, math.pi)))
    eave(m, at, wide + 2 * over, near - 0.05, top + 0.04, slope)
    for side in (-1, 1):
        m.panel([[(front, top), (front + deep, top), (middle, top + rise * 0.88)]], 0.3, face, turned(at, (side * (half - 0.16), 0, 0), (0, 0, math.pi / 2)))
    lamp(m, at, (1.02, front - 0.22, 2.15), 1.1)
    px, py, _ = (at @ place((-1.05, front - 0.32, 0))).translation
    m.lathe((px, py, 0.02), [(0.16, 0), (0.2, 0.05), (0.33, 0.24), (0.34, 0.36), (0.24, 0.52), (0.26, 0.58), (0.02, 0.56)], "clay", steps=20)
    corner_plants.flowers(m, px, py, 0.62, 0.36)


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


def annulus(m, x, y, inner, outer, steps=120):
    verts = [(x + r * math.cos(a), y + r * math.sin(a), 0.03) for a in (2 * math.pi * i / steps for i in range(steps)) for r in (inner, outer)]
    mesh = bpy.data.meshes.new("disc")
    mesh.from_pydata(verts, [], [(2 * i, 2 * i + 1, (2 * i + 3) % (2 * steps), (2 * i + 2) % (2 * steps)) for i in range(steps)])
    m.add(mesh, "fan_paving")


def lane(m, steps=60):
    """The street to the east, cut where the round paving begins: two layers would share one place in the light picture."""
    x, z = plan.FOUNTAIN
    low, high = LANE_Z
    rows = [low + (high - low) * i / steps for i in range(steps + 1)]
    starts = [x + math.sqrt(max(0.0, PAVED_TO ** 2 - (row - z) ** 2)) for row in rows]
    verts = [(*here(across, row), 0.018) for row, start in zip(rows, starts) for across in (start, plan.STREET_END + 0.5)]
    mesh = bpy.data.meshes.new("lane")
    mesh.from_pydata(verts, [], [(2 * i + 2, 2 * i + 3, 2 * i + 1, 2 * i) for i in range(steps)])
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
    corner_scene.street_lamps(m)
    first = plan.walls()[0]
    bougainvillea(m, *wall(m, *first), first[2])


def north(m):
    arcade(m)
    for start, end, high in plan.walls()[1:]:
        matrix, far = wall(m, start, end, high)
        if high > 2:
            bougainvillea(m, matrix, far, high)
    hills(m)
    cypresses(m, [(282 + 12 * i, 29.5 + (i % 2) * 1.6, 6.6 + (i % 3)) for i in range(7)] + [(357, 33, 7.4), (83, 27.5, 7.0), (76, 28.5, 6.2)])


def houses(m):
    for number, plot in enumerate(plan.plots()):
        house(m, plot, number)
    for start, end, high in plan.terrace():
        wall(m, start, end, high)
    cypresses(m, [(161, 27.5, 6.4), (193, 27.5, 7.2)])


SECTIONS = {"ground": ground, "heart": heart, "north": north, "houses": houses}


def model(name, materials, seed):
    m = Model(f"square_{name}", materials, seed=seed, lite=True)
    SECTIONS[name](m)
    return m
