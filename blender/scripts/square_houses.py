"""The merchants' houses after A04: a gabled front with a shop window, a door, a balcony or an awning.

One shared shell in a few variants. A merchant's name and goods load at runtime, never from here. Sides
and backs are only dressed where a player can see them (plan.open_sides); the rest stays plain wall.
"""

import math

import bpy

import corner_plants
import corner_roof
import square_plan as plan
from corner_kit import place
from square_parts import arc, block, facing, frame, lamp, relief, sheet, slab, turned

HIGH, STOREY, RISE = 5.3, 3.05, 1.5
FRONT, WIDE, DEEP = plan.STEP_OUT, plan.HOUSE_WIDE, plan.HOUSE_DEEP
HALF, THICK = WIDE / 2, 0.35
OVER_FRONT, OVER_SIDE, OVER_CLOSE = 0.5, 0.45, 0.12  # the roof's overhang; close: a neighbour stands there
SHOP, WINDOW_X = dict(x=-1.75, wide=1.5, base=0.85, spring=1.6), 1.85
UPPER = (-1.35, 1.35)
JARS = ((-0.5, 0.0, 0.3, "clay"), (-0.16, 0.0, 0.24, "glaze"), (0.2, 0.0, 0.3, "cream"), (0.52, 0.0, 0.24, "clay"), (-0.36, 0.55, 0.26, "cream"), (0.02, 0.55, 0.3, "clay"), (0.4, 0.55, 0.26, "glaze"))


def shutter_colour(number):
    return ("teal", "teal", "burgundy")[number % 3]


def window(m, at, x, base, wide=0.86, tall=1.35, shutters="teal", lit=False, y=FRONT):
    """An arched window with its bars, sill and open shutters, laid on the wall whose face is at `y`."""
    spring, r = base + tall - wide / 2, wide / 2
    frame(m, at, (x, wide, spring, base), y, 0.05, 0.12, "trim")
    relief(m, at, arc(x, wide, spring, base), y, 0.012, "glow" if lit else "glaze")
    slab(m, at, (x, y - 0.02, base + tall / 2), (0.05, 0.03, tall), "wood")
    slab(m, at, (x, y - 0.02, base + tall * 0.5), (wide, 0.03, 0.05), "wood")
    slab(m, at, (x, y - 0.1, base - 0.06), (wide + 0.36, 0.24, 0.12), "trim")
    for side in (-1, 1) if shutters else ():
        leaf = [(r, base), (r, spring + r * 0.05), (0, spring + r * 0.95), (0, base)]
        outline = [(x + side * (r + 0.14 + across), up) for across, up in leaf]
        relief(m, at, outline if side > 0 else outline[::-1], y, 0.06, shutters)
        for up in (0.22, 0.62):
            slab(m, at, (x + side * (r * 1.5 + 0.14), y - 0.07, base + tall * up), (r, 0.03, 0.05), "wood")


def flower_box(m, at, x, y, z, wide=0.95):
    block(m, at, (x, y, z), (wide, 0.24, 0.2), "wood")
    for i in range(5):
        out = -0.6 if i % 2 else 0.35
        m.card("bougainvillea", corner_plants.BOUGAINVILLEA[i % 3], turned(at, (x + (i - 2) * wide / 5, y - 0.02, z + 0.02), (-out, m.random.uniform(-0.3, 0.3), m.random.uniform(-0.4, 0.4))), m.random.uniform(0.42, 0.6))
    for i in range(3):  # and some that hang over the edge
        m.card("bougainvillea", corner_plants.BOUGAINVILLEA[i], turned(at, (x + (i - 1) * wide / 3, y - 0.13, z + 0.12), (math.pi - 0.15, m.random.uniform(-0.2, 0.2), 0)), m.random.uniform(0.4, 0.55))


def olive_pot(m, at, x, y, high=1.05):
    px, py, _ = (at @ place((x, y, 0))).translation
    m.lathe((px, py, 0.03), [(0.14, 0), (0.18, 0.05), (0.27, 0.24), (0.27, 0.36), (0.19, 0.48), (0.22, 0.54), (0.02, 0.52)], "clay", steps=20)
    corner_plants.bunch(m, "olive_branch", corner_plants.OLIVE, (px, py, 0.5), 9, (high * 0.6, high * 0.85))


def jar(m, at, x, y, z, tall, kind):
    px, py, pz = (at @ place((x, y, z))).translation
    m.lathe((px, py, pz), [(0.3, 0), (0.46, 0.35), (0.42, 0.62), (0.22, 0.82), (0.3, 1.0)], kind, steps=12, scale=tall)


def cloth(m, at, x, z, kind, wide=0.62):
    b = (at @ place((x - wide / 2, FRONT + 0.16, z))).translation
    a = (at @ place((x + wide / 2, FRONT + 0.16, z))).translation
    m.tube([tuple(a), tuple(b)], 0.085, kind)


def shop_window(m, at, paint):
    x, wide, base, spring = SHOP["x"], SHOP["wide"], SHOP["base"], SHOP["spring"]
    frame(m, at, (x, wide, spring, base), FRONT, 0.1, 0.17, "trim")
    block(m, at, (x, FRONT + THICK + 0.02, base + 0.8), (wide + 0.2, 0.06, 1.8), "wood")
    for shelf in (0.55, 1.1):
        block(m, at, (x, FRONT + 0.24, base + shelf), (wide, 0.24, 0.05), "wood")
    for across, up, tall, kind in JARS:
        jar(m, at, x + across, FRONT + 0.22, base + 0.575 + up, tall, kind)
    for across, up, kind in ((-0.3, 0.1, "teal"), (0.34, 0.1, "burgundy"), (0.05, 0.26, "cream")):
        cloth(m, at, x + across, base + up, kind)
    block(m, at, (x, FRONT + 0.05, base - 0.05), (wide + 0.45, 0.42, 0.12), "trim")
    block(m, at, (x, FRONT - 0.03, base / 2), (wide + 0.1, 0.06, base - 0.22), paint)
    for i in range(1, 6):
        block(m, at, (x - wide / 2 - 0.05 + i * (wide + 0.1) / 6, FRONT - 0.066, base / 2), (0.02, 0.02, base - 0.24), "wood")


def door(m, at):
    wide, spring = 1.24, 1.75
    frame(m, at, (0, wide, spring, 0.001), FRONT, 0.1, 0.17, "trim")
    relief(m, at, arc(0, wide, spring, 0.02), FRONT + 0.24, 0.08, "wood")
    for i in range(1, 5):
        block(m, at, (-wide / 2 + i * wide / 5, FRONT + 0.155, spring * 0.52), (0.02, 0.02, spring * 0.98), "dark")
    block(m, at, (0, FRONT + 0.15, 0.2), (wide - 0.12, 0.03, 0.2), "brass")
    ring = [(at @ place((0.12 * math.cos(a), FRONT + 0.12, 1.15 + 0.14 * math.sin(a)))).translation for a in (2 * math.pi * i / 12 for i in range(12))]
    m.tube([tuple(p) for p in ring], 0.02, "brass", True)
    block(m, at, (0, 0.05, 0.05), (1.9, 0.6, 0.1), "trim")


def sign(m, at):
    """An empty board on an iron arm; the game writes the merchant's name."""
    x, y, z = WINDOW_X - 0.05, FRONT - 0.42, 2.62
    block(m, at, (x, y, z), (1.35, 0.07, 0.42), "wood")
    block(m, at, (x, y - 0.04, z), (1.2, 0.02, 0.28), "cane")
    points = [(at @ place(p)).translation for p in ((x - 0.75, FRONT - 0.02, z + 0.34), (x - 0.75, y, z + 0.34), (x + 0.7, y, z + 0.34))]
    m.tube([tuple(p) for p in points], 0.025, "iron")
    for side in (-0.5, 0.5):
        block(m, at, (x + side, y, z + 0.27), (0.025, 0.025, 0.16), "iron")


def balcony(m, at, paint):
    y, out, wide = FRONT - 0.36, 0.72, WIDE - 0.5
    block(m, at, (0, y, STOREY), (wide, out, 0.16), "trim")
    for x in (-2.2, -0.75, 0.75, 2.2):
        block(m, at, (x, FRONT - 0.2, STOREY - 0.2), (0.22, 0.4, 0.26), "trim")
    edge, top = FRONT - out + 0.1, STOREY + 0.78
    posts = (-wide / 2 + 0.13, 0.0, wide / 2 - 0.13)
    for x in posts:
        block(m, at, (x, edge, STOREY + 0.45), (0.26, 0.24, 0.78), "trim")
    block(m, at, (0, edge, top), (wide + 0.06, 0.28, 0.1), "trim")
    for left, right in zip(posts, posts[1:]):
        span, bays = right - left - 0.26, 2
        for i in range(bays):
            centre, step = left + 0.13 + (i + 0.5) * span / bays, span / bays
            for lean in (-1, 1):
                obj = m.box((0, 0, 0), (math.hypot(step, 0.6), 0.04, 0.06), paint, bevel=0)
                obj.matrix_world = turned(at, (centre, edge, STOREY + 0.42), (0, lean * math.atan2(0.6, step), 0))
    for x in UPPER:
        flower_box(m, at, x, edge - 0.2, STOREY + 0.62)
    cloth_banner(m, at, 0, edge - 0.17, STOREY + 0.6)


def cloth_banner(m, at, x, y, top, tall=1.0, wide=0.5):
    m.panel([[(x - wide / 2, top - tall), (x, top - tall - 0.24), (x + wide / 2, top - tall), (x + wide / 2, top), (x - wide / 2, top)]], 0.02, "burgundy", turned(at, (0, y, 0)))
    m.panel([[(x - 0.09, top - 0.62), (x, top - 0.74), (x + 0.09, top - 0.62), (x, top - 0.5)]], 0.01, "brass", turned(at, (0, y - 0.016, 0)))


def awning(m, at):
    x0, x1 = SHOP["x"] - 1.0, SHOP["x"] + 0.95
    canvas = [(x0, FRONT - 0.95, 2.4), (x1, FRONT - 0.95, 2.4), (x1, FRONT, 2.95), (x0, FRONT, 2.95)]
    drop = [(a, b, c - 0.22) for a, b, c in canvas[:2]]
    mesh = bpy.data.meshes.new("awning")
    mesh.from_pydata([*canvas, *drop], [], [(0, 1, 2, 3), (4, 5, 1, 0)])
    m.add(mesh, "canvas", at)
    block(m, at, (0, FRONT - 0.03, STOREY + 0.1), (WIDE + 0.1, 0.16, 0.16), "trim")
    for x in UPPER:
        flower_box(m, at, x, FRONT - 0.2, STOREY + 0.42)


def trellis(m, at, x, y, low, tall, flowers, wide=1.1):
    """A slatted frame on the wall with a climber: A04's side vine, A10's trellis."""
    for side in (-1, 1):
        block(m, at, (x + side * wide / 2, y - 0.06, low + tall / 2), (0.09, 0.09, tall), "wood")
    for i in range(round(tall / 0.5)):
        block(m, at, (x, y - 0.07, low + 0.25 + i * 0.5), (wide + 0.2, 0.05, 0.06), "wood")
    count = round(tall * 6)
    for i in range(count):
        kind = "bougainvillea" if flowers else "olive_branch"
        box = (corner_plants.BOUGAINVILLEA if flowers else corner_plants.OLIVE)[i % 3]
        spot = (x + m.random.uniform(-0.55, 0.55) * wide, y - 0.1, low + tall * (i / count) - 0.1)
        m.card(kind, box, turned(at, spot, (m.random.uniform(0.15, 0.6), m.random.uniform(-0.7, 0.7), 0)), m.random.uniform(0.7, 1.05))


def side_wall(m, at, side, high, paint):
    """Windows, a climber and rafter ends on a side a player can see. Its own frame looks out of that side."""
    out = at @ place((0, FRONT + DEEP / 2, 0), (0, 0, side * math.pi / 2))
    window(m, out, -1.35, STOREY + 0.35, shutters=paint, y=-HALF)
    window(m, out, 1.35, STOREY + 0.35, shutters=paint, y=-HALF)
    window(m, out, -1.35 * side, 0.95, shutters=paint, lit=True, y=-HALF)
    flower_box(m, out, -1.35, -HALF - 0.2, STOREY + 0.22)
    flower_box(m, out, 1.35, -HALF - 0.2, STOREY + 0.22)
    trellis(m, out, 1.2 * side, -HALF, 0.05, 2.9, True)
    block(m, out, (0, -HALF - 0.03, STOREY), (DEEP, 0.12, 0.16), "trim")
    for i in range(9):
        block(m, out, (-DEEP / 2 + 0.3 + i * (DEEP - 0.6) / 8, -HALF - 0.2, high - 0.16), (0.15, 0.42, 0.18), "teal")


def back_wall(m, at, paint):
    out = at @ place((0, 2 * FRONT + DEEP, 0), (0, 0, math.pi))  # its own front, at y = FRONT
    for x in UPPER:
        window(m, out, x, STOREY + 0.35, shutters=paint)
        flower_box(m, out, x, FRONT - 0.2, STOREY + 0.22)
    block(m, out, (0, FRONT - 0.03, STOREY), (WIDE + 0.1, 0.14, 0.16), "trim")
    frame(m, out, (0, 1.1, 1.6, 0.02), FRONT, 0.08, 0.15, "trim")
    relief(m, out, arc(0, 1.1, 1.6, 0.02), FRONT, 0.03, "wood")
    window(m, out, 1.75, 0.95, shutters=paint, lit=True)
    trellis(m, out, -1.8, FRONT, 0.05, 2.8, True)
    lamp(m, out, (0.95, FRONT - 0.22, 2.0), 1.1)


def walls(m, at, high, face, open_to):
    gable = [(-HALF, 0), (HALF, 0), (HALF, high), (0, high + RISE), (-HALF, high)]
    openings = [arc(0, 1.24, 1.75, 0.001), arc(SHOP["x"], SHOP["wide"], SHOP["spring"], SHOP["base"])]
    m.panel([gable, *openings], THICK, face, turned(at, (0, FRONT + THICK / 2, 0)))
    m.panel([gable], 0.2, face, turned(at, (0, FRONT + DEEP - 0.1, 0)))
    for side, name in ((-1, "left"), (1, "right")):
        block(m, at, (side * (HALF - THICK / 2), FRONT + DEEP / 2 + 0.07, high / 2), (THICK, DEEP - 0.55, high), face)
        for i in range(int(high / 0.5)):
            long = 0.5 if i % 2 else 0.34
            block(m, at, (side * (HALF - long / 2 + 0.03), FRONT + 0.08, 0.27 + i * 0.5), (long, 0.26, 0.46), "trim")
        if name in open_to:
            block(m, at, (side * HALF, FRONT + DEEP / 2, 0.2), (0.16, DEEP, 0.4), "trim")
    for x, wide in ((SHOP["x"] - 0.05, 1.9), (1.75, 2.0)):
        block(m, at, (x, FRONT, 0.16), (wide, 0.18, 0.32), "trim")


def roof(m, at, high, open_to):
    fall = RISE / HALF
    slope, top = math.atan(fall), high + RISE + 0.05
    near, far = FRONT - OVER_FRONT, FRONT + DEEP + (OVER_FRONT if "back" in open_to else 0.1)
    for side, name in ((1, "right"), (-1, "left")):
        over = OVER_SIDE if name in open_to else OVER_CLOSE
        low, reach = top - fall * (HALF + over), HALF + over
        turn = at @ place((0, 0, 0), (0, 0, side * math.pi / 2))
        x0, x1 = (near, far) if side > 0 else (-far, -near)
        sheet(m, [(x0, -reach, low), (x1, -reach, low), (x1, 0, top), (x0, 0, top)], turn)
        run = math.hypot(reach, fall * reach)
        for end in (near + 0.03, *((far - 0.03,) if "back" in open_to else ())):  # the tiles that run up the gable's edge
            rows = math.ceil(run / 0.36)
            for i in range(rows):
                s = i * run / rows
                corner_roof.tile(m, turn @ place((end if side > 0 else -end, -reach + s * math.cos(slope), low + s * math.sin(slope) + 0.04), (slope - 0.05, 0, 0)), "tile_a", 0.46, 0.15)
        if name in open_to:
            count = round((far - near) / 0.27)
            for i in range(count):
                corner_roof.tile(m, turn @ place((x0 + (i + 0.5) * (x1 - x0) / count, -reach - 0.04, low + 0.03), (slope, 0, 0)), "tile_b")
        for y in (near + OVER_FRONT / 2, *((far - OVER_FRONT / 2,) if "back" in open_to else ())):
            board = m.box((0, 0, 0), (run, OVER_FRONT, 0.05), "wood", bevel=0)
            board.matrix_world = turned(at, (side * reach / 2, y, (low + top) / 2 - 0.06), (0, side * slope, 0))
        for across in (0.62, 1.5, 2.45):  # teal beam ends under the overhang
            block(m, at, (side * across, near + 0.22, top - fall * across - 0.24), (0.16, 0.5, 0.18), "teal")
    steps = round((far - near) / 0.4)
    for i in range(steps):
        corner_roof.tile(m, at @ place((0, near + i * (far - near) / steps, top + 0.02)), "tile_a", 0.5, 0.19)


def chimney(m, at, high, side):
    x, y, top = side * 1.55, FRONT + DEEP * 0.62, high + RISE + 0.75
    block(m, at, (x, y, (high + top) / 2), (0.62, 0.62, top - high), "stone")
    block(m, at, (x, y, top), (0.8, 0.8, 0.14), "trim")
    for a in (-1, 1):
        block(m, at, (x + a * 0.24, y, top + 0.17), (0.14, 0.6, 0.24), "trim")
    cap = m.box((0, 0, 0), (0.86, 0.86, 0.12), "tile_b", bevel=0.05)
    cap.matrix_world = turned(at, (x, y, top + 0.34))


def house(m, plot, number):
    x, _, z = plot["door"]
    at, open_to = facing(x, z, plot["yaw"]), plan.open_sides(plot["id"])
    high, paint = HIGH + 0.3 * (number % 3), shutter_colour(number)
    walls(m, at, high, "plaster" if number % 2 else "stone", open_to)
    shop_window(m, at, paint)
    door(m, at)
    window(m, at, WINDOW_X, 1.0, 0.72, 1.15, None, True)
    sign(m, at)
    lamp(m, at, (1.02, FRONT - 0.24, 1.95), 1.1)
    lifted = STOREY + 0.55
    for across in UPPER:
        window(m, at, across, lifted, shutters=paint, lit=number % 4 == 1)
    (awning(m, at) if number % 2 else balcony(m, at, paint))
    olive_pot(m, at, 1.22, FRONT - 0.36)
    for side, name in ((-1, "left"), (1, "right")):
        if name in open_to:
            side_wall(m, at, side, high, paint)
    if "back" in open_to:
        back_wall(m, at, paint)
    roof(m, at, high, open_to)
    chimney(m, at, high, 1 if number % 3 else -1)
