"""Shapes shared by the round square's houses, walls and gardens. Local frames: front at -y, z up, metres."""

import math

import bpy

import corner_cafe
import corner_roof
import square_plan as plan
from corner_kit import place

ROOF_SHEET = (6 * 0.27, 6 * 0.36)  # metres one painted tile sheet covers
ARC_STEPS = 10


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


def solid(m, matrix, verts, faces, kind):
    mesh = bpy.data.meshes.new("part")
    mesh.from_pydata(verts, [], faces)
    return m.add(mesh, kind, matrix)


def slab(m, matrix, at, size, kind):
    """A block fixed to a wall behind it: no back face, which nobody can see."""
    (x, y, z), (w, d, h) = at, (s / 2 for s in size)
    verts = [(x + a * w, y + b * d, z + c * h) for c in (-1, 1) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    return solid(m, matrix, verts, [(0, 1, 5, 4), (1, 2, 6, 5), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)], kind)


def arc(x, wide, spring, base=0.0, grow=0.0):
    """corner_kit.arch in fewer steps, for openings a few metres off."""
    r = wide / 2 + grow
    return [(x + r, base), *((x + r * math.cos(a), spring + r * math.sin(a)) for a in (math.pi * i / ARC_STEPS for i in range(ARC_STEPS + 1))), (x - r, base)]


def relief(m, matrix, outline, y, deep, kind):
    """A flat shape standing `deep` proud of the wall at `y`, without its hidden back."""
    n = len(outline)
    verts = [(a, y - deep, b) for a, b in outline] + [(a, y, b) for a, b in outline]
    return solid(m, matrix, verts, [tuple(range(n)), *((n + i, n + (i + 1) % n, (i + 1) % n, i) for i in range(n))], kind)


def frame(m, matrix, opening, y, deep, border, kind):
    """A raised border round an arched opening (x, wide, spring, base)."""
    return rim(m, matrix, arc(*opening), arc(*opening, border), y, deep, kind)


def rim(m, matrix, inner, outer, y, deep, kind):
    """A raised band between two lines, both drawn from the right over the top to the left."""
    n = len(inner)
    verts = [(a, y - out, b) for line, out in ((inner, deep), (outer, deep), (inner, 0), (outer, 0)) for a, b in line]
    faces = [face for i in range(n - 1) for face in ((n + i, n + i + 1, i + 1, i), (3 * n + i, 3 * n + i + 1, n + i + 1, n + i), (i, i + 1, 2 * n + i + 1, 2 * n + i))]
    return solid(m, matrix, verts, faces, kind)


def eave(m, matrix, wide, y, z, slope):
    count = round(wide / 0.27)
    for i in range(count):
        corner_roof.tile(m, matrix @ place((-wide / 2 + (i + 0.5) * wide / count, y, z), (slope, 0, 0)), "tile_b")


def lamp(m, matrix, at, size=1.3):
    x, y, z = matrix @ place(at).translation
    corner_cafe.lantern(m, (x, y, z), size)
