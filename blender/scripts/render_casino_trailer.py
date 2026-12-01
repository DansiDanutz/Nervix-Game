"""Trailer stills of the OpenPlayers Casino at 1280x720 (headless, in-memory cameras).

    blender -b blender/scenes/nervix_city_slice_01.blend \
        --python blender/scripts/render_casino_trailer.py -- --out <dir> --tag round1 [--shot exterior]

Cameras are created in memory only; the slice blend is never saved.
"""

import argparse
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from openpoker_common import SALON_PLACE  # noqa: E402
from render_openpoker_slice import set_visibility, shift_salon  # noqa: E402

RES = (1280, 720)
SKY = (0.86, 0.68, 0.52, 1.0)   # warm late-afternoon sky, as in the reference
# name: (visibility mode, eye, target, lens); exterior is in world space, the rest salon-local.
SHOTS = {
    "exterior": ("facade", (0.9, -2.2, 1.6), (0.0, 8.5, 3.4), 24),
    "reception": ("salon", (1.6, -4.6, 1.7), (-3.6, 2.2, 2.0), 20),
    "desk": ("salon", (-2.6, -3.3, 1.35), (-3.9, 0.5, 1.15), 30),
    "doors": ("salon", (5.1, 3.2, 1.6), (4.4, 9.0, 2.2), 26),
}


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--out", required=True)
    p.add_argument("--tag", default="round1")
    p.add_argument("--shot", default="all", choices=["all", *SHOTS])
    return p.parse_args(argv)


def make_camera(name, eye, target, lens):
    cam = bpy.data.objects.new(name, bpy.data.cameras.new(name))
    bpy.context.scene.collection.objects.link(cam)
    cam.location = eye
    cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens
    cam.data.clip_start = 0.05
    return cam


def set_sky(scene):
    """Blue sky behind the exterior (camera rays only, so the sun-lit facade keeps its light)."""
    world = scene.world
    if world is None or not world.use_nodes:
        return None
    bg = next((n for n in world.node_tree.nodes if n.type == "BACKGROUND"), None)
    if bg is None:
        return None
    old = tuple(bg.inputs["Color"].default_value)
    bg.inputs["Color"].default_value = SKY

    def restore():
        bg.inputs["Color"].default_value = old
    return restore


def render(name, out, tag):
    mode, eye, target, lens = SHOTS[name]
    scene = bpy.context.scene
    scene.camera = make_camera(f"cam.trailer_{name}", eye, target, lens)
    set_visibility(mode)
    placed = mode == "facade"
    if placed:
        shift_salon(SALON_PLACE)
    restore_sky = set_sky(scene) if placed else None
    scene.render.filepath = os.path.join(out, f"{tag}-{name}.png")
    try:
        bpy.ops.render.render(write_still=True)
    finally:
        if placed:
            shift_salon(tuple(-v for v in SALON_PLACE))
        if restore_sky is not None:
            restore_sky()
    print("RENDERED", name, scene.render.filepath)


def main():
    args = parse_args()
    os.makedirs(args.out, exist_ok=True)
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = RES
    scene.render.resolution_percentage = 100
    for name in (SHOTS if args.shot == "all" else [args.shot]):
        render(name, args.out, args.tag)
    return 0


if __name__ == "__main__":
    sys.exit(main())
