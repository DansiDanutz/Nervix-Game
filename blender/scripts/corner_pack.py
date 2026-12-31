"""Slim the exported corner GLB without needing a decoder: whole-number light coordinates, no picture coordinates on water.

Pure Python (no bpy). glTF's core format allows normalised 16-bit texture coordinates.
"""

import json
import struct
from array import array

FLOAT, SHORT, STEP = 5126, 5123, 65535
BYTE, BYTE_STEP, SMALL_DATA = 5120, 127, "KHR_mesh_quantization"
HEADER, JSON_CHUNK, BIN_CHUNK = 0x46546C67, 0x4E4F534A, 0x004E4942


def read(path):
    with open(path, "rb") as file:
        data = file.read()
    size = struct.unpack_from("<I", data, 12)[0]
    return json.loads(data[20:20 + size]), data[28 + size:]


def padded(raw, fill=b"\0"):
    return raw + fill * (-len(raw) % 4)


def shortened(gltf, blob, index):
    """The accessor's 0 to 1 floats as 16-bit steps."""
    accessor = gltf["accessors"][index]
    view = gltf["bufferViews"][accessor["bufferView"]]
    if accessor["componentType"] != FLOAT or accessor.get("byteOffset", 0) or "byteStride" in view:
        raise ValueError("expected plain, tightly packed floats")
    start = view.get("byteOffset", 0)
    values = array("f", blob[start:start + view["byteLength"]])
    if min(values) < 0 or max(values) > 1:
        raise ValueError("light coordinates must stay inside the picture")
    slim = {k: v for k, v in accessor.items() if k not in ("min", "max")}
    return {**slim, "componentType": SHORT, "normalized": True}, array("H", (round(v * STEP) for v in values)).tobytes()


def pack(path, without_pictures=()):
    """Rewrites the GLB at `path`; `without_pictures` names materials the game replaces with its own shader."""
    gltf, blob = read(path)
    accessors, replaced = list(gltf["accessors"]), {}
    for primitive in (p for mesh in gltf["meshes"] for p in mesh["primitives"]):
        attributes = primitive["attributes"]
        if gltf["materials"][primitive["material"]]["name"] in without_pictures:
            attributes.pop("TEXCOORD_0", None)
        if "TEXCOORD_1" in attributes:
            index = attributes["TEXCOORD_1"]
            accessors[index], replaced[accessors[index]["bufferView"]] = shortened(gltf, blob, index)
    rewrite(path, {**gltf, "accessors": accessors}, blob, replaced)


def small_normals(path):
    """Surface directions as whole numbers, 4 bytes a point instead of 12; the angle moves by under half a degree."""
    gltf, blob = read(path)
    accessors, views, replaced = list(gltf["accessors"]), list(gltf["bufferViews"]), {}
    for index in {p["attributes"]["NORMAL"] for mesh in gltf["meshes"] for p in mesh["primitives"]}:
        accessor = accessors[index]
        number = accessor["bufferView"]
        view = views[number]
        if accessor["componentType"] != FLOAT or accessor.get("byteOffset", 0) or "byteStride" in view or number in replaced:
            raise ValueError("expected plain, tightly packed floats, one view each")
        start = view.get("byteOffset", 0)
        values = array("f", blob[start:start + view["byteLength"]])
        steps = [round(max(-1, min(1, v)) * BYTE_STEP) for v in values]
        replaced[number] = array("b", (v for i in range(0, len(steps), 3) for v in (*steps[i:i + 3], 0))).tobytes()
        slim = {k: v for k, v in accessor.items() if k not in ("min", "max")}
        accessors[index], views[number] = {**slim, "componentType": BYTE, "normalized": True}, {**view, "byteStride": 4}
    needs = {key: sorted({*gltf.get(key, []), SMALL_DATA}) for key in ("extensionsUsed", "extensionsRequired")}
    rewrite(path, {**gltf, **needs, "accessors": accessors, "bufferViews": views}, blob, replaced)


def small_positions(path):
    """Points as 16-bit steps across each model's own box, 8 bytes instead of 12: under a millimetre for 60 metres."""
    gltf, blob = read(path)
    accessors, views, nodes, replaced = list(gltf["accessors"]), list(gltf["bufferViews"]), [], {}
    for node in gltf["nodes"]:
        if {"matrix", "translation", "rotation", "scale", "children"} & set(node) or len(gltf["meshes"][node["mesh"]]["primitives"]) != 1:
            raise ValueError("expected one unmoved piece a node")
        index = gltf["meshes"][node["mesh"]]["primitives"][0]["attributes"]["POSITION"]
        accessor = accessors[index]
        number = accessor["bufferView"]
        view = views[number]
        if accessor["componentType"] != FLOAT or accessor.get("byteOffset", 0) or "byteStride" in view or number in replaced:
            raise ValueError("expected plain, tightly packed floats, one view each")
        start = view.get("byteOffset", 0)
        values = array("f", blob[start:start + view["byteLength"]])
        low = [min(values[k::3]) for k in range(3)]
        size = max(max(values[k::3]) - low[k] for k in range(3)) or 1.0
        steps = [round((v - low[i % 3]) / size * STEP) for i, v in enumerate(values)]
        replaced[number] = array("H", (v for i in range(0, len(steps), 3) for v in (*steps[i:i + 3], 0))).tobytes()
        accessors[index] = {**accessor, "componentType": SHORT, "normalized": True, "min": [min(steps[k::3]) for k in range(3)], "max": [max(steps[k::3]) for k in range(3)]}
        views[number] = {**view, "byteStride": 8}
        nodes.append({**node, "translation": low, "scale": [size] * 3})
    needs = {key: sorted({*gltf.get(key, []), SMALL_DATA}) for key in ("extensionsUsed", "extensionsRequired")}
    rewrite(path, {**gltf, **needs, "accessors": accessors, "bufferViews": views, "nodes": nodes}, blob, replaced)


def drop_unused(path):
    """Rewrites the GLB at `path` with only the data its meshes and pictures use."""
    rewrite(path, *read(path), {})


def colour(path, colours):
    """Sets the plain colour (linear RGB) of the materials named; None leaves one as it is."""
    gltf, blob = read(path)
    for material in gltf["materials"]:
        rgb = colours.get(material["name"])
        if rgb:
            surface = material.setdefault("pbrMetallicRoughness", {})
            alpha = surface.get("baseColorFactor", (1, 1, 1, 1))[3]
            surface["baseColorFactor"] = [*rgb, alpha]
    rewrite(path, gltf, blob, {})


def rewrite(path, gltf, blob, replaced):
    """`replaced`: new bytes of a buffer view, by its number."""
    accessors, images = gltf["accessors"], gltf.get("images", [])
    primitives = [p for mesh in gltf["meshes"] for p in mesh["primitives"]]
    used = sorted({i for p in primitives for i in (*p["attributes"].values(), p["indices"])})
    number = {old: new for new, old in enumerate(used)}
    for primitive in primitives:
        primitive["indices"] = number[primitive["indices"]]
        primitive["attributes"] = {k: number[v] for k, v in primitive["attributes"].items()}
    kept = sorted({accessors[i]["bufferView"] for i in used} | {image["bufferView"] for image in images})
    views, out = [], b""
    for old in kept:
        view = gltf["bufferViews"][old]
        start = view.get("byteOffset", 0)
        raw = replaced.get(old, blob[start:start + view["byteLength"]])
        views.append({**view, "byteOffset": len(out), "byteLength": len(raw)})
        out += padded(raw)
    place = {old: new for new, old in enumerate(kept)}
    gltf["accessors"] = [{**accessors[i], "bufferView": place[accessors[i]["bufferView"]]} for i in used]
    if images:
        gltf["images"] = [{**image, "bufferView": place[image["bufferView"]]} for image in images]
    gltf["bufferViews"], gltf["buffers"] = views, [{"byteLength": len(out)}]
    text = padded(json.dumps(gltf, separators=(",", ":")).encode(), b" ")
    with open(path, "wb") as file:
        file.write(struct.pack("<III", HEADER, 2, 28 + len(text) + len(out)))
        file.write(struct.pack("<II", len(text), JSON_CHUNK) + text)
        file.write(struct.pack("<II", len(out), BIN_CHUNK) + out)
