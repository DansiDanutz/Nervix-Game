"""The lightmap atlas is only valid for the LightmapUV layout it was baked against.

--reuse used to check the bake *set* (object names) only. A rebuilt slice with the same names but
a different unwrap (mesh_canon reorders faces) got the old atlas on new UVs: the first frame went
7 luma points darker. The bake now records a fingerprint of the layout and --reuse refuses any other.

Pure Python, no Blender needed (arrival_bake.py needs bpy, so its source is read with ast).
Run:  python3 -m unittest discover -s blender/tests -p 'test_lightmap_*.py'
"""

import ast
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.join(HERE, "..", "scripts")
META = os.path.join(HERE, "..", "textures", "arrival", "ar_lightmap.json")
sys.path.insert(0, SCRIPTS)

from lightmap_fingerprint import QUANTUM, check_reusable, uv_fingerprint  # noqa: E402

with open(os.path.join(SCRIPTS, "arrival_bake.py")) as fh:
    BAKE_SRC = fh.read()
TREE = ast.parse(BAKE_SRC)


def _function(name: str) -> ast.FunctionDef:
    for node in ast.walk(TREE):
        if isinstance(node, ast.FunctionDef) and node.name == name:
            return node
    raise AssertionError(f"{name} not found in arrival_bake.py")


LAYOUT = [("wall", [0.1, 0.2, 0.3, 0.4]), ("arch", [0.5, 0.25, 0.75, 1.0])]


class FingerprintTest(unittest.TestCase):
    def test_same_layout_same_fingerprint(self) -> None:
        self.assertEqual(uv_fingerprint(LAYOUT), uv_fingerprint([(n, list(u)) for n, u in LAYOUT]))

    def test_is_a_sha256_hex_digest(self) -> None:
        fp = uv_fingerprint(LAYOUT)
        self.assertEqual(len(fp), 64)
        int(fp, 16)

    def test_object_order_does_not_matter(self) -> None:
        self.assertEqual(uv_fingerprint(LAYOUT), uv_fingerprint(list(reversed(LAYOUT))))

    def test_a_moved_uv_changes_it(self) -> None:
        moved = [("wall", [0.1, 0.2, 0.3, 0.4 + 10 * QUANTUM]), LAYOUT[1]]
        self.assertNotEqual(uv_fingerprint(LAYOUT), uv_fingerprint(moved))

    def test_reordered_loops_change_it(self) -> None:
        # mesh_canon reorders faces: the same UVs in another loop order sample another texel per loop
        swapped = [("wall", [0.3, 0.4, 0.1, 0.2]), LAYOUT[1]]
        self.assertNotEqual(uv_fingerprint(LAYOUT), uv_fingerprint(swapped))

    def test_uvs_cannot_move_between_objects_unnoticed(self) -> None:
        shifted = [("wall", [0.1, 0.2]), ("arch", [0.3, 0.4, 0.5, 0.25, 0.75, 1.0])]
        self.assertNotEqual(uv_fingerprint(LAYOUT), uv_fingerprint(shifted))

    def test_a_renamed_object_changes_it(self) -> None:
        self.assertNotEqual(uv_fingerprint(LAYOUT), uv_fingerprint([("wall2", LAYOUT[0][1]), LAYOUT[1]]))


class CheckReusableTest(unittest.TestCase):
    FP = uv_fingerprint(LAYOUT)
    IMG = "ab" * 32
    META = {"objects": ["arch", "wall"], "uv_sha256": FP, "image_sha256": IMG}

    def test_same_set_and_layout_is_reusable(self) -> None:
        self.assertIsNone(check_reusable(self.META, ["wall", "arch"], self.FP, self.IMG, "meta.json"))

    def test_another_layout_is_refused(self) -> None:
        moved = uv_fingerprint([("wall", [0.3, 0.4, 0.1, 0.2]), LAYOUT[1]])
        with self.assertRaises(SystemExit) as caught:
            check_reusable(self.META, ["arch", "wall"], moved, self.IMG, "meta.json")
        self.assertIn("layout differs", str(caught.exception))
        self.assertIn(moved, str(caught.exception))

    def test_meta_without_a_fingerprint_is_refused(self) -> None:
        with self.assertRaises(SystemExit) as caught:
            check_reusable({"objects": ["arch", "wall"]}, ["arch", "wall"], self.FP, self.IMG, "meta.json")
        self.assertIn("records no uv_sha256", str(caught.exception))

    def test_another_bake_set_is_refused(self) -> None:
        with self.assertRaises(SystemExit) as caught:
            check_reusable(self.META, ["arch", "wall", "door"], self.FP, self.IMG, "meta.json")
        self.assertIn("extra ['door']", str(caught.exception))

    def test_another_atlas_image_is_refused(self) -> None:
        # a JPEG swapped or half-written after the bake must not be applied as if the meta described it
        with self.assertRaises(SystemExit) as caught:
            check_reusable(self.META, ["arch", "wall"], self.FP, "cd" * 32, "meta.json")
        self.assertIn("atlas image is not the one", str(caught.exception))


class BakeRecordsLayoutTest(unittest.TestCase):
    def _calls(self, fn: str) -> list:
        return [ast.unparse(n) for n in ast.walk(_function(fn)) if isinstance(n, ast.Call)]

    def test_bake_writes_the_fingerprint_into_the_meta(self) -> None:
        writes = [c for c in self._calls("main") if c.startswith("write_meta(")]
        self.assertTrue(any("'uv_sha256': layout_fingerprint(objs)" in c for c in writes), writes)
        self.assertTrue(any("'image_sha256': sha256(LM_JPG)" in c for c in writes), writes)

    def test_meta_and_atlas_are_replaced_atomically(self) -> None:
        for fn in ("write_meta", "encode"):
            self.assertTrue(any(c.startswith("os.replace(") for c in self._calls(fn)), f"{fn} must rename a finished file into place")

    def test_reuse_checks_meta_against_the_fresh_layout(self) -> None:
        self.assertIn("check_reusable(meta, [o.name for o in objs], layout_fingerprint(objs), sha256(LM_JPG), LM_META)",
                      self._calls("reuse"))

    def test_reuse_checks_before_touching_materials(self) -> None:
        body = [ast.unparse(s) for s in _function("reuse").body]
        check = next(i for i, s in enumerate(body) if s.startswith("check_reusable("))
        assign = next(i for i, s in enumerate(body) if s.startswith("assign_materials("))
        self.assertLess(check, assign)

    def test_fingerprint_reads_the_lightmap_layer(self) -> None:
        self.assertIn("o.data.uv_layers[LM_UV]", ast.unparse(_function("layout_fingerprint")))


class CommittedMetaTest(unittest.TestCase):
    def test_committed_atlas_records_its_layout(self) -> None:
        with open(META) as fh:
            meta = json.load(fh)
        fp = meta.get("uv_sha256", "")
        self.assertEqual(len(fp), 64, "ar_lightmap.json must record uv_sha256: rebake the atlas")
        int(fp, 16)

    def test_committed_meta_binds_the_committed_atlas(self) -> None:
        import hashlib
        with open(META) as fh:
            meta = json.load(fh)
        with open(os.path.join(os.path.dirname(META), meta["image"]), "rb") as fh:
            self.assertEqual(meta.get("image_sha256"), hashlib.sha256(fh.read()).hexdigest())


if __name__ == "__main__":
    unittest.main()
