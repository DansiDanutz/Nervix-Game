"""Place the Poly Haven CC0 plants queued by Kit.plant as linked duplicates (shared meshes).

Each GLB is imported once; its variant meshes become templates that every placement links to,
so the exported GLB stores one copy of each plant mesh. Assets: blender/assets/planters/.
"""

import os

import bpy

from arrival_materials import _image_material
from arrival_planter_spec import FAMILIES, PLANT_PREFIX, variant_name
from openpoker_common import ROOT

ASSET_DIR = os.path.join(ROOT, "blender", "assets", "planters")
PLANT_ROUGHNESS = 0.8
PLANT_NORMAL_STRENGTH = 0.8


def _import_family(kind):
    """{variant name: mesh} for one GLB; the imported objects are removed, meshes kept."""
    glb, albedo, normal, letters = FAMILIES[kind]
    known = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(ASSET_DIR, glb))
    imported = [o for o in bpy.data.objects if o not in known]
    mat = _image_material(f"ar_{PLANT_PREFIX}{kind}", os.path.join(ASSET_DIR, albedo), PLANT_ROUGHNESS, 1.0,
                          normal=os.path.join(ASSET_DIR, normal), normal_strength=PLANT_NORMAL_STRENGTH)
    wanted = {variant_name(kind, k) for k in range(len(letters))}
    meshes = {}
    for o in imported:
        if o.type == "MESH" and o.name in wanted:
            o.data.materials.clear()
            o.data.materials.append(mat)
            o.data.name = o.name
            meshes[o.name] = o.data
    for o in imported:
        bpy.data.objects.remove(o, do_unlink=True)
    missing = wanted - set(meshes)
    if missing:
        raise RuntimeError(f"{glb} is missing plant meshes: {sorted(missing)}")
    return meshes


def build_planters(plants, coll, objs):
    """Link one object per placement into coll; plants inherit their owner's obstacle tag.
    Returns the new objects keyed by name."""
    kinds = sorted({p["kind"] for p in plants})
    meshes = {}
    for kind in kinds:
        meshes.update(_import_family(kind))
    out = {}
    counts = {}
    for p in plants:
        owner = p["of"]
        k = counts.get(owner, 0)
        counts[owner] = k + 1
        name = f"{PLANT_PREFIX}{owner}_{k:03d}"
        o = bpy.data.objects.new(name, meshes[variant_name(p["kind"], p["variant"])])
        o.location = p["loc"]
        o.rotation_euler = (0.0, 0.0, p["yaw"])
        o.scale = (p["scale"],) * 3
        o["arrival_plant_of"] = owner
        src = objs.get(owner)
        if src is not None and src.get("arrival_obstacle"):
            o["arrival_obstacle"] = src["arrival_obstacle"]
        coll.objects.link(o)
        out[name] = o
    tris = sum(sum(len(poly.vertices) - 2 for poly in o.data.polygons) for o in out.values())
    print("ARRIVAL_PLANTS instances", len(out), "meshes", len(meshes), "tris", tris)
    return out
