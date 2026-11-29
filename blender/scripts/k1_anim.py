"""K1 animation clips: idle, walk, run and talk, generated from periodic functions so every clip
loops exactly (the last key equals the first). Clips are in place (no root motion); the runtime
moves the character and picks walk or run by speed (speed_mps below).

Sign conventions (see k1_rig): +X on a leg or arm bone swings it backward, +X on a spine bone
leans it forward, +X on a foot points the toes down, +X bends the knee and -X bends the elbow.
"""

import math

import bpy

from k1_common import FPS
from k1_rig import SHIN_LENGTH, THIGH_LENGTH

CLIPS = {
    # name: (duration in seconds, metres per second the clip is tuned for). Walk and run are
    # authored so a planted foot moves backward at exactly this speed (see _gait), so at that
    # ground speed, or a playback rate of ground / speed_mps, the planted foot does not slide.
    "idle": (3.0, 0.0),
    "walk": (22 / FPS, 1.4),
    "run": (18 / FPS, 3.6),
    "talk": (2.4, 0.0),
}

# Leg geometry of the rest pose (k1_rig.BONES).
HIP_JOINT_Z = 0.90
ANKLE_REST_Z = 0.10
SHIN_REST_LEAN = math.atan2(0.02, 0.40)

# Gait shape. duty: share of the cycle a foot is on the ground (walk > 0.5: double support;
# run < 0.5: flight). reach: hip-to-ankle length kept on a planted leg (< thigh + shin, so the
# knee never locks). lift: ankle rise at mid-swing (m). bob: run hip dip at mid-stance and rise
# in flight (m); the walk vaults over the planted leg instead.
GAITS = {
    "walk": {"duty": 0.6, "reach": 0.785, "lift": 0.09, "toe": 0.25, "dip": 0.0, "rise": 0.0},
    "run": {"duty": 0.3, "reach": 0.76, "lift": 0.2, "toe": 0.4, "dip": 0.02, "rise": 0.035},
}


def _stride(name):
    duration, speed = CLIPS[name]
    return speed * duration * GAITS[name]["duty"]


def _foot(u, stride, gait):
    """Ankle at cycle fraction u: (forward offset from the hip, lift, planted, swing fraction).
    Planted, it moves backward at constant speed (stride over the stance time); in swing it eases
    forward again on a lifted arc."""
    duty = gait["duty"]
    if u < duty:
        return stride / 2 - stride * u / duty, 0.0, True, 0.0
    w = (u - duty) / (1 - duty)
    return -stride / 2 + stride * (1 - math.cos(math.pi * w)) / 2, gait["lift"] * math.sin(math.pi * w), False, w


def _leg_limit(forward, reach):
    """Highest hip joint that still lets a planted ankle at `forward` reach the ground."""
    return ANKLE_REST_Z + math.sqrt(max(0.0, reach * reach - forward * forward))


def _hip_height(feet, stride, gait, u):
    edge = _leg_limit(stride / 2, gait["reach"])
    planted = [f for f in feet if f[2]]
    if gait["dip"] == 0.0:
        return min(_leg_limit(f[0], gait["reach"]) for f in planted) if planted else edge
    duty = gait["duty"]
    # Run: one foot at a time. Dip through stance, rise through flight, both from the edge height.
    half = (u % 0.5) / 0.5
    stance_share = duty / 0.5
    if half < stance_share:
        return edge - gait["dip"] * math.sin(math.pi * half / stance_share)
    return edge + gait["rise"] * math.sin(math.pi * (half - stance_share) / (1 - stance_share))


def _leg_ik(forward, ankle_z, hip_z):
    """Thigh and shin X rotations that put the ankle at (forward, ankle_z) below a hip at hip_z,
    knee forward. Angles from straight down, positive backward (k1_rig sign convention)."""
    dy, dz = -forward, ankle_z - hip_z
    length = min(math.hypot(dy, dz), THIGH_LENGTH + SHIN_LENGTH - 1e-4)
    alpha = math.atan2(dy, -dz)

    def corner(a, b, c):
        return math.acos(max(-1.0, min(1.0, (a * a + b * b - c * c) / (2 * a * b))))

    thigh = alpha - corner(THIGH_LENGTH, length, SHIN_LENGTH)
    shin_abs = alpha + corner(SHIN_LENGTH, length, THIGH_LENGTH)
    return thigh, shin_abs - thigh - SHIN_REST_LEAN


def _gait(name, p):
    """Legs and hips of walk or run at phase p: (pose, hips offset). The hips bone only moves
    up and down (no twist or tilt), so the planted ankle follows _foot exactly."""
    gait = GAITS[name]
    stride = _stride(name)
    u = p / (2 * math.pi)
    feet = {side: _foot((u + offset) % 1.0, stride, gait) for side, offset in (("L", 0.0), ("R", 0.5))}
    hip_z = _hip_height(list(feet.values()), stride, gait, u)
    pose = {}
    for side, (forward, lift, planted, w) in feet.items():
        thigh, shin = _leg_ik(forward, ANKLE_REST_Z + lift, hip_z)
        toe = 0.0 if planted else gait["toe"] * math.sin(math.pi * w) ** 2
        pose[f"thigh_{side}"] = (thigh, 0, 0)
        pose[f"shin_{side}"] = (shin, 0, 0)
        # Cancel the leg's rotation so a planted foot stays flat on the ground.
        pose[f"foot_{side}"] = (-(thigh + shin) + toe, 0, 0)
    return pose, (0.0, hip_z - HIP_JOINT_Z, 0.0)


def walk(p):
    pose, hips = _gait("walk", p)
    # Each arm swings back while the leg on its side is forward (that foot plants at p = 0).
    swing = math.cos(p)
    pose["upper_arm_L"] = (0.34 * swing, 0, 0.04)
    pose["upper_arm_R"] = (-0.34 * swing, 0, -0.04)
    pose["forearm_L"] = (-0.22 - 0.2 * max(0.0, -swing), 0, 0)
    pose["forearm_R"] = (-0.22 - 0.2 * max(0.0, swing), 0, 0)
    pose["spine"] = (0.04, -0.07 * swing, 0.02 * math.cos(2 * p))
    pose["chest"] = (0.0, -0.06 * swing, 0)
    pose["head"] = (-0.03, 0.04 * swing, 0)
    return pose, hips


def run(p):
    pose, hips = _gait("run", p)
    swing = math.cos(p)
    pose["upper_arm_L"] = (0.6 * swing, 0, 0.08)
    pose["upper_arm_R"] = (-0.6 * swing, 0, -0.08)
    pose["forearm_L"] = (-1.35 + 0.25 * swing, 0, 0)
    pose["forearm_R"] = (-1.35 - 0.25 * swing, 0, 0)
    pose["hand_L"] = (-0.2, 0, 0)
    pose["hand_R"] = (-0.2, 0, 0)
    pose["spine"] = (0.16, -0.12 * swing, 0.03 * math.cos(2 * p))
    pose["chest"] = (0.04, -0.1 * swing, 0)
    pose["neck"] = (-0.12, 0, 0)
    pose["head"] = (-0.06, 0.05 * swing, 0)
    return pose, hips


def idle(p):
    breath = math.sin(p * 2)
    pose = {
        "spine": (0.01 * breath, 0.025 * math.sin(p), 0),
        "chest": (-0.015 * breath, 0, 0),
        "neck": (0.02, 0, 0),
        "head": (0.02 * math.sin(p * 2 + 1.0), 0.07 * math.sin(p + 0.8), 0),
        "upper_arm_L": (0.02 * breath, 0, 0.03),
        "upper_arm_R": (0.02 * breath, 0, -0.03),
        "forearm_L": (-0.14, 0, 0),
        "forearm_R": (-0.14, 0, 0),
        "thigh_L": (-0.02, 0, 0.02),
        "thigh_R": (0.0, 0, -0.03),
    }
    return pose, (0.008 * math.sin(p), -0.004 + 0.003 * breath, 0.0)


def talk(p):
    beat = math.sin(2 * p)
    pose = {
        "spine": (0.02, 0.04 * math.sin(p), 0),
        "chest": (0.0, 0.05 * math.sin(p), 0),
        "neck": (0.03, 0, 0),
        "head": (0.07 * math.sin(2 * p + 0.4), 0.1 * math.sin(p), 0.03 * math.sin(p + 1.0)),
        "upper_arm_R": (-0.38 - 0.14 * beat, 0, -0.12),
        "forearm_R": (-1.15 - 0.25 * math.sin(2 * p + 0.6), 0, 0),
        "hand_R": (-0.3, 0.45 * beat, 0),
        "upper_arm_L": (-0.1 - 0.06 * math.sin(p + 1.5), 0, 0.06),
        "forearm_L": (-0.55 - 0.15 * math.sin(p + 2.0), 0, 0),
        "hand_L": (-0.15, -0.2 * math.sin(p), 0),
        "thigh_L": (-0.02, 0, 0.02),
        "thigh_R": (0.0, 0, -0.03),
    }
    return pose, (0.005 * math.sin(p), -0.004, 0.0)


GENERATORS = {"idle": idle, "walk": walk, "run": run, "talk": talk}


def frame_count(name):
    return round(CLIPS[name][0] * FPS)


def _key_clip(rig, name):
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    rig.animation_data.action = action
    frames = frame_count(name)
    for frame in range(frames + 1):
        p = 2.0 * math.pi * (frame % frames) / frames
        pose, hips_offset = GENERATORS[name](p)
        for pb in rig.pose.bones:
            pb.rotation_euler = pose.get(pb.name, (0.0, 0.0, 0.0))
            pb.location = hips_offset if pb.name == "hips" else (0.0, 0.0, 0.0)
            pb.keyframe_insert("rotation_euler", frame=frame)
            pb.keyframe_insert("location", frame=frame)
    action.use_frame_range = True
    action.frame_range = (0, frames)
    action.use_cyclic = True
    return action


def build_actions(rig):
    if rig.animation_data is None:
        rig.animation_data_create()
    actions = [_key_clip(rig, name) for name in CLIPS]
    rig.animation_data.action = bpy.data.actions["idle"]
    return actions
