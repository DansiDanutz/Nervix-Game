"""Render a smooth 96-frame (4s @ 24fps) Cycles OptiX cinematic fly-through of Nervix District.

Run on a GPU host after building nervix_city_slice_01.blend:
    blender --background --factory-startup --python-exit-code 1 \
        blender/scenes/nervix_city_slice_01.blend \
        --python blender/scripts/render_district_flythrough.py -- [--frames 96] [--samples 48]

Never saves any .blend file; writes PNG frames to docs/evidence/slice/runpod/flythrough_frames/.
"""

import argparse
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from openpoker_common import EVIDENCE_DIR  # noqa: E402
from render_arrival_slice import isolate  # noqa: E402

# Smooth keyframed waypoints: (eye_xyz, target_xyz) in Blender Z-up coordinates.
WAYPOINTS = [
    (Vector((26.0, -5.5, 11.5)), Vector((-30.0, 2.0, 6.5))),    # High golden-hour establishing vista over plaza + temple
    (Vector((17.5, -2.5, 6.2)), Vector((-12.0, -2.5, 3.2))),    # Sweep down into A01 composition across fountain
    (Vector((11.5, -4.8, 3.0)), Vector((0.0, 0.0, 2.1))),       # Low glide past cafe awning & planters toward fountain
    (Vector((9.5, 2.5, 2.3)), Vector((0.0, 0.0, 2.2))),         # Orbit around sparkling fountain jets
    (Vector((17.5, 1.8, 2.2)), Vector((11.0, 8.5, 3.6))),       # Hero reveal of OpenPoker Casino red steps & gilded doors
]


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--frames", type=int, default=96)
    p.add_argument("--samples", type=int, default=48)
    p.add_argument("--width", type=int, default=1280)
    p.add_argument("--height", type=int, default=720)
    p.add_argument("--night", action="store_true", help="render the fly-through in Festival Night mood")
    return p.parse_args(argv)


def catmull_rom(pts, t):
    """Evaluate a centripetal-style smooth Catmull-Rom spline over pts for t in [0, 1]."""
    n = len(pts) - 1
    u = max(0.0, min(1.0, t)) * n
    i = min(int(u), n - 1)
    f = u - i
    p0 = pts[max(i - 1, 0)]
    p1 = pts[i]
    p2 = pts[min(i + 1, n)]
    p3 = pts[min(i + 2, n)]
    f2, f3 = f * f, f * f * f
    return 0.5 * (
        (2.0 * p1)
        + (-p0 + p2) * f
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * f2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * f3
    )


def main():
    args = parse_args()
    scene = bpy.context.scene
    isolate()
    if args.night:
        import arrival_bake_night  # noqa: E402
        arrival_bake_night.apply_festival_night_lighting()
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = (d.type != "CPU")
    scene.cycles.device = "GPU"
    scene.cycles.samples = args.samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 4
    scene.cycles.transparent_max_bounces = 32
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPTIX"
    scene.render.resolution_x = args.width
    scene.render.resolution_y = args.height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"

    cam_data = bpy.data.cameras.new("CAM_flythrough")
    cam_data.sensor_fit = "VERTICAL"
    cam_data.angle_y = math.radians(56.0)
    cam_data.clip_start = 0.1
    cam_data.clip_end = 1200.0
    cam_obj = bpy.data.objects.new("CAM_flythrough", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    eyes = [w[0] for w in WAYPOINTS]
    targets = [w[1] for w in WAYPOINTS]
    sub = "flythrough_night_frames" if args.night else "flythrough_frames"
    out_dir = os.path.join(EVIDENCE_DIR, "runpod", sub)
    os.makedirs(out_dir, exist_ok=True)

    for idx in range(args.frames):
        # Smoothstep ease-in/out over the whole flight
        s = idx / max(1, args.frames - 1)
        t = s * s * (3.0 - 2.0 * s)
        eye = catmull_rom(eyes, t)
        tgt = catmull_rom(targets, t)
        cam_obj.location = eye
        cam_obj.rotation_euler = (tgt - eye).to_track_quat("-Z", "Y").to_euler()
        scene.render.filepath = os.path.join(out_dir, f"frame_{idx:04d}.png")
        bpy.ops.render.render(write_still=True)
        if idx % 16 == 0 or idx == args.frames - 1:
            print(f"FLYTHROUGH_FRAME {idx + 1}/{args.frames}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
