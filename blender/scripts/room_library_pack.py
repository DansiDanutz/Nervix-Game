"""Light coordinates, light bake and GLB export for room_library.py."""

import json
import math
import os

import bpy
import numpy as np

LIGHT_TOP, MARGIN = 6.0, 5  # brighter light (sun on a sill) is clipped, so shade keeps its steps
SMALL = {"room_books": 0.55, "room_paper": 0.5, "room_ribbon": 0.45, "room_ivy_a": 0.3, "room_ivy_b": 0.3, "room_olive": 0.35, "room_bougainvillea": 0.35, "room_soil": 0.4, "room_wood": 0.85, "room_wood_dark": 0.75}  # share of the even texel density


def uv_array(mesh, name):
    layer = mesh.uv_layers[name].data
    out = np.empty(len(layer) * 2, dtype=np.float32)
    layer.foreach_get("uv", out)
    return out.reshape(-1, 2)


def lay_out(objects, size):
    """Unwraps a joined copy, so every island is packed against all others, and hands the result back."""
    joined, loops = bpy.data.meshes.new("all"), []
    verts, faces, density, base = [], [], [], 0
    for obj in objects:
        mesh = obj.data
        co = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
        mesh.vertices.foreach_get("co", co)
        verts.append(co.reshape(-1, 3) + 0)
        faces += [tuple(v + base for v in p.vertices) for p in mesh.polygons]
        density += [SMALL.get(obj.name, 1.0)] * len(mesh.loops)
        loops.append(len(mesh.loops))
        base += len(mesh.vertices)
    joined.from_pydata(np.concatenate(verts).tolist(), [], faces)
    copy = bpy.data.objects.new("all", joined)
    bpy.context.scene.collection.objects.link(copy)
    for obj in bpy.context.view_layer.objects:
        obj.select_set(obj is copy)
    bpy.context.view_layer.objects.active = copy
    joined.uv_layers.active = joined.uv_layers.new(name="LightUV")
    bpy.context.scene.tool_settings.use_uv_select_sync = True
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0, area_weight=0, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    joined.uv_layers["LightUV"].data.foreach_set("uv", (uv_array(joined, "LightUV") * np.array(density, dtype=np.float32)[:, None]).ravel())
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=2.2 / size, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")
    whole, at = uv_array(joined, "LightUV"), 0
    for obj, count in zip(objects, loops):
        layer = obj.data.uv_layers.new(name="LightUV")
        layer.data.foreach_set("uv", whole[at:at + count].ravel())
        obj.data.uv_layers.active = layer
        obj.data.uv_layers[0].active_render = True
        part = whole[at:at + count]
        print("light uv", obj.name, part.min(axis=0).round(3), part.max(axis=0).round(3))
        at += count
    bpy.data.objects.remove(copy)


def srgb(v):
    return np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(np.maximum(v, 0), 1 / 2.4) - 0.055)


def bake(objects, size):
    img = bpy.data.images.new("light", size, size, float_buffer=True, alpha=False)
    img.generated_color = (-1, -1, -1, 1)
    for obj in objects:
        nodes = obj.data.materials[0].node_tree.nodes
        node = nodes.new("ShaderNodeTexImage")
        node.image = img
        nodes.active = node
    for obj in bpy.context.view_layer.objects:
        obj.select_set(obj in objects)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, uv_layer="LightUV", margin=MARGIN, margin_type="EXTEND", use_clear=True)
    flat = np.empty(size * size * 4, dtype=np.float32)
    img.pixels.foreach_get(flat)
    return np.maximum(flat.reshape(size, size, 4)[..., :3], 0)


def denoise(rgb):
    """An edge-keeping clean-up of the bake's grain."""
    import cv2
    log = np.log1p(rgb * 4).astype(np.float32)
    log = cv2.bilateralFilter(log, 7, 0.12, 2.2)
    return np.expm1(log) / 4


def finish(objects, out, size, not_baked):
    os.makedirs(out, exist_ok=True)
    baked = [o for o in objects if o.name.removeprefix("room_") not in not_baked]
    lay_out(baked, size)
    rgb = bake(baked, size)
    np.save(os.path.join(out, "light.npy"), rgb.astype(np.float16))
    rgb = denoise(rgb)
    lit = rgb.max(axis=2)
    scale = LIGHT_TOP
    import cv2
    picture = (srgb(np.clip(rgb / scale, 0, 1)) * 255 + 0.5).astype(np.uint8)[::-1, :, ::-1]
    cv2.imwrite(os.path.join(out, "room_library_light.jpg"), picture, [cv2.IMWRITE_JPEG_QUALITY, 88])
    print("light scale", round(scale, 4), "used", round(float((lit > 1e-3).mean()), 3))
    with open(os.path.join(out, "room_library.json"), "w", encoding="utf8") as file:
        json.dump({"light_scale": round(scale, 4)}, file)
    for obj in objects:
        obj.data.materials[0].node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = 0.5
        obj.select_set(True)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, "room_library_raw.glb"), export_format="GLB", use_selection=True, export_yup=True,
                              export_lights=False, export_cameras=False, export_animations=False, export_image_format="AUTO", export_tangents=False)
