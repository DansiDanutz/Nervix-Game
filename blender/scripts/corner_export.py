"""Export the corner look test as one light GLB, then render that same file from the look-test camera.

    blender --background --factory-startup --python blender/scripts/corner_export.py -- <out.glb> [picture-dir] [samples]

The lite build keeps the layout and joins everything that shares a material, so one material is one draw.
The painted pictures come from corner_textures.py; everything else is a flat colour with soft mottling.
No Draco (the repo's export contract). The GLB is a separate asset: nothing in the game loads it.
"""

import json
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import corner_light  # noqa: E402
import corner_pack  # noqa: E402
import corner_scene  # noqa: E402
import corner_walk  # noqa: E402

SMALL_PIECES = tuple(f"corner_{kind}" for kind in (
    "cob_sand", "cob_rose", "cob_violet", "cob_light", "tile_a", "tile_b", "tile_c",
    "leaf_a", "leaf_b", "lavender", "foam", "fan_paving"))  # mapped from above: no seams, so fewer vertices
OPEN_SURFACES = {f"corner_{kind}" for kind in ("tile_a", "tile_b", "tile_c", "leaf_a", "leaf_b", "roof", "canvas", "bougainvillea", "olive_branch", "cypress_tip", "glass", "stream")}  # seen from both sides
MOTTLE_SIZE, MOTTLE_METRES, MOTTLE_MEAN = 256, 1.6, 0.86
TEXTURES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "assets", "textures", "corner")
SURFACES = {"corner_stone": "wall", "corner_plaster": "plaster", "corner_roof": "roof", "corner_canvas": "canvas", "corner_fan_paving": "paving"}
MERGED = {"corner_tile_a": "corner_tile_b", "corner_tile_c": "corner_tile_b", "corner_joint": "corner_kerb"}  # too few pieces for a draw of their own
CUTOUTS = {"corner_bougainvillea": "bougainvillea", "corner_olive_branch": "olive"}
OWN_UVS = {"corner_roof", *CUTOUTS}  # laid by the model, not by world position
WATER = ("corner_game_pool", "corner_game_stream", "corner_game_foam")  # the game's water shaders lay their own pattern
BRICK, FLOOR_BRICKS, MORTAR = (0.42, 0.24), (4, 8), 0.74  # metres, bricks per picture, mortar shade
METRES = {"corner_stone": 2.3, "corner_plaster": 2.4, "corner_canvas": 0.9, "corner_fan_paving": 3.4, "corner_hill": 40, "corner_paving": (BRICK[0] * FLOOR_BRICKS[0], BRICK[1] * FLOOR_BRICKS[1])}  # per picture repeat


def image(name, rgb):
    """`rgb`: rows x columns x 3, display-referred, 0 to 1."""
    high, wide, _ = rgb.shape
    img = bpy.data.images.new(name, wide, high)
    img.pixels.foreach_set(np.dstack([rgb, np.ones((high, wide))]).astype(np.float32).ravel())
    img.file_format = "JPEG"
    img.update()
    img.pack()
    return img


def mottle_image():
    """Soft tiling brush mottling, the stand-in for hand-painted variation."""
    rng = np.random.default_rng(5)
    freq = np.hypot(*np.meshgrid(np.fft.fftfreq(MOTTLE_SIZE), np.fft.fftfreq(MOTTLE_SIZE)))
    freq[0, 0] = 1
    field = np.fft.ifft2(np.fft.fft2(rng.standard_normal((MOTTLE_SIZE, MOTTLE_SIZE))) / freq ** 1.5).real
    field = np.clip(MOTTLE_MEAN + field / field.std() * 0.055, 0.6, 1)
    return image("corner_mottle", np.repeat(field[:, :, None], 3, axis=2))


def floor_image():
    """The cafe floor's brick courses, tiling."""
    rng = np.random.default_rng(7)
    across, up = np.meshgrid(*(np.arange(MOTTLE_SIZE) / MOTTLE_SIZE * n for n in FLOOR_BRICKS))
    row = up.astype(int)
    across = across + 0.5 * (row % 2)
    shade = rng.uniform(0.76, 0.96, FLOOR_BRICKS[::-1])[row, across.astype(int) % FLOOR_BRICKS[0]]
    edge = np.minimum(np.minimum(across % 1, 1 - across % 1) * BRICK[0], np.minimum(up % 1, 1 - up % 1) * BRICK[1])
    joint = np.clip((edge - 0.006) / 0.008, 0, 1)
    return image("corner_floor", np.repeat((shade * (MORTAR + (1 - MORTAR) * joint))[:, :, None], 3, axis=2))


def shader_of(mat):
    return mat.node_tree.nodes["Principled BSDF"]


def picture_node(mat, file, data=False):
    node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = bpy.data.images.load(os.path.abspath(os.path.join(TEXTURES, file)), check_existing=True)
    if data:
        node.image.colorspace_settings.name = "Non-Color"
    return node


def painted_surface(mat, picture):
    nodes, links, shader = mat.node_tree.nodes, mat.node_tree.links, shader_of(mat)
    links.new(picture_node(mat, f"{picture}.jpg").outputs["Color"], shader.inputs["Base Color"])
    bump, split = nodes.new("ShaderNodeNormalMap"), nodes.new("ShaderNodeSeparateColor")
    links.new(picture_node(mat, f"{picture}_normal.jpg", True).outputs["Color"], bump.inputs["Color"])
    links.new(bump.outputs["Normal"], shader.inputs["Normal"])
    links.new(picture_node(mat, f"{picture}_rough.jpg", True).outputs["Color"], split.inputs["Color"])
    links.new(split.outputs["Green"], shader.inputs["Roughness"])


def cut_out(mat, picture):
    """Hard-edged transparency (glTF MASK), so the game needs no sorting."""
    nodes, links, shader = mat.node_tree.nodes, mat.node_tree.links, shader_of(mat)
    sheet, edge = picture_node(mat, f"{picture}.png"), nodes.new("ShaderNodeMath")
    edge.operation = "ROUND"
    links.new(sheet.outputs["Color"], shader.inputs["Base Color"])
    links.new(sheet.outputs["Alpha"], edge.inputs[0])
    links.new(edge.outputs[0], shader.inputs["Alpha"])
    shader.inputs["Roughness"].default_value = 0.75


def game_material(source, mottle):
    """A plain glTF material: picture x colour. Procedural noise does not survive export."""
    name = source.name
    old = shader_of(source)
    mat = bpy.data.materials.new(name.replace("corner_", "corner_game_"))
    mat.use_nodes = True
    nodes, links, new = mat.node_tree.nodes, mat.node_tree.links, shader_of(mat)
    for key in ("Roughness", "Metallic", "Alpha", "Emission Color", "Emission Strength"):
        new.inputs[key].default_value = old.inputs[key].default_value
    mat.use_backface_culling = name not in OPEN_SURFACES
    if name in SURFACES or name in CUTOUTS:
        painted_surface(mat, SURFACES[name]) if name in SURFACES else cut_out(mat, CUTOUTS[name])
        return mat
    picture = nodes.new("ShaderNodeTexImage")
    picture.image = floor_image() if name == "corner_paving" else mottle
    mix = nodes.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs["Factor"].default_value = 1
    links.new(picture.outputs["Color"], mix.inputs["A"])
    mix.inputs["B"].default_value = (*brighten(old.inputs["Base Color"].default_value), 1)
    links.new(mix.outputs["Result"], new.inputs["Base Color"])
    return mat


def brighten(colour):
    """Undo the mottle's average darkening (its mean is display-referred)."""
    return [min(1, c / MOTTLE_MEAN ** 2.2) for c in colour[:3]]


def baked_mesh(obj, graph):
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(graph), depsgraph=graph)
    mesh.transform(obj.matrix_world)
    if obj.matrix_world.determinant() < 0:
        mesh.flip_normals()
    return mesh


def lay_uvs(mesh, metres, from_above):
    """World-size texture coordinates from the axis each face looks along, or all from above (no seams, so fewer vertices)."""
    while mesh.uv_layers:
        mesh.uv_layers.remove(mesh.uv_layers[0])
    count = len(mesh.loops)
    points, corner, normals = np.empty(len(mesh.vertices) * 3), np.empty(count, dtype=int), np.empty(len(mesh.polygons) * 3)
    sizes = np.empty(len(mesh.polygons), dtype=int)
    mesh.vertices.foreach_get("co", points)
    mesh.loops.foreach_get("vertex_index", corner)
    mesh.polygons.foreach_get("normal", normals)
    mesh.polygons.foreach_get("loop_total", sizes)
    at = points.reshape(-1, 3)[corner]
    axis = np.repeat(np.abs(normals.reshape(-1, 3)).argmax(axis=1), sizes)
    axis = np.full(count, 2) if from_above else axis
    uv = np.where((axis == 2)[:, None], at[:, :2], np.stack([np.where(axis == 0, at[:, 1], at[:, 0]), at[:, 2]], axis=1))
    mesh.uv_layers.new(name="UVMap").data.foreach_set("uv", (uv / metres).astype(np.float32).ravel())


def join_by_material(model):
    """One object per material, in world space."""
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    parts = {}
    for obj in [o for o in model.collection.objects if o.type in {"MESH", "CURVE"}]:
        mesh = baked_mesh(obj, graph)
        source = bpy.data.materials[MERGED.get(mesh.materials[0].name, mesh.materials[0].name)]
        parts.setdefault(source.name, (source, []))[1].append(mesh)
    for obj in [o for o in model.collection.objects if o.type in {"MESH", "CURVE"}]:
        bpy.data.objects.remove(obj)
    mottle = mottle_image()
    return [joined(source, meshes, mottle) for _, (source, meshes) in sorted(parts.items())]


def joined(source, meshes, mottle):
    name = source.name
    objects = [bpy.data.objects.new(name, mesh) for mesh in meshes]
    for obj in objects:
        bpy.context.scene.collection.objects.link(obj)
    with bpy.context.temp_override(active_object=objects[0], object=objects[0], selected_objects=objects, selected_editable_objects=objects):
        bpy.ops.object.join()
    mesh = objects[0].data
    mesh.name = objects[0].name
    if name not in OWN_UVS:
        lay_uvs(mesh, METRES.get(name, MOTTLE_METRES), name in SMALL_PIECES)
    mesh.materials.clear()
    mesh.materials.append(game_material(source, mottle))
    mesh.polygons.foreach_set("material_index", np.zeros(len(mesh.polygons), dtype=np.int32))
    return objects[0]


def export(objects, path):
    for obj in bpy.context.view_layer.objects:
        obj.select_set(obj in objects)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
        export_draco_mesh_compression_enable=False, export_cameras=False, export_lights=False,
        export_animations=False, export_image_format="AUTO", export_vertex_color="NONE")


def look_like_the_picture(samples):
    """The look-test camera, sky and afternoon sun around the game's own surfaces."""
    glow = next(m for m in bpy.data.materials if m.name.startswith("corner_game_glow") and m.users)
    bpy.data.materials["corner_glow"].name = "old_glow"
    glow.name = "corner_glow"
    return corner_scene.set_the_stage(samples, 100)


def bake_light(baked, path, samples):
    """Beside the GLB: the light picture, the sky and what the game's corner view must know."""
    base = os.path.splitext(path)[0].removesuffix("_cafe")
    mood = corner_scene.MOODS["afternoon"]
    sun = look_like_the_picture(samples)
    corner_scene.set_mood(bpy.context.scene, sun, {lamp: lamp.energy for lamp in bpy.data.lights if lamp.type == "POINT"}, mood)
    scale = corner_light.bake(baked, f"{base}_light.jpg", samples)
    corner_light.sky_picture(f"{base}_sky.jpg")
    x, y, z = mood["sun_dir"]
    fx, fy = corner_scene.FOUNTAIN
    facts = dict(
        light=dict(scale=scale, encoding="srgb"), exposure=2 ** mood["exposure"], fountain=dict(x=fx, z=-fy),
        sun=dict(toward=[-x, -z, y], colour=mood["sun_colour"], strength=mood["sun"]), sky=dict(horizon=mood["sky"][0], zenith=mood["sky"][1]),
        **corner_walk.walk())
    with open(f"{base}.json", "w", encoding="utf-8") as out:
        json.dump(facts, out, indent=1)
        out.write("\n")


def main(path, folder=None, samples=160, bake_samples=0):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    path = os.path.abspath(path)
    objects = join_by_material(corner_scene.build(lite=True))
    baked = corner_light.lay_out(objects)
    export(objects, path)
    corner_pack.pack(path, WATER)
    print(f"corner_export {path} bytes={os.path.getsize(path)} objects={len(objects)}")
    if bake_samples:
        bake_light(baked, path, bake_samples)
        return
    if not folder:
        return
    for obj in objects:
        bpy.data.objects.remove(obj)
    bpy.ops.import_scene.gltf(filepath=path)
    corner_scene.render_moods(folder, look_like_the_picture(samples), "afternoon", "corner-textured")


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:]
    if "--bake" in argv:
        main(argv[0], bake_samples=int(argv[argv.index("--bake") + 1]))
    else:
        main(argv[0], argv[1] if len(argv) > 1 else None, int(argv[2]) if len(argv) > 2 else 160)
