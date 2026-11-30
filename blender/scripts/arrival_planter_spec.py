"""Poly Haven planter plants: which models exist and where they go (pure Python, no bpy).

The arrival props call olive_clumps / bush_clumps and hand the placements to Kit.plant;
arrival_planters.py turns them into linked duplicates of the imported CC0 plant meshes.
Blender frame: Z up. Placements are dicts {kind, variant, loc, scale, yaw}.
"""

import json
import math
import re
import struct

PLANT_PREFIX = "ph_"

# kind -> (glb, albedo, normal, variant letters); files live in blender/assets/planters/
FAMILIES = {
    "olive": ("olive.glb", "olive_albedo.jpg", "olive_normal.jpg", ("a",)),
    "periwinkle": ("periwinkle.glb", "periwinkle_albedo.jpg", "periwinkle_normal.jpg", tuple("abcdef")),
    "gazania": ("gazania.glb", "gazania_albedo.jpg", "gazania_normal.jpg", tuple("abcdefgh")),
}

OLIVE_CLUMPS = 5
OLIVE_RING = 0.45          # clump distance from the trunk axis, per unit tree scale
OLIVE_HEIGHT = 1.2         # lowest clump height above the trunk base, per unit tree scale
OLIVE_SCALE = 2.8          # one clump is ~1.54 x 0.56 x 0.30 m at tree scale 1
BUSH_SCALES = {"flower_violet": (5.2, 3.0)}   # colour -> (periwinkle, gazania) scale per unit radius
BUSH_DEFAULT = (4.0, 3.6)
GAZANIA_OFFSET = 0.45      # gazania sit this far either side of the periwinkle, per unit radius

_SUFFIX = re.compile(r"\.\d{3}$")


def variant_name(kind, k):
    return f"{PLANT_PREFIX}{kind}_{FAMILIES[kind][3][k]}"


def owner_key(name, plant_of):
    """Obstacle grouping key: a plant belongs to its prop; re-imported names lose '.NNN'."""
    return plant_of if plant_of else _SUFFIX.sub("", name)


def blocks_walking(props):
    """A tagged prop blocks the walker; its Poly Haven plants never do (main's obstacles stay as shipped)."""
    return bool(props.get("arrival_obstacle")) and not props.get("arrival_plant_of")


def _placement(kind, variant, loc, scale, yaw):
    return {"kind": kind, "variant": variant, "loc": tuple(loc), "scale": scale, "yaw": yaw}


def olive_clumps(x, y, z, s=1.0, seed=0.0):
    """Five flat olive clumps ringing the trunk top; every other clump turns a quarter off its spoke."""
    out = []
    for k in range(OLIVE_CLUMPS):
        a = 2.4 * k + seed
        loc = (x + OLIVE_RING * s * math.cos(a), y + OLIVE_RING * s * math.sin(a),
               z + (OLIVE_HEIGHT + 0.2 * (k % 3)) * s)
        out.append(_placement("olive", 0, loc, OLIVE_SCALE * s, a + (k % 2) * math.pi / 2))
    return out


def _pick(x, y, salt, n):
    """Deterministic variant index from a position (stable across rebuilds)."""
    h = int(abs(x * 73.0 + y * 37.0 + salt * 11.0) * 10.0)
    return (h * 2654435761 >> 7) % n


def bush_clumps(x, y, z, r=0.5, colour="flower_magenta"):
    """One periwinkle with a gazania either side, standing on the soil at z."""
    peri, gaz = BUSH_SCALES.get(colour, BUSH_DEFAULT)
    n_peri, n_gaz = len(FAMILIES["periwinkle"][3]), len(FAMILIES["gazania"][3])
    yaw = (x * 1.7 + y * 2.3) % (2 * math.pi)
    first = _pick(x, y, 1, n_gaz)
    gaz_variants = (first, (first + 1 + _pick(x, y, 3, n_gaz - 1)) % n_gaz)   # never the same twice
    out = [_placement("periwinkle", _pick(x, y, 0, n_peri), (x, y, z), peri * r, yaw)]
    for side, variant in zip((-1, 1), gaz_variants):
        dx, dy = side * GAZANIA_OFFSET * r * math.cos(yaw), side * GAZANIA_OFFSET * r * math.sin(yaw)
        out.append(_placement("gazania", variant, (x + dx, y + dy, z), gaz * r, yaw + side))
    return out


def glb_stats(path):
    """{node name: {"tris", "min", "max", "size"}} for every mesh node of a GLB (glTF Y up)."""
    with open(path, "rb") as fh:
        blob = fh.read()
    if blob[:4] != b"glTF":
        raise ValueError(f"not a GLB: {path}")
    length = struct.unpack_from("<I", blob, 12)[0]
    doc = json.loads(blob[20:20 + length])
    acc = doc["accessors"]
    out = {}
    for node in doc.get("nodes", []):
        if "mesh" not in node:
            continue
        prims = doc["meshes"][node["mesh"]]["primitives"]
        tris = sum(acc[p["indices"]]["count"] // 3 for p in prims)
        lo = [min(acc[p["attributes"]["POSITION"]]["min"][i] for p in prims) for i in range(3)]
        hi = [max(acc[p["attributes"]["POSITION"]]["max"][i] for p in prims) for i in range(3)]
        out[node.get("name", "")] = {"tris": tris, "min": lo, "max": hi,
                                     "size": [b - a for a, b in zip(lo, hi)]}
    return out
