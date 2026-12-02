"""Fidelity round 1 materials: cobble PBR sets, alpha-clipped foliage cards, cloth, clouds,
polished gold. Called from arrival_materials.build_materials() and merged into its dict.

Alpha cards use Texture Alpha -> Math ROUND -> BSDF Alpha, which the glTF exporter writes as
alphaMode MASK (cutoff 0.5), double sided.
"""

import os

import bpy

from arrival_materials import TEX_DIR, _flat, _image_material, _n
from arrival_tex_r2 import make_leaf_card
from arrival_textures import make_card, make_fabric
from openpoker_common import srgb

PBR_DIR = os.path.join(TEX_DIR, "pbr")


def _pbr(filename):
    path = os.path.join(PBR_DIR, filename)
    if not os.path.isfile(path):
        raise FileNotFoundError(f"missing PBR texture: {path}")
    return path

# Fidelity r2: warmer sand-to-rose setts (A01 reads darker and richer than r1's pale cream).
COBBLE_WARM = ["#D6A27F", "#E0B48C", "#C88E72", "#D4987F", "#E4BC96", "#BE8468", "#D8A888", "#B57E68",
               "#DDAA94", "#C9967A"]
COBBLE_PLUM = ["#7A2846", "#8C3553", "#69203C", "#933E5A", "#7E2E4E"]
COBBLE_CREAM = ["#EBD3AE", "#E2C59C", "#EFD9B8", "#DCBC92", "#E8CFA6"]


def _card_material(name, path):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        if n.type not in {"BSDF_PRINCIPLED", "OUTPUT_MATERIAL"}:
            nt.nodes.remove(n)
    b = nt.nodes.get("Principled BSDF")
    b.inputs["Roughness"].default_value = 0.7
    b.inputs["Specular IOR Level"].default_value = 0.25
    img = bpy.data.images.load(path, check_existing=True)
    img.reload()
    img.alpha_mode = "STRAIGHT"
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Linear"
    rnd = nt.nodes.new("ShaderNodeMath")
    rnd.operation = "ROUND"
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], rnd.inputs[0])
    nt.links.new(rnd.outputs["Value"], b.inputs["Alpha"])
    m.use_backface_culling = False
    try:
        m.surface_render_method = "DITHERED"
    except AttributeError:
        pass
    m["uv_scale"] = 1.0
    return m


def _cloud(name, hex_c, emit_hex, strength):
    m = _flat(name, hex_c, 1.0, emit=strength, emit_hex=emit_hex)
    m.node_tree.nodes.get("Principled BSDF").inputs["Specular IOR Level"].default_value = 0.0
    return m


def _water(name):
    """Clear teal water: transmissive, low roughness, faint teal emission so it holds at grazing
    angles; a procedural ripple bump for the Blender render (the client animates its own normals)."""
    m = _flat(name, "#2F9AA6", 0.04, emit=0.25, emit_hex="#2A9FB0")
    nt = m.node_tree
    b = nt.nodes.get("Principled BSDF")
    b.inputs["Transmission Weight"].default_value = 0.85
    b.inputs["IOR"].default_value = 1.33
    b.inputs["Specular IOR Level"].default_value = 0.5
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 6.0
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.15
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def _glazed(name, hex_c, rough=0.22):
    """Glazed ceramic: a glossy clear coat over the body colour (glTF KHR_materials_clearcoat)."""
    m = _flat(name, hex_c, rough)
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Specular IOR Level"].default_value = 0.6
    if "Coat Weight" in b.inputs:
        b.inputs["Coat Weight"].default_value = 1.0
        b.inputs["Coat Roughness"].default_value = 0.06
    return m


def build_fid_materials():
    # Step 3 PBR: A03 fan-cobble paving + CC0 Poly Haven sandstone masonry & terracotta clay roof tiles.
    warm = _pbr("a03_cobble_warm.jpg")
    warm_n = _pbr("a03_cobble_warm_n.jpg")
    plum = _pbr("a03_cobble_plum.jpg")
    cream = _pbr("a03_cobble_cream.jpg")
    sandstone = _pbr("sandstone_blocks_05_diffuse.jpg")
    sandstone_n = _pbr("sandstone_blocks_05_nor_gl.jpg")
    sandstone_r = _pbr("sandstone_blocks_05_rough.jpg")
    roof = _pbr("clay_roof_tiles_02_diffuse.jpg")
    roof_n = _pbr("clay_roof_tiles_02_nor_gl.jpg")
    roof_r = _pbr("clay_roof_tiles_02_rough.jpg")
    olive_card = make_leaf_card("ar_card_olive.png", "olive", 5)
    lavender_card = make_leaf_card("ar_card_lavender.png", "lavender", 6)
    bloom = make_card("ar_card_bloom.png", "bloom", 3)
    vine = make_card("ar_card_vine.png", "vine", 4)
    fabric = make_fabric()
    out = {
        "ashlar": _image_material("ar_ashlar", sandstone, 0.88, 2.6, tint="#FFE0B5",
                                  normal=sandstone_n, normal_strength=1.0, rough_map=sandstone_r),
        "ashlar_shade": _image_material("ar_ashlar_shade", sandstone, 0.88, 2.6, tint="#D2B6A6",
                                        normal=sandstone_n, normal_strength=1.0, rough_map=sandstone_r),
        "cobble": _image_material("ar_cobble", warm, 0.84, 2.5, normal=warm_n, normal_strength=1.70),
        "plum_band": _image_material("ar_plum_band", plum, 0.80, 2.4, normal=warm_n, normal_strength=1.45),
        "pale_band": _image_material("ar_pale_band", cream, 0.80, 2.4, normal=warm_n, normal_strength=1.45),
        "card_bloom": _card_material("ar_card_bloom", bloom),
        "card_vine": _card_material("ar_card_vine", vine),
        "card_olive": _card_material("ar_card_olive", olive_card),
        "card_lavender": _card_material("ar_card_lavender", lavender_card),
        "roof": _image_material("ar_roof_tiles", roof, 0.65, 2.2, tint="#FFCEAA",
                                normal=roof_n, normal_strength=1.1, rough_map=roof_r),
        "drape": _image_material("ar_drape_plum", fabric, 0.82, 1.2, tint="#B43E72", normal=_n(fabric)),
        "awning_cloth": _image_material("ar_awning_cloth", fabric, 0.80, 1.0, tint="#4AC0B2", normal=_n(fabric)),
        "banner_cloth": _image_material("ar_banner_cloth", fabric, 0.82, 0.8, tint="#AC386A", normal=_n(fabric),
                                        normal_strength=0.45),
        "gold": _flat("ar_gold", "#F0C052", 0.18, 1.0),
        "brass": _flat("ar_brass", "#C99A44", 0.26, 1.0),
        "glaze_teal": _glazed("ar_glaze_teal", "#2E8A86"),
        "glaze_cobalt": _glazed("ar_glaze_cobalt", "#2D5296"),
        # Weathered matte Mediterranean terracotta (reuses packed sandstone normal subtly, 0 extra GLB bytes).
        "clay": _image_material("ar_clay_pot", sandstone, 0.68, 1.8, tint="#D47A4C",
                                normal=sandstone_n, normal_strength=0.25),
        "cloud": _cloud("ar_cloud", "#FBE2D2", "#FFD9C2", 1.4),
        "cloud_shade": _cloud("ar_cloud_shade", "#E9B9BE", "#F2B7B4", 1.1),
        # Step 4 vista materials: reuse packed sandstone & clay roof PBR maps (0 extra GLB bytes)
        # with warm golden-hour atmospheric bounce so backlit east-facing aqueduct, cliff, temple
        # and hill-villa masonry glows honey-sandstone like A01/A12 instead of flat shadow brown.
        "haze_stone": _image_material("ar_haze_stone", sandstone, 0.9, 3.4, tint="#FFE2C2",
                                      normal=sandstone_n, normal_strength=0.75,
                                      emit=0.12, emit_hex="#F2C69C"),
        "haze_stone_pale": _image_material("ar_haze_stone_pale", sandstone, 0.86, 3.0, tint="#FFF0DC",
                                           normal=sandstone_n, normal_strength=0.6,
                                           emit=0.15, emit_hex="#FCE0BC"),
        "terrace": _image_material("ar_terrace_wall", sandstone, 0.92, 2.8, tint="#F0CEAA",
                                   emit=0.08, emit_hex="#E2B88C"),
        "hill_roof": _image_material("ar_hill_roof", roof, 0.72, 2.4, tint="#FFC4A4",
                                     emit=0.05, emit_hex="#D68662"),
        # Sunlit Mediterranean aerial-haze foliage for the distant hillside (A12 golden-sage tones).
        "hill_cypress": _flat("ar_hill_cypress", "#54704E", 0.88, emit=0.02, emit_hex="#688462"),
        "hill_olive": _flat("ar_hill_olive", "#8A9E5C", 0.85, emit=0.04, emit_hex="#9EAE70"),
        "hill_olive_sun": _flat("ar_hill_olive_sun", "#B4BE74", 0.84, emit=0.06, emit_hex="#D2CA86"),
        "mountain": _flat("ar_mountain", "#9DB0D6", 0.95, emit=0.28, emit_hex="#B4C4E4"),
        "mountain_far": _flat("ar_mountain_far", "#BCC7E2", 0.95, emit=0.34, emit_hex="#CDD8F0"),
        "skin": _flat("ar_skin", "#D9A47E", 0.6),
        "pool_floor": _flat("ar_pool_floor", "#2A747C", 0.5),
        "water": _water("ar_water"),
    }
    # Glass in lanterns: brighter, warmer core.
    out["lamp_glass"] = _flat("ar_lamp_glass", "#FFD9A0", 0.2, emit=6.0, emit_hex="#FFB060")
    b = out["gold"].node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*srgb("#F0C052"), 1.0)
    return out
