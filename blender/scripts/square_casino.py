"""Take today's casino front out of the live square's model, as a file of its own. Pure Python, no Blender.

    python3 blender/scripts/square_casino.py assets/models/square

Its new shape is still the owner's choice, so nothing here changes it. The west wing and the big dome behind
stay out: the ring of houses stands there. `casino_light.glb` is the same model with smaller pictures.
"""

import json
import os
import struct
import subprocess
import sys
import tempfile

import corner_pack

LIVE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "app", "public", "slice", "nervix_arrival_square.glb")
WANTED, LEFT_OUT = ("casino_", "ph_casino_"), ("casino_wing", "casino_dome")
PICTURE_PX = {"": (2048, 1024), "_light": (1024, 512)}  # longest side: the light picture, the others
LIGHT_PICTURE, QUALITY = "ar_lightmap", 82


def is_wanted(node):
    return "mesh" in node and node["name"].startswith(WANTED) and not node["name"].startswith(LEFT_OUT)


def texture_slots(value):
    """Every {"index": n} that points at a texture, however deep."""
    if not isinstance(value, dict):
        return
    for key, inner in value.items():
        if key.endswith("Texture") and "index" in inner:
            yield inner
        else:
            yield from texture_slots(inner)


def renumbered(items, used):
    kept = sorted(used)
    return [items[i] for i in kept], {old: new for new, old in enumerate(kept)}


def smaller(raw, image, longest):
    """The picture scaled down; one that is already small enough is passed through."""
    kind = image["mimeType"].split("/")[1]
    with tempfile.TemporaryDirectory(dir=os.environ.get("SQUARE_TMP")) as folder:
        source, target = os.path.join(folder, f"in.{kind}"), os.path.join(folder, f"out.{kind}")
        with open(source, "wb") as file:
            file.write(raw)
        options = ["-s", "formatOptions", str(QUALITY)] if kind == "jpeg" else []
        subprocess.run(["sips", "-Z", str(longest), *options, source, "--out", target], check=True, capture_output=True)
        with open(target, "rb") as file:
            made = file.read()
    return made if len(made) < len(raw) else raw


def picked(gltf):
    """The casino's nodes, and only the meshes, materials, textures and pictures they use."""
    nodes = [dict(n) for n in gltf["nodes"] if is_wanted(n)]
    meshes, mesh_at = renumbered(gltf["meshes"], {n["mesh"] for n in nodes})
    primitives = [p for mesh in meshes for p in mesh["primitives"]]
    materials, material_at = renumbered(gltf["materials"], {p["material"] for p in primitives})
    textures, texture_at = renumbered(gltf["textures"], {slot["index"] for m in materials for slot in texture_slots(m)})
    images, image_at = renumbered(gltf["images"], {t["source"] for t in textures})
    for node in nodes:
        node["mesh"] = mesh_at[node["mesh"]]
    for primitive in primitives:
        primitive["material"] = material_at[primitive["material"]]
    for material in materials:
        for slot in texture_slots(material):
            slot["index"] = texture_at[slot["index"]]
    return {
        **gltf, "nodes": nodes, "meshes": meshes, "materials": materials, "images": images, "scene": 0,
        "scenes": [{"name": "casino", "nodes": list(range(len(nodes)))}],
        "textures": [{**t, "source": image_at[t["source"]]} for t in textures],
    }


def write(path, suffix):
    gltf, blob = corner_pack.read(LIVE)
    gltf = picked(gltf)
    blob = bytearray(blob)
    light_px, other_px = PICTURE_PX[suffix]
    for image in gltf["images"]:
        view = gltf["bufferViews"][image["bufferView"]]
        start = view.get("byteOffset", 0)
        raw = smaller(bytes(blob[start:start + view["byteLength"]]), image, light_px if image["name"] == LIGHT_PICTURE else other_px)
        blob[start:start + len(raw)] = raw  # never longer than the original
        view["byteLength"] = len(raw)
    text = corner_pack.padded(json.dumps(gltf).encode(), b" ")
    blob = corner_pack.padded(bytes(blob))
    with open(path, "wb") as file:
        file.write(struct.pack("<III", corner_pack.HEADER, 2, 28 + len(text) + len(blob)))
        file.write(struct.pack("<II", len(text), corner_pack.JSON_CHUNK) + text)
        file.write(struct.pack("<II", len(blob), corner_pack.BIN_CHUNK) + blob)
    corner_pack.pack(path)
    corner_pack.small_normals(path)
    print(f"square_casino {path} bytes={os.path.getsize(path)} nodes={len(gltf['nodes'])}")


def main(folder):
    for suffix in PICTURE_PX:
        write(os.path.join(folder, f"casino{suffix}.glb"), suffix)


if __name__ == "__main__":
    main(sys.argv[1])
