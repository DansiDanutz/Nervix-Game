"""Bake the late afternoon light of the corner into one picture the game lays over its surfaces.

corner_export.py calls `lay_out` before it writes the GLB (the second set of texture coordinates) and
`bake` after it. The light stays in its own JPEG, beside the GLB. Same contract as the arrival square's
bake (arrival_bake.py): texel x scale is the light a surface receives, stored sRGB-encoded.
"""

import math
import os

import bmesh
import bpy
import numpy as np

LIGHT_UV, SIZE, MARGIN_PX, PERCENTILE, JPEG_QUALITY = "LightUV", 4096, 4, 99.5, 86
NOT_BAKED = {f"corner_{kind}" for kind in ("pool", "stream", "foam", "glass", "glow")}  # water moves, glass is clear, lamps glow
METAL = 0.5  # metals show reflections, not baked light
FROM_ABOVE = {f"corner_{kind}" for kind in ("cob_sand", "cob_rose", "cob_violet", "cob_light", "fan_paving")}
PLANTS = {f"corner_{kind}" for kind in ("leaf_a", "leaf_b", "lavender", "cypress_tip")}  # one small cell per leaf
TWO_SIDED_PLANTS = PLANTS | {"corner_bougainvillea", "corner_olive_branch"}
SHEET_AREA = 100  # square metres: the plain ground under everything
OPEN_SHELLS = {f"corner_{kind}" for kind in ("roof", "tile_b")}  # thin curved pieces, lit from outside
TOWARD_PLAYER = np.array((0.0, -0.85, 0.53))
# atlas regions in pixels from the bottom left; metres are the x and y the region covers
GROUND = dict(at=(4, 4), per_metre=56, low=(-13, -16))
SHEET = dict(at=(1700, 4), per_metre=10, low=(-26, -26))
HILLS = dict(at=(2320, 4), per_metre=1.5, apart=190)  # side by side: they overlap in the scene
CELLS = dict(at=(1700, 420), columns=238, cell=10)
REST_FROM = 1210  # everything else is unwrapped into the rows above


def is_baked(obj):
    shader = obj.data.materials[0].node_tree.nodes["Principled BSDF"]
    return obj.name not in NOT_BAKED and shader.inputs["Metallic"].default_value < METAL


def points_of(mesh):
    flat = np.empty(len(mesh.vertices) * 3)
    mesh.vertices.foreach_get("co", flat)
    return flat.reshape(-1, 3)


def corners_of(mesh):
    corner = np.empty(len(mesh.loops), dtype=int)
    mesh.loops.foreach_get("vertex_index", corner)
    return corner


def write_uv(mesh, per_corner, mask=None):
    layer = mesh.uv_layers[LIGHT_UV].data
    uv = np.empty(len(layer) * 2, dtype=np.float32)
    layer.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    keep = np.ones(len(uv), dtype=bool) if mask is None else mask
    layer.foreach_set("uv", np.where(keep[:, None], per_corner, uv).astype(np.float32).ravel())


def from_above(mesh, region, mask=None):
    flat = (points_of(mesh)[:, :2] - region["low"]) * region["per_metre"] + region["at"]
    write_uv(mesh, flat[corners_of(mesh)] / SIZE, mask)


def open_the_hills(mesh):
    """Hills are closed domes: drop the buried bottoms and turn the rest to the sky, or the bake lights their insides."""
    dome = bmesh.new()
    dome.from_mesh(mesh)
    dome.normal_update()
    buried = [face for face in dome.faces if max(vert.co.z for vert in face.verts) < 0]
    bmesh.ops.delete(dome, geom=buried, context="FACES")
    bmesh.ops.reverse_faces(dome, faces=[face for face in dome.faces if face.normal.z < 0])
    dome.to_mesh(mesh)
    dome.free()
    mesh.update()


def hills_from_above(mesh):
    points, label = points_of(mesh)[:, :2], pieces(mesh)
    low = np.stack([points[label == i].min(axis=0) for i in range(label.max() + 1)])
    flat = (points - low[label]) * HILLS["per_metre"] + HILLS["at"] + np.stack([label * HILLS["apart"], label * 0], axis=1)
    write_uv(mesh, flat[corners_of(mesh)] / SIZE)


def pieces(mesh):
    """The connected piece each vertex belongs to, numbered from 0."""
    edges = np.empty(len(mesh.edges) * 2, dtype=int)
    mesh.edges.foreach_get("vertices", edges)
    a, b = edges.reshape(-1, 2).T
    label = np.arange(len(mesh.vertices))
    while True:
        low = np.minimum(label[a], label[b])
        new = label.copy()
        np.minimum.at(new, a, low)
        np.minimum.at(new, b, low)
        if (new == label).all():
            return np.unique(label, return_inverse=True)[1]
        label = new


def one_cell_each(mesh, first):
    """Every leaf gets its own small square, seen along its flattest direction; returns the next free cell."""
    points, label = points_of(mesh), pieces(mesh)
    count = label.max() + 1
    size = np.bincount(label, minlength=count)
    centre = np.stack([np.bincount(label, points[:, k], count) for k in range(3)], axis=1) / size[:, None]
    off = points - centre[label]
    spread = np.zeros((count, 3, 3))
    np.add.at(spread, label, off[:, :, None] * off[:, None, :])
    axes = np.linalg.eigh(spread)[1][label]  # ascending: the last two span the leaf
    flat = np.stack([np.einsum("ij,ij->i", off, axes[:, :, k]) for k in (2, 1)], axis=1)
    reach = np.zeros(count)
    np.maximum.at(reach, label, np.abs(flat).max(axis=1))
    inner = (CELLS["cell"] - 3) / 2
    cell = first + np.arange(count)
    middle = np.stack([cell % CELLS["columns"], cell // CELLS["columns"]], axis=1) * CELLS["cell"] + np.array(CELLS["at"]) + CELLS["cell"] / 2
    uv = middle[label] + flat / np.maximum(reach, 1e-9)[label, None] * inner
    if uv[:, 1].max() >= REST_FROM - 4:
        raise SystemExit("corner_light: too many leaves for the atlas strip")
    write_uv(mesh, uv[corners_of(mesh)] / SIZE)
    return first + count


def face_the_player(mesh):
    """Two-sided leaves are lit on the side the player sees."""
    normals = np.empty(len(mesh.polygons) * 3)
    mesh.polygons.foreach_get("normal", normals)
    for index in np.flatnonzero(normals.reshape(-1, 3) @ TOWARD_PLAYER < 0):
        mesh.polygons[index].flip()
    mesh.update()


def choose(mesh, faces, sizes):
    """Select these faces with their points and edges, as edit mode expects."""
    points = np.zeros(len(mesh.vertices), dtype=bool)
    points[corners_of(mesh)[np.repeat(faces, sizes)]] = True
    ends = np.empty(len(mesh.edges) * 2, dtype=int)
    mesh.edges.foreach_get("vertices", ends)
    mesh.polygons.foreach_set("select", faces)
    mesh.vertices.foreach_set("select", points)
    mesh.edges.foreach_set("select", points[ends.reshape(-1, 2)].all(axis=1))


def face_outward(mesh):
    """Turns every curved piece whose faces look down on average, so its sunny side is baked."""
    normals, areas, first = np.empty(len(mesh.polygons) * 3), np.empty(len(mesh.polygons)), np.empty(len(mesh.polygons), dtype=int)
    mesh.polygons.foreach_get("normal", normals)
    mesh.polygons.foreach_get("area", areas)
    mesh.polygons.foreach_get("loop_start", first)
    piece = pieces(mesh)[corners_of(mesh)[first]]
    up = np.bincount(piece, normals.reshape(-1, 3)[:, 2] * areas)
    for index in np.flatnonzero(up[piece] < 0):
        mesh.polygons[index].flip()
    mesh.update()


def unwrap_rest(objects):
    """One shared unwrap at an even density, squeezed into the rows above the strip."""
    for obj in bpy.context.view_layer.objects:
        obj.select_set(obj in objects)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.context.tool_settings.mesh_select_mode = (False, False, True)
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0006, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    for obj in objects:
        mesh = obj.data
        chosen = np.empty(len(mesh.polygons), dtype=bool)
        sizes = np.empty(len(mesh.polygons), dtype=int)
        mesh.polygons.foreach_get("select", chosen)
        mesh.polygons.foreach_get("loop_total", sizes)
        layer = mesh.uv_layers[LIGHT_UV].data
        uv = np.empty(len(layer) * 2, dtype=np.float32)
        layer.foreach_get("uv", uv)
        uv = uv.reshape(-1, 2) * (1, 1 - REST_FROM / SIZE) + (0, REST_FROM / SIZE)
        write_uv(mesh, uv, np.repeat(chosen, sizes))


def lay_out(objects):
    """Adds the light picture's texture coordinates; returns the objects that carry baked light."""
    baked, rest, cell = [obj for obj in objects if is_baked(obj)], [], 0
    for obj in baked:
        mesh = obj.data
        if obj.name == "corner_hill":
            open_the_hills(mesh)
        mesh.uv_layers.active = mesh.uv_layers.new(name=LIGHT_UV)
        mesh.uv_layers[0].active_render = True
        if obj.name in TWO_SIDED_PLANTS:
            face_the_player(mesh)
        if obj.name in OPEN_SHELLS:
            face_outward(mesh)
        if obj.name in FROM_ABOVE:
            from_above(mesh, GROUND)
        elif obj.name == "corner_hill":
            hills_from_above(mesh)
        elif obj.name in PLANTS:
            cell = one_cell_each(mesh, cell)
        else:
            rest.append(obj)
            areas, sizes = np.empty(len(mesh.polygons)), np.empty(len(mesh.polygons), dtype=int)
            mesh.polygons.foreach_get("area", areas)
            mesh.polygons.foreach_get("loop_total", sizes)
            choose(mesh, areas < SHEET_AREA, sizes)
            from_above(mesh, SHEET, np.repeat(areas >= SHEET_AREA, sizes))
    unwrap_rest(rest)
    return baked


def bake_target(objects):
    img = bpy.data.images.new("corner_light", SIZE, SIZE, float_buffer=True, alpha=False)
    for obj in objects:
        nodes = obj.data.materials[0].node_tree.nodes
        node = nodes.new("ShaderNodeTexImage")
        node.image = img
        nodes.active = node
    return img


def fill_gaps(rgb):
    """Spread light a few pixels into empty texels (cut-out leaves, seams), then level the rest."""
    lit = rgb.max(axis=2) > 1e-4
    for _ in range(8):
        total, weight = np.zeros_like(rgb), np.zeros(lit.shape, dtype=np.float32)
        for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            near = np.roll(lit, step, axis)
            total += np.roll(rgb, step, axis) * near[..., None]
            weight += near
        grow = ~lit & (weight > 0)
        rgb[grow] = total[grow] / weight[grow][:, None]
        lit |= grow
    rgb[~lit] = rgb[lit].mean(axis=0)
    return rgb


def srgb(linear):
    return np.where(linear <= 0.0031308, linear * 12.92, 1.055 * np.power(linear, 1 / 2.4) - 0.055)


def save_jpeg(rgb, path):
    high, wide, _ = rgb.shape
    out = bpy.data.images.new("corner_out", wide, high, alpha=False)
    out.colorspace_settings.name = "Non-Color"  # written as given
    out.pixels.foreach_set(np.dstack([rgb, np.ones((high, wide))]).astype(np.float32).ravel())
    out.filepath_raw, out.file_format = path, "JPEG"
    bpy.context.scene.render.image_settings.quality = JPEG_QUALITY
    out.save(quality=JPEG_QUALITY)
    bpy.data.images.remove(out)


def bake(objects, path, samples, repair=None):
    """The light every baked surface receives, as a JPEG at `path`; returns its scale. Joins `objects`: call it last.

    `repair(mesh, rgb)` may correct the picture in place before it is saved."""
    img = bake_target(objects)
    for obj in bpy.context.view_layer.objects:
        obj.select_set(obj in objects)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    cycles = bpy.context.scene.cycles
    cycles.samples, cycles.max_bounces, cycles.diffuse_bounces, cycles.transparent_max_bounces = samples, 4, 3, 32
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, uv_layer=LIGHT_UV, margin=MARGIN_PX, margin_type="EXTEND", target="IMAGE_TEXTURES")
    flat = np.empty(SIZE * SIZE * 4, dtype=np.float32)
    img.pixels.foreach_get(flat)
    rgb = fill_gaps(flat.reshape(SIZE, SIZE, 4)[..., :3].copy())
    if repair:
        repair(bpy.context.view_layer.objects.active.data, rgb)
    scale = float(np.percentile(rgb.max(axis=2), PERCENTILE))
    save_jpeg(srgb(np.clip(rgb / scale, 0, 1)), path)
    print(f"corner_light {path} bytes={os.path.getsize(path)} scale={scale:.4f} samples={samples}")
    return round(scale, 5)


def sky_picture(path, wide=2048):
    """The look test's sky as a full-circle picture, linear light stored sRGB-encoded."""
    scene = bpy.context.scene
    shown = [obj for obj in scene.objects if not obj.hide_render]
    for obj in shown:
        obj.hide_render = True
    eye = bpy.data.cameras.new("sky")
    eye.type, eye.panorama_type = "PANO", "EQUIRECTANGULAR"
    camera = bpy.data.objects.new("sky", eye)
    camera.rotation_euler = (math.pi / 2, 0, 0)
    scene.collection.objects.link(camera)
    scene.camera, scene.cycles.samples = camera, 16
    render = scene.render
    render.resolution_x, render.resolution_y, render.resolution_percentage = wide, wide // 2, 100
    scene.view_settings.view_transform, scene.view_settings.look, scene.view_settings.exposure = "Standard", "None", 0
    render.image_settings.file_format, render.image_settings.quality = "JPEG", 90
    render.filepath = path
    bpy.ops.render.render(write_still=True)
