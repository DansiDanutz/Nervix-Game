"""The round square's files: what each section may weigh, for a full and for a light device."""

import json
import os
import sys
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.join(ROOT, "blender", "scripts"))

import corner_pack  # noqa: E402
MODELS, PICTURES = (os.path.join(ROOT, "assets", *parts) for parts in (("models", "square"), ("textures", "corner")))
with open(os.path.join(ROOT, "assets", "models", "nervix_square.json"), encoding="utf-8") as facts:
    CASINO = json.load(facts)["casino"]
FIRST, LATER = ("ground", "heart"), ("houses", "north", CASINO)
MB = 1e6
BUDGET = {"": dict(first=12 * MB, all=20 * MB, backdrop=0.6 * MB), "_light": dict(first=5 * MB, all=9 * MB, backdrop=0.3 * MB)}
BACKDROP = os.path.join(ROOT, "assets", "textures", "square")
MOST_DRAWS = 150


def size(*path):
    return os.path.getsize(os.path.join(*path))


def shared_pictures(suffix):
    folder = os.path.join(PICTURES, "light") if suffix else PICTURES
    return sum(size(folder, f) for f in os.listdir(folder) if f.endswith((".webp", ".png", ".jpg")) and "_rough" not in f)


def section(name, suffix):
    light = 0 if name == "casino" else size(MODELS, f"{name}{suffix}.webp")
    return size(MODELS, f"{name}{suffix}.glb") + light


def draws(name, suffix):
    gltf, _ = corner_pack.read(os.path.join(MODELS, f"{name}{suffix}.glb"))
    return sum(len(gltf["meshes"][node["mesh"]]["primitives"]) for node in gltf["nodes"])


class SquareFilesTest(unittest.TestCase):
    def test_each_detail_stays_inside_its_budget(self):
        for suffix, budget in BUDGET.items():
            first = shared_pictures(suffix) + size(BACKDROP, "sky_first.webp") + sum(section(n, suffix) for n in FIRST)
            backdrop = sum(size(BACKDROP, f"{name}{suffix}.webp") for name in ("sky", "hills"))
            everything = first + backdrop + sum(section(n, suffix) for n in LATER)
            with self.subTest(detail=suffix or "full"):
                self.assertLess(first, budget["first"])
                self.assertLess(everything, budget["all"])
                self.assertLess(backdrop, budget["backdrop"])
                print(f"square {suffix or 'full'}: first={first / MB:.2f} all={everything / MB:.2f} backdrop={backdrop / MB:.2f} MB")

    def test_the_plain_hills_are_gone(self):
        for suffix in BUDGET:
            gltf, _ = corner_pack.read(os.path.join(MODELS, f"north{suffix}.glb"))
            names = [part["name"] for kind in ("nodes", "materials") for part in gltf[kind]]
            self.assertFalse([name for name in names if "hill" in name])

    def test_few_enough_draws(self):
        for suffix in BUDGET:
            self.assertLessEqual(sum(draws(n, suffix) for n in (*FIRST, *LATER)), MOST_DRAWS)

    def test_sections_carry_no_pictures_of_their_own(self):
        for name in ("ground", "heart", "houses", "north", "casino_front"):
            for suffix in BUDGET:
                gltf, _ = corner_pack.read(os.path.join(MODELS, f"{name}{suffix}.glb"))
                self.assertNotIn("images", gltf, name)

    def test_surfaces_keep_their_colours(self):
        for suffix in BUDGET:
            gltf, _ = corner_pack.read(os.path.join(MODELS, f"heart{suffix}.glb"))
            colours = {tuple(m["pbrMetallicRoughness"].get("baseColorFactor", ())) for m in gltf["materials"]}
            self.assertGreater(len(colours), 15)

    def test_every_section_says_how_bright_its_light_picture_is(self):
        with open(os.path.join(MODELS, "light.json"), encoding="utf-8") as file:
            scales = json.load(file)
        self.assertEqual(set(scales), {"ground", "heart", "houses", "north", "casino_front"})
        self.assertTrue(all(scale > 0 for scale in scales.values()))


if __name__ == "__main__":
    unittest.main()
