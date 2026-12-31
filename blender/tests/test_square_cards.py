"""Painted leaves never turn black in the baked light: the holes of a cut-out card bake black and must not spread."""

import ast
import os
import unittest

try:
    import numpy as np
except ImportError:
    np = None  # Blender's own Python has it: blender -b --python-exit-code 1 --python blender/tests/test_square_cards.py

SOURCE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts", "square_cards.py")


def loaded():
    """The module without Blender: its light layer's name is the only thing it takes from there."""
    with open(SOURCE, encoding="utf-8") as file:
        tree = ast.parse(file.read())
    tree.body = [n for n in tree.body if not (isinstance(n, ast.ImportFrom) and n.module == "corner_light")]
    space = {"LIGHT_UV": "light"}
    exec(compile(tree, SOURCE, "exec"), space)
    return space


@unittest.skipUnless(np, "needs numpy")
class SquareCardsTest(unittest.TestCase):
    def setUp(self):
        self.cards = loaded()

    def test_a_black_card_gets_light_and_a_lit_one_keeps_its_own(self):
        least = self.cards["floors"](np.array([[0.0, 0.0, 0.0], [1.0, 0.8, 0.6], [1.0, 0.8, 0.6]]))
        self.assertGreater(least[0].min(), 0.2)
        self.assertTrue((least[1] < [1.0, 0.8, 0.6]).all())

    def test_every_pixel_of_a_card_is_found(self):
        quad = np.array([[2.0, 2.0], [9.0, 2.0], [9.0, 14.0], [2.0, 14.0]])
        found = {tuple(p) for p in self.cards["texels"](quad, 32)}
        self.assertLessEqual({(x, y) for x in range(2, 9) for y in range(2, 14)}, found)


if __name__ == "__main__":
    unittest.main(argv=["test_square_cards"])
