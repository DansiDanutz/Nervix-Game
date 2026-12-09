"""Portable-bake fixes: stale images are dropped before re-creation, and the bake honours a CPU override.

Pure Python, no Blender needed (the modules need bpy, so their source is read with ast).
Run:  python3 -m unittest discover -s blender/tests -p 'test_arrival_*.py'
"""

import ast
import os
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.join(HERE, "..", "scripts")


def _function(module: str, name: str) -> ast.FunctionDef:
    with open(os.path.join(SCRIPTS, module)) as fh:
        tree = ast.parse(fh.read())
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef) and node.name == name:
            return node
    raise AssertionError(f"{name} not found in {module}")


def _attr_chain(node: ast.AST) -> str:
    parts = []
    while isinstance(node, ast.Attribute):
        parts.append(node.attr)
        node = node.value
    if isinstance(node, ast.Name):
        parts.append(node.id)
    return ".".join(reversed(parts))


def _calls(fn: ast.FunctionDef) -> list:
    """(line, dotted callee, first-arg name or None) for every call, in source order."""
    out = []
    for node in ast.walk(fn):
        if isinstance(node, ast.Call):
            first = node.args[0].id if node.args and isinstance(node.args[0], ast.Name) else None
            out.append((node.lineno, _attr_chain(node.func), first))
    return sorted(out)


class StaleImageRemovalTest(unittest.TestCase):
    def assert_removes_stale_before_new(self, module: str, fn_name: str) -> None:
        calls = _calls(_function(module, fn_name))
        gets = [c for c in calls if c[1] == "bpy.data.images.get" and c[2] == "name"]
        news = [c for c in calls if c[1] == "bpy.data.images.new" and c[2] == "name"]
        removes = [c for c in calls if c[1] == "bpy.data.images.remove"]
        self.assertTrue(gets, f"{fn_name} must look up an existing image by name")
        self.assertEqual(len(news), 1, f"{fn_name} must create exactly one image")
        stale_removes = [r for r in removes if gets[0][0] <= r[0] < news[0][0]]
        self.assertTrue(stale_removes, f"{fn_name} must remove the stale image before images.new")

    def test_save_rgb_drops_stale_image(self) -> None:
        self.assert_removes_stale_before_new("arrival_materials.py", "_save")

    def test_save_rgba_drops_stale_image(self) -> None:
        self.assert_removes_stale_before_new("arrival_textures.py", "_save_rgba")


class BakeDeviceOverrideTest(unittest.TestCase):
    def setUp(self) -> None:
        self.fn = _function("arrival_bake.py", "bake")
        self.tries = [n for n in ast.walk(self.fn) if isinstance(n, ast.Try)]

    def test_cpu_override_is_read_from_env(self) -> None:
        src = ast.unparse(self.fn)
        self.assertIn('os.environ.get("NERVIX_BAKE_DEVICE"', src.replace("'", '"'))
        self.assertIn('"CPU"', src.replace("'", '"'))

    def test_override_precedes_metal_and_falls_back_to_cpu(self) -> None:
        dev_try = next(t for t in self.tries if "METAL" in ast.unparse(t))
        body = ast.unparse(dev_try.body[0])
        self.assertIn("NERVIX_BAKE_DEVICE", body, "the override must be checked before Metal is set up")
        self.assertIn("raise", body)
        handled = {e.id for h in dev_try.handlers for e in getattr(h.type, "elts", [h.type])
                   if isinstance(e, ast.Name)}
        raised = dev_try.body[0].body[0].exc.func.id
        self.assertIn(raised, handled, "the override must raise an exception the fallback catches")
        fallback = " ".join(ast.unparse(s) for h in dev_try.handlers for s in h.body)
        self.assertIn("scene.cycles.device = 'CPU'", fallback)

    def test_supports_nvidia_optix_and_cuda_backends(self) -> None:
        src = ast.unparse(self.fn).replace("'", '"')
        self.assertIn('"OPTIX"', src)
        self.assertIn('"CUDA"', src)
        self.assertIn('"METAL"', src)


if __name__ == "__main__":
    unittest.main()
