"""The evidence library: the room inside the Fake / Real house, after assets/references/rooms/room-fake-real.png.

    python room_library.py <texture folder> <out folder> [--samples 96] [--look out.png]

Writes room_library.glb and room_library_light.jpg (baked light on the second texture coordinates; texel x scale,
printed at the end and stored in room_library.json). Runs with Blender 4.2+ or the `bpy` package.
Metres, z up. The player comes in at -y and looks toward +y; +x is the window side (game: x, y=z, z=-y).
"""

import json
import math
import os
import random
import sys

import bpy  # first: the pip package brings bmesh with it
import bmesh
import numpy as np
from mathutils import Matrix, Vector

TEX, OUT = sys.argv[1:3]
arg = lambda name, default: next((a.split("=", 1)[1] for a in sys.argv if a.startswith(name + "=")), sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default)
SAMPLES, LOOK, SIZE = int(arg("--samples", 96)), arg("--look", ""), int(arg("--size", 2048))
HALF_W, HALF_D, SPRING, RISE = 4.9, 4.5, 3.15, 1.75
WINDOWS = ((3.35, 1.25), (1.65, 1.25), (-2.75, 2.1))  # centre y, width
SILL, TOP = 0.92, 2.74
SUN = Vector((-0.78, 0.16, -0.52))
rnd = random.Random(7)
tau = 2 * math.pi

# name: (texture or None, colour, metres per repeat, metallic, roughness, emission)
MATERIALS = {
    "stone": ("stone.jpg", "#ffffff", 1.9, 0, 0.9, 0), "plaster": ("plaster.jpg", "#ffffff", 3.0, 0, 0.95, 0),
    "trim": ("plaster.jpg", "#e2c39c", 1.5, 0, 0.85, 0), "floor": ("floor.jpg", "#ffffff", 2.4, 0, 0.5, 0),
    "wood": ("wood.jpg", "#ffffff", 1.6, 0, 0.45, 0), "wood_dark": ("wood.jpg", "#8c6a58", 1.6, 0, 0.5, 0),
    "rug": ("rug.jpg", "#ffffff", 0, 0, 0.95, 0), "pictures": ("pictures.jpg", "#ffffff", 0, 0, 0.8, 0),
    "books": ("books.jpg", "#ffffff", 0, 0, 0.7, 0), "paper": (None, "#e6d0a2", 0, 0, 0.9, 0),
    "paint": ("view.jpg", "#ffffff", 0, 0, 0.7, 0), "screen": (None, "#f3e2c0", 0, 0, 0.8, 0), "clay": ("plaster.jpg", "#c4683f", 0.8, 0, 0.8, 0),
    "soil": (None, "#3a2618", 0, 0, 1, 0), "velvet": (None, "#6a1733", 0, 0, 0.8, 0), "cushion": (None, "#dcc99a", 0, 0, 0.9, 0),
    "ribbon": (None, "#8a2a26", 0, 0, 0.8, 0), "ivy_a": (None, "#4f7d2a", 0, 0, 0.7, 0), "ivy_b": (None, "#7fa63c", 0, 0, 0.7, 0),
    "olive": ("olive.png", "#ffffff", 0, 0, 0.8, 0), "bougainvillea": ("bougainvillea.png", "#ffffff", 0, 0, 0.8, 0),
    "brass": (None, "#d9a441", 0, 1, 0.28, 0), "lens": (None, "#dfeef0", 0, 0, 0.05, 0),
    "glow": (None, "#ffd48a", 0, 0, 0.5, 3.0), "view": ("view.jpg", "#ffffff", 0, 0, 1, 1.0),
}
NOT_BAKED = {"brass", "lens", "glow", "view"}
parts = {name: [] for name in MATERIALS}  # material -> [(verts, faces, uv per corner or None, smooth)]


def add(mat, verts, faces, uvs=None, smooth=False, at=None):
    if at is not None:
        verts = [tuple(at @ Vector(v)) for v in verts]
    parts[mat].append((verts, faces, uvs, smooth))


def place(x, y, z, turn=0.0, lean=0.0):
    return Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(lean, 4, "X")


def box(mat, x0, x1, y0, y1, z0, z1, bevel=0.012, at=None):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = ((x0 + x1) / 2 + v.co.x * (x1 - x0), (y0 + y1) / 2 + v.co.y * (y1 - y0), (z0 + z1) / 2 + v.co.z * (z1 - z0))
    bevel = min(bevel, 0.3 * min(x1 - x0, y1 - y0, z1 - z0))
    if bevel > 0.002:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect="EDGES")
    take(mat, bm, at)


def take(mat, bm, at=None, smooth=False):
    bm.verts.index_update()
    add(mat, [tuple(v.co) for v in bm.verts], [tuple(v.index for v in f.verts) for f in bm.faces], None, smooth, at)
    bm.free()


def lathe(mat, profile, steps=20, at=None, flutes=0, caps=True):
    """`profile`: (radius, height) from bottom to top."""
    verts, faces = [], []
    for r, z in profile:
        for i in range(steps):
            a = tau * i / steps
            q = r * (1 - 0.07 * (i % 2) if flutes else 1)
            verts.append((q * math.cos(a), q * math.sin(a), z))
    for k in range(len(profile) - 1):
        for i in range(steps):
            j = (i + 1) % steps
            faces.append((k * steps + i, k * steps + j, (k + 1) * steps + j, (k + 1) * steps + i))
    if caps:
        faces += [tuple(range(steps))[::-1], tuple((len(profile) - 1) * steps + i for i in range(steps))]
    add(mat, verts, faces, None, not flutes, at)


def tube(mat, points, radius, sides=6, at=None, closed=False):
    points = [Vector(p) for p in points]
    n, verts, faces = len(points), [], []
    for i, p in enumerate(points):
        ahead = points[(i + 1) % n] if closed or i < n - 1 else p
        behind = points[i - 1] if closed or i else p
        along = (ahead - behind).normalized()
        side = along.cross(Vector((0, 0, 1)) if abs(along.z) < 0.9 else Vector((1, 0, 0))).normalized()
        up = side.cross(along)
        verts += [tuple(p + radius * (math.cos(tau * k / sides) * side + math.sin(tau * k / sides) * up)) for k in range(sides)]
    for i in range(n if closed else n - 1):
        for k in range(sides):
            a, b, c, d = i * sides + k, i * sides + (k + 1) % sides, ((i + 1) % n) * sides + (k + 1) % sides, ((i + 1) % n) * sides + k
            faces.append((a, b, c, d))
    add(mat, verts, faces, None, True, at)


def ring(mat, x, z, r0, r1, y0, y1, a0=0.0, a1=tau, steps=40, squash=1.0, blocks=0, at=None):
    """A flat ring in the xz plane from y0 (front) to y1; `blocks` cuts it into stones."""
    pieces = blocks or 1
    for b in range(pieces):
        gap = 0.012 / r0 if blocks else 0
        lo, hi = a0 + (a1 - a0) * b / pieces + gap, a0 + (a1 - a0) * (b + 1) / pieces - gap
        n = max(2, steps // pieces)
        verts, faces = [], []
        for i in range(n + 1):
            a = lo + (hi - lo) * i / n
            for r, y in ((r0, y0), (r1, y0), (r1, y1), (r0, y1)):
                verts.append((x + r * math.cos(a), y, z + squash * r * math.sin(a)))
        for i in range(n):
            for k in range(4):
                faces.append((i * 4 + k, i * 4 + (k + 1) % 4, i * 4 + 4 + (k + 1) % 4, i * 4 + 4 + k))
        faces += [(0, 3, 2, 1), (n * 4, n * 4 + 1, n * 4 + 2, n * 4 + 3)]
        add(mat, verts, faces, None, False, at)


def picture(mat, corners, rect):
    """A flat picture: corners from bottom left, anticlockwise as seen; rect = u0, v0, u1, v1."""
    u0, v0, u1, v1 = rect
    add(mat, corners, [(0, 1, 2, 3)], [(u0, v0), (u1, v0), (u1, v1), (u0, v1)])


def arch(cx, half, low, spring, rise=None, steps=14):
    """Outline of an arched opening, anticlockwise from the bottom left."""
    rise = half if rise is None else rise
    return [(cx - half, low), (cx + half, low)] + [(cx + half * math.cos(math.pi * i / steps), spring + rise * math.sin(math.pi * i / steps)) for i in range(steps + 1)]


def panel(mat, outlines, depth, at):
    """A flat shape in local xz with holes, `depth` thick toward +y."""
    curve = bpy.data.curves.new("panel", "CURVE")
    curve.dimensions, curve.fill_mode, curve.extrude = "2D", "BOTH", depth / 2
    for outline in outlines:
        spline = curve.splines.new("POLY")
        spline.points.add(len(outline) - 1)
        for p, (x, z) in zip(spline.points, outline):
            p.co = (x, z, 0, 1)
        spline.use_cyclic_u = True
    obj = bpy.data.objects.new("panel", curve)
    mesh = bpy.data.meshes.new_from_object(obj)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.transform(bm, matrix=at @ Matrix.Translation((0, depth / 2, 0)) @ Matrix.Rotation(math.pi / 2, 4, "X"), verts=bm.verts)
    take(mat, bm)
    bpy.data.objects.remove(obj)


# ---------------------------------------------------------------- the shell
vault = lambda x: SPRING + RISE * math.sqrt(max(0.0, 1 - (x / HALF_W) ** 2))
RIGHT = Matrix.Translation((HALF_W, 0, 0)) @ Matrix.Rotation(-math.pi / 2, 4, "Z")  # local x runs toward -y, local y toward +x


def shell():
    add("floor", [(-HALF_W, -HALF_D, 0), (HALF_W, -HALF_D, 0), (HALF_W, HALF_D, 0), (-HALF_W, HALF_D, 0)], [(0, 1, 2, 3)])
    n, m = 28, 6
    verts = [(HALF_W * math.cos(math.pi * i / n), -HALF_D + 2 * HALF_D * j / m, SPRING + RISE * math.sin(math.pi * i / n)) for j in range(m + 1) for i in range(n + 1)]
    add("plaster", verts, [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(m) for i in range(n)], None, True)
    lunette = [(-HALF_W, 0), (HALF_W, 0)] + [(HALF_W * math.cos(math.pi * i / 28), SPRING + RISE * math.sin(math.pi * i / 28)) for i in range(29)]
    for y, sign in ((HALF_D, 1), (-HALF_D, -1)):
        at = Matrix.Translation((0, y, 0)) @ Matrix.Rotation(0 if sign > 0 else math.pi, 4, "Z")
        panel("stone", [lunette], 0.3, at)
    panel("stone", [[(-HALF_D, 0), (HALF_D, 0), (HALF_D, SPRING), (-HALF_D, SPRING)]], 0.3, Matrix.Translation((-HALF_W, 0, 0)) @ Matrix.Rotation(math.pi / 2, 4, "Z"))
    holes = [arch(-y, w / 2, SILL, TOP - w / 2 * 0.9, w / 2 * 0.9) for y, w in WINDOWS]
    panel("stone", [[(-HALF_D, 0), (HALF_D, 0), (HALF_D, SPRING), (-HALF_D, SPRING)], *holes], 0.42, RIGHT)
    for y, w in WINDOWS:
        window(-y, w)
    for x in (-HALF_W, HALF_W):  # cornice and skirting
        s = -1 if x > 0 else 1
        lo, hi = sorted((x, x + s * 0.12))
        box("trim", lo, hi, -HALF_D, HALF_D, SPRING - 0.08, SPRING + 0.06, 0.02)
        lo, hi = sorted((x, x + s * 0.05))
        box("trim", lo, hi, -HALF_D, HALF_D, 0, 0.2)
    for y in (-HALF_D, HALF_D):
        lo, hi = sorted((y, y - math.copysign(0.05, y)))
        for a, b in (((-HALF_W, HALF_W),) if y > 0 else ((-HALF_W, -1.15), (1.15, HALF_W))):
            box("trim", a, b, lo, hi, 0, 0.2)
    for y in (-2.45, 0.05, 2.5, 4.36):  # wooden ribs on stone corbels
        n, deep, wide = 30, 0.24, 0.24
        verts, faces = [], []
        for i in range(n + 1):
            a = math.pi * i / n
            for k, dy in ((0.0, -wide / 2), (deep, -wide / 2), (deep, wide / 2), (0.0, wide / 2)):
                verts.append(((HALF_W - k) * math.cos(a), y + dy, SPRING + (RISE - k) * math.sin(a)))
        for i in range(n):
            for k in range(3):
                faces.append((i * 4 + k, i * 4 + k + 1, i * 4 + 5 + k, i * 4 + 4 + k))
        add("wood", verts, faces)
        for s in (-1, 1):
            for k, (out, z0, z1) in enumerate(((0.42, 3.0, 3.18), (0.28, 2.87, 3.0))):
                lo, hi = sorted((s * HALF_W, s * (HALF_W - out)))
                box("trim", lo, hi, y - 0.2 + k * 0.03, y + 0.2 - k * 0.03, z0, z1, 0.03)
    ring("trim", 0, SPRING - 0.55, 3.75, 4.12, HALF_D - 0.1, HALF_D, 0, math.pi, 66, 0.42, 33)  # the blind arch
    for s, u in ((-1, 0.5), (1, 0.75)):  # stained glass: green for real, red for fake
        ring("trim", s * 2.85, 2.55, 0.52, 0.74, HALF_D - 0.13, HALF_D, 0, tau, 48, 1, 16)
        ring("brass", s * 2.85, 2.55, 0.49, 0.525, HALF_D - 0.09, HALF_D, 0, tau, 48)
        n = 40
        disc = [(math.cos(tau * i / n), math.sin(tau * i / n)) for i in range(n)]
        add("pictures", [(s * 2.85 + 0.5 * a, HALF_D - 0.05, 2.55 + 0.5 * b) for a, b in disc], [tuple(range(n))],
            [(u + 0.125 + 0.118 * a, 0.75 + 0.236 * b) for a, b in disc])


def window(cx, wide):
    """Local x along the wall; the frame sits deep in the opening, stones round it."""
    half, rise = wide / 2, wide / 2 * 0.9
    spring = TOP - rise
    outer, inner = arch(cx, half + 0.17, SILL - 0.02, spring, rise + 0.17), arch(cx, half, SILL - 0.02, spring, rise)
    panel("trim", [outer, inner], 0.05, RIGHT @ Matrix.Translation((0, -0.05, 0)))
    box("trim", cx - half - 0.24, cx + half + 0.24, -0.16, 0.3, SILL - 0.1, SILL, 0.02, RIGHT)
    panel("wood", [arch(cx, half + 0.02, SILL, spring, rise + 0.02), arch(cx, half - 0.06, SILL + 0.07, spring, rise - 0.06)], 0.07, RIGHT @ Matrix.Translation((0, 0.2, 0)))
    columns = 3 if wide > 1.6 else 2
    for i in range(1, columns):
        x = cx - half + wide * i / columns
        top = spring + rise * math.sqrt(max(0, 1 - ((x - cx) / half) ** 2))
        box("wood", x - 0.022, x + 0.022, 0.21, 0.26, SILL, top - 0.02, 0.004, RIGHT)
    for z in (SILL + 0.52, SILL + 1.04, spring):
        if z <= spring:
            box("wood", cx - half, cx + half, 0.215, 0.255, z - 0.02, z + 0.02, 0.004, RIGHT)


def view():
    """The hillside outside, curved round the windows so no edge shows."""
    n = 16
    at = [(4.6 + 9 * math.cos(math.radians(80 - 160 * i / n)), 9 * 1.5 * math.sin(math.radians(80 - 160 * i / n))) for i in range(n + 1)]
    verts = [(x, y, z) for z in (-2.6, 7.4) for x, y in at]
    faces = [(i, i + 1, n + 2 + i, n + 1 + i) for i in range(n)]
    add("view", verts, faces, [c for i in range(n) for c in ((i / n, 0), ((i + 1) / n, 0), ((i + 1) / n, 1), (i / n, 1))])


def front_door():
    y = -HALF_D
    turn = Matrix.Translation((0, y, 0)) @ Matrix.Rotation(math.pi, 4, "Z")
    outer, inner = arch(0, 1.12, 0, 1.9, 1.05), arch(0, 0.86, 0, 1.9, 0.8)
    panel("trim", [outer, inner], 0.14, turn @ Matrix.Translation((0, -0.14, 0)))
    panel("wood", [inner], 0.06, turn @ Matrix.Translation((0, -0.05, 0)))
    for s in (-1, 1):
        for z0, z1 in ((0.2, 0.95), (1.08, 1.85)):
            box("wood_dark", s * 0.44 - 0.3, s * 0.44 + 0.3, y + 0.05, y + 0.085, z0, z1, 0.02)
        tube("brass", [(s * 0.09, y + 0.06, 0.98), (s * 0.09, y + 0.13, 1.0), (s * 0.09, y + 0.13, 1.16), (s * 0.09, y + 0.06, 1.18)], 0.014)
    box("wood_dark", -0.02, 0.02, y + 0.04, y + 0.075, 0, 2.66, 0.004)


# ---------------------------------------------------------------- furniture
def frame(cx, z0, z1, half, at, wide=0.12, deep=0.1):
    """A wooden picture frame with a brass slip, local xz, front toward -y."""
    for a, b, c, d in ((-half - wide, half + wide, z1, z1 + wide), (-half - wide, half + wide, z0 - wide, z0), (-half - wide, -half, z0, z1), (half, half + wide, z0, z1)):
        box("wood", cx + a, cx + b, -deep, 0, c, d, 0.018, at)
    s = 0.022
    for a, b, c, d in ((-half, half, z1 - s, z1), (-half, half, z0, z0 + s), (-half, -half + s, z0, z1), (half - s, half, z0, z1)):
        box("brass", cx + a, cx + b, -deep * 0.8, -deep * 0.2, c, d, 0, at)


def screen_wall():
    at = Matrix.Translation((0, HALF_D, 0))
    frame(0, 1.45, 3.45, 1.85, at)
    picture("screen", [(-1.85, HALF_D - 0.03, 1.45), (1.85, HALF_D - 0.03, 1.45), (1.85, HALF_D - 0.03, 3.45), (-1.85, HALF_D - 0.03, 3.45)], (0, 0, 1, 1))


def paintings():
    """Two views of the hills beside the door."""
    turn = Matrix.Translation((0, -HALF_D, 0)) @ Matrix.Rotation(math.pi, 4, "Z")
    y = -HALF_D + 0.03
    for s, rect in ((-1, (0.03, 0.42, 0.47, 0.98)), (1, (0.55, 0.42, 0.99, 0.98))):
        frame(-s * 2.75, 1.35, 2.35, 0.72, turn, 0.1, 0.08)
        x = s * 2.75
        picture("paint", [(x + 0.72, y, 1.35), (x - 0.72, y, 1.35), (x - 0.72, y, 2.35), (x + 0.72, y, 2.35)], rect)


def cork_board():
    y0, y1, z0, z1 = 0.78, -1.42, 1.1, 2.72
    frame(0.32, z0, z1, 1.1, RIGHT, 0.1, 0.09)
    picture("pictures", [(HALF_W - 0.04, y0, z0), (HALF_W - 0.04, y1, z0), (HALF_W - 0.04, y1, z1), (HALF_W - 0.04, y0, z1)], (0.002, 0.004, 0.498, 0.996))


def book_row(x, y0, y1, z, room):
    """Spines face +x, standing between y0 and y1 on a shelf at height z."""
    y = y0
    kind = rnd.randrange(16)
    left = 0
    while True:
        if left == 0:
            kind, left = rnd.randrange(16), rnd.choice((1, 1, 2, 3, 4))
            high = room * rnd.uniform(0.68, 0.93)
        left -= 1
        thick = rnd.uniform(0.034, 0.062)
        if y + thick > y1:
            return
        h, front, back = high * rnd.uniform(0.97, 1.0), x + rnd.uniform(-0.012, 0.012), x - 0.2
        bow = 0.008
        ys = (y + 0.001, y + thick * 0.3, y + thick * 0.7, y + thick - 0.001)
        xs = (front - bow, front, front, front - bow)
        verts = [(a, b, z) for a, b in zip(xs, ys)] + [(a, b, z + h) for a, b in zip(xs, ys)] + [(back, ys[0], z), (back, ys[3], z), (back, ys[0], z + h), (back, ys[3], z + h)]
        u = [(kind + t) / 16 for t in (0.04, 0.33, 0.67, 0.96)]
        faces, uvs = [], []
        for i in range(3):
            faces.append((i, i + 1, i + 5, i + 4))
            uvs += [(u[i], 0.01), (u[i + 1], 0.01), (u[i + 1], 0.99), (u[i], 0.99)]
        for face in ((8, 0, 4, 10), (3, 9, 11, 7)):
            faces.append(face)
            uvs += [(u[1], 0.4), (u[2], 0.4), (u[2], 0.6), (u[1], 0.6)]
        add("books", verts, faces, uvs)
        add("paper", [verts[4], verts[5], verts[6], verts[7], verts[11], verts[10]], [(0, 1, 2, 3, 4, 5)])
        y += thick


def scrolls(x, y, z):
    r = 0.055
    for row, count in ((0, 4), (1, 3), (2, 2)):
        for i in range(count):
            at = Matrix.Translation((x - 0.36, y + (i - (count - 1) / 2) * r * 2.05, z + r + row * r * 1.75)) @ Matrix.Rotation(math.pi / 2, 4, "Y")
            long = rnd.uniform(0.33, 0.37)
            lathe("paper", [(r, 0), (r, long), (r * 0.8, long), (r * 0.72, long - 0.03), (r * 0.4, long - 0.03), (r * 0.36, long - 0.004), (r * 0.1, long - 0.02)], 10, at)
            lathe("ribbon", [(r * 1.03, long * 0.45), (r * 1.03, long * 0.55)], 10, at, 0, False)


def bookcases():
    """Four tall cases with arched tops along the left wall; the backs are at x = -6."""
    x, deep, wide = -HALF_W, 0.46, 1.72
    front = x + deep
    shelves = (0.92, 1.42, 1.9, 2.36)
    face = Matrix.Translation((front, 0, 0)) @ Matrix.Rotation(math.pi / 2, 4, "Z")  # local x is +y, local -y is toward the room
    for k in range(4):
        c = -2.35 + k * 1.86
        lo, hi = c - wide / 2, c + wide / 2
        box("wood_dark", x + 0.01, x + 0.05, lo, hi, 0.1, 2.9, 0)
        box("wood", x, front + 0.05, lo - 0.07, hi + 0.07, 0, 0.13, 0.02)
        box("wood", x, front + 0.02, lo, hi, 0.13, 0.86, 0.01)
        box("wood", x, front + 0.07, lo - 0.05, hi + 0.05, 0.86, 0.92, 0.015)
        for s in (-1, 1):  # doors with raised fields
            d = c + s * wide / 4
            box("wood_dark", front + 0.018, front + 0.03, d - 0.36, d + 0.36, 0.19, 0.8, 0)
            box("wood", front + 0.02, front + 0.045, d - 0.29, d + 0.29, 0.26, 0.73, 0.018)
            lathe("brass", [(0.008, 0), (0.018, 0.012), (0.014, 0.026), (0.002, 0.03)], 8, Matrix.Translation((front + 0.03, c + s * 0.06, 0.52)) @ Matrix.Rotation(math.pi / 2, 4, "Y"))
        for z in shelves[1:]:
            box("wood", x + 0.04, front - 0.03, lo + 0.03, hi - 0.03, z - 0.035, z, 0.006)
        panel("wood", [[(lo, 2.3), (hi, 2.3), (hi, 3.14), (lo, 3.14)][0:0] or arch(c, wide / 2, 2.36, 2.44, 0.7), arch(c, wide / 2 - 0.09, 2.3599, 2.44, 0.58)], 0.09, face @ Matrix.Translation((0, 0, 0)))
        panel("wood_dark", [arch(c, wide / 2 - 0.05, 2.36, 2.44, 0.6)], 0.03, face @ Matrix.Translation((0, 0.38, 0)))
        for i, z in enumerate(shelves[:3]):
            room = shelves[i + 1] - z - 0.05
            a, b = lo + 0.07, hi - 0.07
            if (k + i) % 3 == 1:
                scrolls(front - 0.05, a + 0.27, z)
                a += 0.56
            elif (k + i) % 4 == 2:
                b -= 0.35
                stack(front - 0.24, b + 0.17, z, 4, 0.02)
            book_row(front - 0.07, a, b, z, room)
        if k in (1, 3):
            jar(x + 0.27, c, 2.36, 0.62)
        else:
            book_row(front - 0.1, lo + 0.25, hi - 0.25, 2.36, 0.42)
    for k in range(5):  # pilasters between the cases
        c = -2.35 + (k - 0.5) * 1.86
        box("wood", x, front + 0.05, c - 0.075, c + 0.075, 0.1, 2.5, 0.012)
        for dy in (-0.035, 0, 0.035):
            box("wood_dark", front + 0.048, front + 0.056, c + dy - 0.008, c + dy + 0.008, 0.35, 2.3, 0)
        for z, out in ((2.42, 0.03), (2.48, 0.055), (0.12, 0.04)):
            box("wood", x, front + 0.05 + out, c - 0.075 - out, c + 0.075 + out, z, z + 0.06, 0.012)
    for k, (y, z0, half, i) in enumerate(((-2.35, 1.4, 0.36, 0), (-0.45, 1.05, 0.33, 1), (1.4, 1.3, 0.33, 2))):  # framed front pages
        high = half * 2 * 1.42
        at = face @ Matrix.Translation((0, -0.03, 0))
        s = 0.03
        for a, b, c_, d in ((-half - s, half + s, high, high + s), (-half - s, half + s, -s, 0), (-half - s, -half, 0, high), (half, half + s, 0, high)):
            box("brass", y + a, y + b, -0.045, 0, z0 + c_, z0 + d, 0.006, at)
        u = 0.5 + i * 341 / 2048
        picture("pictures", [(front + 0.06, y - half, z0), (front + 0.06, y + half, z0), (front + 0.06, y + half, z0 + high), (front + 0.06, y - half, z0 + high)], (u + 0.006, 0.02, u + 0.16, 0.49))


def stack(x, y, z, count, twist=0.25, scale=1.0):
    """Closed books lying on each other."""
    for i in range(count):
        kind, h = rnd.randrange(16), 0.045 * scale
        at = place(x, y, z, rnd.uniform(-twist, twist))
        a, b = 0.15 * scale, 0.105 * scale
        for part, mat in (((-a, a, -b, b, 0, 0.007), "books"), ((-a, a, -b, b, h - 0.007, h), "books"), ((-a, a, -b, -b + 0.008, 0, h), "books"), ((-a + 0.01, a - 0.01, -b + 0.006, b - 0.01, 0.006, h - 0.006), "paper")):
            before = len(parts[mat])
            box(mat, *part, 0, at)
            if mat == "books":
                v, f, _, s = parts[mat][before]
                parts[mat][before] = (v, f, [((kind + 0.5) / 16, 0.62)] * sum(len(q) for q in f), s)
        z += h


def desk():
    """The curved desk; the assistant stands behind it."""
    y, half, deep, high = 2.75, 1.75, 0.42, 1.02
    for z0, z1, grow, mat in ((0, 0.13, 0.05, "wood"), (0.13, high - 0.1, 0, "wood"), (high - 0.1, high - 0.05, 0.03, "wood_dark"), (high - 0.05, high, 0.08, "wood")):
        outline, n = [], 12
        for cx, a0 in ((half, -math.pi / 2), (-half, math.pi / 2)):
            outline += [(cx + (deep + grow) * math.cos(a0 + math.pi * i / n), y + (deep + grow) * math.sin(a0 + math.pi * i / n)) for i in range(n + 1)]
        k = len(outline)
        verts = [(a, b, z0) for a, b in outline] + [(a, b, z1) for a, b in outline]
        add(mat, verts, [tuple(range(k, 2 * k)), *[(i, (i + 1) % k, k + (i + 1) % k, k + i) for i in range(k)]])
    front = y - deep
    for i in range(4):
        c = -1.17 + i * 0.78
        box("wood_dark", c - 0.34, c + 0.34, front - 0.012, front + 0.01, 0.2, high - 0.17, 0)
        box("wood", c - 0.27, c + 0.27, front - 0.035, front + 0.01, 0.27, high - 0.24, 0.02)
    for s in (-1, 1):
        at = place(s * 1.72, front - 0.02, 0)
        lathe("wood", [(0.15, 0), (0.15, 0.1), (0.12, 0.14), (0.115, high - 0.16), (0.14, high - 0.12), (0.15, high - 0.05)], 24, at, 1)
        lathe("brass", [(0.128, 0.14), (0.134, 0.155), (0.128, 0.17)], 24, at, 0, False)
        lathe("brass", [(0.124, high - 0.18), (0.132, high - 0.165), (0.124, high - 0.15)], 24, at, 0, False)
    tube("brass", [(-half, front - 0.052, 0.13), (half, front - 0.052, 0.13)], 0.008, 5)
    # on the desk: the big magnifying glass, books, an open book, a lamp
    base = place(-1.25, y - 0.05, high)
    lathe("brass", [(0.17, 0), (0.17, 0.02), (0.13, 0.04), (0.03, 0.06), (0.022, 0.17), (0.035, 0.19), (0.022, 0.21), (0.012, 0.25)], 24, base)
    tilt = base @ Matrix.Translation((0.05, -0.01, 0.42)) @ Matrix.Rotation(0.3, 4, "Z") @ Matrix.Rotation(-0.12, 4, "X")
    circle = lambda r, y_=0: [(r * math.cos(tau * i / 36), y_, r * math.sin(tau * i / 36)) for i in range(36)]
    tube("brass", circle(0.235), 0.024, 8, tilt, True)
    tube("brass", circle(0.21, -0.018), 0.009, 5, tilt, True)
    add("lens", circle(0.215), [tuple(range(36))], None, False, tilt)
    tube("brass", [(-0.2, 0, -0.13), (-0.28, 0, -0.18)], 0.018, 8, tilt)
    tube("wood_dark", [(-0.28, 0, -0.18), (-0.36, 0, -0.232), (-0.5, 0, -0.323)], 0.028, 8, tilt)
    tube("brass", [(0, 0, 0.24), (0.02, 0.05, 0.36)], 0.014, 6, base)
    stack(-0.5, y - 0.05, high, 3, 0.12, 1.15)
    stack(1.02, y - 0.02, high, 3, 0.15, 1.1)
    for s in (-1, 1):
        verts, faces, n = [], [], 6
        for i in range(n + 1):
            t = i / n
            z = high + 0.018 + 0.035 * math.sin(math.pi * min(1, t * 1.15)) * (1 - 0.4 * t)
            verts += [(0.3 + s * 0.24 * t, y - 0.24, z), (0.3 + s * 0.24 * t, y + 0.08, z)]
        faces = [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1)[::s] for i in range(n)]
        add("paper", verts, faces, None, True)
    box("ribbon", 0.04, 0.56, y - 0.255, y + 0.095, high, high + 0.014, 0.004)
    lamp(place(1.45, y + 0.05, high, 0.4), 0.46)


def lamp(at, high):
    """A brass reading lamp with a round shade."""
    lathe("brass", [(0.1, 0), (0.1, 0.018), (0.05, 0.032), (0.014, 0.05), (0.012, high)], 18, at)
    tube("brass", [(0, 0, high), (-0.02, -0.02, high + 0.05), (-0.1, -0.08, high + 0.06), (-0.17, -0.13, high + 0.02)], 0.011, 6, at)
    shade = at @ Matrix.Translation((-0.18, -0.14, high - 0.09)) @ Matrix.Rotation(0.25, 4, "X")
    lathe("brass", [(0.16, 0), (0.15, 0.05), (0.1, 0.1), (0.035, 0.125), (0.02, 0.15)], 20, shade, 0, False)
    lathe("glow", [(0.13, 0.012), (0.1, 0.05), (0.02, 0.07)], 12, shade)


def jar(x, y, z, scale=1.0, mat="clay"):
    lathe(mat, [(r * scale, h * scale) for r, h in ((0.2, 0), (0.23, 0.02), (0.31, 0.2), (0.35, 0.38), (0.33, 0.52), (0.25, 0.63), (0.23, 0.67), (0.3, 0.72), (0.3, 0.76), (0.25, 0.755), (0.22, 0.68), (0.02, 0.67))], 26, place(x, y, z))


OLIVE = ((0.01, 0.19, 0.345, 0.91), (0.305, 0.13, 0.60, 0.95), (0.60, 0.22, 0.99, 0.84))
FLOWER = ((0.015, 0.07, 0.335, 0.94), (0.31, 0.055, 0.665, 0.97), (0.615, 0.10, 0.99, 0.84))


def bunch(mat, boxes, x, y, z, count, heights, lean=(0.3, 0.75)):
    """Painted branches fanned round one stem."""
    for i in range(count):
        u0, v0, u1, v1 = boxes[i % 3]
        h = rnd.uniform(*heights)
        w = h * (u1 - u0) / (v1 - v0) * 1.5
        tip = 0.12 if i < count // 3 else rnd.uniform(*lean)
        at = Matrix.Translation((x, y, z)) @ Matrix.Rotation(i * 2.4 + rnd.uniform(-0.3, 0.3), 4, "Z") @ Matrix.Rotation(-tip, 4, "X")
        add(mat, [(-w / 2, 0, 0), (w / 2, 0, 0), (w / 2, 0, h), (-w / 2, 0, h)], [(0, 1, 2, 3)], [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], False, at)


def ivy(points, spread=0.07, size=0.1, front=(1, 0)):
    """Real little leaves: they read as leaves even up close."""
    for p in points:
        c = Vector(p) + Vector([rnd.gauss(0, spread) for _ in range(3)])
        s = size * rnd.uniform(0.7, 1.35)
        turn = math.atan2(front[1], front[0]) + math.pi / 2 + rnd.uniform(-0.9, 0.9)
        at = Matrix.Translation(c) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(rnd.uniform(-0.5, 0.6), 4, "X") @ Matrix.Rotation(rnd.uniform(-0.8, 0.8), 4, "Y")
        rim = [(0, 0.012, 0), (0.42, -0.03, 0.08), (0.34, -0.02, -0.4), (0, 0.03, -0.95), (-0.34, -0.02, -0.4), (-0.42, -0.03, 0.08)]
        add(rnd.choice(("ivy_a", "ivy_a", "ivy_b")), [tuple(s * v for v in q) for q in rim], [(0, 3, 2, 1), (0, 5, 4, 3)], None, False, at)


def plants():
    for x, y, scale in ((-2.95, 3.85, 1.0), (2.95, 3.85, 1.0), (-3.7, -3.75, 1.05)):
        jar(x, y, 0, scale)
        lathe("soil", [(0.23 * scale, 0.68 * scale), (0.02, 0.71 * scale)], 14, place(x, y, 0))
        bunch("olive", OLIVE, x, y, 0.66 * scale, 20, (0.8, 1.15))
        if y > 0:
            bunch("bougainvillea", FLOWER, x, y, 0.7 * scale, 20, (0.62, 0.8), (0.75, 1.3))
    front = -HALF_W + 0.5
    for c in (-2.35, 1.37):
        ivy([(front + 0.02, c + rnd.uniform(-0.8, 0.8), 0) for _ in range(0)])
        for y, drop in ((c - 0.93, 1.5), (c - 0.72, 0.8), (c + 0.9, 1.7), (c + 0.68, 0.7)):
            top = 2.75
            ivy([(front + 0.05 + 0.02 * math.sin(9 * t), y + 0.05 * math.sin(7 * t), top - drop * t) for t in (rnd.random() for _ in range(int(75 * drop)))], 0.045, 0.1)
        ivy([(front - 0.05 + rnd.uniform(-0.1, 0.1), c + 0.86 * math.cos(a), 2.5 + 0.66 * math.sin(a)) for a in (rnd.uniform(0.1, 3.04) for _ in range(150))], 0.06, 0.11)


def cushion_shape(mat, size, at, puff=0.35, steps=8):
    """A soft block: a rounded cube."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2)
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=steps, use_grid_fill=True)
    for v in bm.verts:
        p = v.co
        length = (abs(p.x) ** 5 + abs(p.y) ** 5 + abs(p.z) ** 5) ** 0.2
        soft = p / length
        full = p.lerp(soft, 0.85)
        bulge = 1 + puff * 0.18 * (1 - min(1, (full.x ** 2 + full.y ** 2) / 1.4))
        v.co = (full.x * size[0] / 2, full.y * size[1] / 2, full.z * size[2] / 2 * bulge)
    take(mat, bm, at, True)


def armchair():
    at = place(3.45, -1.55, 0, -2.0)  # local -y is the front: turned to the room and the desk
    for sx in (-1, 1):
        for sy in (-1, 1):
            lathe("wood_dark", [(0.018, 0), (0.028, 0.05), (0.036, 0.16)], 10, at @ Matrix.Translation((sx * 0.35, sy * 0.33, 0)))
    cushion_shape("velvet", (0.84, 0.8, 0.26), at @ Matrix.Translation((0, 0, 0.27)), 0, 5)
    cushion_shape("velvet", (0.6, 0.66, 0.18), at @ Matrix.Translation((0, -0.07, 0.45)), 0.9, 6)
    cushion_shape("velvet", (0.86, 0.22, 0.8), at @ Matrix.Translation((0, 0.34, 0.69)) @ Matrix.Rotation(-0.16, 4, "X"), 0.4, 6)
    tube("velvet", [(-0.4, 0.4, 1.06), (-0.2, 0.42, 1.1), (0.2, 0.42, 1.1), (0.4, 0.4, 1.06)], 0.085, 10, at)
    for s in (-1, 1):
        cushion_shape("velvet", (0.17, 0.78, 0.4), at @ Matrix.Translation((s * 0.38, -0.02, 0.44)), 0, 5)
        tube("velvet", [(s * 0.39, -0.42, 0.63), (s * 0.39, -0.1, 0.65), (s * 0.39, 0.32, 0.68)], 0.095, 12, at)
        lathe("velvet", [(0.095, 0), (0.07, 0.02), (0.01, 0.025)], 12, at @ Matrix.Translation((s * 0.39, -0.42, 0.63)) @ Matrix.Rotation(math.pi / 2, 4, "X"))
        for k in range(8):
            lathe("brass", [(0.009, 0), (0.002, 0.007)], 6, at @ Matrix.Translation((s * 0.39, -0.412, 0.24 + k * 0.042)) @ Matrix.Rotation(math.pi / 2, 4, "X"))
    for r, z in ((0, 0.78), (0, 0.95), (-0.2, 0.86), (0.2, 0.86), (-0.2, 0.7), (0.2, 0.7)):
        lathe("velvet", [(0.02, 0), (0.004, 0.014)], 8, at @ Matrix.Translation((r, 0.2 + (z - 0.69) * 0.16, z)) @ Matrix.Rotation(math.pi / 2, 4, "X"))
    cushion_shape("cushion", (0.36, 0.13, 0.36), at @ Matrix.Translation((0.05, 0.1, 0.7)) @ Matrix.Rotation(-0.3, 4, "X") @ Matrix.Rotation(0.2, 4, "Y"), 0.9, 5)
    table = place(4.05, -2.95, 0)
    lathe("wood", [(0.27, 0), (0.27, 0.03), (0.1, 0.07), (0.05, 0.12), (0.065, 0.3), (0.04, 0.5), (0.09, 0.56), (0.36, 0.585), (0.38, 0.6), (0.38, 0.63), (0.36, 0.64)], 28, table)
    lathe("brass", [(0.07, 0.29), (0.075, 0.305), (0.07, 0.32)], 18, table, 0, False)
    stack(3.98, -2.87, 0.64, 2, 0.4, 1.1)
    lamp(place(4.22, -3.05, 0.64, 0.5), 0.42)


def lantern():
    top = SPRING + RISE
    tube("brass", [(0, 0.05, top - 0.22), (0, 0.05, 4.32)], 0.014)
    lathe("brass", [(0.1, 0), (0.08, 0.03), (0.02, 0.05)], 14, place(0, 0.05, top - 0.27))
    at = place(0, 0.05, 3.45)
    lathe("brass", [(0.02, -0.12), (0.045, -0.08), (0.02, -0.05), (0.13, -0.01), (0.19, 0.02), (0.19, 0.05), (0.15, 0.06)], 8, at)
    lathe("brass", [(0.29, 0.62), (0.3, 0.66), (0.24, 0.72), (0.1, 0.8), (0.07, 0.86), (0.09, 0.88), (0.02, 0.9)], 8, at)
    lathe("glow", [(0.15, 0.06), (0.235, 0.62)], 8, at)
    for i in range(8):
        a = tau * i / 8
        tube("brass", [(0.17 * math.cos(a), 0.17 * math.sin(a), 0.05), (0.255 * math.cos(a), 0.255 * math.sin(a), 0.63)], 0.013, 5, at)


def rug():
    picture("rug", [(-2.9, -2.0, 0.016), (2.9, -2.0, 0.016), (2.9, 1.65, 0.016), (-2.9, 1.65, 0.016)], (0, 0, 1, 1))
    for a, b, c, d in ((-2.9, 2.9, -2.0, -1.99), (-2.9, 2.9, 1.64, 1.65), (-2.9, -2.89, -2.0, 1.65), (2.89, 2.9, -2.0, 1.65)):
        box("ribbon", a, b, c, d, 0, 0.0155, 0)


# ---------------------------------------------------------------- into Blender
def linear(colour):
    c = np.array([int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return (*np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4), 1)


def material(name):
    texture, colour, _, metal, rough, glow = MATERIALS[name]
    mat = bpy.data.materials.new(f"room_{name}")
    mat.use_nodes = True
    tree = mat.node_tree
    shader = tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = linear(colour)
    shader.inputs["Metallic"].default_value, shader.inputs["Roughness"].default_value = metal, rough
    shader.inputs["Specular IOR Level"].default_value = 0.3
    if texture:
        image = tree.nodes.new("ShaderNodeTexImage")
        image.image = bpy.data.images.load(os.path.join(TEX, texture))
        out = image.outputs["Color"]
        if colour != "#ffffff":
            mix = tree.nodes.new("ShaderNodeMix")
            mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
            mix.inputs[0].default_value = 1
            mix.inputs[7].default_value = linear(colour)
            tree.links.new(out, mix.inputs[6])
            out = mix.outputs[2]
        tree.links.new(out, shader.inputs["Base Color"])
        if texture.endswith(".png"):
            clip = tree.nodes.new("ShaderNodeMath")
            clip.operation = "GREATER_THAN"
            clip.inputs[1].default_value = 0.45
            tree.links.new(image.outputs["Alpha"], clip.inputs[0])
            tree.links.new(clip.outputs[0], shader.inputs["Alpha"])
    if glow:
        shader.inputs["Emission Strength"].default_value = glow
        shader.inputs["Emission Color"].default_value = linear(colour)
        if texture:
            tree.links.new(out, shader.inputs["Emission Color"])
    if name == "lens":
        shader.inputs["Alpha"].default_value = 0.22
    return mat


def cube_uv(verts, face, metres):
    """Texture coordinates in metres, seen along the face's flattest direction; wood runs along the longer side."""
    p = np.array([verts[i] for i in face])
    normal = np.abs(np.cross(p[1] - p[0], p[2] - p[0]))
    axis = int(np.argmax(normal))
    a, b = ((1, 2), (0, 2), (0, 1))[axis]
    return p[:, (a, b)] / metres


def build():
    made = []
    for name, chunks in parts.items():
        if not chunks:
            continue
        verts, faces, uvs, smooth = [], [], [], []
        metres = MATERIALS[name][2]
        for v, f, uv, s in chunks:
            base = len(verts)
            verts += v
            if uv is not None:
                uvs += uv
            for face in f:
                faces.append(tuple(i + base for i in face))
                smooth.append(s)
            if uv is None:
                if metres:
                    points = np.array(v)
                    size = np.ptp(points, axis=0)
                    for face in f:
                        q = cube_uv(points, face, metres)
                        if name.startswith("wood"):
                            span = np.ptp(np.array([points[i] for i in face]), axis=0)
                            normal = int(np.argmin(span))
                            a, b = [k for k in range(3) if k != normal]
                            if size[b] > size[a]:
                                q = q[:, ::-1]
                            q = q + (base * 0.137 % 1, base * 0.311 % 1)
                        uvs += [tuple(w) for w in q]
                else:
                    uvs += [(0.5, 0.5)] * sum(len(face) for face in f)
        mesh = bpy.data.meshes.new(f"room_{name}")
        mesh.from_pydata(verts, [], faces)
        mesh.polygons.foreach_set("use_smooth", smooth)
        mesh.uv_layers.new(name="UVMap").data.foreach_set("uv", np.array(uvs, dtype=np.float32).ravel())
        mesh.materials.append(material(name))
        obj = bpy.data.objects.new(f"room_{name}", mesh)
        bpy.context.scene.collection.objects.link(obj)
        if name not in ("screen", "paint", "pictures", "rug", "floor", "olive", "bougainvillea", "ivy_a", "ivy_b", "view", "lens", "plaster"):
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(mesh)
            bm.free()
        if name == "plaster":
            bm = bmesh.new()
            bm.from_mesh(mesh)
            for f in bm.faces:
                if f.normal.z > 0:
                    f.normal_flip()
            bm.to_mesh(mesh)
            bm.free()
        if any(smooth):
            mesh.set_sharp_from_angle(angle=math.radians(38))
        made.append(obj)
    return made


def drop_unseen(objects):
    """Deletes every face no visitor can see from anywhere in the room (backs, bottoms, buried parts)."""
    from mathutils.bvhtree import BVHTree
    see_through = ("room_lens", "room_glow", "room_view", "room_olive", "room_bougainvillea", "room_ivy_a", "room_ivy_b")
    verts, faces = [], []
    for obj in objects:
        if obj.name not in see_through:
            base = len(verts)
            verts += [v.co.copy() for v in obj.data.vertices]
            faces += [tuple(i + base for i in p.vertices) for p in obj.data.polygons]
    tree = BVHTree.FromPolygons(verts, faces)
    eyes = [Vector((x, y, z)) for z in (1.6, 0.5, 2.9) for x in (0, -3.6, 3.9, -2, 2) for y in (-4.1, -1.6, 1.2, 3.9)]
    for obj in objects:
        if obj.name in see_through:
            continue
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        gone = []
        for face in bm.faces:
            middle = face.calc_center_median()
            ring = list(face.verts)[::max(1, len(face.verts) // 8)]
            spots = [middle] + [v.co.lerp(middle, t) for v in ring for t in (0.06, 0.5)]
            if face.calc_area() > 0.5:
                spots += [a.co.lerp(b.co, t).lerp(middle, k) for a, b in zip(ring, ring[1:] + ring[:1]) for t in (0.2, 0.4, 0.6, 0.8) for k in (0.05, 0.3, 0.6)]
            hit = False
            for eye in eyes:
                for spot in spots:
                    way = spot - eye
                    far = way.length
                    found = tree.ray_cast(eye, way / far, far - 0.004)
                    if found[0] is None:
                        if face.normal.dot(eye - middle) < 0:
                            face.normal_flip()  # light is baked on the side people see
                        hit = True
                        break
                if hit:
                    break
            if not hit:
                gone.append(face)
        bmesh.ops.delete(bm, geom=gone, context="FACES")
        bm.to_mesh(obj.data)
        bm.free()


def lights():
    scene = bpy.context.scene
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy, sun.data.angle, sun.data.color = 26, math.radians(1.2), (1, 0.74, 0.46)
    sun.rotation_euler = SUN.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun)

    def area(at, toward, size, watts, colour):
        light = bpy.data.objects.new("area", bpy.data.lights.new("area", "AREA"))
        light.data.shape, light.data.size, light.data.size_y = "RECTANGLE", *size
        light.data.energy, light.data.color = watts, colour
        light.location, light.rotation_euler = at, Vector(toward).to_track_quat("-Z", "Y").to_euler()
        light.visible_camera = False
        scene.collection.objects.link(light)

    for y, w in WINDOWS:  # skylight through every window
        area((HALF_W + 0.55, y, 1.95), (-1, 0, -0.15), (w * 1.05, 2.0), 120 * w, (1, 0.9, 0.82))
    area((0, -1.0, 4.4), (0, 0, -1), (5, 5), 110, (1, 0.86, 0.68))  # stands for light the short bounces lose
    for at, watts in (((0, 0.05, 3.35), 60), ((0, 0.05, 4.5), 14), ((1.3, 2.6, 1.32), 7), ((4.05, -3.2, 0.93), 7)):
        bulb = bpy.data.objects.new("bulb", bpy.data.lights.new("bulb", "POINT"))
        bulb.data.energy, bulb.data.color, bulb.data.shadow_soft_size = watts, (1, 0.72, 0.4), 0.12
        bulb.location = at
        scene.collection.objects.link(bulb)
    scene.world = bpy.data.worlds.new("dark")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)
    scene.render.engine = "CYCLES"
    scene.cycles.device, scene.cycles.samples, scene.cycles.use_denoising = "CPU", SAMPLES, True
    scene.cycles.max_bounces, scene.cycles.diffuse_bounces, scene.cycles.transparent_max_bounces = 6, 5, 16


def look(path):
    scene = bpy.context.scene
    camera = bpy.data.objects.new("eye", bpy.data.cameras.new("eye"))
    camera.data.lens_unit, camera.data.angle = "FOV", math.radians(82)
    x, y, z, turn = (float(v) for v in arg("--eye", "0,-4.2,1.75,0").split(","))
    camera.location = (x, y, z)
    camera.rotation_euler = (math.radians(86), 0, math.radians(turn))
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.render.resolution_x, scene.render.resolution_y = 1120, 630
    scene.view_settings.view_transform, scene.view_settings.exposure = "AgX", 0.2
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def panorama(path):
    """What brass reflects: the whole room seen from its middle, laid out as three expects an equirectangular picture."""
    scene = bpy.context.scene
    camera = bpy.data.objects.new("pano", bpy.data.cameras.new("pano"))
    camera.data.type, camera.data.panorama_type = "PANO", "EQUIRECTANGULAR"
    camera.location, camera.rotation_euler = (0, 0.3, 1.5), (math.pi / 2, 0, -math.pi / 2)
    scene.collection.objects.link(camera)
    scene.camera, scene.cycles.samples = camera, 48
    scene.render.resolution_x, scene.render.resolution_y = 512, 256
    scene.view_settings.view_transform, scene.view_settings.exposure = "Standard", 0
    scene.render.image_settings.file_format, scene.render.image_settings.quality = "JPEG", 90
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for step in (shell, view, front_door, screen_wall, paintings, cork_board, bookcases, desk, plants, armchair, lantern, rug):
        step()
    objects = build()
    if not LOOK:
        drop_unseen(objects)
    lights()
    for obj in objects:
        if obj.name == "room_view":
            obj.visible_diffuse = obj.visible_shadow = False
        if obj.name in ("room_glow", "room_lens"):
            obj.visible_shadow = obj.visible_diffuse = False
    count = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objects}
    print("triangles", sum(count.values()), count)
    if LOOK:
        look(LOOK)
        return
    panorama(os.path.join(OUT, "room_library_reflection.jpg"))
    if "--panorama" in sys.argv:
        return
    scene_samples = bpy.context.scene.cycles
    scene_samples.samples = SAMPLES
    import room_library_pack
    room_library_pack.finish(objects, OUT, SIZE, NOT_BAKED)


sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
main()
