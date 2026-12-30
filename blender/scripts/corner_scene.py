"""The corner look test: the A05 cafe, a simple A02 fountain and A03 paving, in three lights from one camera.

    blender --background --factory-startup --python blender/scripts/corner_scene.py -- <out-dir> [samples] [percent] [mood]

Writes corner-afternoon.png, corner-dusk.png and corner-night.png (1920x1080 at 100 percent).
Opens and saves no .blend file. Every material is a procedural placeholder.
"""

import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import corner_cafe  # noqa: E402
import corner_plants  # noqa: E402
import corner_roof  # noqa: E402
from corner_kit import Model, arch, corner_materials, material, place  # noqa: E402

FOUNTAIN = (6.3, -7.6)
POOL_R = 2.5
RINGS_TO = 5.6
LITE_X, LITE_Y = (-13, 17), (-16, 5.3)  # the paved area kept for the game
DECK_CENTRE, DECK_RADII = (0.1, -1.0), (5.02, 3.92)
LAMPS = ((-5.4, -7.4), (11.6, -2.6), (8.9, -11.6))  # the first and last stand just outside the picture

# colour values are linear RGB; `sky` runs from the horizon up
MOODS = {
    "afternoon": dict(sun=9.5, sun_colour=(1.0, 0.64, 0.33), sun_dir=(0.70, 0.62, -0.60), sun_size=0.03,
                      sky=((1.0, 0.50, 0.30), (0.42, 0.42, 0.80), (0.10, 0.24, 0.72)), cloud=(1.0, 0.55, 0.45), sky_power=0.95,
                      glow=5.0, lamp=1.2, exposure=0.0),
    "dusk": dict(sun=0.9, sun_colour=(1.0, 0.42, 0.30), sun_dir=(0.85, 0.45, -0.25), sun_size=0.2,
                 sky=((0.90, 0.32, 0.20), (0.34, 0.20, 0.42), (0.07, 0.11, 0.32)), cloud=(0.85, 0.32, 0.36), sky_power=0.55,
                 glow=14.0, lamp=5.0, exposure=1.0),
    "night": dict(sun=0.35, sun_colour=(0.42, 0.58, 1.0), sun_dir=(0.45, 0.7, -0.85), sun_size=0.05,
                  sky=((0.055, 0.075, 0.17), (0.022, 0.035, 0.11), (0.008, 0.014, 0.055)), cloud=(0.05, 0.065, 0.13), sky_power=0.9,
                  glow=18.0, lamp=6.5, exposure=0.8),
}


def scene_materials():
    extra = {
        "cob_sand": ((0.60, 0.37, 0.22), 0.25), "cob_rose": ((0.47, 0.23, 0.17), 0.25),
        "cob_violet": ((0.24, 0.15, 0.20), 0.25), "cob_light": ((0.68, 0.46, 0.29), 0.2),
        "burgundy": ((0.20, 0.03, 0.05), 0.3),
    }
    made = {key: material(f"corner_{key}", colour, 0.75, vary=vary, scale=7, bump=0.35) for key, (colour, vary) in extra.items()}
    made["joint"] = material("corner_joint", (0.22, 0.13, 0.08), 0.95, vary=0.2, scale=5)
    made["fountain"] = material("corner_fountain", (0.66, 0.44, 0.27), 0.6, vary=0.25, scale=6, bump=0.5, coat=0.15)
    made["pool"] = material("corner_pool", (0.004, 0.22, 0.26), 0.06, vary=0.5, scale=2.2, bump=0.35, coat=0.6)
    made["foam"] = material("corner_foam", (0.85, 0.93, 0.95), 0.4)
    stream = material("corner_stream", (0.80, 0.92, 0.96), 0.08)
    stream.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = 0.3
    made["stream"] = stream
    made["blossom"] = material("corner_blossom", (0.50, 0.07, 0.42), 0.6, vary=0.35, scale=9)
    made["cypress"] = material("corner_cypress", (0.045, 0.085, 0.03), 0.9, vary=0.4, scale=5, bump=0.8)
    made["hill"] = material("corner_hill", (0.20, 0.19, 0.12), 1.0, vary=0.4, scale=0.4)
    for kind in ("roof", "canvas", "plaster", "fan_paving", "bougainvillea", "olive_branch"):  # painted by corner_export.py
        made[kind] = material(f"corner_{kind}", (0.5, 0.5, 0.5))
    return {**corner_materials(), **made}


class Stones:
    """Cobbles gathered into one mesh per colour."""

    def __init__(self, model):
        self.model, self.parts = model, {}

    def add(self, corners, kind, height=0.035, inset=0.88):
        """`corners`: four (x, y) in order. The top is inset, which reads as a worn edge."""
        verts, faces = self.parts.setdefault(kind, ([], []))
        n = len(verts)
        cx, cy = (sum(c[i] for c in corners) / 4 for i in (0, 1))
        top = height + self.model.random.uniform(-0.007, 0.007)
        if self.model.lite:
            if not (LITE_X[0] < cx < LITE_X[1] and LITE_Y[0] < cy < LITE_Y[1]):
                return
            verts += [(x, y, 0.012) for x, y in corners]
            verts += [(cx + (x - cx) * inset, cy + (y - cy) * inset, top) for x, y in corners]
            faces += [(n + i, n + (i + 1) % 4, n + 4 + (i + 1) % 4, n + 4 + i) for i in range(4)]
            faces.append((n + 4, n + 5, n + 6, n + 7))
            return
        verts += [(x, y, 0) for x, y in corners]
        verts += [(cx + (x - cx) * 0.97, cy + (y - cy) * 0.97, top * 0.65) for x, y in corners]
        verts += [(cx + (x - cx) * inset, cy + (y - cy) * inset, top) for x, y in corners]
        for low in (0, 4):
            faces += [(n + low + i, n + low + (i + 1) % 4, n + low + 4 + (i + 1) % 4, n + low + 4 + i) for i in range(4)]
        faces.append((n + 8, n + 9, n + 10, n + 11))

    def finish(self):
        for kind, (verts, faces) in self.parts.items():
            mesh = bpy.data.meshes.new(kind)
            mesh.from_pydata(verts, [], faces)
            self.model.add(mesh, kind, smooth=self.model.lite)
            if self.model.lite:  # flat tops, sides that round away: a worn edge without extra triangles
                mesh.normals_split_custom_set_from_vertices([self.normal(verts, i) for i in range(len(verts))])

    @staticmethod
    def normal(verts, i):
        if i % 8 > 3:
            return 0, 0, 1
        base = i - i % 8
        x, y = (verts[i][k] - sum(verts[base + c][k] for c in range(4)) / 4 for k in (0, 1))
        return Vector((x, y, 0.1)).normalized()


def field(m, hole):
    """The painted fan paving as one flat sheet with a round hole for the fountain's rings."""
    fx, fy = FOUNTAIN
    corners = [math.atan2(y - fy, x - fx) for x in LITE_X for y in LITE_Y]
    angles = sorted([2 * math.pi * i / 96 - math.pi for i in range(96)] + corners)
    verts = []
    for a in angles:
        c, s = math.cos(a), math.sin(a)
        reach = min(((LITE_X[c > 0] - fx) / c if abs(c) > 1e-9 else math.inf), ((LITE_Y[s > 0] - fy) / s if abs(s) > 1e-9 else math.inf))
        verts += [(fx + hole * c, fy + hole * s, 0.03), (fx + reach * c, fy + reach * s, 0.03)]
    n = len(angles)
    mesh = bpy.data.meshes.new("field")
    mesh.from_pydata(verts, [], [(2 * i, 2 * i + 1, 2 * ((i + 1) % n) + 1, 2 * ((i + 1) % n)) for i in range(n)])
    m.add(mesh, "fan_paving")


def paving(m):
    fx, fy = FOUNTAIN
    r = m.random
    ground = bpy.data.meshes.new("joints")
    ground.from_pydata([(-26, -26, 0.012), (34, -26, 0.012), (34, 14, 0.012), (-26, 14, 0.012)], [], [(0, 1, 2, 3)])
    m.add(ground, "joint")
    stones = Stones(m)
    colours = ("cob_sand", "cob_sand", "cob_rose", "cob_rose", "cob_violet", "cob_light")
    ring, radius = 0, POOL_R + 0.42
    while radius < RINGS_TO:
        band = ring in (3, 4, 8)
        deep = 0.27
        count = round(2 * math.pi * radius / (0.52 if band else 0.36))
        for i in range(count):
            a0, a1 = ((i + g + 0.5 * (ring % 2)) * 2 * math.pi / count for g in (0.03, 0.97))
            corners = [(fx + k * math.cos(a), fy + k * math.sin(a)) for k, a in ((radius + 0.01, a0), (radius + deep - 0.01, a0), (radius + deep - 0.01, a1), (radius + 0.01, a1))]
            stones.add(corners, "burgundy" if ring in (3, 4) else "cob_light" if band else r.choice(colours))
        ring, radius = ring + 1, radius + deep
    if m.lite:
        field(m, radius - 0.03)
        stones.finish()
        return
    row, y = 0, -20.0
    while y < 11:
        x = -18.0 + (row % 2) * 0.17
        while x < 28:
            wide = r.uniform(0.26, 0.44)
            cx, cy = x + wide / 2, y + 0.13
            in_ring = math.hypot(cx - fx, cy - fy) < radius + 0.12
            on_deck = ((cx - DECK_CENTRE[0]) / DECK_RADII[0]) ** 2 + ((cy - DECK_CENTRE[1]) / DECK_RADII[1]) ** 2 < 1
            if not in_ring and not on_deck:
                stones.add([(x + 0.01, y + 0.01), (x + wide - 0.01, y + 0.01), (x + wide - 0.01, y + 0.25), (x + 0.01, y + 0.25)], r.choice(colours))
            x += wide
        row, y = row + 1, y + 0.26
    stones.finish()


def ring_solid(m, profile, kind, steps=96, lobes=0, depth=0.0, start=0.0, sweep=2 * math.pi, bevel=0.0):
    """A closed (radius, height) profile swept round the fountain; `lobes` flutes its outer edge."""
    steps = max(2, steps // 2) if m.lite else steps
    closed = sweep >= 2 * math.pi
    rows = steps if closed else steps + 1
    fx, fy = FOUNTAIN
    peak = max(p[0] for p in profile)
    verts, faces, n = [], [], len(profile)
    for i in range(rows):
        a = start + sweep * i / steps
        flute = depth * (1 - abs(math.sin(lobes * a / 2))) if lobes else 0
        verts += [(fx + (q - flute * (q / peak) ** 2) * math.cos(a), fy + (q - flute * (q / peak) ** 2) * math.sin(a), z) for q, z in profile]
    for i in range(steps):
        a, b = i * n, ((i + 1) % rows) * n
        faces += [(a + k, b + k, b + (k + 1) % n, a + (k + 1) % n) for k in range(n)]
    if not closed:
        faces += [tuple(range(n)), tuple(reversed(range(steps * n, steps * n + n)))]
    mesh = bpy.data.meshes.new("ring")
    mesh.from_pydata(verts, [], faces)
    return m.add(mesh, kind, bevel=bevel, smooth=bool(lobes))


def disc(m, radius, z, kind):
    fx, fy = FOUNTAIN
    mesh = bpy.data.meshes.new("disc")
    mesh.from_pydata([(fx + radius * math.cos(a), fy + radius * math.sin(a), z) for a in (2 * math.pi * i / 72 for i in range(72))], [], [tuple(range(72))])
    m.add(mesh, kind)


def fountain(m):
    fx, fy = FOUNTAIN
    facing = -math.pi / 2 - 0.12
    ring_solid(m, [(POOL_R - 0.28, 0), (POOL_R + 0.02, 0), (POOL_R + 0.02, 0.6), (POOL_R - 0.28, 0.6)], "fountain")
    for i in range(22):
        ring_solid(m, [(POOL_R - 0.1, 0), (POOL_R + 0.2, 0), (POOL_R + 0.2, 0.14), (POOL_R - 0.1, 0.14)], "fountain", 5, start=2 * math.pi * i / 22, sweep=2 * math.pi / 22 - 0.012, bevel=0.02)
        ring_solid(m, [(POOL_R - 0.34, 0.6), (POOL_R + 0.1, 0.6), (POOL_R + 0.1, 0.74), (POOL_R - 0.34, 0.74)], "trim", 5, start=2 * math.pi * i / 22, sweep=2 * math.pi / 22 - 0.012, bevel=0.03)
    for i in range(6):
        a = facing + math.pi / 6 + i * math.pi / 3
        at = lambda k, z: (fx + k * math.cos(a), fy + k * math.sin(a), z)
        m.box(at(POOL_R - 0.04, 0.4), (0.52, 0.62, 0.8), "fountain", (0, 0, a), 0.03)
        m.box(at(POOL_R - 0.04, 0.82), (0.6, 0.72, 0.12), "trim", (0, 0, a), 0.035)
        m.box(at(POOL_R, 0.09), (0.6, 0.72, 0.18), "trim", (0, 0, a), 0.03)
    for i in range(6):  # the burgundy panels with a gold leaf, one per bay
        a = facing + i * math.pi / 3
        ring_solid(m, [(POOL_R, 0.18), (POOL_R + 0.05, 0.18), (POOL_R + 0.05, 0.56), (POOL_R, 0.56)], "burgundy", 16, start=a - 0.36, sweep=0.72)
        def gold(points, radius=0.013):
            m.tube([(fx + (POOL_R + 0.065) * math.cos(a + s), fy + (POOL_R + 0.065) * math.sin(a + s), z) for s, z in points], radius, "brass")
        gold([(-0.36, 0.18), (0.36, 0.18)])
        gold([(0.33 * math.cos(t), 0.19 + 0.35 * math.sin(t)) for t in (math.pi * k / 20 for k in range(21))], 0.017)
        for side in (-1, 1):
            gold([(0, 0.2), (side * 0.045, 0.3), (0, 0.46)])
            gold([(0, 0.2), (side * 0.08, 0.25), (side * 0.12, 0.38), (side * 0.15, 0.39)])
    disc(m, POOL_R - 0.25, 0.52, "pool")
    ring_solid(m, [(0.01, 0.3), (0.78, 0.3), (0.78, 0.62), (0.72, 0.68), (0.01, 0.68)], "fountain")
    ring_solid(m, [(0.01, 0.68), (0.55, 0.68), (0.6, 0.76), (0.55, 0.86), (0.4, 0.95), (0.34, 1.15), (0.36, 1.35), (0.46, 1.5), (0.5, 1.56), (0.44, 1.62), (0.01, 1.62)], "fountain", 144, 16, 0.045)
    ring_solid(m, [(0.01, 1.6), (0.42, 1.6), (0.8, 1.72), (1.14, 1.92), (1.3, 2.05), (1.38, 2.14), (1.36, 2.24), (1.26, 2.28), (1.14, 2.24), (1.08, 2.14), (0.01, 2.1)], "fountain", 192, 24, 0.07)
    disc(m, 1.12, 2.2, "pool")
    ring_solid(m, [(0.01, 2.1), (0.34, 2.1), (0.36, 2.28), (0.22, 2.38), (0.18, 2.55), (0.26, 2.7), (0.46, 2.82), (0.54, 2.88), (0.52, 2.95), (0.42, 2.95), (0.38, 2.88), (0.01, 2.86)], "fountain", 128, 16, 0.03)
    disc(m, 0.42, 2.92, "pool")
    m.lathe((fx, fy, 2.9), [(0.13, 0), (0.15, 0.08), (0.07, 0.14), (0.08, 0.18), (0.13, 0.27), (0.1, 0.4), (0.03, 0.48), (0.01, 0.5)], "trim")
    r = m.random
    for count, edge, reach, high, low in ((12, 1.33, 0.3, 2.24, 0.52), (8, 0.52, 0.26, 2.94, 2.2)):
        for i in range(count):
            a = 2 * math.pi * (i + 0.5) / count
            for _ in range(5 if low < 1 else 2):
                b, far = a + r.uniform(-0.055, 0.055), reach * r.uniform(0.75, 1.1)
                m.tube([(fx + (edge + far * math.sqrt(t)) * math.cos(b), fy + (edge + far * math.sqrt(t)) * math.sin(b), high - (high - low) * t * t) for t in (k / 14 for k in range(15))], r.uniform(0.006, 0.014), "stream")
            for _ in range(22 if low < 1 else 6):
                b, k, s = a + r.gauss(0, 0.05), edge + reach + r.gauss(0, 0.07), r.uniform(0.012, 0.04)
                m.lathe((fx + k * math.cos(b), fy + k * math.sin(b), low - s * 0.4), [(0.3, 0), (0.9, 0.6), (0.3, 1.3)] if m.lite else [(0.3, 0), (0.9, 0.4), (0.9, 0.9), (0.3, 1.3)], "foam", steps=7, scale=s)


def pool_lights():
    """Lights under the falling water; they only matter once the sun is low."""
    fx, fy = FOUNTAIN
    for i in range(6):
        a = 2 * math.pi * (i + 0.25) / 6
        data = bpy.data.lights.new("pool_light", "POINT")
        data.energy, data.color, data.shadow_soft_size = 3.5, (1.0, 0.78, 0.5), 0.08
        light = bpy.data.objects.new("pool_light", data)
        light.location = (fx + 1.25 * math.cos(a), fy + 1.25 * math.sin(a), 0.62)
        light.visible_camera = light.visible_glossy = False
        bpy.context.scene.collection.objects.link(light)


def flowers(m, x, y, base, spread):
    if m.lite:
        corner_plants.bunch(m, "bougainvillea", corner_plants.BOUGAINVILLEA, (x, y, base - 0.16), 18, (spread * 1.9, spread * 2.5))
        return
    r = m.random
    cloud = lambda n, grow: [(x + spread * grow * math.sin(p) * math.cos(a), y + spread * grow * math.sin(p) * math.sin(a), base + spread * 0.95 * grow * math.cos(p))
                             for p, a in ((math.acos(r.uniform(-0.1, 1)), r.uniform(0, 6.283)) for _ in range(n))]
    corner_plants.leaves(m, cloud(170, 0.85), 0.04, ("leaf_a", "leaf_b"), 0.13)
    corner_plants.leaves(m, cloud(330, 1.0), 0.05, ("blossom",), 0.085)


def planters(m):
    fx, fy = FOUNTAIN
    pot = [(0.16, 0), (0.2, 0.05), (0.33, 0.24), (0.34, 0.36), (0.24, 0.52), (0.26, 0.58), (0.02, 0.56)]
    for a in (-2.45, -0.75, 0.6, 2.5):
        x, y = fx + 3.05 * math.cos(a), fy + 3.05 * math.sin(a)
        m.lathe((x, y, 0.02), pot, "brass", steps=36, scale=1.05)
        flowers(m, x, y, 0.66, 0.46)
    for x, y in ((-5.6, -3.6), (5.3, 0.4)):
        m.lathe((x, y, 0.02), pot, "clay", steps=36, scale=1.3)
        flowers(m, x, y, 0.82, 0.55)


def street_lamps(m):
    for x, y in LAMPS:
        m.lathe((x, y, 0.02), [(0.24, 0), (0.24, 0.12), (0.13, 0.2), (0.09, 0.5), (0.05, 0.6), (0.045, 2.55), (0.09, 2.6), (0.1, 2.68)], "iron", steps=16)
        corner_cafe.lantern(m, (x, y, 2.76), 1.6)


def backdrop(m):
    """Plain stand-ins for the neighbours: an arcade, cypresses and hills."""
    wide, spring, bays = 2.5, 2.1, 7
    start, y = 5.6, 5.4
    outline = [(start, 0), (start + bays * 3.4, 0), (start + bays * 3.4, 4.6), (start, 4.6)]
    openings = [arch(start + 1.7 + i * 3.4, wide, spring, base=0.001) for i in range(bays)]
    m.panel([outline, *openings], 0.6, "stone", place((0, y, 0)))
    m.box((start + bays * 1.7, y + 2.6, 2.3), (bays * 3.4, 0.2, 4.6), "wood", bevel=0)
    m.box((start + bays * 1.7, y, 4.68), (bays * 3.4 + 0.3, 0.9, 0.2), "trim")
    for i in range(round(bays * 3.4 / 0.27)):
        for k in range(4):
            corner_roof.tile(m, Matrix.Translation((start + 0.1 + i * 0.27, y - 0.55 + k * 0.36, 4.82 + k * 0.13)) @ Matrix.Rotation(0.3, 4, "X"), m.random.choice(("tile_a", "tile_b", "tile_c")))
    for i in range(bays):
        corner_cafe.lantern(m, (start + 1.7 + i * 3.4, y + 0.9, 2.2), 1.3)
    m.box((-14, 4.6, 1.5), (18, 0.6, 3.0), "plaster" if m.lite else "stone", bevel=0)
    if m.lite:  # bougainvillea spilling over the garden wall
        for i in range(26):
            at = (-13.5 + i * 0.4 + m.random.uniform(-0.2, 0.2), 4.2, 2.95 + m.random.uniform(-0.25, 0.15))
            m.card("bougainvillea", corner_plants.BOUGAINVILLEA[i % 3], place(at, (m.random.uniform(0.2, 0.9), m.random.uniform(-0.5, 0.5), 0)), m.random.uniform(1.2, 1.9))
    m.box((-14, 4.6, 3.08), (18.2, 0.85, 0.18), "trim")
    for x, y, high in ((-7.2, 6.6, 6.6), (-9.0, 7.4, 7.6), (-12.4, 6.8, 6.2), (4.6, 8.8, 7.4), (18.5, 10.5, 8.2), (22, 11, 7.0)):
        m.lathe((x, y, 0), [(0.15, 0), (0.55, 0.8), (0.78, 2.2), (0.66, 4.0), (0.3, 5.6), (0.02, 6.4)], "cypress", steps=18, scale=high / 6.4)
    for x, y, size, high in ((-45, 95, 48, 15), (18, 120, 60, 21), (75, 100, 45, 15)):
        profile = [(size * (1 - t), high * math.sin(t * math.pi / 2)) for t in (k / 10 for k in range(10))]
        m.lathe((x, y, -0.5), [*profile, (0.5, high)], "hill", steps=48)


def sky(world, mood):
    nodes, links = world.node_tree.nodes, world.node_tree.links
    nodes.clear()
    out, back = nodes.new("ShaderNodeOutputWorld"), nodes.new("ShaderNodeBackground")
    where, split, ramp = nodes.new("ShaderNodeTexCoord"), nodes.new("ShaderNodeSeparateXYZ"), nodes.new("ShaderNodeValToRGB")
    links.new(where.outputs["Generated"], split.inputs[0])
    links.new(split.outputs["Z"], ramp.inputs["Fac"])
    stops = ramp.color_ramp.elements
    stops[0].position, stops[0].color = 0.0, (*mood["sky"][0], 1)
    stops[1].position, stops[1].color = 0.55, (*mood["sky"][2], 1)
    stops.new(0.2).color = (*mood["sky"][1], 1)
    stretch, noise, mask, mix = nodes.new("ShaderNodeMapping"), nodes.new("ShaderNodeTexNoise"), nodes.new("ShaderNodeValToRGB"), nodes.new("ShaderNodeMix")
    stretch.inputs["Scale"].default_value = (1.6, 1.6, 6.5)
    noise.inputs["Scale"].default_value, noise.inputs["Detail"].default_value = 1.7, 7
    links.new(where.outputs["Generated"], stretch.inputs["Vector"])
    links.new(stretch.outputs[0], noise.inputs["Vector"])
    links.new(noise.outputs["Fac"], mask.inputs["Fac"])
    mask.color_ramp.elements[0].position, mask.color_ramp.elements[1].position = 0.5, 0.72
    mix.data_type = "RGBA"
    links.new(mask.outputs["Color"], mix.inputs["Factor"])
    links.new(ramp.outputs["Color"], mix.inputs["A"])
    mix.inputs["B"].default_value = (*mood["cloud"], 1)
    links.new(mix.outputs["Result"], back.inputs[0])
    back.inputs[1].default_value = mood["sky_power"]
    links.new(back.outputs[0], out.inputs[0])


def set_mood(scene, sun, base_energy, mood):
    sky(scene.world, mood)
    sun.data.energy, sun.data.color, sun.data.angle = mood["sun"], mood["sun_colour"], mood["sun_size"]
    sun.rotation_euler = Vector(mood["sun_dir"]).to_track_quat("-Z", "Y").to_euler()
    bpy.data.materials["corner_glow"].node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = mood["glow"]
    for lamp, energy in base_energy.items():
        lamp.energy = energy * mood["lamp"]
    scene.view_settings.exposure = mood["exposure"]


def use_gpu(scene, samples):
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type == "METAL"
    scene.cycles.device, scene.cycles.samples, scene.cycles.use_denoising = "GPU", samples, True
    scene.cycles.sample_clamp_indirect = 6


def build(lite=False):
    m = Model("corner_scene", scene_materials(), lite=lite)
    corner_cafe.build(m)
    paving(m)
    fountain(m)
    pool_lights()
    planters(m)
    street_lamps(m)
    backdrop(m)
    return m


def set_the_stage(samples, percent):
    """The one camera, the sun and the render settings; returns the sun."""
    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new("corner")
    scene.world.use_nodes = True
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    scene.collection.objects.link(sun)
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    camera.data.lens = 32
    camera.location = (1.6, -20.6, 3.5)
    camera.rotation_euler = (Vector((3.0, -3.0, 2.0)) - camera.location).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(camera)
    scene.camera = camera
    use_gpu(scene, samples)
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 1920, 1080, percent
    scene.render.use_persistent_data = True
    scene.view_settings.view_transform, scene.view_settings.look = "AgX", "AgX - Punchy"
    return sun


def render_moods(folder, sun, only=None, prefix="corner"):
    scene = bpy.context.scene
    base_energy = {lamp: lamp.energy for lamp in bpy.data.lights if lamp.type == "POINT"}
    for name, mood in MOODS.items():
        if only and name != only:
            continue
        set_mood(scene, sun, base_energy, mood)
        scene.render.filepath = os.path.join(os.path.abspath(folder), f"{prefix}-{name}.png")
        bpy.ops.render.render(write_still=True)


def main(folder, samples, percent, only=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build()
    sun = set_the_stage(samples, percent)
    print(f"corner_scene triangles={corner_cafe.triangles()} objects={len(bpy.data.objects)}")
    render_moods(folder, sun, only)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:]
    main(argv[0], int(argv[1]) if len(argv) > 1 else 128, int(argv[2]) if len(argv) > 2 else 100, argv[3] if len(argv) > 3 else None)
