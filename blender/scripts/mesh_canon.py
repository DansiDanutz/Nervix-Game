"""Canonical face order for built meshes, so two builds of the same source write the same bytes.

Joins and some operators in the slice builders emit faces in an order that varies run to run
(the vertex list does not). The face order feeds the lightmap unwrap packing in arrival_bake.py
and the index buffers of the exported GLBs, so an unstable order made the lightmap UVs and the
GLB bytes differ between identical builds. Sorting each mesh's faces by a key built only from the
face's own data (vertex indices, material slot, UVs) fixes that order without moving geometry.
"""
import bmesh


def face_key(face, uv_layers):
    """Sort key from the face's own data; equal keys are identical faces, so their order is moot."""
    verts = tuple(v.index for v in face.verts)
    uvs = tuple(tuple(round(c, 6) for c in loop[layer].uv) for layer in uv_layers for loop in face.loops)
    return (tuple(sorted(verts)), verts, face.material_index, uvs)


def canonicalize_mesh(mesh):
    """Reorder `mesh`'s faces into canonical order in place. Returns True if the order changed."""
    bm = bmesh.new()
    try:
        bm.from_mesh(mesh)
        bm.verts.index_update()
        bm.faces.index_update()
        uv_layers = list(bm.loops.layers.uv.values())
        # BMElemSeq.sort needs a number per element: sort in Python, then hand bmesh the ranks.
        ranked = sorted(bm.faces, key=lambda f: face_key(f, uv_layers))
        rank = {f.index: i for i, f in enumerate(ranked)}
        bm.faces.sort(key=lambda f: rank[f.index])
        changed = any(i != r for i, r in rank.items())
        bm.to_mesh(mesh)
    finally:
        bm.free()
    mesh.update()
    return changed


def canonicalize_collections(collections):
    """Canonicalize every mesh used by objects in `collections` once; returns how many changed."""
    meshes = {o.data.name: o.data for c in collections for o in c.all_objects if o.type == "MESH"}
    return sum(canonicalize_mesh(meshes[name]) for name in sorted(meshes))
