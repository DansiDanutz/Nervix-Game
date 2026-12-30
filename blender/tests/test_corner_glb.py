"""The corner look test's GLB and baked light stay light enough for the game (corner_export.py writes it)."""

import json
import struct
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "blender" / "scripts"))

import corner_pack  # noqa: E402

MODELS = ROOT / "assets" / "models"
GLB = MODELS / "nervix_corner_cafe.glb"
MAX_BYTES, MAX_TRIANGLES, MAX_DRAWS = 8 * 1024 * 1024, 200_000, 40  # the repo allows 8 MB and 350k triangles a chunk


def read_gltf(path):
    data = path.read_bytes()
    magic, version, _ = struct.unpack_from("<III", data, 0)
    size, _ = struct.unpack_from("<II", data, 12)
    if magic != 0x46546C67 or version != 2:
        raise ValueError(f"{path} is not a glTF 2 binary")
    return json.loads(data[20:20 + size])


class CornerGlb(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.gltf = read_gltf(GLB)
        cls.drawn = [p for node in cls.gltf["nodes"] if "mesh" in node for p in cls.gltf["meshes"][node["mesh"]]["primitives"]]

    def test_stays_within_the_budget(self):
        triangles = sum(self.gltf["accessors"][p["indices"]]["count"] // 3 for p in self.drawn)
        self.assertLess(GLB.stat().st_size, MAX_BYTES)
        self.assertLess(triangles, MAX_TRIANGLES)
        self.assertLess(len(self.drawn), MAX_DRAWS)

    def test_draws_each_material_once(self):
        used = [p["material"] for p in self.drawn]
        self.assertEqual(len(used), len(set(used)))

    def test_needs_no_decoder_the_game_lacks(self):
        self.assertEqual(self.gltf.get("extensionsRequired", []), [])

    def test_solid_surfaces_have_their_own_place_in_the_light_picture(self):
        names = {self.gltf["materials"][p["material"]]["name"]: p["attributes"] for p in self.drawn}
        for kind in ("stone", "roof", "fan_paving", "fountain", "leaf_a", "wood"):
            index = names[f"corner_game_{kind}"]["TEXCOORD_1"]
            self.assertTrue(self.gltf["accessors"][index]["normalized"], kind)
        self.assertNotIn("TEXCOORD_1", names["corner_game_brass"])

    def test_hills_face_the_sky(self):
        # Inside-out domes are baked from within and come out black.
        _, blob = corner_pack.read(str(GLB))
        hill = next(p for p in self.drawn if self.gltf["materials"][p["material"]]["name"].endswith("hill"))
        accessor = self.gltf["accessors"][hill["attributes"]["NORMAL"]]
        view = self.gltf["bufferViews"][accessor["bufferView"]]
        start = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        ups = [struct.unpack_from("<3f", blob, start + i * view.get("byteStride", 12))[1] for i in range(accessor["count"])]
        self.assertGreaterEqual(min(ups), -0.01)


class CornerLight(unittest.TestCase):
    """The baked light, the sky and the walking map that belong to the GLB."""

    @classmethod
    def setUpClass(cls):
        cls.facts = json.loads((MODELS / "nervix_corner.json").read_text(encoding="utf-8"))

    def test_pictures_stay_light(self):
        self.assertLess((MODELS / "nervix_corner_light.jpg").stat().st_size, 4 * 1024 * 1024)
        self.assertLess((MODELS / "nervix_corner_sky.jpg").stat().st_size, 512 * 1024)

    def test_light_scale_is_real(self):
        self.assertGreater(self.facts["light"]["scale"], 1)  # late sun is brighter than white paper
        self.assertEqual(self.facts["light"]["encoding"], "srgb")

    def test_every_solid_box_has_a_size_and_touches_the_walkable_area(self):
        limits = self.facts["bounds"]
        for box in self.facts["obstacles"]:
            self.assertLess(box["minX"], box["maxX"])
            self.assertLess(box["minZ"], box["maxZ"])
            self.assertTrue(box["maxX"] > limits["minX"] and box["minX"] < limits["maxX"], box)
            self.assertTrue(box["maxZ"] > limits["minZ"] and box["minZ"] < limits["maxZ"], box)


class Packing(unittest.TestCase):
    """corner_pack.py makes a GLB smaller without changing what it shows."""

    def small_glb(self, path):
        light = struct.pack("<6f", 0, 0.25, 0.5, 1, 0.125, 0.75)
        blob = struct.pack("<9f", *range(9)) + light + light + struct.pack("<3H", 0, 1, 2) + b"\0\0" + b"JPEG"
        views = [(0, 36), (36, 24), (60, 24), (84, 6), (92, 4)]
        gltf = {
            "asset": {"version": "2.0"}, "buffers": [{"byteLength": len(blob)}], "materials": [{"name": "stone"}, {"name": "pool"}],
            "bufferViews": [{"buffer": 0, "byteOffset": at, "byteLength": size} for at, size in views],
            "accessors": [{"bufferView": i, "componentType": kind, "count": 3, "type": shape} for i, (kind, shape) in enumerate(((5126, "VEC3"), (5126, "VEC2"), (5126, "VEC2"), (5123, "SCALAR")))],
            "images": [{"bufferView": 4, "mimeType": "image/jpeg"}],
            "meshes": [{"primitives": [{"material": m, "indices": 3, "attributes": attributes}]} for m, attributes in ((0, {"POSITION": 0, "TEXCOORD_0": 1, "TEXCOORD_1": 2}), (1, {"POSITION": 0, "TEXCOORD_0": 1}))],
        }
        text = json.dumps(gltf).encode()
        text += b" " * (-len(text) % 4)
        path.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(text) + len(blob)) + struct.pack("<II", len(text), 0x4E4F534A) + text + struct.pack("<II", len(blob), 0x004E4942) + blob)

    def test_shortens_light_coordinates_and_drops_unused_ones(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "small.glb"
            self.small_glb(path)
            corner_pack.pack(str(path), ("pool",))
            gltf, blob = corner_pack.read(str(path))
        stone, pool = (mesh["primitives"][0]["attributes"] for mesh in gltf["meshes"])
        self.assertEqual(set(pool), {"POSITION"})
        accessor = gltf["accessors"][stone["TEXCOORD_1"]]
        view = gltf["bufferViews"][accessor["bufferView"]]
        values = struct.unpack_from("<6H", blob, view["byteOffset"])
        for got, want in zip(values, (0, 0.25, 0.5, 1, 0.125, 0.75)):
            self.assertAlmostEqual(got / 65535, want, places=4)
        picture = gltf["bufferViews"][gltf["images"][0]["bufferView"]]
        self.assertEqual(blob[picture["byteOffset"]:picture["byteOffset"] + 4], b"JPEG")


if __name__ == "__main__":
    unittest.main()
