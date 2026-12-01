"""Phase B determinism guards: both slice builders canonicalize face order before saving, and the
K1 people share one material per colour (so the arrival GLB stays inside the check-world budget).

Pure Python, no Blender needed: the modules import bpy, so their source is read with ast.
Run:  python3 -m unittest discover -s blender/tests -p 'test_*.py'
"""

import ast
import os
import re
import unittest

SCRIPTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts")


def _tree(name):
    with open(os.path.join(SCRIPTS, name)) as fh:
        return ast.parse(fh.read())


def _call_lines(tree, func):
    return [n.lineno for n in ast.walk(tree) if isinstance(n, ast.Call)
            and getattr(n.func, "id", getattr(n.func, "attr", None)) == func]


def _pure_function(tree, name):
    node = next(n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name == name)
    scope = {}
    exec(compile(ast.Module(body=[node], type_ignores=[]), name, "exec"), scope)
    return scope[name]


class CanonicalFaceOrder(unittest.TestCase):
    def test_both_builders_canonicalize_before_their_first_save(self):
        for script in ("build_openpoker_slice.py", "build_arrival_slice.py"):
            tree = _tree(script)
            canon = _call_lines(tree, "canonicalize_collections")
            self.assertTrue(canon, f"{script} never canonicalizes face order")
            saves = _call_lines(tree, "save_as_mainfile")
            if saves:
                self.assertLess(min(canon), min(saves), f"{script} saves before canonicalizing")


class PeopleMaterials(unittest.TestCase):
    def setUp(self):
        self.tree = _tree("arrival_people.py")
        self.name = _pure_function(self.tree, "people_material_name")

    def test_same_colour_same_material_across_figures(self):
        self.assertEqual(self.name("#2B2118"), self.name("#2b2118"))
        self.assertNotEqual(self.name("#2B2118"), self.name("#5A3420"))

    def test_k1_import_names_materials_by_colour_not_by_figure(self):
        src = ast.unparse(self.tree)
        self.assertNotIn("ar_people_{name}_{key}", src)
        self.assertIn("people_material_name(hex_c)", src)

    def test_k1_people_need_at_most_one_material_per_distinct_colour(self):
        with open(os.path.join(SCRIPTS, "arrival_people.py")) as fh:
            palettes = [ast.literal_eval(p) for p in re.findall(r'\{"tunic".*?\}', fh.read(), re.S)]
        self.assertEqual(len(palettes), 7)
        names = {self.name(h) for p in palettes for h in p.values()}
        self.assertLessEqual(len(names), 29)


if __name__ == "__main__":
    unittest.main()
