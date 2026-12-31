import json
import os
import struct
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import corner_pack  # noqa: E402

NORMALS = [(0.0, 1.0, 0.0), (0.0, -1.0, 0.0), (0.6, 0.0, 0.8)]


def model(path):
    parts = [struct.pack("<9f", *range(9)), struct.pack("<9f", *(v for n in NORMALS for v in n)), struct.pack("<3H", 0, 1, 2) + b"\0\0"]
    views, blob = [], b""
    for part in parts:
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(part)})
        blob += part
    gltf = {
        "asset": {"version": "2.0"}, "bufferViews": views, "materials": [{"name": "stone"}],
        "accessors": [{"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3"},
                      {"bufferView": 1, "componentType": 5126, "count": 3, "type": "VEC3"},
                      {"bufferView": 2, "componentType": 5123, "count": 3, "type": "SCALAR"}],
        "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1}, "indices": 2, "material": 0}]}],
    }
    text = corner_pack.padded(json.dumps(gltf).encode(), b" ")
    with open(path, "wb") as file:
        file.write(struct.pack("<III", corner_pack.HEADER, 2, 28 + len(text) + len(blob)))
        file.write(struct.pack("<II", len(text), corner_pack.JSON_CHUNK) + text + struct.pack("<II", len(blob), corner_pack.BIN_CHUNK) + blob)


class SmallNormalsTest(unittest.TestCase):
    def test_directions_survive_as_whole_numbers_on_four_byte_steps(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "model.glb")
            model(path)
            corner_pack.small_normals(path)
            gltf, blob = corner_pack.read(path)
        accessor = gltf["accessors"][gltf["meshes"][0]["primitives"][0]["attributes"]["NORMAL"]]
        view = gltf["bufferViews"][accessor["bufferView"]]
        self.assertEqual((accessor["componentType"], accessor["normalized"], view["byteStride"]), (5120, True, 4))
        self.assertIn("KHR_mesh_quantization", gltf["extensionsRequired"])
        for i, wanted in enumerate(NORMALS):
            got = struct.unpack_from("<3b", blob, view["byteOffset"] + 4 * i)
            for a, b in zip(got, wanted):
                self.assertAlmostEqual(a / 127, b, delta=0.005)

    def test_points_survive_as_steps_across_the_models_own_box(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "model.glb")
            model(path)
            corner_pack.small_positions(path)
            gltf, blob = corner_pack.read(path)
        accessor, node = gltf["accessors"][gltf["meshes"][0]["primitives"][0]["attributes"]["POSITION"]], gltf["nodes"][0]
        view = gltf["bufferViews"][accessor["bufferView"]]
        self.assertEqual((accessor["componentType"], accessor["normalized"], view["byteStride"]), (5123, True, 8))
        self.assertEqual(len(set(node["scale"])), 1, "one scale for all three ways, or directions would bend")
        for i in range(3):
            got = struct.unpack_from("<3H", blob, view["byteOffset"] + 8 * i)
            for k in range(3):
                self.assertAlmostEqual(got[k] / 65535 * node["scale"][k] + node["translation"][k], i * 3 + k, delta=0.001)


if __name__ == "__main__":
    unittest.main()
