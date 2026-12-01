"""Round-2 baked surfaces for the OpenPlayers casino (numpy, deterministic, PNG on disk).

Every pattern is procedural but written to an image so it survives the GLB export:

  sandstone_ashlar.png / _n.png  large, irregular hand-cut ashlar: courses of uneven height,
                                 blocks of uneven length, bevelled edges with AO in the joints,
                                 tone variation per block and chipped edge wear (4 m repeat).
  plum_porphyry.png              mottled plum porphyry for columns and plinths.
  plum_velvet.png                plum velvet with a fine weave and crushed-pile sheen.
  plum_wood.png                  glossy plum mahogany grain for the desk top and door leaves.
  cobbles.png / _n.png           worn sandstone cobbles for the plaza (2 m repeat).
"""

import numpy as np

from openpoker_common import hexf
from openpoker_textures import _fbm, _save

ASHLAR_PX = 1024               # one repeat = 4 m (uv_tex_scale 4.0) -> 256 px per metre
ASHLAR_COURSE_M = (0.42, 0.62)      # round 4: large pale ashlar, not brick
ASHLAR_BLOCK_M = (0.75, 1.35)
ASHLAR_JOINT_PX = 2.0
ASHLAR_BEVEL_PX = 7.0
SANDSTONE_TONES = ("#EAD6B4", "#E4CCA6", "#F0DFC2", "#DEC49C", "#E8D3B0", "#E2CAA4", "#F2E2C8",
                   "#E6CEAA", "#DCC4A0", "#F0DCBC", "#E0C69E", "#ECD8B8")   # round 4: pale sandstone
SANDSTONE_JOINT = "#CDB28E"           # soft, sanded grout

PLUM = "#8A3A5E"
PLUM_LIGHT = "#A04A70"
PLUM_DARK = "#6A2A48"
COBBLE_PX = 512
COBBLE_CELLS = 9


def _uneven_cuts(rng, total_px, lo_px, hi_px):
    """Cut [0, total_px) into pieces of lo..hi px; the last piece absorbs the remainder."""
    cuts = [0.0]
    while total_px - cuts[-1] > hi_px:
        cuts.append(cuts[-1] + rng.uniform(lo_px, hi_px))
    if total_px - cuts[-1] < lo_px * 0.6 and len(cuts) > 1:
        cuts.pop()
    cuts.append(float(total_px))
    return np.array(cuts)


def _course_layout(rng, px_per_m):
    rows = _uneven_cuts(rng, ASHLAR_PX, ASHLAR_COURSE_M[0] * px_per_m, ASHLAR_COURSE_M[1] * px_per_m)
    courses = []
    for _ in range(len(rows) - 1):
        cuts = _uneven_cuts(rng, ASHLAR_PX, ASHLAR_BLOCK_M[0] * px_per_m, ASHLAR_BLOCK_M[1] * px_per_m)
        courses.append((rng.uniform(0, ASHLAR_PX), cuts))
    return rows, courses


def _ashlar_fields(rng):
    """Per pixel: distance to the nearest joint (px) and a block id."""
    px_per_m = ASHLAR_PX / 4.0
    rows, courses = _course_layout(rng, px_per_m)
    ys = np.arange(ASHLAR_PX)[:, None] + 0.5
    xs = np.arange(ASHLAR_PX)[None, :] + 0.5
    ci = np.clip(np.searchsorted(rows, ys[:, 0], side="right") - 1, 0, len(courses) - 1)
    dist = np.zeros((ASHLAR_PX, ASHLAR_PX))
    block = np.zeros((ASHLAR_PX, ASHLAR_PX), dtype=int)
    for c, (shift, cuts) in enumerate(courses):
        sel = ci == c
        xx = (xs[0] + shift) % ASHLAR_PX
        bi = np.clip(np.searchsorted(cuts, xx, side="right") - 1, 0, len(cuts) - 2)
        dx = np.minimum(xx - cuts[bi], cuts[bi + 1] - xx)
        dy = np.minimum(ys[sel, 0] - rows[c], rows[c + 1] - ys[sel, 0])[:, None]
        dist[sel] = np.minimum(dx[None, :], dy)
        block[sel] = (c * 64 + bi)[None, :]
    return dist, block


def _edge_profile(rng, dist):
    """0 in the joint, ramps over the bevel (with chipped, noisy edges) to 1 on the face."""
    chips = _fbm(rng, dist.shape, 24, 3) - 0.5
    d = dist - ASHLAR_JOINT_PX + chips * 9.0
    return np.clip(d / ASHLAR_BEVEL_PX, 0.0, 1.0)


def make_sandstone_ashlar():
    rng = np.random.default_rng(41)
    dist, block = _ashlar_fields(rng)
    tones = np.array([hexf(h) for h in SANDSTONE_TONES])
    pick = rng.integers(0, len(tones), block.max() + 1)
    jitter = 0.92 + 0.14 * rng.random(block.max() + 1)
    base = tones[pick[block]] * jitter[block][..., None]
    grain = _fbm(rng, dist.shape, 32, 4)
    cloud = _fbm(rng, dist.shape, 5, 4)
    base = base * (0.94 + 0.08 * grain[..., None]) * (0.93 + 0.1 * cloud[..., None])
    edge = _edge_profile(rng, dist)
    ao = 0.84 + 0.16 * np.sqrt(edge)
    wear = (edge > 0.05) & (edge < 0.6)
    img = base * ao[..., None]
    img[wear] = img[wear] * 1.06
    joint = np.array(hexf(SANDSTONE_JOINT))
    img = np.where((edge <= 0.0)[..., None], joint * (0.8 + 0.3 * grain[..., None]), img)
    height = np.sqrt(edge) * 0.85 + grain * 0.15
    return _save("sandstone_ashlar.png", img), _save("sandstone_ashlar_n.png", _normal(height, 3.0))


def _normal(height, strength):
    """Tangent-space normal map (sRGB-free encoding) from a height field, wrapping."""
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * strength
    n = np.stack([-dx, -dy, np.ones_like(height)], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5


def make_plum_porphyry():
    rng = np.random.default_rng(43)
    shape = (512, 512)
    mottle = _fbm(rng, shape, 6, 5)
    blots = _fbm(rng, shape, 14, 3)
    lo, mid, hi = (np.array(hexf(h)) for h in (PLUM_DARK, PLUM, PLUM_LIGHT))
    t = np.clip((mottle - 0.3) / 0.4, 0, 1)[..., None]
    img = lo * (1 - t) + mid * t
    img = np.where((blots > 0.62)[..., None], img * 0.6 + hi * 0.4, img)
    crystals = rng.random(shape) > 0.985
    img[crystals] = img[crystals] * 0.4 + np.array(hexf("#E9C9D2")) * 0.6
    return _save("plum_porphyry.png", img)


def make_plum_velvet():
    rng = np.random.default_rng(47)
    n = 256
    x = np.arange(n)[None, :]
    y = np.arange(n)[:, None]
    weave = 0.5 + 0.25 * np.sin(x * np.pi / 2.0) * np.sin(y * np.pi / 2.0)
    crush = _fbm(rng, (n, n), 4, 4)
    base = np.array(hexf("#8E3C60"))
    deep = np.array(hexf("#6A2A48"))
    t = np.clip(crush * 1.3 - 0.15, 0, 1)[..., None]
    img = deep * (1 - t) + base * t
    return _save("plum_velvet.png", img * (0.9 + 0.12 * weave[..., None]))


def make_plum_wood():
    rng = np.random.default_rng(53)
    n = 512
    warp = _fbm(rng, (n, n), 3, 4)
    fine = _fbm(rng, (n, n), 48, 2)
    y = np.linspace(0, 1, n, endpoint=False)[:, None]
    rings = 0.5 + 0.5 * np.sin(2 * np.pi * (14 * y + 2.2 * warp))
    light, dark = np.array(hexf("#8E3E5E")), np.array(hexf("#5E2642"))
    t = (rings ** 3 * 0.7 + fine * 0.3)[..., None]
    return _save("plum_wood.png", dark * (1 - t) + light * t)


def _cobble_fields(rng):
    """Jittered-grid Voronoi: distance to the nearest and second-nearest seed, and a cell id."""
    n, k = COBBLE_PX, COBBLE_CELLS
    cell = n / k
    seeds = [((i + 0.2 + 0.6 * rng.random()) * cell, (j + 0.2 + 0.6 * rng.random()) * cell)
             for j in range(k) for i in range(k)]
    ys, xs = np.mgrid[0:n, 0:n] + 0.5
    d1 = np.full((n, n), 1e9)
    d2 = np.full((n, n), 1e9)
    cid = np.zeros((n, n), dtype=int)
    for idx, (sx, sy) in enumerate(seeds):
        dxw = np.abs(xs - sx)
        dyw = np.abs(ys - sy)
        d = np.hypot(np.minimum(dxw, n - dxw), np.minimum(dyw, n - dyw))
        closer = d < d1
        d2 = np.where(closer, d1, np.minimum(d2, d))
        cid = np.where(closer, idx, cid)
        d1 = np.where(closer, d, d1)
    return d1, d2, cid


def make_cobbles():
    rng = np.random.default_rng(59)
    d1, d2, cid = _cobble_fields(rng)
    edge = np.clip((d2 - d1 - 3.0) / 14.0, 0, 1)
    tones = np.array([hexf(h) for h in ("#B89A74", "#A8875F", "#C4A67C", "#9C7D58", "#B39064")])
    base = tones[rng.integers(0, len(tones), cid.max() + 1)[cid]]
    grain = _fbm(rng, d1.shape, 24, 3)
    img = base * (0.8 + 0.25 * grain[..., None]) * (0.45 + 0.55 * np.sqrt(edge)[..., None])
    gap = np.array(hexf("#4E3C2A"))
    img = np.where((edge <= 0)[..., None], gap, img)
    height = np.sqrt(edge) * 0.9 + grain * 0.1
    return _save("cobbles.png", img), _save("cobbles_n.png", _normal(height, 4.0))


def make_stone_textures():
    ashlar, ashlar_n = make_sandstone_ashlar()
    cobbles, cobbles_n = make_cobbles()
    return {
        "ashlar": ashlar, "ashlar_n": ashlar_n,
        "cobbles": cobbles, "cobbles_n": cobbles_n,
        "porphyry": make_plum_porphyry(),
        "velvet": make_plum_velvet(),
        "wood": make_plum_wood(),
    }
