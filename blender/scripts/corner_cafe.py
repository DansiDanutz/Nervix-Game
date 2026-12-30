"""The A05 cafe as a standalone model, for approval before it enters the square.

    blender --background --factory-startup --python blender/scripts/corner_cafe.py -- <out.png> [samples] [front]

Opens and saves no .blend file. Writes the picture and prints the triangle count.
"""

import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from corner_kit import Model, arch, corner_materials, place  # noqa: E402

FRONT, BACK, HALF_W, WALL_H, WALL_T = -2.0, 2.2, 3.1, 3.5, 0.4
DOOR = (-1.85, 1.45, 1.75)   # x, width, spring height
COUNTER = (1.15, 3.0, 1.62)
DECK = 0.22
EAVE_X, EAVE_Y, EAVE_Z, RISE = 3.65, 2.75, 3.55, 1.75
CENTRE_Y = (FRONT + BACK) / 2


def walls(m):
    outline = [(-HALF_W, 0), (HALF_W, 0), (HALF_W, WALL_H), (-HALF_W, WALL_H)]
    m.panel([outline, arch(*DOOR, base=0.001), arch(*COUNTER, base=0.001)], WALL_T, "stone", place((0, FRONT + WALL_T / 2, DECK)))
    for side in (-1, 1):
        m.box((side * (HALF_W - WALL_T / 2), CENTRE_Y + WALL_T / 2, DECK + WALL_H / 2), (WALL_T, BACK - FRONT - WALL_T, WALL_H), "stone", bevel=0)
        for i in range(12):  # quoins, alternately long and short
            wide = 0.5 if i % 2 else 0.34
            m.box((side * (HALF_W - wide / 2 + 0.04), FRONT + 0.1, DECK + 0.15 + i * 0.29), (wide, 0.3, 0.275), "trim", bevel=0.03)
    m.box((0, BACK - WALL_T / 2, DECK + WALL_H / 2), (HALF_W * 2 - 0.8, WALL_T, WALL_H), "wood", bevel=0)
    m.box((0, CENTRE_Y, DECK + WALL_H - 0.05), (HALF_W * 2 - 0.1, BACK - FRONT - 0.1, 0.1), "wood", bevel=0)
    m.box((-0.75, CENTRE_Y + 0.4, DECK + 1.6), (0.15, 3.0, 3.2), "stone", bevel=0)


def voussoirs(m, x, width, spring, base, deep):
    r_in, r_out = width / 2, width / 2 + deep
    count = round(math.pi * r_out / 0.34)
    for i in range(count):
        a0, a1 = (math.pi * (i + g) / count for g in (0.1, 0.9))
        stone = [(r * math.cos(a), r * math.sin(a)) for r, a in ((r_in, a0), (r_out - 0.02, a0), (r_out - 0.02, (a0 + a1) / 2), (r_out - 0.02, a1), (r_in, a1), (r_in, (a0 + a1) / 2))]
        m.panel([stone], 0.32 + m.random.uniform(-0.02, 0.02), "trim", place((x, FRONT + 0.05, DECK + spring)), bevel=0.02)
    courses = max(1, round((spring - base) / 0.32))
    high = (spring - base) / courses
    for side in (-1, 1):
        for i in range(courses):
            m.box((x + side * (width / 2 + deep / 2), FRONT + 0.05, DECK + base + high * (i + 0.5)), (deep, 0.34, high - 0.02), "trim", bevel=0.03)


def tile(m, matrix, kind, length=0.46, radius=0.125):
    """One barrel tile: a half pipe, wider at its lower end."""
    import bmesh
    from corner_kit import to_mesh
    bm = bmesh.new()
    rows = []
    for y, r in ((0, radius), (length, radius * 0.8)):
        rows.append([[bm.verts.new((rr * math.cos(a), y, rr * math.sin(a))) for a in (math.pi * i / 8 for i in range(9))] for rr in (r, r - 0.03)])
    (o0, i0), (o1, i1) = rows
    for i in range(8):
        for quad in ((o0[i], o0[i + 1], o1[i + 1], o1[i]), (i0[i], i1[i], i1[i + 1], i0[i + 1]), (o0[i], i0[i], i0[i + 1], o0[i + 1])):
            bm.faces.new(quad)
    return m.add(to_mesh(bm), kind, matrix, smooth=True)


def roof(m):
    """A hipped roof: four faces of barrel tiles, each course cut at the hips, and ridge tiles over the hips."""
    z0 = DECK + EAVE_Z
    ridge = EAVE_X - EAVE_Y
    corners = [(-EAVE_X, -EAVE_Y), (EAVE_X, -EAVE_Y), (EAVE_X, EAVE_Y), (-EAVE_X, EAVE_Y)]
    tops = [(-ridge, 0), (ridge, 0), (ridge, 0), (-ridge, 0)]
    mesh = bpy.data.meshes.new("deck")
    verts = [(x, y + CENTRE_Y, z0 - 0.03) for x, y in corners] + [(-ridge, CENTRE_Y, z0 + RISE - 0.03), (ridge, CENTRE_Y, z0 + RISE - 0.03)]
    mesh.from_pydata(verts, [], [(0, 1, 5, 4), (1, 2, 5), (2, 3, 4, 5), (3, 0, 4), (3, 2, 1, 0)])
    m.add(mesh, "tile_c")
    slope = math.atan2(RISE, EAVE_Y)
    run = math.hypot(RISE, EAVE_Y)
    for turn, half in ((0, EAVE_X), (math.pi / 2, EAVE_Y), (math.pi, EAVE_X), (-math.pi / 2, EAVE_Y)):
        depth = EAVE_Y if half == EAVE_X else EAVE_X - ridge
        face = Matrix.Translation((0, CENTRE_Y, z0)) @ Matrix.Rotation(turn, 4, "Z")
        out = EAVE_Y if half == EAVE_X else EAVE_X
        columns = round(half * 2 / 0.27)
        for c in range(columns):
            x = -half + (c + 0.5) * 2 * half / columns
            limit = min(1.0, (half - abs(x)) / depth)  # where this column meets the hip
            for row in range(math.ceil(limit * run / 0.36)):
                s = row * 0.36
                jitter = m.random.uniform
                at = Matrix.Translation((x, -out + s * math.cos(slope) - 0.04, s * math.sin(slope) + 0.035 + jitter(-0.008, 0.012)))
                tilt = Matrix.Rotation(slope - 0.06 + jitter(-0.02, 0.02), 4, "X") @ Matrix.Rotation(jitter(-0.03, 0.03), 4, "Z")
                tile(m, face @ at @ tilt, m.random.choice(("tile_a", "tile_a", "tile_b", "tile_c")))
    for (cx, cy), (tx, ty) in zip(corners, tops):
        low, high = Vector((cx, cy + CENTRE_Y, z0 + 0.12)), Vector((tx, ty + CENTRE_Y, z0 + RISE + 0.12))
        along = high - low
        steps = round(along.length / 0.38)
        turn = along.to_track_quat("Y", "Z").to_matrix().to_4x4()
        for i in range(steps):
            tile(m, Matrix.Translation(low + along * (i / steps)) @ turn, m.random.choice(("tile_a", "tile_b")), 0.5, 0.16)
    for i in range(13):  # teal rafter ends under the front eave
        m.box((-3.3 + i * 0.55, FRONT - 0.3, z0 - 0.16), (0.16, 0.75, 0.2), "teal", bevel=0.03)
    for side in (-1, 1):
        for i in range(8):
            m.box((side * (HALF_W + 0.22), FRONT + 0.2 + i * 0.55, z0 - 0.16), (0.6, 0.16, 0.2), "teal", bevel=0.03)
    m.box((0, -EAVE_Y + CENTRE_Y + 0.04, z0 - 0.03), (EAVE_X * 2, 0.09, 0.13), "teal")


def cupola(m):
    base = (0, CENTRE_Y, DECK + EAVE_Z + RISE - 0.45)
    m.lathe(base, [(0.86, 0), (0.86, 0.4), (0.92, 0.42), (0.92, 0.52), (0.6, 0.52)], "trim", steps=40)
    top = Vector(base) + Vector((0, 0, 0.5))
    for i in range(8):
        a = math.pi / 8 + i * math.pi / 4
        m.box(top + Vector((0.66 * math.cos(a), 0.66 * math.sin(a), 0.32)), (0.2, 0.26, 0.64), "trim", (0, 0, a), 0.03)
        b = a + math.pi / 8
        head = [(-0.3, 0.42), (-0.3, 0.72), (0.3, 0.72), (0.3, 0.42), *[(0.2 * math.cos(t), 0.36 + 0.2 * math.sin(t)) for t in (math.pi * k / 10 for k in range(11))]]
        m.panel([head], 0.2, "trim", place(top + Vector((0.63 * math.cos(b), 0.63 * math.sin(b), 0)), (0, 0, b + math.pi / 2)))
    m.lathe(top + Vector((0, 0, 0.7)), [(0.84, 0), (0.86, 0.08), (0.78, 0.12), (0.5, 0.12)], "trim", steps=40)
    dome = [(0.88 * math.cos(t), 0.62 * math.sin(t)) for t in (math.pi / 2 * k / 10 for k in range(11))]
    m.lathe(top + Vector((0, 0, 0.8)), [(max(r, 0.01), z) for r, z in dome], "tile_a", steps=40)
    for i in range(12):
        a = 2 * math.pi * i / 12
        m.tube([top + Vector((r * 1.01 * math.cos(a), r * 1.01 * math.sin(a), 0.8 + z * 1.01)) for r, z in dome], 0.035, "tile_b")
    m.lathe(top + Vector((0, 0, 1.4)), [(0.14, 0), (0.1, 0.06), (0.05, 0.1), (0.05, 0.14), (0.12, 0.18), (0.16, 0.27), (0.12, 0.37), (0.03, 0.42), (0.02, 0.5), (0.005, 0.54)], "brass")


def lantern(m, at, size=1.0):
    x, y, z = at
    m.lathe((x, y, z), [(0.08, 0), (0.12, 0.03), (0.16, 0.36), (0.02, 0.38)], "glow", steps=6, scale=size)
    m.lathe((x, y, z + 0.36 * size), [(0.21, 0), (0.19, 0.04), (0.08, 0.14), (0.03, 0.2), (0.01, 0.25)], "iron", steps=6, scale=size)
    m.lathe((x, y, z - 0.05 * size), [(0.02, -0.05), (0.11, 0), (0.12, 0.05)], "iron", steps=6, scale=size)
    for i in range(6):
        a = math.pi / 3 * i
        m.tube([(x + r * size * math.cos(a), y + r * size * math.sin(a), z + h * size) for r, h in ((0.125, 0), (0.17, 0.37))], 0.012 * size, "iron")
    lamp = bpy.data.lights.new("lantern", "POINT")
    lamp.energy, lamp.color, lamp.shadow_soft_size = 28 * size, (1, 0.55, 0.22), 0.12
    m.add(lamp, None, place((x, y - 0.24 * size, z + 0.15 * size)))


def door(m):
    x, width, spring = DOOR
    leaf = arch(width / 2, width - 0.06, spring)
    hinge = place((x - width / 2 + 0.03, FRONT + 0.3, DECK), (0, 0, -1.15))
    m.panel([leaf], 0.09, "wood", hinge, 0.01)
    for i in range(1, 5):
        m.box(hinge @ Vector((width * i / 5, -0.05, spring * 0.52)), (0.015, 0.02, spring * 0.98), "dark", (0, 0, -1.15), 0)
    for z in (0.2, 1.7):
        m.box(hinge @ Vector((width / 2, -0.055, z)), (width - 0.14, 0.03, 0.2 if z < 1 else 0.07), "brass", (0, 0, -1.15), 0.01)
    ring = [hinge @ Vector((width * 0.72 + 0.1 * math.cos(a), -0.09, 1.02 + 0.13 * math.sin(a))) for a in (2 * math.pi * i / 20 for i in range(20))]
    m.tube(ring, 0.018, "brass", True)
    m.box((x, -0.6, DECK + 0.01), (0.95, 2.2, 0.02), "teal", bevel=0)


def jar(m, at, size, kind):
    shape = [(0.05, 0), (0.09, 0.03), (0.11, 0.1), (0.09, 0.18), (0.055, 0.21), (0.07, 0.24), (0.03, 0.27), (0.02, 0.3)]
    m.lathe(at, shape, kind, steps=14, scale=size)


def counter(m):
    x, width, _ = COUNTER
    m.box((x, FRONT + 0.12, DECK + 0.5), (width - 0.02, 0.2, 1.0), "teal")
    for i in range(13):
        m.box((x - width / 2 + 0.12 + i * 0.23, FRONT + 0.005, DECK + 0.5), (0.02, 0.03, 0.8), "dark", bevel=0)
    m.box((x, FRONT - 0.02, DECK + 1.0), (width - 0.02, 0.62, 0.09), "wood")
    back = FRONT + 1.5
    m.box((x, back + 0.2, DECK + 1.6), (3.4, 0.08, 3.2), "wood", bevel=0)
    for z in (1.15, 1.72, 2.28, 2.8):
        m.box((x, back, DECK + z), (3.3, 0.34, 0.05), "wood", bevel=0.01)
        for i in range(11):
            if m.random.random() < 0.88:
                jar(m, (x - 1.5 + i * 0.3, back - 0.03, DECK + z + 0.025), m.random.uniform(0.95, 1.4), m.random.choice(("glaze", "glaze", "clay", "cream", "brass")))
    for px in (x - 1.62, x, x + 1.62):
        m.box((px, back, DECK + 1.6), (0.09, 0.38, 3.1), "wood", bevel=0.01)
    top = DECK + 1.045
    for px, tiers in ((0.72, 1), (1.62, 2)):
        for t in range(tiers):
            z = top + t * 0.3
            m.lathe((px + 0.35, FRONT - 0.05, z), [(0.05, 0), (0.05, 0.05), (0.27, 0.06), (0.27, 0.08), (0.02, 0.08)], "brass")
            for i in range(8):
                a = i * 0.9
                m.lathe((px + 0.35 + 0.15 * math.cos(a), FRONT - 0.05 + 0.15 * math.sin(a), z + 0.08), [(0.05, 0), (0.075, 0.03), (0.055, 0.075), (0.01, 0.09)], "bread", steps=10)
        cloche = [(0.24 * math.cos(t), 0.3 * math.sin(t)) for t in (math.pi / 2 * k / 9 for k in range(10))]
        m.lathe((px + 0.35, FRONT - 0.05, top + (tiers - 1) * 0.3 + 0.08), [(max(r, 0.01), z) for r, z in cloche], "glass")
        m.lathe((px + 0.35, FRONT - 0.05, top + (tiers - 1) * 0.3 + 0.38), [(0.01, 0), (0.03, 0.02), (0.01, 0.045)], "brass", steps=10)
    for px, size, kind in ((-0.1, 1.5, "glaze"), (0.2, 1.1, "glaze"), (0.48, 1.3, "brass")):
        jar(m, (px, FRONT - 0.05, top), size, kind)
    for px in (0.45, 1.85):
        m.tube([(px, FRONT + 0.6, DECK + 3.4), (px, FRONT + 0.6, DECK + 2.6)], 0.012, "iron")
        lantern(m, (px, FRONT + 0.6, DECK + 2.18), 1.1)
    m.tube([(DOOR[0], 0, DECK + 3.4), (DOOR[0], 0, DECK + 2.5)], 0.012, "iron")
    lantern(m, (DOOR[0], 0, DECK + 2.1), 1.0)


def awning(m):
    x, width = COUNTER[0], 3.3
    high, low, reach = DECK + 3.08, DECK + 2.42, 1.35
    scallops, per = 13, 6
    columns = scallops * per
    verts, faces = [], []
    for i in range(columns + 1):
        px = x - width / 2 + width * i / columns
        for k in range(9):
            t = k / 8
            verts.append((px, FRONT - 0.03 - reach * t, high - (high - low) * t ** 1.25))
        drop = 0.12 + 0.12 * abs(math.sin(math.pi * i / per))
        verts.append((px, FRONT - 0.05 - reach, low - drop))
    for i in range(columns):
        for k in range(9):
            a = i * 10 + k
            faces.append((a, a + 1, a + 11, a + 10))
    mesh = bpy.data.meshes.new("awning")
    mesh.from_pydata(verts, [], faces)
    cloth = m.add(mesh, "teal", smooth=True)
    cloth.modifiers.new("cloth", "SOLIDIFY").thickness = 0.025
    m.tube([verts[i * 10 + 9] for i in range(columns + 1)], 0.017, "cream")
    m.tube([(x - width / 2 - 0.08, FRONT - reach, low), (x + width / 2 + 0.08, FRONT - reach, low)], 0.03, "wood")
    for side in (-1, 1):
        px = x + side * (width / 2 + 0.06)
        m.lathe((px, FRONT - reach, low - 0.09), [(0.02, 0), (0.08, 0.04), (0.095, 0.09), (0.08, 0.14), (0.02, 0.18)], "brass")
        m.tube([(px, FRONT - 0.05, low - 0.5), (px, FRONT - 0.5, low - 0.32), (px, FRONT - reach, low)], 0.024, "iron")


def sign(m):
    at = Vector((0.95, FRONT - 0.95, DECK + 3.55))
    m.tube([(at.x, FRONT, at.z + 0.62), (at.x, FRONT - 1.35, at.z + 0.62)], 0.035, "iron")
    m.tube([(at.x, FRONT, at.z + 0.05), (at.x, FRONT - 0.35, at.z + 0.2), (at.x, FRONT - 0.7, at.z + 0.6)], 0.024, "iron")
    oval = [(0.62 * math.cos(a) * (1 - 0.05 * math.cos(4 * a)), 0.47 * math.sin(a) * (1 - 0.05 * math.cos(4 * a))) for a in (2 * math.pi * i / 48 for i in range(48))]
    m.panel([oval], 0.1, "wood", place(at), 0.015)
    m.tube([at + Vector((px, -0.05, z)) for px, z in oval], 0.035, "cane", True)
    for side in (-0.28, 0.28):
        m.tube([at + Vector((side, 0, 0.42)), at + Vector((side, 0, 0.62))], 0.015, "iron")
    cup = at + Vector((-0.04, -0.09, 0))
    m.panel([[(-0.24, 0.08), (0.24, 0.08), (0.2, -0.1), (0.09, -0.2), (-0.09, -0.2), (-0.2, -0.1)]], 0.07, "cream", place(cup), 0.02)
    m.panel([[(-0.32, -0.22), (0.32, -0.22), (0.2, -0.28), (-0.2, -0.28)]], 0.07, "cream", place(cup), 0.015)
    m.tube([cup + Vector((0.24 + 0.1 * math.sin(a), 0, -0.02 + 0.08 * math.cos(a))) for a in (math.pi * i / 10 for i in range(11))], 0.022, "cream")
    for dx in (-0.09, 0.0, 0.09):
        m.tube([cup + Vector((dx + 0.025 * math.sin(t * 6), 0, 0.13 + t * 0.2)) for t in (i / 10 for i in range(11))], 0.014, "cream")


def leaves(m, points, spread, kinds, size):
    """Leaves share two meshes, so thousands cost little."""
    for kind in kinds:
        key = f"leaf_{kind}"
        if key not in bpy.data.meshes:
            mesh = bpy.data.meshes.new(key)
            mesh.from_pydata([(0, 0, 0), (0.42, 0.35, 0.08), (0.36, 0.7, 0.06), (0, 1, -0.08), (-0.36, 0.7, 0.06), (-0.42, 0.35, 0.08), (0, 0.5, -0.03)], [],
                             [(0, 1, 6), (1, 2, 6), (2, 3, 6), (3, 4, 6), (4, 5, 6), (5, 0, 6)])
            mesh.materials.append(m.materials[kind])
    r = m.random
    for p in points:
        at = Vector(p) + Vector([r.gauss(0, spread) for _ in range(3)])
        s = size * r.uniform(0.7, 1.3)
        m.add(bpy.data.meshes[f"leaf_{r.choice(kinds)}"], None, place(at, (r.uniform(-2.4, -0.7), r.uniform(-0.6, 0.6), r.uniform(-1.3, 1.3))) @ Matrix.Scale(s, 4), smooth=True)


def vine(m):
    r = m.random
    eave = DECK + EAVE_Z - 0.12
    front = [(-3.4 + r.random() * 3.3, FRONT - 0.32, eave - abs(r.gauss(0, 0.12))) for _ in range(620)]
    strands = []
    for x, drop, count in ((-3.35, 2.2, 230), (-3.05, 1.3, 130), (-2.75, 0.8, 80), (-0.55, 1.0, 100), (-0.3, 0.6, 60), (3.25, 1.7, 160)):
        path = [(x + 0.06 * math.sin(t * 9), FRONT - 0.2, eave - t * drop) for t in (k / 12 for k in range(13))]
        m.tube(path, 0.012, "wood")
        strands += [(x + 0.06 * math.sin(t * 9), FRONT - 0.22, eave - t * drop) for t in (r.random() for _ in range(count))]
    side = [(-HALF_W - 0.2, FRONT + r.random() * 3.2, eave - abs(r.gauss(0, 0.45))) for _ in range(420)]
    leaves(m, front + strands + side, 0.07, ("leaf_a", "leaf_b"), 0.15)


def tree(m, x, y, base):
    m.lathe((x, y, base), [(0.2, 0), (0.25, 0.04), (0.35, 0.25), (0.36, 0.38), (0.27, 0.54), (0.3, 0.58), (0.33, 0.62), (0.27, 0.64), (0.25, 0.58), (0.02, 0.57)], "clay", steps=32)
    r = m.random
    tips = []
    for i in range(11):
        a, lean = i * 2.4, r.uniform(0.15, 0.42)
        tip = Vector((x + lean * math.cos(a), y + lean * math.sin(a), base + r.uniform(1.05, 1.55)))
        start = Vector((x, y, base + 0.55))
        m.tube([start, start.lerp(tip, 0.5) + Vector((0, 0, 0.08)), tip], 0.013, "wood")
        tips += [start.lerp(tip, t) for t in (r.uniform(0.35, 1.05) for _ in range(42))]
    leaves(m, tips, 0.055, ("olive",), 0.12)


def chair(m, x, y, facing):
    base = place((x, y, DECK), (0, 0, facing))
    def path(points, radius=0.022, kind="cane"):
        m.tube([base @ Vector(p) for p in points], radius, kind)
    for sx in (-0.21, 0.21):
        path([(sx * 1.1, -0.23, 0), (sx, -0.2, 0.44)], 0.024)
        path([(sx * 1.1, 0.25, 0), (sx, 0.2, 0.44), (sx * 1.05, 0.27, 0.7)], 0.024)
        path([(sx * 1.05, 0.26, 0.68), (sx * 1.4, 0.05, 0.7), (sx * 1.3, -0.2, 0.66), (sx, -0.2, 0.44)])
        path([(sx * 1.05, -0.21, 0.17), (sx * 1.05, 0.22, 0.17)], 0.014)
    path([(-0.22, -0.21, 0.24), (0.22, -0.21, 0.24)], 0.014)
    hoop = [(0.27 * math.cos(a), 0.27 + 0.03 * math.sin(a), 0.68 + 0.27 * math.sin(a)) for a in (math.pi * i / 14 for i in range(15))]
    path(hoop, 0.028)
    for i in range(1, 14):
        px = -0.24 + i * 0.48 / 14
        path([(px, 0.25, 0.47), (px * 1.02, 0.29, 0.68 + 0.26 * math.sqrt(max(0, 1 - (px / 0.27) ** 2)))], 0.006)
    m.lathe(base @ Vector((0, 0, 0.42)), [(0.25, 0), (0.28, 0.02), (0.28, 0.05), (0.2, 0.06)], "cane")
    m.lathe(base @ Vector((0, 0, 0.47)), [(0.22, 0), (0.265, 0.03), (0.265, 0.06), (0.2, 0.1), (0.02, 0.11)], "teal")
    m.box(base @ Vector((0, 0.2, 0.7)), (0.32, 0.09, 0.28), "teal", (-0.15, 0, facing), 0.04)


def table(m, x, y):
    m.lathe((x, y, DECK), [(0.27, 0), (0.28, 0.04), (0.16, 0.09), (0.07, 0.13)], "brass", steps=32)
    m.lathe((x, y, DECK + 0.13), [(0.06, 0), (0.09, 0.08), (0.055, 0.2), (0.085, 0.36), (0.05, 0.48), (0.12, 0.56)], "wood")
    m.lathe((x, y, DECK + 0.69), [(0.5, 0), (0.54, 0.015), (0.54, 0.05), (0.5, 0.065)], "wood", steps=48)
    top = DECK + 0.755
    m.lathe((x, y, top), [(0.05, 0), (0.04, 0.03), (0.085, 0.1), (0.08, 0.15), (0.04, 0.2), (0.065, 0.25)], "brass")
    r = m.random
    for _ in range(13):
        a, lean = r.uniform(0, 6.28), r.uniform(0.02, 0.13)
        tip = (x + lean * math.cos(a), y + lean * math.sin(a), top + r.uniform(0.42, 0.54))
        m.tube([(x, y, top + 0.22), tip], 0.005, "leaf_a")
        for k in range(7):
            m.lathe((tip[0] + r.gauss(0, 0.008), tip[1] + r.gauss(0, 0.008), tip[2] - 0.08 + k * 0.022), [(0.006, 0), (0.017, 0.01), (0.006, 0.024)], "lavender", steps=6)
    for side in (-0.31, 0.31):
        m.lathe((x + side, y - 0.1, top), [(0.05, 0), (0.1, 0.012), (0.03, 0.014)], "cream")
        m.lathe((x + side, y - 0.1, top + 0.014), [(0.03, 0), (0.05, 0.03), (0.062, 0.075), (0.054, 0.075), (0.04, 0.03), (0.01, 0.02)], "cream")


def deck(m):
    centre = (0.1, -1.0)
    radius_x, radius_y = 5.0, 3.9
    ring = lambda k: [(centre[0] + radius_x * k * math.cos(a), centre[1] + radius_y * k * math.sin(a)) for a in (2 * math.pi * i / 96 for i in range(96))]
    floor = ring(0.93)
    mesh = bpy.data.meshes.new("floor")
    mesh.from_pydata([(x, y, DECK) for x, y in floor], [], [tuple(range(96))])
    m.add(mesh, "paving")
    stones = 44
    for i in range(stones):
        verts = []
        for a in (2 * math.pi * (i + g) / stones for g in (0.015, 0.5, 0.985)):
            for k in (0.92, 1.0):
                verts.append((centre[0] + radius_x * k * math.cos(a), centre[1] + radius_y * k * math.sin(a)))
        low = [(x, y, 0) for x, y in verts]
        high = [(x, y, DECK + 0.015) for x, y in verts]
        part = bpy.data.meshes.new("kerb")
        q = lambda a, b, c, d: (a, b, c, d)
        part.from_pydata(low + high, [], [q(6, 7, 9, 8), q(8, 9, 11, 10), q(1, 3, 9, 7), q(3, 5, 11, 9), q(0, 6, 8, 2), q(2, 8, 10, 4), q(0, 1, 7, 6), q(4, 10, 11, 5)])
        m.add(part, "kerb", bevel=0.025)


def build(m=None):
    m = m or Model("corner_cafe", corner_materials())
    deck(m)
    walls(m)
    voussoirs(m, *DOOR, 0, 0.3)
    voussoirs(m, *COUNTER, 0, 0.3)
    roof(m)
    cupola(m)
    door(m)
    counter(m)
    awning(m)
    sign(m)
    vine(m)
    m.tube([(-0.68, FRONT, DECK + 2.35), (-0.68, FRONT - 0.3, DECK + 2.4), (-0.68, FRONT - 0.3, DECK + 2.25)], 0.02, "iron")
    lantern(m, (-0.68, FRONT - 0.3, DECK + 1.72), 1.35)
    for x, y in ((0.35, -3.35), (2.95, -2.95)):
        table(m, x, y)
        chair(m, x - 0.82, y - 0.05, math.pi / 2 - 0.25)
        chair(m, x + 0.82, y - 0.05, -math.pi / 2 + 0.25)
    tree(m, -3.55, -2.35, DECK)
    tree(m, 3.75, -1.95, DECK)
    return m


def light_and_camera(front):
    scene = bpy.context.scene
    world = bpy.data.worlds.new("corner")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.95, 0.83, 0.68, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.85
    scene.world = world
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy, sun.color, sun.angle = 6.5, (1.0, 0.76, 0.48), 0.06
    lamp = bpy.data.objects.new("sun", sun)
    lamp.rotation_euler = Vector((0.75, 0.6, -0.8)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(lamp)
    ground = bpy.data.meshes.new("ground")
    ground.from_pydata([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [], [(0, 1, 2, 3)])
    ground.materials.append(bpy.data.materials["corner_cream"])
    scene.collection.objects.link(bpy.data.objects.new("ground", ground))
    camera = bpy.data.cameras.new("camera")
    camera.lens = 42
    eye = bpy.data.objects.new("camera", camera)
    eye.location = (0, -16, 3.2) if front else (-6.9, -14.6, 3.6)
    eye.rotation_euler = (Vector((0.1, -0.8, 3.15)) - eye.location).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(eye)
    scene.camera = eye


def triangles():
    graph = bpy.context.evaluated_depsgraph_get()
    total = 0
    for item in graph.object_instances:
        if item.object.type in {"MESH", "CURVE"}:
            mesh = item.object.to_mesh()
            if mesh:
                total += sum(len(p.vertices) - 2 for p in mesh.polygons)
                item.object.to_mesh_clear()
    return total


def main(out, samples, front):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build()
    light_and_camera(front)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type == "METAL"
    scene.cycles.device, scene.cycles.samples, scene.cycles.use_denoising = "GPU", samples, True
    scene.render.resolution_x, scene.render.resolution_y = 1536, 1024
    scene.view_settings.view_transform, scene.view_settings.look = "AgX", "AgX - Punchy"
    scene.render.filepath = os.path.abspath(out)
    print(f"corner_cafe triangles={triangles()} objects={len(bpy.data.objects)}")
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:]
    main(argv[0], int(argv[1]) if len(argv) > 1 else 64, "front" in argv[2:])
