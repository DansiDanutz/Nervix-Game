"""The casino after A06: a narrow two-floor stone front with a gold spade, and a small side entrance beside it.

Both doors stand where the live casino's doors are (square_plan: CASINO_DOOR, SIDE_DOOR). Local frames:
front at -y, z up, metres. Only what a player can see is built: nobody gets behind the casino.
"""

import math

import bpy

import corner_plants
import square_garden
import square_plan as plan
from corner_kit import arch, place
from square_parts import ROOF_SHEET, arc, block, eave, facing, lamp, relief, rim, slab, solid, turned

HALF, DEEP, LEVEL = plan.CASINO_HALF, plan.CASINO_DEEP, plan.CASINO_STEPS[-1][2]
STOREY, TOP, THICK = 4.85, 8.65, 0.5
DOOR = dict(wide=2.6, spring=2.75)
SIDE_ARCH, MIDDLE_ARCH, SPRING, LOGGIA = (2.35, 0.85), (0.0, 1.1), 6.8, 5.05  # x and radius; heights
PIER_X = HALF - 0.42
# the side entrance
P_HALF, P_FRONT, P_DEEP, P_TOP, P_LEVEL = plan.SIDE_HALF, plan.SIDE_FRONT, plan.SIDE_DEEP, 4.35, plan.SIDE_STEPS[-1][1]
ROUND = 24  # pieces of a half circle


def skin(m, matrix, rows, kind, eye, picture=None):
    """A surface through rows of points; every face is turned toward `eye`, a point it is seen from. `picture(r, c)`: its uv."""
    wide = len(rows[0])
    verts = [p for row in rows for p in row]
    faces = []
    for r in range(len(rows) - 1):
        for c in range(wide - 1):
            quad = (r * wide + c, r * wide + c + 1, (r + 1) * wide + c + 1, (r + 1) * wide + c)
            (ax, ay, az), (bx, by, bz), (cx, cy, cz), (dx, dy, dz) = (verts[i] for i in quad)
            u, v = (cx - ax, cy - ay, cz - az), (dx - bx, dy - by, dz - bz)
            normal = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
            toward = (eye[0] - (ax + cx) / 2, eye[1] - (ay + cy) / 2, eye[2] - (az + cz) / 2)
            faces.append(quad if sum(a * b for a, b in zip(normal, toward)) > 0 else quad[::-1])
    mesh = bpy.data.meshes.new("skin")
    mesh.from_pydata(verts, [], faces)
    if picture:
        layer = mesh.uv_layers.new(name="UVMap").data
        for loop in mesh.loops:
            layer[loop.index].uv = picture(*divmod(loop.vertex_index, wide))
    return m.add(mesh, kind, matrix)


def half_circle(x, z, r, steps=ROUND):
    return [(x + r * math.cos(a), z + r * math.sin(a)) for a in (math.pi * i / steps for i in range(steps + 1))]


def stones(m, at, x, spring, r_in, r_out, y, deep, count):
    """An arch of separate stones, the middle one a keystone."""
    for i in range(count):
        a, b = (math.pi * (i + g) / count for g in (0.03, 0.97))
        key = 0.07 if i == count // 2 else 0.0
        turns = (a, (a + b) / 2, b)
        outline = [(x + (r_out + key) * math.cos(t), spring + (r_out + key) * math.sin(t)) for t in turns] + [(x + r_in * math.cos(t), spring + r_in * math.sin(t)) for t in reversed(turns)]
        relief(m, at, outline, y, deep + key, "trim")


def moulding(m, at, x, wide, y, z, steps, corners=True):
    """Bands on a wall whose face is at `y`: each step is (height, how far it stands out). `corners`: it also turns the wall's corners."""
    for high, out in steps:
        over = out if corners else 0
        slab(m, at, (x, y - out / 2, z + high / 2), (wide + 2 * over, out, high), "trim")
        flat_top = [[(x - wide / 2 - over, k, z + high), (x + wide / 2 + over, k, z + high)] for k in (y - out, y)]
        skin(m, at, flat_top, "trim", (x, y, z + 9))
        z += high


def quoins(m, at, x, y, low, high, wide):
    """A corner pier of cut stones, alternately long and short."""
    count = round((high - low) / 0.46)
    tall = (high - low) / count
    for i in range(count):
        across = wide if i % 2 else wide - 0.14
        slab(m, at, (x, y - 0.1, low + (i + 0.5) * tall), (across, 0.2 if i % 2 else 0.17, tall - 0.035), "trim")


def spade(m, at, x, z, size, y, deep):
    right = [(0.0, 0.62), (0.13, 0.42), (0.3, 0.24), (0.45, 0.07), (0.5, -0.09), (0.44, -0.24), (0.3, -0.31), (0.16, -0.27), (0.06, -0.18), (0.09, -0.36), (0.22, -0.5)]
    outline = [(x + size * a, z + size * b) for a, b in [*reversed(right), *((-a, b) for a, b in right[1:])]]
    relief(m, at, outline, y, deep, "brass")
    ring = [*outline, outline[0]]
    raised = [[(x + (a - x) * k, y - deep - out, z + (b - z) * k) for a, b in ring] for k, out in ((1, 0), (0.6, size * 0.07), (0.02, size * 0.1))]
    skin(m, at, raised, "brass", (x, y - 60, z))  # domed, so the gold catches the light


def ball(m, at, y, z, size):
    base = (at @ place((0, y, z))).translation
    m.lathe(tuple(base), [(0.62, 0), (0.62, 0.1), (0.42, 0.16), (0.3, 0.3), (0.2, 0.36), (0.36, 0.52), (0.46, 0.78), (0.36, 1.06), (0.14, 1.2), (0.09, 1.3), (0.02, 1.34)], "brass", steps=30, scale=size)


def gable(m, at, z, r, y, border, count, mark):
    """A round gable: burgundy field, stone arch, gold spade and ball."""
    field = half_circle(0, z, r - border + 0.02)
    relief(m, at, field, y + 0.3, 0.05, "burgundy")
    rim(m, at, half_circle(0, z, r - border), half_circle(0, z, r), y + 0.3, 0.42, "trim")
    stones(m, at, 0, z, r - border + 0.05, r - 0.06, y - 0.12, 0.05, count)
    spade(m, at, 0, z + r * 0.38, mark, y + 0.25, 0.12)
    ball(m, at, y + 0.1, z + r - 0.04, r * 0.24)


def barrel(m, at, r, z, start, end, middle, along="y", steps=12):
    """A round tiled roof; `along`: the way its ridge runs, `middle`: where its axis lies across that."""
    curve = [(math.cos(a), math.sin(a)) for a in (math.pi * i / steps for i in range(steps + 1))]
    point = (lambda k, c, s: (middle + r * c, k, z + r * s)) if along == "y" else (lambda k, c, s: (k, middle + r * c, z + r * s))
    rows = [[point(k, c, s) for c, s in curve] for k in (start, end)]
    half = steps / 2
    picture = lambda row, i: ((start, end)[row] / ROOF_SHEET[0], (half - abs(i - half)) * math.pi / steps * r / ROOF_SHEET[1])
    centre = (start + end) / 2
    eye = (middle, centre, z + 60) if along == "y" else (centre, middle, z + 60)
    return skin(m, at, rows, "roof", eye, picture)


def ladder(m, at, steps, spread=0.16):
    """Round steps, widest first: (across, out, height) of each; the ends run a little behind the wall."""
    turns = [math.pi * (1 - spread / 2) + math.pi * (1 + spread) * i / 36 for i in range(37)]
    low = 0.0
    for number, (rx, ry, high) in enumerate(steps):
        edge = lambda grow, z: [((rx + grow) * math.cos(a), (ry + grow) * math.sin(a), z) for a in turns]
        inner = steps[number + 1] if number + 1 < len(steps) else (0.01, 0.01, 0)
        rows = [edge(-0.04, low), edge(-0.04, high - 0.06), edge(0, high - 0.05), edge(0, high)]
        for a, b in zip(rows, rows[1:]):  # every part of a riser is seen from outside
            skin_out(m, at, a, b)
        tread = [edge(0, high), [((inner[0] - 0.06) * math.cos(a), (inner[1] - 0.06) * math.sin(a), high) for a in turns]]
        skin(m, at, tread, "trim", (0, -2, 50))
        low = high


def skin_out(m, at, low, high):
    """One round band of a riser, turned away from the middle of the steps."""
    n = len(low)
    solid(m, at, [*low, *high], [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)], "trim")


def carpet(m, at, steps, half, back):
    """A runner over the round steps with gold edges."""
    def line(x):
        points, low = [], 0.0
        for rx, ry, high in steps:
            y = -ry * math.sqrt(1 - (x / rx) ** 2) - 0.025
            points += [(x, y, low + 0.02), (x, y, high + 0.02)]
            low = high
        return [*points, (x, back, low + 0.02)]
    for left, right, kind in ((-half, half, "burgundy"), (-half - 0.09, -half, "brass"), (half, half + 0.09, "brass")):
        count = 6 if kind == "burgundy" else 1
        rows = [line(left + (right - left) * i / count) for i in range(count + 1)]
        skin(m, at, rows, kind, (0, -40, 40))


def urn(m, at, x, y, z, size=1.0):
    px, py, pz = (at @ place((x, y, z))).translation
    m.lathe((px, py, pz), [(0.2, 0), (0.2, 0.05), (0.09, 0.11), (0.09, 0.16), (0.27, 0.26), (0.33, 0.4), (0.27, 0.5), (0.34, 0.56), (0.02, 0.53)], "brass", steps=24, scale=size)
    corner_plants.bunch(m, "olive_branch", corner_plants.OLIVE, (px, py, pz + 0.5 * size), 11, (0.75 * size, 1.05 * size))


def pedestal(m, at, x, y, base, size=0.82, tall=0.72):
    block(m, at, (x, y, (base + tall) / 2), (size, size, base + tall), "trim", 0.02)
    block(m, at, (x, y, base + tall + 0.05), (size + 0.12, size + 0.12, 0.1), "trim", 0.02)
    slab(m, at, (x, y - size / 2 - 0.015, base + tall / 2), (size - 0.26, 0.03, tall - 0.3), "trim")


def canopy(m, at, spring, r_in, r_out, y, out):
    """A burgundy half-round hood under the stone arch, gold along its front edge."""
    curve = [math.pi * i / ROUND for i in range(ROUND + 1)]
    ring = lambda r, front: [(r * math.cos(a), front, spring + r * math.sin(a)) for a in curve]
    shape = [(r_out, y), (r_out - 0.03, y - out * 0.45), (r_out - 0.14, y - out * 0.8), (r_in, y - out)]
    skin(m, at, [ring(*p) for p in shape], "burgundy", (0, y - 30, spring + 60))
    skin(m, at, [ring(r_in - 0.02, y - out), ring(r_in - 0.02, y + 0.1)], "burgundy", (0, y - out / 2, spring))
    m.tube([tuple((at @ place(p)).translation) for p in ring(r_in, y - out)], 0.045, "brass")


def entrance(m, at, y, base, wide, spring, leaf_y, border):
    """Double doors in a deep arch, with piers, a stone arch and the hood."""
    r = wide / 2
    tunnel = arc(0, wide - 0.05, spring, base)  # a little inside the wall's own opening, whose curve has other corners
    skin(m, at, [[(a, k, b) for a, b in tunnel] for k in (y + 0.04, leaf_y)], "trim", (0, y, spring - 0.6))
    skin(m, at, [[(a, k, base) for a in (-r, r)] for k in (y - 0.2, leaf_y)], "trim", (0, y, base + 9))
    relief(m, at, arc(0, wide, spring, base), leaf_y, 0.02, "burgundy")
    rim(m, at, arc(0, wide - 0.24, spring, base), arc(0, wide, spring, base), leaf_y, 0.1, "wood")
    slab(m, at, (0, leaf_y - 0.05, (base + spring + r) / 2), (0.17, 0.1, spring + r - base - 0.1), "wood")
    for side in (-1, 1):
        for i in range(1, 4):
            x = side * r * i / 4
            top = spring + math.sqrt((r - 0.12) ** 2 - x * x)
            slab(m, at, (x, leaf_y - 0.026, (base + top) / 2), (0.025, 0.02, top - base), "wood")
        curve = [(0.08 + (r - 0.2) * i / 6, base + 0.62 + 0.62 * (i / 6) ** 2) for i in range(7)]
        outline = [*((a, b - 0.24) for a, b in curve), *reversed(curve)]
        relief(m, at, outline if side > 0 else [(-a, b) for a, b in reversed(outline)], leaf_y, 0.075, "wood")
        slab(m, at, (side * r * 0.5, leaf_y - 0.05, base + 0.17), (r - 0.24, 0.1, 0.24), "brass")
        slab(m, at, (side * 0.2, leaf_y - 0.05, base + 1.32), (0.1, 0.1, 0.72), "brass")
        points = [(side * 0.2, leaf_y - 0.1, base + 1.04), (side * 0.2, leaf_y - 0.19, base + 1.12), (side * 0.2, leaf_y - 0.19, base + 1.52), (side * 0.2, leaf_y - 0.1, base + 1.6)]
        m.tube([tuple((at @ place(p)).translation) for p in points], 0.03, "brass")
        x = side * (r + border / 2 + 0.02)
        slab(m, at, (x, y - 0.17, (base + spring) / 2), (border, 0.34, spring - base), "trim")
        slab(m, at, (x, y - 0.21, base + 0.3), (border + 0.1, 0.42, 0.6), "trim")
        slab(m, at, (x, y - 0.35, base + 0.3), (border - 0.2, 0.18, 0.38), "trim")
        block(m, at, (x, y - 0.22, spring - 0.02), (border + 0.18, 0.5, 0.2), "trim", 0.02)
    stones(m, at, 0, spring + 0.08, r + 0.42, r + border + 0.18, y, 0.3, 13)
    canopy(m, at, spring + 0.08, r + 0.06, r + 0.42, y - 0.02, 0.8)


def lattice(m, at, x, base, wide, tall, y):
    """An amber window behind crossed bars."""
    spring, r = base + tall - wide / 2, wide / 2
    rim(m, at, arc(x, wide, spring, base), arc(x, wide, spring, base, 0.18), y, 0.1, "trim")
    relief(m, at, arc(x, wide, spring, base), y, 0.012, "glow")
    rim(m, at, arc(x, wide - 0.14, spring, base + 0.07), arc(x, wide, spring, base), y, 0.05, "wood")
    slab(m, at, (x, y - 0.12, base - 0.07), (wide + 0.5, 0.26, 0.14), "trim")
    inside = lambda a, b: abs(a) < r and b > base and (b < spring or math.hypot(a, b - spring) < r)
    for way in (-1, 1):
        for k in range(-5, 6):
            line = [(t, base + tall / 2 + way * (t - k * 0.38) * 1.35) for t in (-r + wide * i / 40 for i in range(41))]
            shown = [p for p in line if inside(*p)]
            if len(shown) < 4:
                continue
            (a0, b0), (a1, b1) = shown[0], shown[-1]
            bar = m.box((0, 0, 0), (math.hypot(a1 - a0, b1 - b0), 0.03, 0.035), "wood", bevel=0)
            bar.matrix_world = turned(at, (x + (a0 + a1) / 2, y - 0.025, (b0 + b1) / 2), (0, -math.atan2(b1 - b0, a1 - a0), 0))


def climber(m, at, path, count, spread=0.35, y=-0.1):
    """Flowers and leaves up a wall whose face is at `y`; `path`: (x, z) points from the root up."""
    r = m.random
    for i in range(count):
        t = (i + r.random()) / count * (len(path) - 1)
        k = min(int(t), len(path) - 2)
        x, z = (path[k][n] + (path[k + 1][n] - path[k][n]) * (t - k) for n in (0, 1))
        leaf = i % 5 in (1, 3)
        kind, boxes = ("olive_branch", corner_plants.OLIVE) if leaf else ("bougainvillea", corner_plants.BOUGAINVILLEA)
        spot = (x + r.uniform(-spread, spread), y - r.uniform(0.02, 0.1), max(0.05, z - 0.4))
        m.card(kind, boxes[i % 3], turned(at, spot, (r.uniform(0.12, 0.4), r.uniform(-0.8, 0.8), 0)), r.uniform(0.7, 1.05))


def pot(m, at, x, y, size, plant="lavender"):
    px, py, _ = (at @ place((x, y, 0))).translation
    m.lathe((px, py, 0.02), [(0.2, 0), (0.24, 0.05), (0.42, 0.4), (0.4, 0.62), (0.24, 0.84), (0.31, 0.93), (0.02, 0.9)], "clay", steps=26, scale=size)
    if plant == "lavender":
        square_garden.lavender(m, at, x, y, 0.86 * size, 16, 0.24 * size)
    else:
        corner_plants.bunch(m, "bougainvillea", corner_plants.BOUGAINVILLEA, (px, py, 0.78 * size), 9, (0.6 * size, 0.85 * size))


def curtain(m, at, side):
    """A burgundy curtain drawn to the outer edge of a side arch and tied with gold."""
    x, r = SIDE_ARCH
    edge, y, folds = side * (x + r + 0.02), 0.36, 13
    shape = ((7.62, 1.35), (7.2, 1.2), (6.75, 0.9), (6.3, 0.55), (6.02, 0.3), (5.85, 0.34), (5.05, 0.5))  # height, width
    rows = [[(edge - side * wide * c / (folds - 1), y + (0.05 if c % 2 else -0.05), z) for c in range(folds)] for z, wide in shape]
    skin(m, at, rows, "burgundy", (0, -40, 6.5))
    m.tube([tuple((at @ place((row[-1][0], y - 0.06, row[-1][2]))).translation) for row in rows], 0.03, "brass")
    slab(m, at, (edge - side * 0.16, y - 0.1, 6.0), (0.36, 0.06, 0.12), "brass")


def loggia(m, at):
    """The open upper floor: three arches on columns, a rail, curtains and a lantern."""
    back, wide = 1.75, SIDE_ARCH[0] + SIDE_ARCH[1]
    box = [(-wide - 0.1, back), (wide + 0.1, back)]
    eye = (0, 0.6, 6.4)
    skin(m, at, [[(a, b, z) for a, b in box] for z in (4.95, 8.1)], "plaster", eye)
    for side in (-1, 1):
        skin(m, at, [[(side * (wide + 0.1), k, z) for k in (THICK - 0.05, back)] for z in (4.95, 8.1)], "plaster", eye)
        curtain(m, at, side)
        x, r = side * SIDE_ARCH[0], SIDE_ARCH[1]
        rim(m, at, half_circle(x, SPRING, r, 12), half_circle(x, SPRING, r + 0.2, 12), 0, 0.07, "trim")
        relief(m, at, arc(x, 0.95, 6.35, 4.98), back, 0.05, "burgundy")
        column = tuple((at @ place((side * 1.3, 0.2, 4.98))).translation)
        m.lathe(column, [(0.3, 0), (0.3, 0.12), (0.22, 0.2), (0.19, 0.3), (0.165, 1.45), (0.2, 1.5), (0.18, 1.54), (0.27, 1.68), (0.3, 1.7), (0.3, 1.82)], "trim", steps=24)
        for z, out in ((SPRING - 0.1, 0.1),):
            slab(m, at, (side * (wide + 0.13), -out / 2, z), (0.36, out, 0.18), "trim")
    skin(m, at, [[(a, k, 5.0) for a in (-wide, wide)] for k in (0, back)], "wood", (0, 1, 9))
    skin(m, at, [[(a, k, 8.05) for a in (-wide, wide)] for k in (THICK - 0.05, back)], "wood", eye)
    rim(m, at, half_circle(0, SPRING, MIDDLE_ARCH[1], 14), half_circle(0, SPRING, MIDDLE_ARCH[1] + 0.2, 14), 0, 0.09, "trim")
    rim(m, at, arc(0, 1.15, 6.55, 4.98), arc(0, 1.15, 6.55, 4.98, 0.12), back, 0.07, "wood")
    relief(m, at, arc(0, 1.15, 6.55, 4.98), back, 0.04, "burgundy")
    for x, r in (MIDDLE_ARCH, SIDE_ARCH, (-SIDE_ARCH[0], SIDE_ARCH[1])):
        slab(m, at, (x, -0.07, SPRING + r + 0.12), (0.24, 0.14, 0.34), "trim")
    block(m, at, (0, 0.05, LOGGIA + 0.08), (2 * wide, 0.34, 0.16), "trim")
    block(m, at, (0, 0.05, LOGGIA + 0.86), (2 * wide, 0.36, 0.13), "trim", 0.02)
    for low, high, count in ((-3.15, -1.55, 5), (-1.05, 1.05, 6), (1.55, 3.15, 5)):
        for i in range(count):
            foot = (at @ place((low + (high - low) * (i + 0.5) / count, 0.05, LOGGIA + 0.16))).translation
            m.lathe(tuple(foot), [(0.09, 0), (0.09, 0.06), (0.05, 0.12), (0.105, 0.28), (0.045, 0.5), (0.085, 0.58), (0.085, 0.64)], "trim", steps=12)
    m.tube([tuple((at @ place((0, 0.75, z))).translation) for z in (8.05, 7.35)], 0.02, "iron")
    lamp(m, at, (0, 0.75, 6.65), 1.9)


def banner(m, at, side):
    """A pennant with a gold edge and a gold diamond, on a gold rod in front of the corner pier."""
    x, y, top, wide, tall = side * PIER_X, -0.48, 5.62, 0.66, 1.75
    outline = [(x - wide / 2, top - tall), (x, top - tall - 0.36), (x + wide / 2, top - tall), (x + wide / 2, top), (x - wide / 2, top)]
    relief(m, at, outline, y + 0.03, 0.03, "burgundy")
    line = [(a + (0.06 if a < x - 0.01 else -0.06 if a > x + 0.01 else 0), y - 0.015, b + (0.08 if a == x else 0)) for a, b in (outline[4], outline[0], outline[1], outline[2], outline[3])]
    m.tube([tuple((at @ place(p)).translation) for p in line], 0.022, "brass")
    relief(m, at, [(x - 0.12, top - 1.4), (x, top - 1.58), (x + 0.12, top - 1.4), (x, top - 1.22)], y, 0.02, "brass")
    m.tube([tuple((at @ place((x + a, y - 0.02, top + 0.03))).translation) for a in (-0.5, 0.5)], 0.04, "brass")
    for end in (-0.5, 0.5):
        m.lathe(tuple((at @ place((x + end, y - 0.02, top - 0.06))).translation), [(0.02, 0), (0.09, 0.05), (0.09, 0.13), (0.02, 0.18)], "brass", steps=12)
        m.tube([tuple((at @ place((x + end * 0.5, k, top + 0.03))).translation) for k in (-0.15, y - 0.02)], 0.022, "brass")


def wall_lantern(m, at, x, y, z, size):
    points = [(x, y, z + 0.5 * size), (x, y - 0.22, z + 0.62 * size), (x, y - 0.4, z + 0.55 * size), (x, y - 0.4, z + 0.4 * size)]
    m.tube([tuple((at @ place(p)).translation) for p in points], 0.026, "iron")
    slab(m, at, (x, y - 0.03, z + 0.4 * size), (0.14, 0.06, 0.4), "iron")
    lamp(m, at, (x, y - 0.4, z - 0.12 * size), size)


def side(m, at, sign, dressed):
    """One end of the main house, seen from its own side: windows, a round gable, a climber."""
    out = at @ place((0, DEEP / 2, 0), (0, 0, sign * math.pi / 2))
    slab(m, out, (0, -HALF + THICK / 2, TOP / 2), (DEEP, THICK, TOP), "stone")
    moulding(m, out, 0, DEEP, -HALF, 0, ((0.8, 0.14),), False)
    moulding(m, out, 0, DEEP, -HALF, STOREY - 0.1, ((0.16, 0.16), (0.14, 0.3)), False)
    moulding(m, out, 0, DEEP, -HALF, TOP - 0.55, ((0.2, 0.12), (0.2, 0.26), (0.15, 0.4)), False)
    r, z = DEEP / 2 + 0.06, TOP
    relief(m, out, half_circle(0, z, r - 0.38), -HALF, 0.02, "stone")
    rim(m, out, half_circle(0, z, r - 0.4), half_circle(0, z, r + 0.12), -HALF + 0.12, 0.34, "trim")
    lattice(m, out, 0, 5.6, 0.95, 1.7, -HALF)
    for end in (-1, 1):
        quoins(m, out, end * (DEEP / 2 - 0.3), -HALF, 0.8, STOREY - 0.1, 0.6)
        quoins(m, out, end * (DEEP / 2 - 0.28), -HALF, STOREY + 0.2, TOP - 0.55, 0.5)
    if dressed:
        lattice(m, out, -0.35, 1.45, 1.15, 2.0, -HALF)
        climber(m, out, [(1.55, 0.2), (1.35, 1.6), (1.6, 3.2), (1.3, 4.6), (1.2, 6.2), (0.9, 7.6)], 44, y=-HALF)
        climber(m, out, [(1.2, 4.1), (0.2, 4.4), (-0.9, 4.5)], 14, 0.2, y=-HALF)


def main_house(m, at):
    middle = [(MIDDLE_ARCH[0], MIDDLE_ARCH[1])]
    hole = [(SIDE_ARCH[0] + SIDE_ARCH[1], LOGGIA)]
    for x, r in ((SIDE_ARCH[0], SIDE_ARCH[1]), *middle, (-SIDE_ARCH[0], SIDE_ARCH[1])):
        hole += half_circle(x, SPRING, r, 12)
    hole.append((-SIDE_ARCH[0] - SIDE_ARCH[1], LOGGIA))
    outline = [(-HALF, 0), (HALF, 0), (HALF, TOP), (-HALF, TOP)]
    m.panel([outline, arch(0, DOOR["wide"], DOOR["spring"], LEVEL - 0.02), hole], THICK, "stone", turned(at, (0, THICK / 2, 0)))
    for sign in (-1, 1):
        x = sign * (HALF / 2 + 1.1)
        slab(m, at, (x, -0.08, 0.4), (HALF - 2.0, 0.16, 0.8), "trim")
        quoins(m, at, sign * PIER_X, 0, 0.8, STOREY - 0.1, 0.86)
        quoins(m, at, sign * PIER_X, 0, STOREY + 0.2, SPRING + 0.1, 0.72)
        block(m, at, (sign * PIER_X, -0.14, SPRING + 0.2), (1.0, 0.34, 0.2), "trim", 0.02)
        slab(m, at, (sign * PIER_X, -0.12, SPRING + 0.75), (0.8, 0.24, 0.9), "trim")
        block(m, at, (sign * PIER_X, -0.2, TOP - 0.42), (1.06, 0.5, 0.3), "trim", 0.02)
        block(m, at, (sign * PIER_X, -0.26, TOP - 0.12), (1.22, 0.76, 0.24), "trim", 0.02)
        wall_lantern(m, at, sign * 2.72, 0, 2.95, 1.45)
        banner(m, at, sign)
        pedestal(m, at, sign * plan.PEDESTAL[0], plan.PEDESTAL[1], LEVEL)
        urn(m, at, sign * plan.PEDESTAL[0], plan.PEDESTAL[1], LEVEL + 0.82, 1.15)
        side(m, at, sign, sign < 0)
        eave(m, turned(at, (sign * 3.68, 0, 0)), 1.4, -0.2, TOP + 0.08, 1.15)
    moulding(m, at, 0, 2 * HALF, 0, STOREY - 0.1, ((0.16, 0.16), (0.14, 0.3)))
    moulding(m, at, 0, 2 * HALF, 0, TOP - 0.55, ((0.2, 0.12), (0.2, 0.26), (0.15, 0.4)))
    loggia(m, at)
    entrance(m, at, 0, LEVEL, DOOR["wide"], DOOR["spring"], 1.0, 0.72)
    ladder(m, at, plan.CASINO_STEPS)
    carpet(m, at, plan.CASINO_STEPS, 0.92, 0.95)
    gable(m, at, TOP, 3.0, 0, 0.46, 17, 1.35)
    barrel(m, at, 2.88, TOP, 0.28, DEEP + 0.1, 0)
    for start, end in ((-HALF + 0.1, -2.72), (2.72, HALF - 0.1)):  # beside the front gable, not through it
        barrel(m, at, DEEP / 2 + 0.06, TOP, start, end, DEEP / 2, along="x")


def side_house(m, at):
    """The small entrance at the corner, turned to the street."""
    y = P_FRONT
    outline = [(-P_HALF, 0), (P_HALF, 0), (P_HALF, P_TOP), (-P_HALF, P_TOP)]
    m.panel([outline, arch(0, 1.9, P_LEVEL + 1.7, P_LEVEL - 0.02)], THICK, "stone", turned(at, (0, y + THICK / 2, 0)))
    middle = y + P_DEEP / 2
    for sign in (-1, 1):
        out = at @ place((0, middle, 0), (0, 0, sign * math.pi / 2))
        slab(m, out, (0, -P_HALF + THICK / 2, P_TOP / 2), (P_DEEP, THICK, P_TOP), "stone")
        moulding(m, out, 0, P_DEEP, -P_HALF, P_TOP - 0.35, ((0.17, 0.12), (0.18, 0.28)), False)
        moulding(m, out, 0, P_DEEP, -P_HALF, 0, ((0.7, 0.1),), False)
        lattice(m, out, 0, 1.35, 0.95, 1.7, -P_HALF)
        quoins(m, at, sign * (P_HALF - 0.28), y, 0.7, P_TOP - 0.35, 0.54)
        slab(m, at, (sign * (P_HALF - 0.4), y - 0.06, 0.35), (0.86, 0.12, 0.7), "trim")
        pedestal(m, at, sign * plan.SIDE_PEDESTAL[0], plan.SIDE_PEDESTAL[1], 0.3, 0.62, 0.6)
        urn(m, at, sign * plan.SIDE_PEDESTAL[0], plan.SIDE_PEDESTAL[1], 1.0, 0.95)
        wall_lantern(m, at, sign * 1.75, y - 0.18, 2.75, 1.0)
    moulding(m, at, 0, 2 * P_HALF, y, P_TOP - 0.35, ((0.17, 0.12), (0.18, 0.28)))
    entrance(m, at, y, P_LEVEL, 1.9, P_LEVEL + 1.7, 0.3, 0.42)
    steps = [(r, r, high) for r, high in plan.SIDE_STEPS]
    ladder(m, turned(at, (0, y, 0)), steps)
    carpet(m, turned(at, (0, y, 0)), steps, 0.7, 0.5)
    gable(m, at, P_TOP, P_HALF + 0.06, y, 0.36, 11, 0.95)
    barrel(m, at, P_HALF, P_TOP, y + 0.28, y + P_DEEP, 0)


def link(m):
    """The low wall between the two houses, with a window and pots before it."""
    (x0, z), (x1, _) = plan.CASINO_LINK
    at, wide = facing((x0 + x1) / 2, z, 0), x1 - x0
    slab(m, at, (0, 0.2, 1.95), (wide, 0.4, 3.9), "stone")
    moulding(m, at, 0, wide, 0, 3.7, ((0.14, 0.1), (0.14, 0.24)))
    moulding(m, at, 0, wide, 0, 0, ((0.7, 0.1),))
    climber(m, at, [(-0.9, 0.2), (-0.8, 1.8), (-0.5, 3.0), (0.4, 3.7)], 16, 0.25, y=0)


def build(m):
    at = facing(*plan.CASINO_DOOR, 0)
    main_house(m, at)
    side_house(m, facing(*plan.SIDE_DOOR, math.pi / 4))
    link(m)
    for x, z, size, plant in plan.CASINO_POTS:
        pot(m, facing(x, z, 0), 0, 0, size, plant)
