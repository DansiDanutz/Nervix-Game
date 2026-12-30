"""Shapes and materials for the A05/A02/A03 corner models (corner_cafe.py). Metres, z up, front at -y."""

import math
import random

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

ARC_STEPS = 24


class Model:
    """Builds objects into one collection. All randomness comes from one seeded generator, so a rebuild is identical."""

    def __init__(self, name, materials, seed=5):
        self.collection = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(self.collection)
        self.materials = materials
        self.random = random.Random(seed)
        self.count = 0

    def add(self, data, material, matrix=None, bevel=0.0, smooth=False):
        self.count += 1
        obj = bpy.data.objects.new(f"{self.collection.name}_{self.count:04d}", data)
        self.collection.objects.link(obj)
        if material and not data.materials:
            data.materials.append(self.materials[material])
        if matrix is not None:
            obj.matrix_world = matrix
        if smooth and hasattr(data, "polygons"):
            for polygon in data.polygons:
                polygon.use_smooth = True
        if bevel:
            mod = obj.modifiers.new("edge", "BEVEL")
            mod.width, mod.segments, mod.limit_method = bevel, 2, "ANGLE"
        return obj

    def box(self, centre, size, material, rot=(0, 0, 0), bevel=0.02):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, vec=size, verts=bm.verts)
        return self.add(to_mesh(bm), material, place(centre, rot), bevel)

    def lathe(self, base, profile, material, rot=(0, 0, 0), steps=24, scale=1.0):
        """`profile`: (radius, height) pairs, bottom to top."""
        bm = bmesh.new()
        rings = [[bm.verts.new((r * scale * math.cos(a), r * scale * math.sin(a), z * scale))
                  for a in (2 * math.pi * i / steps for i in range(steps))] for r, z in profile]
        for low, high in zip(rings, rings[1:]):
            for i in range(steps):
                j = (i + 1) % steps
                bm.faces.new((low[i], low[j], high[j], high[i]))
        bm.faces.new(reversed(rings[0]))
        bm.faces.new(rings[-1])
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        return self.add(to_mesh(bm), material, place(base, rot), smooth=True)

    def tube(self, points, radius, material, cyclic=False):
        curve = bpy.data.curves.new("tube", "CURVE")
        curve.dimensions, curve.bevel_depth, curve.bevel_resolution, curve.use_fill_caps = "3D", radius, 3, True
        spline = curve.splines.new("POLY")
        spline.points.add(len(points) - 1)
        for p, co in zip(spline.points, points):
            p.co = (*co, 1)
        spline.use_cyclic_u = cyclic
        return self.add(curve, material)

    def panel(self, outlines, depth, material, matrix, bevel=0.0):
        """A flat shape (first outline, later ones cut out) in the local xz plane, `depth` thick."""
        curve = bpy.data.curves.new("panel", "CURVE")
        curve.dimensions, curve.fill_mode, curve.extrude, curve.bevel_depth = "2D", "BOTH", depth / 2 - bevel, bevel
        for outline in outlines:
            spline = curve.splines.new("POLY")
            spline.points.add(len(outline) - 1)
            for p, (x, z) in zip(spline.points, outline):
                p.co = (x, z, 0, 1)
            spline.use_cyclic_u = True
        return self.add(curve, material, matrix @ Matrix.Rotation(math.pi / 2, 4, "X"))


def to_mesh(bm):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("part")
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def place(at, rot=(0, 0, 0)):
    return Matrix.Translation(Vector(at)) @ Euler(rot).to_matrix().to_4x4()


def arch(x, width, spring, base=0.0, grow=0.0):
    """The outline of a round-headed opening."""
    r = width / 2 + grow
    head = [(x + r * math.cos(a), spring + r * math.sin(a)) for a in (math.pi * i / ARC_STEPS for i in range(ARC_STEPS + 1))]
    return [(x + r, base), *head, (x - r, base)]


def material(name, colour, rough=0.7, metal=0.0, vary=0.0, scale=4.0, bump=0.0, emit=0.0, brick=None, coat=0.0):
    """Colour with painted-looking variation and relief. `brick` = (width, height, mortar colour) lays courses in xz or xy."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = rough
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Coat Weight"].default_value = coat
    shader.inputs["Base Color"].default_value = (*colour, 1)
    if emit:
        shader.inputs["Emission Color"].default_value = (*colour, 1)
        shader.inputs["Emission Strength"].default_value = emit
    if not (vary or bump or brick):
        return mat
    where = nodes.new("ShaderNodeNewGeometry")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value, noise.inputs["Detail"].default_value = scale, 6
    links.new(where.outputs["Position"], noise.inputs["Vector"])
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.3, 0.7
    ramp.color_ramp.elements[0].color = (*[c * (1 - vary) for c in colour], 1)
    ramp.color_ramp.elements[1].color = (*[min(1, c * (1 + vary * 0.6)) for c in colour], 1)
    links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    out, height = ramp.outputs["Color"], noise.outputs["Fac"]
    if brick:
        width, course, mortar, flat = brick
        split, join = nodes.new("ShaderNodeSeparateXYZ"), nodes.new("ShaderNodeCombineXYZ")
        links.new(where.outputs["Position"], split.inputs[0])
        if flat:
            links.new(split.outputs["X"], join.inputs["X"])
            links.new(split.outputs["Y"], join.inputs["Y"])
        else:
            across = nodes.new("ShaderNodeMath")
            links.new(split.outputs["X"], across.inputs[0])
            links.new(split.outputs["Y"], across.inputs[1])
            links.new(across.outputs[0], join.inputs["X"])
            links.new(split.outputs["Z"], join.inputs["Y"])
        wall = nodes.new("ShaderNodeTexBrick")
        for key, value in (("Scale", 1), ("Brick Width", width), ("Row Height", course), ("Mortar Size", 0.012), ("Mortar Smooth", 0.6), ("Bias", -0.2)):
            wall.inputs[key].default_value = value
        wall.inputs["Mortar"].default_value = (*mortar, 1)
        links.new(join.outputs[0], wall.inputs["Vector"])
        links.new(out, wall.inputs["Color1"])
        tint = nodes.new("ShaderNodeMix")
        tint.data_type, tint.blend_type = "RGBA", "MULTIPLY"
        tint.inputs["Factor"].default_value = 1
        links.new(out, tint.inputs["A"])
        tint.inputs["B"].default_value = (0.84, 0.76, 0.70, 1)
        links.new(tint.outputs["Result"], wall.inputs["Color2"])
        out = wall.outputs["Color"]
        mix = nodes.new("ShaderNodeMath")
        mix.operation = "MULTIPLY_ADD"
        links.new(wall.outputs["Fac"], mix.inputs[0])
        mix.inputs[1].default_value = -1.5
        links.new(noise.outputs["Fac"], mix.inputs[2])
        height = mix.outputs[0]
    links.new(out, shader.inputs["Base Color"])
    if bump:
        relief = nodes.new("ShaderNodeBump")
        relief.inputs["Strength"].default_value, relief.inputs["Distance"].default_value = bump, 0.03
        links.new(height, relief.inputs["Height"])
        links.new(relief.outputs["Normal"], shader.inputs["Normal"])
    return mat


def glass(name):
    """Thin clear glass that lets light through without caustics."""
    mat = material(name, (1.0, 0.97, 0.92), rough=0.03)
    shader = mat.node_tree.nodes["Principled BSDF"]
    shader.inputs["Alpha"].default_value = 0.14
    return mat


def corner_materials():
    mortar = (0.36, 0.21, 0.12)
    return {
        "stone": material("corner_stone", (0.68, 0.43, 0.24), 0.85, vary=0.28, scale=3, bump=0.8, brick=(0.62, 0.3, mortar, False)),
        "trim": material("corner_trim", (0.74, 0.50, 0.30), 0.8, vary=0.22, scale=7, bump=0.7),
        "paving": material("corner_paving", (0.56, 0.29, 0.17), 0.8, vary=0.3, scale=4, bump=0.45, brick=(0.42, 0.24, (0.3, 0.17, 0.11), True)),
        "kerb": material("corner_kerb", (0.48, 0.28, 0.18), 0.85, vary=0.28, scale=6, bump=0.4),
        "tile_a": material("corner_tile_a", (0.62, 0.16, 0.08), 0.6, vary=0.25, scale=5, bump=0.15),
        "tile_b": material("corner_tile_b", (0.71, 0.24, 0.12), 0.6, vary=0.25, scale=5, bump=0.15),
        "tile_c": material("corner_tile_c", (0.52, 0.11, 0.07), 0.6, vary=0.25, scale=5, bump=0.15),
        "wood": material("corner_wood", (0.26, 0.10, 0.04), 0.5, vary=0.35, scale=9, bump=0.2, coat=0.2),
        "cane": material("corner_cane", (0.45, 0.19, 0.06), 0.5, vary=0.25, scale=20, bump=0.1),
        "teal": material("corner_teal", (0.02, 0.19, 0.18), 0.7, vary=0.25, scale=6, bump=0.08),
        "cream": material("corner_cream", (0.88, 0.76, 0.55), 0.6, vary=0.05),
        "iron": material("corner_iron", (0.05, 0.03, 0.02), 0.45, metal=0.7),
        "brass": material("corner_brass", (0.80, 0.46, 0.13), 0.28, metal=1.0),
        "glow": material("corner_glow", (1.0, 0.56, 0.18), emit=7.0),
        "clay": material("corner_clay", (0.62, 0.24, 0.12), 0.75, vary=0.18, scale=6, bump=0.15),
        "glaze": material("corner_glaze", (0.20, 0.33, 0.31), 0.25, vary=0.3, scale=14, coat=0.5),
        "bread": material("corner_bread", (0.74, 0.34, 0.08), 0.6, vary=0.25, scale=15),
        "leaf_a": material("corner_leaf_a", (0.12, 0.25, 0.03), 0.55, vary=0.3, scale=3),
        "leaf_b": material("corner_leaf_b", (0.22, 0.35, 0.05), 0.55, vary=0.3, scale=3),
        "olive": material("corner_olive", (0.20, 0.29, 0.13), 0.6, vary=0.25, scale=8),
        "lavender": material("corner_lavender", (0.36, 0.16, 0.62), 0.7),
        "glass": glass("corner_glass"),
        "dark": material("corner_dark", (0.09, 0.045, 0.02), 0.9),
    }
