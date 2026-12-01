"""Geometry kit and extra PBR materials for the OpenPlayers casino dressing.

Conventions shared by every prop builder in openpoker_decor / openpoker_textiles:
  * a builder works at the frame-local origin, z = 0 on the floor, its front facing -Y;
  * place() runs a builder and moves / turns everything it created into position;
  * tag_swap() marks a placed group as a stand-in that openpoker_swap may replace.
"""

import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

from openpoker_common import TEXTURE_DIR as _TEX_DIR, new_material, srgb, textured_material
from openpoker_stone import PLUM
from openpoker_textures import make_marble_textures

SHARP_ANGLE = math.radians(35.0)
MIN_BEVEL = 0.005  # metres; narrower bevels are sub-pixel at walking distance
SWAP_SLOT = "nervix_swap_slot"
SWAP_INSTANCE = "nervix_swap_instance"


# ---- materials -------------------------------------------------------------------------
def _principled(mat):
    return next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def _set_inputs(mat, **values):
    bsdf = _principled(mat)
    for key, value in values.items():
        name = key.replace("_", " ")
        if name in bsdf.inputs:
            bsdf.inputs[name].default_value = value
    return mat


def _velvet(name, hex_colour, sheen_hex, png=None):
    """Plum velvet: baked weave texture when given, a strong pale sheen and soft roughness."""
    mat = (textured_material(name, png, rough=0.82, tex_scale=0.6) if png
           else new_material(name, srgb(hex_colour), rough=0.85))
    mat.use_backface_culling = False
    return _set_inputs(mat, Sheen_Weight=0.45, Sheen_Roughness=0.4,
                       Sheen_Tint=(*srgb(sheen_hex), 1.0))


def _crystal(name):
    mat = new_material(name, srgb("#F4F8FF"), rough=0.02)
    return _set_inputs(mat, Transmission_Weight=1.0, IOR=1.55, Coat_Weight=0.5)


def _polished(mat, rough):
    _set_inputs(mat, Roughness=rough, Coat_Weight=0.6, Coat_Roughness=0.05)
    return mat


def _stone_png(name):
    return os.path.join(_TEX_DIR, name)


def build_kit_materials():
    """Run after openpoker_materials.build_materials (which bakes the round-2 stone PNGs)."""
    tex = make_marble_textures()
    velvet_png = _stone_png("plum_velvet.png")
    floor = textured_material("oc_marble_floor_bands", tex["floor"], rough=0.2, tex_scale=1.0)
    if "uv_tex_scale" in floor:   # planar UV authored by openpoker_reception, not box projected
        del floor["uv_tex_scale"]
    return {
        "marble_floor": _polished(floor, 0.12),
        "marble_burgundy": _polished(textured_material("oc_plum_porphyry_column",
                                                       _stone_png("plum_porphyry.png"),
                                                       rough=0.22, tex_scale=1.2), 0.16),
        "marble_cream": _polished(textured_material("oc_marble_cream", tex["cream"],
                                                    rough=0.2, tex_scale=1.5), 0.18),
        "gold_bright": new_material("oc_gold_polished", srgb("#D9AA50"), rough=0.35, metal=1.0),
        "velvet_burgundy": _velvet("oc_velvet_plum", PLUM, "#A88094", velvet_png),
        "velvet_red": _velvet("oc_velvet_mulberry", "#84385A", "#B08AA0", velvet_png),
        "leather": _polished(new_material("oc_leather_plum", srgb(PLUM), rough=0.38), 0.3),
        "lacquer": _polished(textured_material("oc_lacquer_plum_wood", _stone_png("plum_wood.png"),
                                               rough=0.2, tex_scale=1.6), 0.12),
        "crystal": _crystal("oc_crystal"),
        "candle": new_material("oc_candle_glow", srgb("#FFE2B0"), rough=0.4, emit=12.0,
                               emit_colour=srgb("#FFC070")),
        "window_warm": new_material("oc_window_warm", srgb("#FFE0B0"), rough=0.3, emit=3.5,
                                    emit_colour=srgb("#FFD49A")),
        "bougainvillea": new_material("oc_bougainvillea", srgb("#A8288E"), rough=0.55),
        "bougainvillea_deep": new_material("oc_bougainvillea_deep", srgb("#7E1A72"), rough=0.55),
        "bougainvillea_light": new_material("oc_bougainvillea_light", srgb("#C86AD0"), rough=0.5),
        "leaf": new_material("oc_leaf_green", srgb("#2F5E22"), rough=0.3),
        "white_stone": new_material("oc_warm_stone_balustrade", srgb("#DCC29A"), rough=0.45),
        "paper": new_material("oc_ledger_paper", srgb("#F3E9D2"), rough=0.8),
        "screen": new_material("oc_tablet_screen", srgb("#0E1420"), rough=0.1, emit=0.6,
                               emit_colour=srgb("#3A5A8A")),
        "sandstone": new_material("oc_sandstone", srgb("#D9B47E"), rough=0.85),
    }


# ---- primitives ------------------------------------------------------------------------
def _new_object(f, name, bm, loc, m, rot=(0, 0, 0), keep=False, smooth=False, sharp=True):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(m)
    if smooth:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        if sharp:
            me.set_sharp_from_angle(angle=SHARP_ANGLE)
    o = bpy.data.objects.new(name, me)
    o.location = f.p(loc)
    o.rotation_euler = rot
    if keep:
        o["nervix_keep"] = True
    f.coll.objects.link(o)
    return o


def bbox(f, name, size, loc, m, bevel=0.015, rot=(0, 0, 0), keep=False, segs=1):
    """Box with bevelled edges (real dimensions in the mesh, so the bevel is not stretched).

    Bevels narrower than MIN_BEVEL are sub-pixel at walking distance and are left out.
    """
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    width = min(bevel, min(size) * 0.45)
    if width >= MIN_BEVEL:
        bmesh.ops.bevel(bm, geom=bm.edges[:] + bm.verts[:], offset=width, segments=segs,
                        profile=0.5, affect="EDGES", clamp_overlap=True)
    return _new_object(f, name, bm, loc, m, rot, keep, smooth=True)


def _ring_verts(bm, r, z, segs):
    if r < 1e-6:
        return [bm.verts.new((0.0, 0.0, z))]
    return [bm.verts.new((r * math.cos(2 * math.pi * k / segs), r * math.sin(2 * math.pi * k / segs), z))
            for k in range(segs)]


def _bridge(bm, a, b, segs):
    if len(a) == 1 and len(b) == 1:
        return
    for k in range(segs):
        j = (k + 1) % segs
        if len(a) == 1:
            bm.faces.new((a[0], b[k], b[j]))
        elif len(b) == 1:
            bm.faces.new((a[k], a[j], b[0]))
        else:
            bm.faces.new((a[k], a[j], b[j], b[k]))


def lathe(f, name, profile, loc, m, segs=16, rot=(0, 0, 0), keep=False, scale=(1, 1, 1)):
    """Revolve a (radius, z) profile, bottom to top, around the local Z axis."""
    bm = bmesh.new()
    rings = [_ring_verts(bm, r, z, segs) for r, z in profile]
    for a, b in zip(rings, rings[1:]):
        _bridge(bm, a, b, segs)
    if len(rings[0]) > 1:
        bm.faces.new(list(reversed(rings[0])))
    if len(rings[-1]) > 1:
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    o = _new_object(f, name, bm, loc, m, rot, keep, smooth=True)
    o.scale = scale
    return o


def tube(f, name, points, radius, m, segs=8, keep=False):
    """A round tube through frame-local points (rope, rods, chandelier arms)."""
    bm = bmesh.new()
    rings = []
    pts = [Vector(p) for p in points]
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        side = d.cross(Vector((0, 0, 1)))
        if side.length < 1e-4:
            side = d.cross(Vector((1, 0, 0)))
        side.normalize()
        up = side.cross(d).normalized()
        rings.append([bm.verts.new(p + radius * (math.cos(2 * math.pi * k / segs) * side
                                                 + math.sin(2 * math.pi * k / segs) * up))
                      for k in range(segs)])
    for a, b in zip(rings, rings[1:]):
        _bridge(bm, a, b, segs)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return _new_object(f, name, bm, (0, 0, 0), m, keep=keep, smooth=True)


OCTAHEDRON = ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1))
OCTA_FACES = ((0, 2, 4), (2, 1, 4), (1, 3, 4), (3, 0, 4), (2, 0, 5), (1, 2, 5), (3, 1, 5), (0, 3, 5))


def octahedron(bm, r, mx=Matrix.Identity(4)):
    """8 triangles: enough for a small bract, leaf or crystal drop seen from walking distance."""
    vs = [bm.verts.new(mx @ (Vector(p) * r)) for p in OCTAHEDRON]
    for a, b, c in OCTA_FACES:
        bm.faces.new((vs[a], vs[b], vs[c]))


def ico(f, name, r, loc, m, scale=(1, 1, 1), subdiv=1):
    """Icosphere; subdiv=0 gives an octahedron (8 triangles) for tiny faceted pieces."""
    bm = bmesh.new()
    if subdiv == 0:
        octahedron(bm, r)
    else:
        bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r)
    o = _new_object(f, name, bm, loc, m, smooth=True, sharp=False)
    o.scale = scale
    return o


def grid_mesh(f, name, nu, nv, point_fn, m, keep=True):
    """A (nu x nv) quad sheet; point_fn(u, v) -> frame-local (x, y, z), u and v in [0, 1]."""
    bm = bmesh.new()
    rows = [[bm.verts.new(point_fn(i / nu, j / nv)) for i in range(nu + 1)] for j in range(nv + 1)]
    for j in range(nv):
        for i in range(nu):
            bm.faces.new((rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]))
    return _new_object(f, name, bm, (0, 0, 0), m, keep=keep, smooth=True)


# ---- placement -------------------------------------------------------------------------
def place(f, build, xy, z=0.0, rz=0.0):
    """Run build() (which authors around the frame-local origin) and move what it made."""
    before = set(f.coll.objects)
    build()
    created = [o for o in f.coll.objects if o not in before]
    off = Vector(f.off)
    to_origin = Matrix.Translation(-off)
    turn = Matrix.Rotation(rz, 4, "Z")
    to_target = Matrix.Translation(off + Vector((xy[0], xy[1], z)))
    xform = to_target @ turn @ to_origin
    for o in created:
        o.matrix_basis = xform @ o.matrix_basis
    return created


def tag_swap(objs, slot, instance):
    for o in objs:
        o[SWAP_SLOT] = slot
        o[SWAP_INSTANCE] = instance
    return objs
