"""The corner look test's GLB stays light enough for the game (corner_export.py writes it)."""

import json
import struct
import unittest
from pathlib import Path

GLB = Path(__file__).resolve().parents[2] / "assets" / "models" / "nervix_corner_cafe.glb"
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


if __name__ == "__main__":
    unittest.main()
