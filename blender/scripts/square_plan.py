"""The round square's plan, in the game's frame: x east, z south, metres. Pure Python: Blender and the tests read it.

The casino, the Market Corner, slot-12 and slot-14 stay where they are today. The ring opens to their
south-west, with its fountain FOUNTAIN metres from today's. Bearings are degrees clockwise from north,
seen from the fountain.
"""

import json
import math
import os

FOUNTAIN = (-12.0, 13.0)
RING_R = 24.0
SPAWN = (-10.6, 29.0, 0.0)  # x, z, yaw: at the south, looking north over the fountain
STREET_END = 35.5
BOUNDS = dict(minX=-42.0, maxX=STREET_END, minZ=-17.0, maxZ=42.0)

HOUSE_WIDE, HOUSE_DEEP, STEP_OUT = 5.6, 5.2, 0.35  # the door threshold stands STEP_OUT in front of the wall
PITCH = 14
KEPT = {"slot-12": dict(door=[15.0, 0.0, 3.7], outward=(0.0, -1.0), size="large"), "slot-14": dict(door=[27.725, 0.0, -3.1], outward=(0.0, 1.0), size="medium")}
EAST_FROM, WEST_FROM = 88, 196
EAST = ("slot-13", "slot-19", "slot-20", "slot-21", "slot-22")
WEST = ("slot-23", "slot-24", "slot-18", "slot-17", "slot-16", "slot-15")

ARCADE_FROM, ARCADE_TO, BAYS, ARCADE_DEEP = 280, 353, 8, 3.0
GATE_TO = 364  # the open view to the hills, up to the casino's west turret
TERRACE_FROM, TERRACE_TO = 158, 196  # the arrival side: a low balustrade
WALL_THICK = 0.6
CORNER = (FOUNTAIN[0] - 6.3, FOUNTAIN[1] - 7.6)  # where the approved corner's own origin (the cafe) stands
SLICE = 0.35
CORNER_LAMPS = ((-5.4, -7.4), (11.6, -2.6), (8.9, -11.6))  # corner_scene.LAMPS, which this square moves to HEART_LAMPS
# the sides of a house a player can see, as someone facing its door names them; the rest stays plain wall
# the casino: "casino_front" is the new house after A06; "casino" puts today's front back, with its own places
CASINO = "casino_front"
CASINO_DOOR, CASINO_HALF, CASINO_DEEP = (0.0, -8.5), 4.2, 4.4  # the middle of its front wall; half its width; its depth
CASINO_STEPS = ((4.65, 2.85, 0.15), (4.2, 2.4, 0.3), (3.75, 1.95, 0.45), (3.3, 1.5, 0.6))  # round steps: across, out, height
PEDESTAL, DOORWAY = (2.72, -0.72), (1.3, 0.95)  # across and out from the door; half the doorway's width and its depth
SIDE_DOOR, SIDE_YAW, SIDE_HALF, SIDE_FRONT, SIDE_DEEP = (9.568, -8.368), math.pi / 4, 2.1, -0.25, 3.2  # the street entrance's threshold is today's
SIDE_STEPS = ((2.65, 0.15), (2.3, 0.3), (1.95, 0.45), (1.6, 0.6), (1.25, 0.75))  # round steps: radius, height
SIDE_PEDESTAL = (2.0, -1.55)
CASINO_LINK = ((4.2, -9.6), (6.7, -9.6))
CASINO_POTS = ((-5.1, -9.5, 1.25, "lavender"), (-5.0, -8.55, 0.85, "flowers"), (5.0, -9.05, 0.95, "flowers"))  # x, z, size, plant
CASINO_SEAL = (-6.65, -1.4, -7.3, -4.6)  # the ground the seal by the steps is found from, as today
HEART_LAMPS = ((-23.7, 12.8), (-18.6, 18.5), (1.0, 13.5))  # clear of the view from the spawn to the cafe and the casino
OPEN_SIDES = {"slot-12": ("left", "right", "back"), "slot-13": ("left", "back"), "slot-14": ("left", "right"), "slot-22": ("right",), "slot-23": ("left",), "slot-15": ("right",)}
FURNITURE = {"tree": (1.9, 1.9, 3.5), "trough": (1.25, 0.5, 1.0), "bench": (1.7, 0.6, 1.0), "table": (2.2, 1.1, 1.0), "lamp": (0.4, 0.4, 3.0)}  # wide, deep, high
TREES, BENCHES, TABLES = ((74, 17.5), (113, 17.5), (229, 17.5), (263, 17.5)), ((94, 17.5), (211, 17.5)), ((134, 18.5), (246, 18.0))
LAMPS = ((102, 21.0), (130, 21.6), (217, 21.0), (252, 21.6))
TROUGH_R = 23.2  # between two doors, against the houses


def at(bearing, radius):
    a = math.radians(bearing)
    return FOUNTAIN[0] + radius * math.sin(a), FOUNTAIN[1] - radius * math.cos(a)


def plot(name, door, outward, size):
    return dict(id=name, district="merchant-quarter", sizeClass=size, door=door, outward=[round(v, 6) for v in outward], yaw=round(math.atan2(*outward), 6))


def ring_plot(name, bearing):
    a = math.radians(bearing)
    x, z = at(bearing, RING_R)
    return plot(name, [round(x, 3), 0.0, round(z, 3)], (-math.sin(a), math.cos(a)), "small")


def plots():
    ring = [(name, start + PITCH * (i + 0.5)) for start, names in ((EAST_FROM, EAST), (WEST_FROM, WEST)) for i, name in enumerate(names)]
    kept = [plot(name, p["door"], p["outward"], p["size"]) for name, p in KEPT.items()]
    return sorted([*kept, *(ring_plot(*spot) for spot in ring)], key=lambda p: p["id"])


def footprint(p):
    """The four corners of a house, front left first, seen from its door."""
    (x, _, z), (ox, oz) = p["door"], p["outward"]
    half = HOUSE_WIDE / 2
    return [(x - ox * back + side * oz * half, z - oz * back - side * ox * half) for side, back in ((-1, STEP_OUT), (1, STEP_OUT), (1, STEP_OUT + HOUSE_DEEP), (-1, STEP_OUT + HOUSE_DEEP))]


def overlap(a, b):
    """Whether two convex shapes share ground (touching does not count)."""
    for shape in (a, b):
        for (x0, z0), (x1, z1) in zip(shape, [*shape[1:], shape[0]]):
            nx, nz = z1 - z0, x0 - x1
            sides = [[x * nx + z * nz for x, z in s] for s in (a, b)]
            if max(sides[0]) <= min(sides[1]) + 0.01 or max(sides[1]) <= min(sides[0]) + 0.01:
                return False
    return True


def open_sides(name):
    return OPEN_SIDES.get(name, ())


def furniture():
    """Trees, benches, tables, lamps and planters: kind, place, and the yaw that faces the fountain."""
    joints = [start + PITCH * i for start, names in ((EAST_FROM, EAST), (WEST_FROM, WEST)) for i in range(1, len(names))]
    spots = [*(("tree", s) for s in TREES), *(("bench", s) for s in BENCHES), *(("table", s) for s in TABLES), *(("lamp", s) for s in LAMPS), *(("trough", (b, TROUGH_R)) for b in joints)]
    made = []
    for kind, (bearing, radius) in spots:
        (x, z), a = at(bearing, radius), math.radians(bearing)
        made.append(dict(kind=kind, x=round(x, 3), z=round(z, 3), yaw=round(math.atan2(-math.sin(a), math.cos(a)), 6)))
    return made


def ground_of(piece):
    """The four corners of the ground a piece of furniture stands on."""
    wide, deep, _ = FURNITURE[piece["kind"]]
    c, s = math.cos(piece["yaw"]), math.sin(piece["yaw"])
    return [(piece["x"] + x * c + z * s, piece["z"] - x * s + z * c) for x, z in ((-wide / 2, deep / 2), (wide / 2, deep / 2), (wide / 2, -deep / 2), (-wide / 2, -deep / 2))]


def bays():
    """Each arcade bay's front left, front right, back right and back left corner."""
    turn = (ARCADE_TO - ARCADE_FROM) / BAYS
    return [[at(ARCADE_FROM + turn * (i + k), RING_R + deep) for k, deep in ((0, 0), (1, 0), (1, ARCADE_DEEP), (0, ARCADE_DEEP))] for i in range(BAYS)]


def walls():
    """(from, to, height) of every garden wall. The first is the approved corner's own, shortened."""
    cx, cz = CORNER
    first_east = footprint(ring_plot("", EAST_FROM + PITCH / 2))
    x12, z12 = KEPT["slot-12"]["door"][0], KEPT["slot-12"]["door"][2] + STEP_OUT
    x14, z14 = KEPT["slot-14"]["door"][0], KEPT["slot-14"]["door"][2] - STEP_OUT
    half, inset = HOUSE_WIDE / 2, 1.2
    nearest = min(first_east[:2], key=lambda c: c[1])
    turret = (-9.6, -11.6)
    gate = at(ARCADE_TO, RING_R + 3.4)
    casino = [(gate, turret, 1.0)] if CASINO == "casino" else [(gate, turret, 1.0), (turret, (-CASINO_HALF, -11.4), 3.0), ((10.6, -10.35), (13.0, -9.8), 3.0)]
    return [
        ((cx - 11.0, cz - 4.6), (cx - 3.4, cz - 4.6), 3.0),
        ((x12 - half + 0.3, z12 + HOUSE_DEEP - 0.4), nearest, 3.0),
        ((x12 + half, z12 + inset), (STREET_END, z12 + inset), 3.0),
        ((STREET_END, z12 + inset), (STREET_END, z14 - inset), 3.0),
        ((x14 + half, z14 - inset), (STREET_END, z14 - inset), 3.0),
        ((15.2, z14 - inset), (x14 - half, z14 - inset), 3.0),
        ((13.0, -9.8), (15.2, z14 - inset), 3.0),
        *casino,  # low beside the gate, so the hills show
    ]


def terrace():
    """The arrival side's low balustrade as short straight pieces."""
    count = 5
    turn = (TERRACE_TO - TERRACE_FROM) / count
    return [(at(TERRACE_FROM + turn * i, RING_R + 0.6), at(TERRACE_FROM + turn * (i + 1), RING_R + 0.6), 1.0) for i in range(count)]


def thick(start, end, wide=WALL_THICK):
    (x0, z0), (x1, z1) = start, end
    far = math.hypot(x1 - x0, z1 - z0)
    dx, dz = (x1 - x0) / far, (z1 - z0) / far
    h, e = wide / 2, wide / 2
    return [(x0 - dx * e - dz * h, z0 - dz * e + dx * h), (x1 + dx * e - dz * h, z1 + dz * e + dx * h), (x1 + dx * e + dz * h, z1 + dz * e - dx * h), (x0 - dx * e + dz * h, z0 - dz * e - dx * h)]


def box(x0, x1, z0, z1, top):
    return dict(minX=round(x0, 3), maxX=round(x1, 3), minZ=round(z0, 3), maxZ=round(z1, 3), top_y=top)


def slices(shape, top):
    """A turned shape as straight boxes: strips across it, each as wide as the shape is there."""
    low, high = min(z for _, z in shape), max(z for _, z in shape)
    count = max(1, math.ceil((high - low) / SLICE - 1e-6))
    if all(any(abs(x - ex) < 1e-6 for ex in (min(p[0] for p in shape), max(p[0] for p in shape))) for x, _ in shape):
        count = 1  # already straight
    made = []
    for i in range(count):
        z0, z1 = low + (high - low) * i / count, low + (high - low) * (i + 1) / count
        xs = [x for x, z in shape if z0 - 1e-9 <= z <= z1 + 1e-9]
        for (ax, az), (bx, bz) in zip(shape, [*shape[1:], shape[0]]):
            for z in (z0, z1):
                if min(az, bz) < z < max(az, bz):
                    xs.append(ax + (bx - ax) * (z - az) / (bz - az))
        made.append(box(min(xs), max(xs), z0, z1, top))
    return made


def casino_boxes(live):
    """Today's casino, west turret to east portal, without the long west wing the ring replaces."""
    return [b for b in live if b["minX"] >= -10.31 and b["maxX"] <= 13.2 and b["maxZ"] <= -4.4]


def turned_box(door, yaw, x0, x1, y0, y1):
    """A box of a house's own frame (front at -y) as four corners on the game's ground."""
    c, s = math.cos(yaw), math.sin(yaw)
    return [(door[0] + x * c - y * s, door[1] - x * s - y * c) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]


def casino_front_boxes():
    """What stops a player at the new casino, as (shape, height): walls, door piers, pedestals and pots."""
    half, deep, (reach, sunk), side = CASINO_HALF, CASINO_DEEP, DOORWAY, SIDE_HALF
    main = [(-half, half, sunk, deep, 8.6)]
    for s in (-1, 1):
        x0, x1 = sorted((s * reach, s * half))
        main.append((x0, x1, -0.2, sunk, 8.6))
        x0, x1 = sorted((s * reach, s * (reach + 0.8)))
        main.append((x0, x1, -0.42, -0.2, 3.0))
        main.append((s * PEDESTAL[0] - 0.45, s * PEDESTAL[0] + 0.45, PEDESTAL[1] - 0.45, PEDESTAL[1] + 0.45, 2.2))
    street = [(-side, side, 0.3, SIDE_FRONT + SIDE_DEEP, 5.6)]
    for s in (-1, 1):
        x0, x1 = sorted((s * 0.95, s * side))
        street.append((x0, x1, SIDE_FRONT - 0.3, 0.3, 5.6))
        street.append((s * SIDE_PEDESTAL[0] - 0.35, s * SIDE_PEDESTAL[0] + 0.35, SIDE_PEDESTAL[1] - 0.35, SIDE_PEDESTAL[1] + 0.35, 1.9))
    (x0, z), (x1, _) = CASINO_LINK
    return [
        *((turned_box(CASINO_DOOR, 0, *b[:4]), b[4]) for b in main), *((turned_box(SIDE_DOOR, SIDE_YAW, *b[:4]), b[4]) for b in street),
        ([(x0, z), (x1, z), (x1, z - 0.4), (x0, z - 0.4)], 3.9),
        *(([(x - r, z + r), (x + r, z + r), (x + r, z - r), (x - r, z - r)], 1.2) for x, z, r in ((x, z, 0.42 * size) for x, z, size, _ in CASINO_POTS))]


def casino_floors():
    """The two flights of round steps as raised floors: middle, reach and height of each."""
    (x, z), (sx, sz) = CASINO_DOOR, SIDE_DOOR
    out = -SIDE_FRONT * math.sin(SIDE_YAW)
    main = [dict(x=x, z=z, rx=rx, rz=rz, y=y) for rx, rz, y in CASINO_STEPS]
    return main + [dict(x=round(sx + out, 3), z=round(sz + out, 3), rx=r, rz=r, y=y) for r, y in SIDE_STEPS]


def obstacles(live, corner=()):
    """`live`: today's plaza boxes. `corner`: the approved corner's own boxes, in its own frame."""
    cx, cz = CORNER
    moved = [box(b["minX"] + cx, b["maxX"] + cx, b["minZ"] + cz, b["maxZ"] + cz, 5.0 if b.get("tall") else 1.0) for b in corner]
    solid = [(footprint(p), 7.0) for p in plots()] + [(bay, 5.0) for bay in bays()]
    solid += [(thick(a, b), high) for a, b, high in [*walls(), *terrace()]]
    solid += [(ground_of(piece), FURNITURE[piece["kind"]][2]) for piece in furniture()]
    lamps = [box(x - 0.24, x + 0.24, z - 0.24, z + 0.24, 1.0) for x, z in HEART_LAMPS]
    solid += casino_front_boxes() if CASINO == "casino_front" else []
    casino = casino_boxes(live) if CASINO == "casino" else []
    return [*casino, *moved, *lamps, *(piece for shape, top in solid for piece in slices(shape, top))]


ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
OUT = os.path.join(ROOT, "assets", "models", "nervix_square.json")


def read(name):
    with open(os.path.join(ROOT, name), encoding="utf-8") as file:
        return json.load(file)


def corner_boxes():
    """The approved corner's boxes without its three stand-in walls and its street lamps (its own cafe box stays)."""
    house, _, _, *rest = read("assets/models/nervix_corner.json")["obstacles"]
    return [house, *(b for b in rest if not any(abs((b["minX"] + b["maxX"]) / 2 - x) + abs((b["minZ"] + b["maxZ"]) / 2 + y) < 0.02 for x, y in CORNER_LAMPS))]


def spot(x, z, yaw=0.0):
    return dict(x=x, z=z, yaw=yaw)


def facts():
    """Everything the game's square view needs besides the models."""
    live, corner = read("app/public/slice/manifest.json")["runtime_layout"]["plaza"], read("assets/models/nervix_corner.json")
    (fx, fz), (cx, cz) = FOUNTAIN, CORNER
    placed = {p["id"]: p for p in plots()}
    first = placed["slot-12"]
    arcade = [at(b, r) for b in (ARCADE_FROM + 25, ARCADE_TO - 20) for r in (RING_R - 1, RING_R)]
    seals = dict(cafe_terrace=box(cx - 3, cx + 3, cz + 3, cz + 5, 1), arcade_arches=box(min(x for x, _ in arcade), max(x for x, _ in arcade), min(z for _, z in arcade), max(z for _, z in arcade), 1))
    new = CASINO == "casino_front"
    return dict(
        casino=CASINO, spawn=spot(*SPAWN), fountain=dict(x=fx, z=fz, radius=2.85, top_y=3.4), bounds=BOUNDS, corner=dict(x=round(cx, 3), z=round(cz, 3)),
        test_builder_door=spot(first["door"][0], first["door"][2], first["yaw"]), plots=list(placed.values()),
        obstacles=obstacles(live["obstacles"], corner_boxes()), floors=[{**f, "x": round(f["x"] + cx, 3), "z": round(f["z"] + cz, 3)} for f in corner["floors"]] + (casino_floors() if new else []),
        seals={**seals, **(dict(casino_perron_W=box(*CASINO_SEAL, 0.6)) if new else {})})


def main():
    with open(OUT, "w", encoding="utf-8") as file:
        json.dump(facts(), file, indent=1)
        file.write("\n")


if __name__ == "__main__":
    main()
