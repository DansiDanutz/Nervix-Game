"""Asset swap hook: replace procedural stand-ins with authored GLBs when they arrive.

For each slot in SWAP_SLOTS, if <INCOMING_DIR>/<slot>.glb exists, every stand-in group tagged
with that slot (openpoker_kit.tag_swap) is removed and the GLB is imported in its place,
scaled uniformly to fit the group's bounding box, centred on it and set on its floor.
With an empty incoming folder this is a no-op, so the build stays deterministic.
"""

import os

import bpy
from mathutils import Vector

from openpoker_kit import SWAP_INSTANCE, SWAP_SLOT

INCOMING_DIR = os.environ.get("NERVIX_CASINO_INCOMING",
                              "/Volumes/XS1000/Work/nervix-trailer-refs/incoming")

# slot name -> where the stand-in lives (documentation and lookup order).
SWAP_SLOTS = {
    "casino_facade": "facade",
    "casino_sunburst_door": "facade",
    "casino_entry_stairs": "facade",
    "casino_banner": "facade",
    "gold_urn_bougainvillea": "facade",
    "wall_lantern": "facade",
    "reception_desk": "salon",
    "desk_props": "salon",
    "grand_staircase": "salon",
    "chandelier": "salon",
    "column_burgundy_gold": "salon",
    "inner_spade_doors": "salon",
    "lemon_tree_gold_pot": "salon",
    "poker_table": "salon",
}


def incoming_path(slot, incoming_dir=INCOMING_DIR):
    path = os.path.join(incoming_dir, f"{slot}.glb")
    return path if os.path.isfile(path) else None


def _bounds(objs):
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in objs if o.type == "MESH" for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return lo, hi


def _groups(coll, slot):
    groups = {}
    for o in coll.objects:
        if o.get(SWAP_SLOT) == slot:
            groups.setdefault(o[SWAP_INSTANCE], []).append(o)
    return groups


def _import_fitted(path, coll, lo, hi, instance):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    if not meshes:
        raise RuntimeError(f"swap {path}: no meshes imported")
    for o in new:
        for c in list(o.users_collection):
            c.objects.unlink(o)
        coll.objects.link(o)
    roots = [o for o in new if o.parent is None]
    glo, ghi = _bounds(meshes)
    size, gsize = hi - lo, ghi - glo
    ratios = [size[i] / gsize[i] for i in range(3) if gsize[i] > 1e-6]
    k = min(ratios) if ratios else 1.0
    gcentre = Vector(((glo.x + ghi.x) / 2, (glo.y + ghi.y) / 2, glo.z))
    target = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    for o in roots:
        o.location = target + (o.location - gcentre) * k
        o.scale = o.scale * k
    for o in new:
        o["nervix_keep"] = True
        o["nervix_swapped_from"] = instance
    return new


def apply_swaps(coll, incoming_dir=INCOMING_DIR):
    """Swap every tagged stand-in group in `coll` whose slot has an incoming GLB."""
    done = []
    for slot in SWAP_SLOTS:
        path = incoming_path(slot, incoming_dir)
        if path is None:
            continue
        for instance, objs in sorted(_groups(coll, slot).items()):
            lo, hi = _bounds(objs)
            for o in objs:
                bpy.data.objects.remove(o, do_unlink=True)
            _import_fitted(path, coll, lo, hi, instance)
            done.append(instance)
    print("ASSET_SWAPS", coll.name, done or "none")
    return done
