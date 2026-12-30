"""Export the round square in sections, each with its own light picture, in a full and a light size.

    blender --background --factory-startup --python blender/scripts/square_export.py -- <out-dir> [--bake samples] [--only section,...]

The GLBs carry no pictures: the game lays the shared ones (assets/textures/corner) over them by material
name, so no section pays for them twice. `<section>.glb` is the full model, `<section>_light.glb` the same
model with some of the small pieces taken out; both use the same place in the light picture.
"""

import json
import os
import subprocess
import sys

import bmesh
import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import corner_export  # noqa: E402
import corner_light  # noqa: E402
import corner_pack  # noqa: E402
import corner_scene  # noqa: E402
import square_cards  # noqa: E402
import square_scene  # noqa: E402

GROUND = dict(at=(2, 2), per_metre=48.6)
SHEET = dict(at=(4, 3150), per_metre=11)  # the plain ground under the paving, beside it in the picture
# share of the small pieces the light model keeps
KEPT = {"foam": 0.25, "stream": 0.45, "cypress_tip": 0.45, "leaf_a": 0.45, "leaf_b": 0.45, "bougainvillea": 0.5, "olive_branch": 0.6, "lavender": 0.5}
# square metres; the light model drops smaller separate pieces: a roof tile's lip, a shutter's bars
SMALLEST = {"roof": 0.03}
SMALLEST_IN = {"houses": {**SMALLEST, "wood": 0.07}}
PICTURE = {"ground": (4096, 2048), "heart": (4096, 2048), "north": (2048, 1024), "houses": (2048, 1024), "casino_front": (2048, 1024)}  # light picture size, full and light
PLAIN = "corner_kerb"  # joints are drawn as kerb stone
SMALL_PX = 512
QUALITY = {4096: 80, 2048: 80, 1024: 78}


def lay_out(name, objects):
    if name != "ground":
        return corner_light.lay_out(objects)
    low, _ = square_scene.GROUND_LOW, square_scene.GROUND_HIGH
    dx, dz = square_scene.plan.CORNER
    corner = (low[0] - dx, low[1] + dz)
    for obj in objects:
        obj.data.uv_layers.active = obj.data.uv_layers.new(name=corner_light.LIGHT_UV)
        obj.data.uv_layers[0].active_render = True
        corner_light.from_above(obj.data, {**(SHEET if obj.name == PLAIN else GROUND), "low": corner})
    return objects


def thinned(mesh, kind, smallest):
    """A copy without some of its separate pieces. Which ones go is fixed, so a rebuild is identical."""
    copy = mesh.copy()
    label = corner_light.pieces(copy)
    if kind in smallest:
        first, areas = np.empty(len(copy.polygons), dtype=int), np.empty(len(copy.polygons))
        copy.polygons.foreach_get("loop_start", first)
        copy.polygons.foreach_get("area", areas)
        piece = label[corner_light.corners_of(copy)[first]]
        gone = np.bincount(piece, areas, label.max() + 1) < smallest[kind]
    else:
        gone = np.random.default_rng(11).random(label.max() + 1) > KEPT[kind]
    work = bmesh.new()
    work.from_mesh(copy)
    work.verts.ensure_lookup_table()
    bmesh.ops.delete(work, geom=[work.verts[i] for i in np.flatnonzero(gone[label])], context="VERTS")
    work.to_mesh(copy)
    work.free()
    return copy


def colour_of(mat, plain):
    """What the exporter leaves out with the pictures: the colour behind one. `plain`: for drawing without the mottle."""
    link = next(iter(corner_export.shader_of(mat).inputs["Base Color"].links), None)
    if link is None or link.from_node.type != "MIX":
        return None if link is None else (1, 1, 1)
    rgb = link.from_node.inputs["B"].default_value[:3]
    return tuple(c * corner_export.MOTTLE_MEAN ** 2.2 for c in rgb) if plain else tuple(rgb)


def is_mottled(mat):
    link = next(iter(corner_export.shader_of(mat).inputs["Base Color"].links), None)
    return link is not None and link.from_node.type == "MIX" and mat.name != "corner_game_paving"


def finish(objects, path, light):
    """Colours back in; the light model drops the mottle, and with it those pieces' picture coordinates."""
    mats = {obj.data.materials[0].name: obj.data.materials[0] for obj in objects}
    plain = {name for name, mat in mats.items() if light and is_mottled(mat)}
    corner_pack.pack(path, {*corner_export.WATER, *plain})
    corner_pack.colour(path, {name: colour_of(mat, name in plain) for name, mat in mats.items()})
    corner_pack.small_normals(path)
    corner_pack.small_positions(path)


def write(objects, path, light=False):
    for obj in bpy.context.view_layer.objects:
        obj.select_set(obj in objects)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
        export_draco_mesh_compression_enable=False, export_cameras=False, export_lights=False,
        export_animations=False, export_image_format="NONE", export_vertex_color="NONE")
    finish(objects, path, light)
    print(f"square_export {path} bytes={os.path.getsize(path)} objects={len(objects)}")


def export(name, objects, folder):
    write(objects, os.path.join(folder, f"{name}.glb"))
    whole = {obj: obj.data for obj in objects}
    smallest = SMALLEST_IN.get(name, SMALLEST)
    for obj in objects:
        kind = obj.name.removeprefix("corner_")
        if kind in KEPT or kind in smallest:
            obj.data = thinned(obj.data, kind, smallest)
    write(objects, os.path.join(folder, f"{name}_light.glb"), light=True)
    for obj, mesh in whole.items():
        obj.data = mesh


def set_aside(name, objects):
    """Frees the material names for the next section."""
    for obj in objects:
        obj.data.materials[0].name = f"{name}:{obj.data.materials[0].name}"
        obj.name = f"{name}:{obj.name}"


def resize(source, size, target):
    subprocess.run(["cwebp", "-quiet", "-m", "6", "-q", str(QUALITY[size]), "-resize", str(size), "0", source, "-o", target], check=True)


def pictures():
    """The two pictures the corner made on the fly, and small copies of all of them for the light square."""
    for name, made in (("mottle", corner_export.mottle_image()), ("floor", corner_export.floor_image())):
        made.filepath_raw = os.path.join(corner_export.TEXTURES, f"{name}.jpg")
        made.save()
    small = os.path.join(corner_export.TEXTURES, "light")
    os.makedirs(small, exist_ok=True)
    for file in sorted(os.listdir(corner_export.TEXTURES)):
        name, kind = os.path.splitext(file)
        if kind not in (".jpg", ".png") or name.endswith(("_normal", "_rough")):
            continue
        width = min(SMALL_PX, bpy.data.images.load(os.path.join(corner_export.TEXTURES, file)).size[0])
        subprocess.run(["cwebp", "-quiet", "-q", "80", "-resize", str(width), "0", os.path.join(corner_export.TEXTURES, file), "-o", os.path.join(small, f"{name}.webp")], check=True)


def light_the_scene(samples):
    mood = corner_scene.MOODS["afternoon"]
    sun = corner_scene.set_the_stage(samples, 100)
    corner_scene.sky(bpy.context.scene.world, mood)
    sun.data.energy, sun.data.color, sun.data.angle = mood["sun"], mood["sun_colour"], mood["sun_size"]
    sun.rotation_euler = corner_scene.Vector(mood["sun_dir"]).to_track_quat("-Z", "Y").to_euler()
    for lamp in bpy.data.lights:
        if lamp.type == "POINT":
            lamp.energy *= mood["lamp"]
    for mat in bpy.data.materials:
        if "corner_game_glow" in mat.name:
            corner_export.shader_of(mat).inputs["Emission Strength"].default_value = mood["glow"]
    bpy.context.scene.view_settings.exposure = mood["exposure"]


def bake(sections, folder, samples, wanted):
    light_the_scene(samples)
    file = os.path.join(folder, "light.json")
    scales = {}
    if os.path.exists(file):
        with open(file, encoding="utf-8") as old:
            scales = json.load(old)
    for name in wanted:
        big = os.path.join(bpy.app.tempdir, f"{name}.jpg")
        scales[name] = corner_light.bake(sections[name], big, samples, square_cards.lift)
        for size, suffix in zip(PICTURE[name], ("", "_light")):
            resize(big, size, os.path.join(folder, f"{name}{suffix}.webp"))
        for image in [i for i in bpy.data.images if i.name.startswith("corner_light")]:
            bpy.data.images.remove(image)  # 4096 px in floats: too big to keep for the next section
    with open(file, "w", encoding="utf-8") as out:
        json.dump(dict(sorted(scales.items())), out, indent=1)
        out.write("\n")


def main(folder, samples, only):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    folder = os.path.abspath(folder)
    os.makedirs(folder, exist_ok=True)
    pictures()
    materials = corner_scene.scene_materials()
    baked = {}
    for number, name in enumerate(square_scene.SECTIONS):
        objects = corner_export.join_by_material(square_scene.model(name, materials, 5 + number))
        baked[name] = lay_out(name, objects)
        if name in only:
            export(name, objects, folder)
        set_aside(name, objects)
    if samples:
        bake(baked, folder, samples, only)


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:]
    after = lambda flag, other: argv[argv.index(flag) + 1] if flag in argv else other
    main(argv[0], int(after("--bake", 0)), after("--only", ",".join(square_scene.SECTIONS)).split(","))
