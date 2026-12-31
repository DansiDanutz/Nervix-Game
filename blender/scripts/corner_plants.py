"""Plants for the cafe corner: leaf vines and trees for the look test, painted cut-out branches for the lite build."""

import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from corner_kit import place  # noqa: E402
from corner_roof import DECK, EAVE_Z, FRONT, HALF_W  # noqa: E402

def leaves(m, points, spread, kinds, size):
    """Leaves share two meshes, so thousands cost little."""
    for kind in kinds:
        key = f"leaf_{kind}"
        if key not in bpy.data.meshes:
            mesh = bpy.data.meshes.new(key)
            rim = [(0, 0, 0), (0.42, 0.35, 0.08), (0.36, 0.7, 0.06), (0, 1, -0.08), (-0.36, 0.7, 0.06), (-0.42, 0.35, 0.08)]
            if m.lite:
                mesh.from_pydata(rim, [], [(0, 1, 2), (0, 2, 3), (0, 3, 4), (0, 4, 5)])
            else:
                mesh.from_pydata([*rim, (0, 0.5, -0.03)], [], [(0, 1, 6), (1, 2, 6), (2, 3, 6), (3, 4, 6), (4, 5, 6), (5, 0, 6)])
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


# each branch's box in its sheet: left, bottom, right, top
OLIVE = ((0.01, 0.19, 0.345, 0.91), (0.305, 0.13, 0.60, 0.95), (0.60, 0.22, 0.99, 0.84))
BOUGAINVILLEA = ((0.015, 0.07, 0.335, 0.94), (0.31, 0.055, 0.665, 0.97), (0.615, 0.10, 0.99, 0.84))


def bunch(m, kind, boxes, at, count, heights):
    """Painted branches fanned round one stem: upright in the middle, leaning out at the rim."""
    r = m.random
    for i in range(count):
        lean = 0.12 if i < count // 3 else r.uniform(0.35, 0.75)
        turn = i * 2.4 + r.uniform(-0.3, 0.3)
        m.card(kind, boxes[i % len(boxes)], place(at) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(-lean, 4, "X"), r.uniform(*heights))


CYPRESS = ((0.12, 0.0), (0.42, 0.5), (0.60, 1.5), (0.62, 2.6), (0.48, 4.0), (0.25, 5.4), (0.0, 6.7))  # radius, height


def cypress(m, x, y, high, tufts=430):
    """A dark core under upswept tufts, so the outline is feathered and no two trees match."""
    r, size = random.Random(round(x * 100 + y)), high / 6.4
    core = [(radius * r.uniform(0.86, 1.08), z) for radius, z in CYPRESS]
    m.lathe((x, y, 0), core, "cypress", steps=18, scale=size)
    verts, faces, normals = [], [], []
    for i in range(tufts):
        z = 0.2 + 6.0 * (i / tufts) ** 0.85
        low, up = next(pair for pair in zip(CYPRESS, CYPRESS[1:]) if pair[1][1] >= z)
        radius = low[0] + (up[0] - low[0]) * (z - low[1]) / (up[1] - low[1])
        turn = i * 2.39996 + r.uniform(-0.3, 0.3)
        out, side = Vector((math.cos(turn), math.sin(turn), 0)), Vector((-math.sin(turn), math.cos(turn), 0))
        length, half = r.uniform(0.45, 0.85) * (1 - z / 14), r.uniform(0.05, 0.09) * (1 - z / 14)
        root, start = out * radius * 0.88 + Vector((0, 0, z)), len(verts)
        for along, across, away in ((0, -half, 0.05), (0, half, 0.05), (1, r.uniform(-0.05, 0.05), r.uniform(0.02, 0.14) * (1 - z / 7))):
            verts.append((root + side * across + out * away + Vector((0, 0, along * length))) * size)
            normals.append((out + side * across * 3 + Vector((0, 0, 0.25))).normalized())
        faces.append((start, start + 1, start + 2))
    mesh = bpy.data.meshes.new("cypress")
    mesh.from_pydata(verts, [], faces)
    mesh.normals_split_custom_set_from_vertices(normals)
    m.add(mesh, "cypress_tip", place((x, y, 0)), smooth=True)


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
    if not m.lite:
        leaves(m, tips, 0.055, ("olive",), 0.12)
        return
    bunch(m, "olive_branch", OLIVE, (x, y, base + 0.5), 16, (0.85, 1.25))


def flowers(m, x, y, base, spread):
    if m.lite:
        bunch(m, "bougainvillea", BOUGAINVILLEA, (x, y, base - 0.16), 18, (spread * 1.9, spread * 2.5))
        return
    r = m.random
    cloud = lambda n, grow: [(x + spread * grow * math.sin(p) * math.cos(a), y + spread * grow * math.sin(p) * math.sin(a), base + spread * 0.95 * grow * math.cos(p))
                             for p, a in ((math.acos(r.uniform(-0.1, 1)), r.uniform(0, 6.283)) for _ in range(n))]
    leaves(m, cloud(170, 0.85), 0.04, ("leaf_a", "leaf_b"), 0.13)
    leaves(m, cloud(330, 1.0), 0.05, ("blossom",), 0.085)
