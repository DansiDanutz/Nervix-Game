"""Dense foliage for the OpenPlayers casino: bougainvillea and lemon trees.

Each plant is built from hundreds of small bracts, leaves and fruit merged into a few meshes
(one per material), so a cascade reads as fine flowers rather than big blobs and still exports
as a handful of draw calls.

  bougainvillea(...)          a dome of small purple bracts and leaves above an urn rim with
                              strands spilling and cascading down past it.
  wall_cascade(...)           a curtain of bougainvillea hanging from a wall top or ledge.
  lemon_tree(...)             leafy lemon tree (glossy elongated leaves, yellow fruit) in a
                              polished gold urn.
"""

import math
import random

import bmesh
from mathutils import Euler, Matrix, Vector

from openpoker_common import PI
from openpoker_kit import _new_object, lathe, octahedron, tube

BRACT_R = (0.026, 0.042)
LEAF_R = 0.035
DOME_BRACTS = 240
DOME_LEAVES = 72
STRANDS = 9
STRAND_BRACTS = 20
LEMON_LEAVES = 420
LEMON_FRUIT = 26
CASCADE_PER_M = 320


def scatter(f, name, mat, items, round_items=False):
    """One mesh of many small blobs: items are (centre, radius, (sx, sy, sz), (rx, ry, rz)).

    Bracts and leaves are octahedra (8 triangles); round_items (fruit) are icosahedra (20).
    """
    bm = bmesh.new()
    for centre, r, scale, rot in items:
        mx = (Matrix.Translation(Vector(centre)) @ Euler(rot).to_matrix().to_4x4()
              @ Matrix.Diagonal((*scale, 1.0)))
        if round_items:
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r, matrix=mx)
        else:
            octahedron(bm, r, mx)
    return _new_object(f, name, bm, (0, 0, 0), mat, smooth=True, sharp=False)


def _bract(rng, p, grow=1.0):
    r = rng.uniform(*BRACT_R) * grow
    rot = (rng.uniform(0, PI), rng.uniform(0, PI), rng.uniform(0, PI))
    return (p, r, (1.0, 1.0, 0.55), rot)


def _leaf(rng, p, r=LEAF_R):
    rot = (rng.uniform(-0.8, 0.8), rng.uniform(-0.8, 0.8), rng.uniform(0, 2 * PI))
    return (p, r, (1.6, 0.7, 0.18), rot)


def _split(rng, items, n):
    """Deal items into n tone groups at random."""
    groups = [[] for _ in range(n)]
    for it in items:
        groups[rng.randrange(n)].append(it)
    return groups


def _emit(f, name, m, bracts, leaves, rng):
    tones = ("bougainvillea", "bougainvillea_deep", "bougainvillea_light")
    for key, group in zip(tones, _split(rng, bracts, 3)):
        if group:
            scatter(f, f"{name}_{key}", m[key], group)
    if leaves:
        scatter(f, f"{name}_leaf", m["leaf"], leaves)


def _strand(rng, top, radius, a):
    """Points of one cascading strand: out over the rim, then down with a little sway."""
    pts = []
    for j in range(STRAND_BRACTS):
        t = j / (STRAND_BRACTS - 1)
        rr = radius * (0.85 + 0.35 * math.sin(min(1.0, t * 2.2) * PI / 2))
        sway = 0.06 * math.sin(t * 7 + a)
        pts.append((rr * math.cos(a) + sway, rr * math.sin(a) + sway, top - 0.05 - radius * 2.2 * t ** 1.3))
    return pts


def bougainvillea(f, name, m, top, radius, seed, trail=True):
    """Dense dome of small purple bracts above `top`, spilling over the rim in strands."""
    rng = random.Random(seed)
    bracts, leaves = [], []
    for k in range(DOME_BRACTS + DOME_LEAVES):
        a = rng.uniform(0, 2 * PI)
        rr = radius * 1.1 * math.sqrt(rng.uniform(0, 1))
        dome = math.sqrt(max(0.0, 1 - (rr / (radius * 1.1)) ** 2))
        p = (rr * math.cos(a), rr * math.sin(a), top + radius * 0.75 * dome + rng.uniform(-0.06, 0.04))
        (leaves.append(_leaf(rng, p)) if k >= DOME_BRACTS else bracts.append(_bract(rng, p)))
    if trail:
        for k in range(STRANDS):
            a = 2 * PI * (k + rng.uniform(-0.3, 0.3)) / STRANDS
            for j, p in enumerate(_strand(rng, top, radius, a)):
                jitter = tuple(c + rng.uniform(-0.03, 0.03) for c in p)
                (leaves.append(_leaf(rng, jitter)) if j % 4 == 3 else bracts.append(_bract(rng, jitter)))
    _emit(f, name, m, bracts, leaves, rng)


def wall_cascade(f, name, m, width, drop, seed, y=-0.05):
    """Bougainvillea hanging from a ledge at z = 0 along x in [-width/2, width/2], wall at +Y."""
    rng = random.Random(seed)
    bracts, leaves = [], []
    for k in range(int(CASCADE_PER_M * width)):
        x = rng.uniform(-width / 2, width / 2)
        edge = 1.0 - (2 * abs(x) / width) ** 2
        z = -drop * edge * rng.random() ** 0.7 + rng.uniform(-0.02, 0.12)
        p = (x, y - rng.uniform(0.0, 0.16) * (1 + edge), z)
        (leaves.append(_leaf(rng, p, LEAF_R * 1.4)) if k % 3 == 2 else bracts.append(_bract(rng, p, 1.4)))
    _emit(f, name, m, bracts, leaves, rng)


def _lemon_pot(f, m, s):
    prof = [(0, 0), (0.28, 0), (0.28, 0.05), (0.22, 0.1), (0.3, 0.2), (0.4, 0.42), (0.43, 0.56),
            (0.4, 0.6), (0.45, 0.64), (0.45, 0.7), (0.0, 0.7)]
    lathe(f, "lemon_pot", [(r * s, z * s) for r, z in prof], (0, 0, 0), m["gold_bright"], segs=28)


def _lemon_branches(f, m, rng, s):
    tube(f, "lemon_trunk", [(0, 0, 0.6 * s), (0.03 * s, 0.02 * s, 1.05 * s), (0, 0, 1.4 * s)], 0.05 * s,
         m["walnut"], segs=8)
    for k in range(5):
        a = 2 * PI * k / 5 + rng.uniform(-0.3, 0.3)
        tube(f, "lemon_branch", [(0, 0, 1.3 * s), (0.25 * s * math.cos(a), 0.25 * s * math.sin(a), 1.6 * s),
                                 (0.42 * s * math.cos(a), 0.42 * s * math.sin(a), 1.85 * s)],
             0.022 * s, m["walnut"], segs=6)


def lemon_tree(f, m, s=1.0, seed=9):
    """Leafy lemon tree in a polished gold urn, about 2.5 * s tall."""
    rng = random.Random(seed)
    _lemon_pot(f, m, s)
    _lemon_branches(f, m, rng, s)
    centre, rad = Vector((0, 0, 1.95 * s)), Vector((0.62 * s, 0.62 * s, 0.55 * s))
    leaves, fruit = [], []
    for _ in range(LEMON_LEAVES):
        d = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized()
        depth = rng.uniform(0.55, 1.0) ** 0.5
        p = centre + Vector((d.x * rad.x, d.y * rad.y, d.z * rad.z)) * depth
        leaves.append((tuple(p), 0.05 * s, (1.7, 0.7, 0.16),
                       (rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(0, 2 * PI))))
    for _ in range(LEMON_FRUIT):
        d = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.uniform(-1.0, 0.4))).normalized()
        p = centre + Vector((d.x * rad.x, d.y * rad.y, d.z * rad.z)) * 0.98
        fruit.append((tuple(p), 0.055 * s, (1.0, 1.0, 1.3), (rng.uniform(-0.4, 0.4), 0, 0)))
    scatter(f, "lemon_leaves", m["lemon"], leaves)
    scatter(f, "lemon_fruit", m["lemon_fruit"], fruit, round_items=True)
