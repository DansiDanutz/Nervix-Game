"""AV2: Rodin rigged GLB -> web hero (drop stray nodes, decimate keeping face/hands, 1024 WebP, renamed actions)."""
import bpy, sys, json
argv = sys.argv[sys.argv.index("--")+1:]
src, out, target_tris = argv[0], argv[1], int(argv[2])
RENAME = {"human_000093": "idle", "human_000025": "idle_happy", "human_000089": "walk", "human_000029": "run"}
PROTECT_PREFIXES = ("Head", "Neck", "LeftHand", "RightHand")
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 30  # Rodin clips are authored at 30 fps: integer frames keep the exact loop ends
bpy.ops.import_scene.gltf(filepath=src)
for o in list(bpy.data.objects):
    if o.type not in ("ARMATURE", "MESH") or (o.type == "MESH" and o.parent is None):
        print("DROP", o.name); bpy.data.objects.remove(o, do_unlink=True)
mesh = next(o for o in bpy.data.objects if o.type == "MESH")
tris = lambda me: sum(len(p.vertices) - 2 for p in me.polygons)
before = tris(mesh.data)
# protect group: max weight of face/hand bones per vertex
prot = mesh.vertex_groups.new(name="protect")
idx = {g.index: g.name for g in mesh.vertex_groups}
for v in mesh.data.vertices:
    w = max((g.weight for g in v.groups if idx[g.group].startswith(PROTECT_PREFIXES)), default=0.0)
    if w > 0: prot.add([v.index], min(1.0, w * 1.5), "REPLACE")
bpy.context.view_layer.objects.active = mesh
dec = mesh.modifiers.new("dec", "DECIMATE")
dec.decimate_type = "COLLAPSE"
dec.vertex_group = "protect"
dec.invert_vertex_group = True
dec.vertex_group_factor = 0.85
dec.use_collapse_triangulate = True
ratio = target_tris / before
for _ in range(8):
    dec.ratio = ratio
    dg = bpy.context.evaluated_depsgraph_get()
    ev = mesh.evaluated_get(dg)
    # evaluated includes armature deformation but tri count is what matters
    n = tris(ev.to_mesh()); ev.to_mesh_clear()
    print("TRY", round(ratio, 4), n)
    if abs(n - target_tris) / target_tris < 0.04: break
    ratio *= target_tris / n
while mesh.modifiers[0].name != "dec":
    bpy.ops.object.modifier_move_up(modifier="dec")
bpy.ops.object.modifier_apply(modifier="dec")
mesh.vertex_groups.remove(mesh.vertex_groups["protect"])
bpy.ops.object.vertex_group_limit_total(limit=4)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)
after = tris(mesh.data)
for img in bpy.data.images:
    if img.size[0] > 1024: img.scale(1024, 1024)
for a in bpy.data.actions:
    if a.name in RENAME: a.name = RENAME[a.name]
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_image_format="WEBP", export_image_quality=82,
    export_animations=True, export_animation_mode="ACTIONS", export_skins=True, export_morph=False,
    export_yup=True, export_apply=False, export_texcoords=True, export_normals=True, export_tangents=False,
    export_cameras=False, export_lights=False, export_extras=False)
print("STATS", json.dumps({"tris_before": before, "tris_after": after, "actions": sorted(a.name for a in bpy.data.actions)}))
