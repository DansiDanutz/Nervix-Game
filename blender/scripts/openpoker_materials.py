"""Materials and the two authored textures (ashlar walls, flagstone floor) for the OpenPoker slice."""

import os
import random

import bpy

from openpoker_common import TEXTURE_DIR, hexf, new_material, srgb, textured_material
from openpoker_stone import make_stone_textures

PLUM_HEX = "#8A3A5E"          # round-3 palette: desaturated plum, never crimson
MULBERRY_HEX = "#A04A70"
GOLD_HEX = "#D6A64C"            # brushed antique gold
# Lantern glass emission. Main shipped 8.0; at 2.2 the arrival bloom no longer lifts the
# fountain pool shadows and its near-black share crosses the 0.2 avatar-look budget.
LANTERN_GLOW_STRENGTH = 8.0


def _save_png(name, width, height, rows):
    """rows: list of height lists of (r, g, b) sRGB floats, top row first."""
    os.makedirs(TEXTURE_DIR, exist_ok=True)
    path = os.path.join(TEXTURE_DIR, name)
    img = bpy.data.images.new(name, width, height, alpha=False)
    flat = []
    for row in reversed(rows):  # Blender images are bottom-up
        for r, g, b in row:
            flat.extend((r, g, b, 1.0))
    img.pixels.foreach_set(flat)
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    return path


def make_flagstone_texture():
    """Pale limestone flagstones with muted rose diamonds, 512 px = 2 m (4 x 4 flags)."""
    rng = random.Random(11)
    size, tile = 512, 128
    pale = hexf("#E8D2A8")
    joint = hexf("#B9996A")
    rose = hexf("#C98A7E")
    tones = {}
    rows = []
    for y in range(size):
        row = []
        for x in range(size):
            i, j = x // tile, y // tile
            u = (x % tile) / tile - 0.5
            v = (y % tile) / tile - 0.5
            if (i, j) not in tones:
                tones[(i, j)] = 0.95 + rng.random() * 0.08
            on_joint = (x % tile) < 2 or (y % tile) < 2
            if on_joint:
                c = joint
            elif (i + j) % 4 == 0 and abs(u) + abs(v) < 0.22:
                c = rose
            else:
                t = tones[(i, j)] * (0.98 + rng.random() * 0.04)
                c = tuple(min(1.0, v_ * t) for v_ in pale)
            row.append(tuple(c))
        rows.append(row)
    return _save_png("flagstone_pale.png", size, size, rows)


def add_normal_map(mat, png, strength=1.0):
    """Wire a baked tangent-space normal map into the material (exported by glTF)."""
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(png, check_existing=True)
    tex.image.colorspace_settings.name = "Non-Color"
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = strength
    nt.links.new(tex.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def _sheen(mat, sheen_hex, weight=0.45):
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Sheen Weight"].default_value = weight
    bsdf.inputs["Sheen Roughness"].default_value = 0.3
    bsdf.inputs["Sheen Tint"].default_value = (*srgb(sheen_hex), 1.0)
    mat.use_backface_culling = False
    return mat


def _glow(name, hex_colour, strength):
    """Warm seeded-glass glow: orange, not white, so the lantern reads as a flame."""
    return new_material(name, srgb(hex_colour), rough=0.35, emit=strength, emit_colour=srgb(hex_colour))


def _stone_materials(tex):
    ashlar = textured_material("oc_sandstone_ashlar", tex["ashlar"], rough=0.88, tex_scale=4.0)
    cobbles = textured_material("oc_cobbles", tex["cobbles"], rough=0.8, tex_scale=2.0)
    return {
        "ashlar": add_normal_map(ashlar, tex["ashlar_n"], 0.8),
        "cobbles": add_normal_map(cobbles, tex["cobbles_n"], 1.4),
        "porphyry": textured_material("oc_plum_porphyry", tex["porphyry"], rough=0.2, tex_scale=1.2),
        "plum_wood": textured_material("oc_plum_wood", tex["wood"], rough=0.18, tex_scale=1.6),
        "plum": _sheen(textured_material("oc_plum_velvet", tex["velvet"], rough=0.8, tex_scale=0.6),
                       "#C890AC"),
    }


def build_materials():
    flags = make_flagstone_texture()
    m = {
        **_stone_materials(make_stone_textures()),
        "flags": textured_material("oc_flagstone", flags, rough=0.75, tex_scale=2.0),
        "limestone": new_material("oc_limestone_honey", srgb("#DDB47C"), rough=0.85),
        "limestone_pale": new_material("oc_limestone_pale", srgb("#E9CFA0"), rough=0.8),
        "plum_deep": new_material("oc_plum_deep", srgb("#6E2E4E"), rough=0.7),
        "gold": new_material("oc_gold", srgb(GOLD_HEX), rough=0.36, metal=1.0),
        "brass": new_material("oc_brass", srgb("#D2A247"), rough=0.16, metal=1.0),
        "walnut": new_material("oc_walnut", srgb("#5A3420"), rough=0.55),
        "walnut_dark": new_material("oc_walnut_dark", srgb("#3B2116"), rough=0.6),
        "felt": new_material("oc_green_felt", srgb("#1F6B4A"), rough=0.95),
        "terracotta": new_material("oc_terracotta", srgb("#B5573A"), rough=0.7),
        "clay": new_material("oc_clay_pot", srgb("#B8703F"), rough=0.75),
        "olive": new_material("oc_olive_leaf", srgb("#6E8A3A"), rough=0.7),
        "lemon": new_material("oc_lemon_leaf", srgb("#3F6E26"), rough=0.3),
        "lemon_fruit": new_material("oc_lemon_fruit", srgb("#F2C81E"), rough=0.35),
        "glass": new_material("oc_glass_leaded", srgb("#B8D8C2"), rough=0.05),
        "iron": new_material("oc_iron_dark", srgb("#2A2420"), rough=0.5, metal=0.6),
        "plaster": new_material("oc_plaster_cream", srgb("#EAD9B8"), rough=0.9),
        "sky": new_material("oc_window_view", srgb("#F2C68E"), rough=1.0, emit=1.6,
                            emit_colour=srgb("#FFD7A0")),
        "glow": _glow("oc_lantern_glow", "#FFB45A", LANTERN_GLOW_STRENGTH),
        "red": new_material("oc_roulette_red", srgb(MULBERRY_HEX), rough=0.4),
        "black": new_material("oc_roulette_black", srgb("#1B1B1D"), rough=0.5),
        "zero": new_material("oc_roulette_zero", srgb("#1F6B4A"), rough=0.5),
        "ivory": new_material("oc_ivory", srgb("#F2E6CC"), rough=0.6),
        "sign": new_material("oc_blank_sign", srgb(PLUM_HEX), rough=0.7),
    }
    return m
