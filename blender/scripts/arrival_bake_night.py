"""Bake a Festival Night Cycles OptiX lightmap atlas matching the daytime LightmapUV layout,
and render 1672x941 Cycles OptiX preview frames (CAM_A01 + CAM_arrival_spawn).

Run after build_openpoker_slice.py, build_arrival_slice.py and arrival_bake.py:
    NERVIX_BAKE_DEVICE=OPTIX blender --background --factory-startup --python-exit-code 1 \
        --python blender/scripts/arrival_bake_night.py -- [--size 2048] [--samples 256]

Never saves nervix_city_slice_01.blend or nervix_city_district_01.blend; writes:
  - blender/textures/arrival/ar_lightmap_night.jpg (+ .json)
  - app/public/slice/ar_lightmap_night.jpg (+ .json)
  - docs/evidence/slice/runpod/preview-a01-night.png
  - docs/evidence/slice/runpod/preview-spawn-night.png
"""

import argparse
import json
import os
import shutil
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import arrival_camera  # noqa: E402
from arrival_bake import (  # noqa: E402
    LM_UV,
    PERCENTILE,
    bake,
    bake_set,
    layout_fingerprint,
    unwrap,
)
from arrival_materials import TEX_DIR  # noqa: E402
from arrival_skyline import _lin  # noqa: E402
from build_arrival_slice import SUN, sha256  # noqa: E402
from openpoker_common import DISTRICT_BLEND, EVIDENCE_DIR, SLICE_BLEND  # noqa: E402
from render_arrival_slice import isolate  # noqa: E402

NIGHT_JPG = os.path.join(TEX_DIR, "ar_lightmap_night.jpg")
NIGHT_META = os.path.join(TEX_DIR, "ar_lightmap_night.json")
SLICE_PUBLIC = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "app", "public", "slice")


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--size", type=int, default=2048)
    p.add_argument("--samples", type=int, default=256)
    p.add_argument("--preview-samples", type=int, default=128)
    return p.parse_args(argv)


def build_night_world(name="ArrivalNightWorld"):
    """Deep Mediterranean indigo starlit sky with subtle warm town horizon glow."""
    w = bpy.data.worlds.get(name) or bpy.data.worlds.new(name)
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    amb = nt.nodes.new("ShaderNodeBackground")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    sramp = nt.nodes.new("ShaderNodeValToRGB")
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    stops = [(0.0, "#2B223C"), (0.09, "#1E2244"), (0.24, "#111A3A"), (0.55, "#091029"), (0.9, "#050919")]
    el = ramp.color_ramp.elements
    while len(el) < len(stops):
        el.new(0.5)
    for e, (pos, hx) in zip(el, stops):
        e.position = pos
        e.color = (*_lin(hx), 1.0)
    vor.inputs["Scale"].default_value = 260.0
    nt.links.new(tc.outputs["Generated"], vor.inputs["Vector"])
    nt.links.new(vor.outputs["Distance"], sramp.inputs["Fac"])
    sramp.color_ramp.elements[0].position = 0.0
    sramp.color_ramp.elements[0].color = (1, 1, 1, 1)
    sramp.color_ramp.elements[1].position = 0.045
    sramp.color_ramp.elements[1].color = (0, 0, 0, 1)
    nt.links.new(sramp.outputs["Color"], mix.inputs["Factor"])
    nt.links.new(ramp.outputs["Color"], mix.inputs[6])
    mix.inputs[7].default_value = (*_lin("#FFF1D6"), 1.0)
    nt.links.new(mix.outputs[2], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 1.15
    nt.links.new(ramp.outputs["Color"], amb.inputs["Color"])
    amb.inputs["Strength"].default_value = 0.32
    path = nt.nodes.new("ShaderNodeLightPath")
    pick = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(path.outputs["Is Camera Ray"], pick.inputs["Fac"])
    nt.links.new(amb.outputs["Background"], pick.inputs[1])
    nt.links.new(bg.outputs["Background"], pick.inputs[2])
    nt.links.new(pick.outputs["Shader"], out.inputs["Surface"])
    return w


def apply_festival_night_lighting():
    scene = bpy.context.scene
    scene.world = build_night_world()
    sun = bpy.data.objects.get(SUN)
    if sun and sun.data:
        sun.data.energy = 1.1
        sun.data.color = (0.56, 0.70, 1.0)
    boosts = {
        "ar_lantern_glow": (18.0, (1.0, 0.62, 0.22)),
        "ar_window_glow": (8.5, (1.0, 0.68, 0.30)),
        "ar_interior_warm": (4.2, (0.95, 0.52, 0.18)),
        "ar_water": (1.45, (0.14, 0.68, 0.78)),
        "ar_water_fall": (1.25, (0.65, 0.94, 0.96)),
    }
    for name, (strength, col) in boosts.items():
        mat = bpy.data.materials.get(name)
        if mat and mat.use_nodes:
            bsdf = mat.node_tree.nodes.get("Principled BSDF")
            if bsdf:
                bsdf.inputs["Emission Strength"].default_value = strength
                bsdf.inputs["Emission Color"].default_value = (*col, 1.0)
    # Add warm festival point lights at the fountain rim, cafe pergola, and casino steps
    coll = bpy.data.collections.get("ARRIVAL") or scene.collection
    festival_lights = [
        ("night_fountain_glow", (0.0, 0.0, 2.2), 260.0, (0.35, 0.85, 0.95), 1.4),
        ("night_cafe_1", (-4.5, -9.2, 3.2), 340.0, (1.0, 0.66, 0.28), 0.7),
        ("night_cafe_2", (3.5, -9.2, 3.2), 340.0, (1.0, 0.66, 0.28), 0.7),
        ("night_house_door", (15.0, -5.0, 3.0), 260.0, (1.0, 0.64, 0.26), 0.6),
        ("night_casino_steps", (8.0, 7.2, 4.2), 420.0, (1.0, 0.68, 0.32), 0.9),
        ("night_casino_portal", (21.5, 4.5, 3.8), 380.0, (1.0, 0.64, 0.28), 0.8),
        ("night_arcade_1", (-20.0, 0.0, 4.0), 320.0, (1.0, 0.64, 0.26), 0.9),
        ("night_arcade_2", (-36.0, 0.0, 4.0), 300.0, (1.0, 0.62, 0.24), 0.9),
    ]
    for lname, loc, energy, color, radius in festival_lights:
        ld = bpy.data.lights.new(lname, "POINT")
        ld.energy = energy
        ld.color = color
        ld.shadow_soft_size = radius
        lo = bpy.data.objects.new(lname, ld)
        lo.location = loc
        coll.objects.link(lo)


def encode_night(img):
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[..., :3]
    px = np.nan_to_num(px, nan=0.0, posinf=0.0, neginf=0.0)
    nz = px.max(axis=2) > 1e-4
    scale = float(np.percentile(px[nz], PERCENTILE)) if nz.any() else 1.0
    scale = max(scale, 0.5)
    norm = np.clip(px / scale, 0.0, 1.0)
    srgb = np.where(norm <= 0.0031308, 12.92 * norm, 1.055 * np.power(np.maximum(norm, 1e-8), 1 / 2.4) - 0.055)
    out = bpy.data.images.new("_ar_lm_night_out", w, h, alpha=False)
    rgba = np.ones((h, w, 4), dtype=np.float32)
    rgba[..., :3] = np.clip(srgb, 0.0, 1.0)
    out.pixels.foreach_set(rgba.ravel())
    out.filepath_raw = NIGHT_JPG
    out.file_format = "JPEG"
    bpy.context.scene.render.image_settings.quality = 90
    out.save()
    bpy.data.images.remove(out)
    return scale, float(nz.mean())


def render_previews(samples):
    saved_argv = list(sys.argv)
    try:
        sys.argv = [sys.argv[0]]
        arrival_camera.main()
    finally:
        sys.argv = saved_argv
    # arrival_camera.main() re-opens SLICE_BLEND, so re-apply Festival Night lighting after it.
    apply_festival_night_lighting()
    scene = bpy.context.scene
    isolate()
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = (d.type != "CPU")
    scene.cycles.device = "GPU"
    scene.cycles.samples = samples
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 6
    scene.cycles.transparent_max_bounces = 32
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPTIX"
    scene.render.resolution_x, scene.render.resolution_y = 1672, 941
    scene.render.resolution_percentage = 100
    out_dir = os.path.join(EVIDENCE_DIR, "runpod")
    os.makedirs(out_dir, exist_ok=True)
    for cam_name, out_name in (("CAM_A01", "preview-a01-night.png"), ("CAM_arrival_spawn", "preview-spawn-night.png")):
        cam = bpy.data.objects.get(cam_name)
        if cam:
            scene.camera = cam
            scene.render.filepath = os.path.join(out_dir, out_name)
            bpy.ops.render.render(write_still=True)
            print("RENDERED_NIGHT", cam_name, scene.render.filepath, flush=True)


def main():
    args = parse_args()
    before = sha256(DISTRICT_BLEND)
    bpy.ops.wm.open_mainfile(filepath=SLICE_BLEND)
    isolate()
    objs = bake_set()
    unwrap(objs)
    fp = layout_fingerprint(objs)
    apply_festival_night_lighting()
    img = bake(objs, args.size, args.samples, fresh=True)
    scale, cov = encode_night(img)
    meta = {
        "mode": "festival_night",
        "size": args.size,
        "samples": args.samples,
        "scale": round(scale, 4),
        "encoding": "srgb",
        "coverage": round(cov, 4),
        "uv_sha256": fp,
        "image_sha256": sha256(NIGHT_JPG),
        "objects": sorted(o.name for o in objs),
    }
    with open(NIGHT_META, "w") as fh:
        json.dump(meta, fh, indent=2)
        fh.write("\n")
    os.makedirs(SLICE_PUBLIC, exist_ok=True)
    shutil.copy2(NIGHT_JPG, os.path.join(SLICE_PUBLIC, "ar_lightmap_night.jpg"))
    shutil.copy2(NIGHT_META, os.path.join(SLICE_PUBLIC, "ar_lightmap_night.json"))
    print("NIGHT_LIGHTMAP", NIGHT_JPG, "scale", round(scale, 4), "coverage", round(cov, 3), flush=True)
    render_previews(args.preview_samples)
    after = sha256(DISTRICT_BLEND)
    assert before == after, "district blend changed!"
    return 0


if __name__ == "__main__":
    sys.exit(main())
