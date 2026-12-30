"""The cafe's barrel-tile roof: every tile is modelled; the lite build paints each one from the N03 picture."""

import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

FRONT, BACK, HALF_W, DECK = -2.0, 2.2, 3.1, 0.22  # the house under the roof
CENTRE_Y = (FRONT + BACK) / 2
EAVE_X, EAVE_Y, EAVE_Z, RISE = 3.65, 2.75, 3.55, 1.75


def tile(m, matrix, kind, length=0.46, radius=0.125):
    """One barrel tile: a half pipe, wider at its lower end."""
    import bmesh
    from corner_kit import to_mesh
    bm = bmesh.new()
    if m.lite:  # the top and the front lip; the rest is never seen
        arc = [(math.cos(a), math.sin(a)) for a in (math.pi * i / 6 for i in range(7))]
        front, back, lip, under = ([bm.verts.new((r * c, y, r * s)) for c, s in arc] for r, y in ((radius, 0), (radius * 0.8, length), (radius, 0), (radius - 0.03, 0)))
        for i in range(6):
            bm.faces.new((front[i], front[i + 1], back[i + 1], back[i]))
            bm.faces.new((lip[i], under[i], under[i + 1], lip[i + 1]))
        paint_tile(bm, m.count)
        mesh = bpy.data.meshes.new("tile")
        bm.to_mesh(mesh)
        bm.free()
        return m.add(mesh, "roof", matrix, smooth=True)
    rows = []
    for y, r in ((0, radius), (length, radius * 0.8)):
        rows.append([[bm.verts.new((rr * math.cos(a), y, rr * math.sin(a))) for a in (math.pi * i / 8 for i in range(9))] for rr in (r, r - 0.03)])
    (o0, i0), (o1, i1) = rows
    for i in range(8):
        for quad in ((o0[i], o0[i + 1], o1[i + 1], o1[i]), (i0[i], i1[i], i1[i + 1], i0[i + 1]), (o0[i], i0[i], i0[i + 1], o0[i + 1])):
            bm.faces.new(quad)
    return m.add(to_mesh(bm), kind, matrix, smooth=True)


def paint_tile(bm, number):
    """Lay one painted tile of the N03 picture (six across, six down) over the modelled one."""
    column, row = number * 5 % 6, number * 7 // 6 % 6
    centre, top, front = 0.0855 + column / 6, 1 - row / 6 - 0.012, 1 - row / 6 - 0.147
    layer = bm.loops.layers.uv.new("UVMap")
    for face in bm.faces:
        lip = all(abs(v.co.y) < 1e-6 for v in face.verts)
        for loop in face.loops:
            across = math.atan2(loop.vert.co.z, loop.vert.co.x) / math.pi * 2 - 1
            down = front if lip or loop.vert.co.y < 1e-6 else top
            loop[layer].uv = (centre - across * 0.046, down)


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
