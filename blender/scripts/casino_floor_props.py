"""Casino floor props for the OpenPlayers salon (slots, tournament desk, chip trays).

Salon-local Blender Z-up. Runtime (x, y, z) = (bx, bz, -by). Positions are read from
shared/contracts/venues/casino_floor.json and the poker-table centres from
shared/contracts/venues/openpoker_seats.json. The script rebuilds only the CASINO_FLOOR
collection in a new file; it never opens nervix_city_district_01.blend.

    blender --background --python blender/scripts/casino_floor_props.py
"""

import json
import math
import os
import sys

import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
FLOOR_JSON = os.path.join(ROOT, "shared", "contracts", "venues", "casino_floor.json")
SEATS_JSON = os.path.join(ROOT, "shared", "contracts", "venues", "openpoker_seats.json")
BLEND_OUT = os.path.join(ROOT, "blender", "scenes", "casino_floor.blend")
GLB_OUT = os.path.join(ROOT, "app", "public", "slice", "casino_floor.glb")

REEL_COUNT = 3


def runtime_to_blender(x, z, y=0.0):
    return (x, -z, y)


def load(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def material(name, color, rough=0.45, metal=0.0, emit=0.0, alpha=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    if alpha < 1:
        mat.blend_method = "BLEND"
        mat.use_backface_culling = False
    strength = bsdf.inputs.get("Emission Strength")
    colour = bsdf.inputs.get("Emission Color") or bsdf.inputs.get("Emission")
    if emit > 0 and strength is not None:
        strength.default_value = emit
        if colour is not None:
            colour.default_value = (*color, 1.0)
    return mat


def _obj(name, mat):
    obj = bpy.context.active_object
    obj.name = name
    obj.data.name = name
    if mat:
        obj.data.materials.append(mat)
    return obj


def cube(name, size, loc, mat):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = _obj(name, mat)
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    return obj


def cylinder(name, radius, depth, loc, mat, verts=16, axis="Z"):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc)
    obj = _obj(name, mat)
    if axis == "Y":
        obj.rotation_euler = (math.pi / 2, 0, 0)
        bpy.ops.object.transform_apply(rotation=True)
    return obj


def parent_all(children, name, loc, yaw):
    """Parent while the empty is still at the origin, then move it, so the parts come along."""
    empty = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(empty)
    for child in children:
        child.parent = empty
    empty.location = loc
    empty.rotation_euler = (0, 0, yaw)
    return empty


def slot_machine(mats, index):
    """One cabinet facing local +Y, reels named casino_reel_* with their axle on local Y."""
    parts = []
    body = cube(f"slot_body_{index}", (0.62, 0.48, 1.42), (0, -0.06, 0.78), mats["cabinet"])
    parts.append(body)
    parts.append(cube(f"slot_trim_{index}", (0.66, 0.08, 0.22), (0, 0.16, 1.48), mats["gold"]))
    parts.append(cube(f"slot_marquee_{index}", (0.5, 0.06, 0.16), (0, 0.2, 1.48), mats["marquee"]))
    # No glass pane: a solid pane reads as a blank white screen in the game. The reels sit in the opening.
    parts.append(cylinder(f"slot_lamp_{index}", 0.04, 0.04, (0, 0.18, 1.64), mats["lamp"], verts=10, axis="Z"))
    for side in (-0.22, 0.22):
        parts.append(cylinder(f"slot_post_{index}", 0.03, 0.7, (side, -0.08, 0.35), mats["gold"], verts=8))
    reels = []
    for r in range(REEL_COUNT):
        x = -0.14 + r * 0.14
        reel = cylinder(f"casino_reel_{index}_{r}", 0.15, 0.1, (x, 0.08, 1.05), mats["reel"], verts=12, axis="Y")
        for k, col in enumerate(("ivory", "plum", "gold")):
            ang = k * 2 * math.pi / 3
            yy = 0.08 + math.sin(ang) * 0.15
            zz = 1.05 + math.cos(ang) * 0.15
            pip = cube(f"slot_pip_{index}_{r}_{k}", (0.06, 0.02, 0.06), (x, yy, zz), mats[col])
            pip.parent = reel
            pip.matrix_parent_inverse = reel.matrix_world.inverted()
        reels.append(reel)
    parts.extend(reels)
    return parts


def tournament_desk(mats):
    parts = [
        cube("desk_top", (1.7, 0.62, 0.06), (0, 0, 1.05), mats["walnut"]),
        cube("desk_front", (1.62, 0.08, 0.72), (0, 0.24, 0.66), mats["plum"]),
        cube("desk_gold", (1.5, 0.02, 0.08), (0, 0.29, 0.92), mats["gold"]),
    ]
    for sx in (-0.7, 0.7):
        parts.append(cube("desk_leg", (0.08, 0.5, 1.02), (sx, 0, 0.51), mats["walnut"]))
    parts.append(cylinder("desk_bell", 0.06, 0.05, (0.55, -0.05, 1.11), mats["gold"], verts=12))
    parts.append(cube("desk_board", (0.9, 0.04, 0.7), (0, -0.02, 1.62), mats["board"]))
    for i, z in enumerate((1.42, 1.58, 1.74)):
        parts.append(cube(f"desk_row_{i}", (0.7, 0.02, 0.06), (0, 0.01, z), mats["gold"] if i == 0 else mats["ivory"]))
    return parts


def chip_tray(mats, name, loc):
    parts = [
        cube(f"{name}_tray", (0.34, 0.16, 0.04), loc, mats["walnut"]),
    ]
    for i, col in enumerate(("plum", "ivory", "gold")):
        parts.append(cylinder(f"{name}_chip_{i}", 0.035, 0.045, (loc[0] - 0.09 + i * 0.09, loc[1], loc[2] + 0.04), mats[col], verts=10))
    parts.append(cylinder(f"{name}_button", 0.04, 0.012, (loc[0] + 0.22, loc[1] + 0.12, loc[2]), mats["ivory"], verts=12))
    return parts


def carpet(mats, slots, side):
    xs = [s["x"] for s in slots]
    zs = [s["z"] for s in slots]
    cx, cz = sum(xs) / len(xs), sum(zs) / len(zs)
    length = max(zs) - min(zs) + 0.9
    loc = runtime_to_blender(cx, cz, 0.012)
    return cube(f"casino_carpet_{side}", (0.9, length, 0.02), loc, mats["carpet"])


MANAGED = "NERVIX_MANAGED"


def _layer(root, name):
    if root.name == name:
        return root
    for child in root.children:
        found = _layer(child, name)
        if found:
            return found
    return None


def build():
    """A fresh file. Automation fills only NERVIX_MANAGED; it never opens the district blend."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    managed = bpy.data.collections.new(MANAGED)
    bpy.context.scene.collection.children.link(managed)
    col = bpy.data.collections.new("CASINO_FLOOR")
    managed.children.link(col)
    active = _layer(bpy.context.view_layer.layer_collection, "CASINO_FLOOR")
    bpy.context.view_layer.active_layer_collection = active

    mats = {
        "cabinet": material("cf_cabinet", (0.08, 0.035, 0.05), 0.35, 0.15),
        "gold": material("cf_gold", (0.72, 0.52, 0.22), 0.28, 0.85),
        "marquee": material("cf_marquee", (1.0, 0.72, 0.28), 0.4, 0.1, emit=2.2),
        "glass": material("cf_glass", (0.45, 0.85, 0.7), 0.05, 0.0, alpha=0.18),
        "lamp": material("cf_lamp", (1.0, 0.85, 0.45), 0.3, 0.0, emit=4.0),
        "reel": material("cf_reel", (0.85, 0.82, 0.74), 0.55, 0.0),
        "ivory": material("cf_ivory", (0.93, 0.9, 0.82), 0.5, 0.0),
        "plum": material("cf_plum", (0.35, 0.06, 0.12), 0.45, 0.0),
        "walnut": material("cf_walnut", (0.28, 0.14, 0.07), 0.5, 0.05),
        "board": material("cf_board", (0.12, 0.07, 0.08), 0.6, 0.0),
        "carpet": material("cf_carpet", (0.28, 0.05, 0.08), 0.85, 0.0),
        "felt": material("cf_felt", (0.05, 0.22, 0.12), 0.8, 0.0),
    }

    floor = load(FLOOR_JSON)
    seats = load(SEATS_JSON)
    west = [s for s in floor["slots"] if s["x"] < 0]
    east = [s for s in floor["slots"] if s["x"] > 0]
    carpet(mats, west, "west")
    carpet(mats, east, "east")
    for i, slot in enumerate(floor["slots"]):
        parts = slot_machine(mats, i)
        parent_all(parts, slot["id"], runtime_to_blender(slot["x"], slot["z"]), slot["yaw"])
    desk = floor["organiser"]
    parent_all(tournament_desk(mats), desk["id"], runtime_to_blender(desk["x"], desk["z"]), desk["yaw"])
    for table in seats["tables"]:
        cx, cz = table["center"]
        chip_tray(mats, table["id"], runtime_to_blender(cx, cz, 0.86))

    for obj in list(bpy.context.scene.objects):
        obj.select_set(True)
    os.makedirs(os.path.dirname(BLEND_OUT), exist_ok=True)
    os.makedirs(os.path.dirname(GLB_OUT), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
    kwargs = dict(filepath=GLB_OUT, export_format="GLB", use_selection=True, export_apply=True,
                  export_yup=True, export_animations=False, export_lights=False, export_cameras=False)
    try:
        bpy.ops.export_scene.gltf(**kwargs)
    except TypeError:
        kwargs.pop("export_yup", None)
        bpy.ops.export_scene.gltf(**kwargs)
    print(f"casino floor wrote {GLB_OUT}")


if __name__ == "__main__":
    build()
    sys.exit(0)
