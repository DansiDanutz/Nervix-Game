"""--reuse: the committed atlas is applied without a Cycles render, and never rewritten.

Pure Python, no Blender needed (the module needs bpy, so its source is read with ast).
Run:  python3 -m unittest discover -s blender/tests -p 'test_arrival_*.py'
"""

import ast
import json
import os
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
BAKE = os.path.join(HERE, "..", "scripts", "arrival_bake.py")
META = os.path.join(HERE, "..", "textures", "arrival", "ar_lightmap.json")

with open(BAKE) as fh:
    TREE = ast.parse(fh.read())


def _function(name: str) -> ast.FunctionDef:
    for node in ast.walk(TREE):
        if isinstance(node, ast.FunctionDef) and node.name == name:
            return node
    raise AssertionError(f"{name} not found in arrival_bake.py")


def _callees(node: ast.AST) -> set:
    out = set()
    for n in ast.walk(node):
        if isinstance(n, ast.Call):
            f = n.func
            parts = []
            while isinstance(f, ast.Attribute):
                parts.append(f.attr)
                f = f.value
            if isinstance(f, ast.Name):
                parts.append(f.id)
            out.add(".".join(reversed(parts)))
    return out


def _reuse_branch() -> ast.If:
    for n in ast.walk(_function("main")):
        if isinstance(n, ast.If) and isinstance(n.test, ast.Attribute) and n.test.attr == "reuse":
            return n
    raise AssertionError("main() has no `if args.reuse:` branch")


class ReuseModeTest(unittest.TestCase):
    def test_flag_is_parsed(self) -> None:
        self.assertIn("--reuse", ast.unparse(_function("parse_args")))

    def test_reuse_branch_never_renders_or_writes_the_atlas(self) -> None:
        callees = _callees(_reuse_branch())
        reached = callees | _callees(_function("reuse")) | _callees(_function("finish"))
        for forbidden in ("bake", "bpy.ops.object.bake", "encode", "save_raw", "json.dump", "write_meta"):
            self.assertNotIn(forbidden, reached, f"--reuse must not call {forbidden}")
        self.assertNotIn("open", callees)
        self.assertIn("reuse", callees)
        self.assertIn("finish", callees)
        self.assertIn("bpy.ops.wm.save_as_mainfile", callees)

    def test_reuse_branch_checks_the_district_file_is_untouched(self) -> None:
        self.assertIn("before == after", ast.unparse(_reuse_branch()))

    def test_reuse_gives_objects_the_bake_materials(self) -> None:
        callees = _callees(_function("reuse"))
        self.assertTrue({"read_meta", "assign_materials", "mark_dynamic", "_atlas"} <= callees)
        self.assertIn("check_reusable", callees, "a changed bake set or layout must fail loudly")

    def test_bake_and_reuse_share_the_material_finish(self) -> None:
        # the scale props and visibility restore are written once, for both paths
        self.assertIn("finish", _callees(_function("main")))
        self.assertIn("mark_dynamic", _callees(_function("bake")))
        self.assertNotIn("lightmap_scale", ast.unparse(_function("main")))


class IntermediateFilesTest(unittest.TestCase):
    def test_raw_float_atlas_lives_in_the_ignored_export_dir(self) -> None:
        # LM_RAW is rewritten by every bake part; inside blender/textures it would be stamped as an input
        assign = next(n for n in TREE.body if isinstance(n, ast.Assign)
                      and any(isinstance(t, ast.Name) and t.id == "LM_RAW" for t in n.targets))
        self.assertIn("EXPORT_DIR", ast.unparse(assign.value))
        self.assertNotIn("TEX_DIR", ast.unparse(assign.value))


class CommittedMetaTest(unittest.TestCase):
    def test_meta_lists_the_bake_set_sorted(self) -> None:
        with open(META) as fh:
            meta = json.load(fh)
        self.assertEqual(meta["objects"], sorted(meta["objects"]))
        self.assertGreater(len(meta["objects"]), 0)
        self.assertGreater(meta["scale"], 0)
        self.assertEqual(meta["encoding"], "srgb")


if __name__ == "__main__":
    unittest.main()
