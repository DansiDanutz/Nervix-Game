"""Trailer stills of the OpenPlayers Casino at 1280x720 (headless, in-memory cameras).

    blender -b blender/scenes/nervix_city_slice_01.blend \
        --python blender/scripts/render_casino_trailer.py -- --out <dir> --tag round2 [--shot exterior] [--samples 96]

Cameras are created in memory only; the slice blend is never saved.
"""

import argparse
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from openpoker_common import MANAGED, SALON_PLACE  # noqa: E402
from openpoker_grade import apply_golden_hour, set_golden_world  # noqa: E402
from render_openpoker_slice import set_visibility, shift_salon  # noqa: E402

RES = (1280, 720)
# name: (visibility mode, eye, target, lens); exterior is in world space, the rest salon-local.
SHOTS = {
    "exterior": ("facade", (1.0, -8.0, 1.0), (-0.6, 8.5, 3.5), 24),
    "reception": ("salon", (3.9, 0.2, 1.8), (-1.0, -3.3, 1.6), 20),
    "desk": ("salon", (-3.2, -4.4, 1.5), (-3.8, 0.5, 0.9), 26),
    "doors": ("salon", (4.7, 4.6, 1.6), (4.4, 9.0, 2.45), 20),
}


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--out", required=True)
    p.add_argument("--tag", default="round1")
    p.add_argument("--shot", default="all", choices=["all", *SHOTS])
    p.add_argument("--samples", type=int, default=96)
    return p.parse_args(argv)


def make_camera(name, eye, target, lens):
    cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
    bpy.context.scene.collection.objects.link(cam)
    cam.location = eye
    cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens
    cam.data.clip_start = 0.05
    return cam


def isolate_casino(scene):
    """Hide every top-level collection other than NERVIX_MANAGED (e.g. the arrival square that
    shares the slice blend) and loose root meshes and lights; set_visibility then handles the managed set."""
    for coll in scene.collection.children:
        coll.hide_render = coll.name != MANAGED
    for obj in scene.collection.objects:
        if obj.type in ("MESH", "LIGHT"):
            obj.hide_render = True


def render(name, out, tag):
    mode, eye, target, lens = SHOTS[name]
    scene = bpy.context.scene
    scene.camera = make_camera(f"cam.trailer_{name}", eye, target, lens)
    set_visibility(mode)
    set_golden_world(scene, haze=mode != "facade")     # haze lifts interiors, flattens the street
    placed = mode == "facade"
    if placed:
        shift_salon(SALON_PLACE)
    scene.render.filepath = os.path.join(out, f"{tag}-{name}.png")
    try:
        bpy.ops.render.render(write_still=True)
    finally:
        if placed:
            shift_salon(tuple(-v for v in SALON_PLACE))
    print("RENDERED", name, scene.render.filepath)


def main():
    args = parse_args()
    os.makedirs(args.out, exist_ok=True)
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = RES
    scene.render.resolution_percentage = 100
    scene.eevee.taa_render_samples = args.samples
    isolate_casino(scene)
    apply_golden_hour(scene)
    for name in (SHOTS if args.shot == "all" else [args.shot]):
        render(name, args.out, args.tag)
    return 0


if __name__ == "__main__":
    sys.exit(main())
