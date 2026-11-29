"""Import the Rodin fountain centrepiece and fit it into the A01 basin (Blender side).

The mesh is created directly as a bpy object linked to the arrival collection, not through a Kit
group: Kit.finalize() would replace the asset's own UVs with box/polar projections.
"""

import math
import os

import bpy

from arrival_fountain_fit import build_fit, landmarks
from arrival_materials import _image_material
from openpoker_common import ROOT

ASSET_DIR = os.path.join(ROOT, "blender", "assets", "fountain")
GLB = os.path.join(ASSET_DIR, "rodin_fountain.glb")
ALBEDO = os.path.join(ASSET_DIR, "rodin_fountain_albedo.jpg")
NORMAL = os.path.join(ASSET_DIR, "rodin_fountain_normal.jpg")
NAME = "fountain_tiers"          # runtime contract: the manifest takes the fountain top_y from it
TINT = "#F8E4C0"                 # pulls the Rodin albedo toward the warm cream of ar_fountain_stone
LANDMARK_TOL = 0.06              # measured fitted mesh vs the fit's landmarks (metres)


def rodin_material():
    return _image_material("ar_fountain_rodin", ALBEDO, 0.75, 1.0, tint=TINT, normal=NORMAL,
                           normal_strength=0.6)


def _import_mesh():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=GLB, merge_vertices=True)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    if len(meshes) != 1:
        raise RuntimeError(f"{GLB}: expected one mesh, got {[o.name for o in new]}")
    for o in new:
        if o is not meshes[0]:
            bpy.data.objects.remove(o, do_unlink=True)
    return meshes[0]


def _fit_vertices(me, fit):
    # The asset is stored with its transform applied, so the vertex coordinates are source units.
    for v in me.vertices:
        v.co = fit.apply(v.co.x, v.co.y, v.co.z)


def _measure(me):
    """Radial max near the lower and upper lips and the top of the fitted mesh."""
    marks = landmarks(build_fit())
    def ring_max(z0, z1):
        return max((math.hypot(v.co.x, v.co.y) for v in me.vertices if z0 <= v.co.z <= z1), default=0.0)
    return {
        "lower_lip_r": (ring_max(marks.lower_lip_z - 0.25, marks.lower_lip_z + 0.02), marks.lower_lip_r),
        "upper_lip_r": (ring_max(marks.upper_lip_z - 0.15, marks.upper_lip_z + 0.02), marks.upper_lip_r),
        "top_z": (max(v.co.z for v in me.vertices), marks.top_z),
        "base_z": (min(v.co.z for v in me.vertices), marks.base_z),
    }


def build_rodin_tiers(coll):
    o = _import_mesh()
    for c in list(o.users_collection):
        c.objects.unlink(o)
    coll.objects.link(o)
    o.matrix_world.identity()
    me = o.data
    if me.has_custom_normals:
        with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o]):
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
    _fit_vertices(me, build_fit())
    me.update()
    me.materials.clear()
    me.materials.append(rodin_material())
    for p in me.polygons:
        p.use_smooth = True
    o.name = NAME
    me.name = NAME
    measured = _measure(me)
    print("RODIN_FIT", {k: (round(a, 3), round(b, 3)) for k, (a, b) in measured.items()},
          "tris", sum(len(p.vertices) - 2 for p in me.polygons))
    bad = {k: v for k, v in measured.items() if abs(v[0] - v[1]) > LANDMARK_TOL}
    if bad:
        raise RuntimeError(f"Rodin fountain fit is off its landmarks: {bad}")
    return o
