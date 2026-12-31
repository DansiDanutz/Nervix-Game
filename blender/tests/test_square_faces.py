"""The houses' surfaces face the street: a browser hides the back of a surface, and Blender does not."""

import json
import math
import os
import sys
import unittest
from array import array

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "blender", "scripts"))

import corner_pack  # noqa: E402
import square_plan as plan  # noqa: E402

TWO_SIDED = ("bougainvillea", "olive_branch", "lavender", "roof", "tile_b")  # flat leaves, drawn from both sides
WIDE, HIGH, STEP, NEAR = 2.6, (0.35, 4.8), 0.13, 2.4  # metres; the street lamps stand further out
WIDTHS = {5121: "B", 5123: "H", 5125: "I"}


def triangles(path):
    gltf, blob = corner_pack.read(path)

    def values(index):
        accessor = gltf["accessors"][index]
        view = gltf["bufferViews"][accessor["bufferView"]]
        return array(WIDTHS[accessor["componentType"]], blob[view.get("byteOffset", 0):view.get("byteOffset", 0) + view["byteLength"]]), accessor["count"]

    for node in gltf["nodes"]:
        piece = gltf["meshes"][node["mesh"]]["primitives"][0]
        kind = gltf["materials"][piece["material"]]["name"].removeprefix("corner_game_")
        if kind in TWO_SIDED:
            continue
        steps, count = values(piece["attributes"]["POSITION"])
        points = [tuple(node["translation"][k] + node["scale"][k] * steps[4 * i + k] / 65535 for k in range(3)) for i in range(count)]
        order, count = values(piece["indices"])
        for i in range(0, count, 3):
            yield kind, tuple(points[j] for j in order[i:i + 3])


def seen_from(plot, path, half=WIDE, near=NEAR):
    """The house's triangles as (across, up, out) in front of its door."""
    (x, _, z), (ox, oz) = plot["door"], plot["outward"]
    x, z = x - plan.CORNER[0], z - plan.CORNER[1]  # the models stand round their own origin
    for kind, corners in triangles(path):
        flat = [((p[0] - x) * oz - (p[2] - z) * ox, p[1], (p[0] - x) * ox + (p[2] - z) * oz) for p in corners]
        if all(abs(a) < half + 2 and -3.5 < out < near for a, _, out in flat):
            yield kind, flat


def first_hit(faces, across, up):
    best = None
    for kind, ((ax, ay, az), (bx, by, bz), (cx, cy, cz)) in faces:
        area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
        if abs(area) < 1e-6:
            continue
        v = ((across - ax) * (cy - ay) - (cx - ax) * (up - ay)) / area
        w = ((bx - ax) * (up - ay) - (across - ax) * (by - ay)) / area
        if v < 0 or w < 0 or v + w > 1:
            continue
        out = az + v * (bz - az) + w * (cz - az)
        if best is None or out > best[0]:
            best = (out, area > 0, kind)
    return best


class SquareFacesTest(unittest.TestCase):
    def test_every_surface_seen_from_the_street_faces_it(self):
        with open(os.path.join(ROOT, "assets", "models", "nervix_square.json"), encoding="utf-8") as file:
            plots = {p["id"]: p for p in json.load(file)["plots"]}
        for name in ("houses", "houses_light"):
            path = os.path.join(ROOT, "assets", "models", "square", f"{name}.glb")
            for plot in ("slot-19", "slot-20"):
                faces, away, seen = list(seen_from(plots[plot], path)), {}, set()
                for i in range(int(2 * WIDE / STEP)):
                    for j in range(int((HIGH[1] - HIGH[0]) / STEP)):
                        hit = first_hit(faces, -WIDE + i * STEP + 0.011, HIGH[0] + j * STEP + 0.007)
                        if hit:
                            seen.add(hit[2])
                        if hit and not hit[1]:
                            away[hit[2]] = away.get(hit[2], 0) + 1
                with self.subTest(file=name, house=plot):
                    self.assertLessEqual({"wood", "trim", "glow"}, seen)
                    self.assertEqual(away, {})

    def test_every_surface_of_both_casino_doors_faces_the_street(self):
        doors = {"front": (plan.CASINO_DOOR, 0.0, 4.0, 11.4), "side": (plan.SIDE_DOOR, plan.SIDE_YAW, 2.0, 6.2)}
        for name in ("casino_front", "casino_front_light"):
            path = os.path.join(ROOT, "assets", "models", "square", f"{name}.glb")
            for door, ((x, z), yaw, half, high) in doors.items():
                plot = {"door": (x, 0, z), "outward": (math.sin(yaw), math.cos(yaw))}
                faces, away, seen = list(seen_from(plot, path, half, 3.4)), {}, set()
                for i in range(int(2 * half / STEP)):
                    for j in range(int((high - 0.05) / STEP)):
                        hit = first_hit(faces, -half + i * STEP + 0.011, 0.05 + j * STEP + 0.007)
                        if hit:
                            seen.add(hit[2])
                        if hit and not hit[1]:
                            away[hit[2]] = away.get(hit[2], 0) + 1
                with self.subTest(file=name, door=door):
                    self.assertLessEqual({"stone", "trim", "burgundy", "brass", "wood"}, seen)
                    self.assertEqual(away, {})


if __name__ == "__main__":
    unittest.main()
