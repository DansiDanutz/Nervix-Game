"""Baked marble textures for the OpenPlayers casino (numpy, deterministic, written as PNG).

The patterns are procedural, but they are written to image files so that they survive the
GLB export (glTF carries image textures, not shader node graphs).

  marble_floor_bands.png  the reception floor: cream marble with concentric burgundy bands and
                          gold lines, 64 px per metre over the whole 14 m x 16 m salon floor.
  marble_burgundy.png     tileable burgundy marble for columns and the desk body.
  marble_cream.png        tileable cream marble for the desk top, plinths and vista floor.
"""

import os

import bpy
import numpy as np

from openpoker_common import TEXTURE_DIR, hexf

FLOOR_PX_PER_M = 64
FLOOR_SIZE_M = (14.0, 16.0)          # x, y extent of the salon floor
FLOOR_ORIGIN_M = (-7.0, -7.0)        # salon-local (x, y) of the texture's bottom-left corner
FLOOR_CENTRE_M = (0.0, -3.2)         # centre of the concentric bands (between door and desk)
TILE_PX = 512

CREAM = np.array(hexf("#EFE3CB"))
CREAM_VEIN = np.array(hexf("#C9B79A"))
BURGUNDY = np.array(hexf("#5E1322"))
BURGUNDY_VEIN = np.array(hexf("#8E3A48"))
GOLD = np.array(hexf("#C99A3A"))

# (inner radius, outer radius, kind) in metres from FLOOR_CENTRE_M.
FLOOR_BANDS = (
    (0.0, 0.9, "burgundy"),
    (0.9, 0.96, "gold"),
    (2.0, 2.06, "gold"),
    (2.06, 2.6, "burgundy"),
    (2.6, 2.66, "gold"),
    (3.9, 3.95, "gold"),
    (3.95, 4.35, "burgundy"),
    (4.35, 4.4, "gold"),
    (5.8, 5.85, "gold"),
    (5.85, 6.3, "burgundy"),
    (6.3, 6.35, "gold"),
)


def _value_noise(rng, shape, cells, wrap):
    """Smooth value noise in [0, 1] sampled on `shape` (h, w) from a cells x cells grid."""
    h, w = shape
    grid = rng.random((cells + 1, cells + 1))
    if wrap:
        grid[-1, :] = grid[0, :]
        grid[:, -1] = grid[:, 0]
    ys = np.linspace(0.0, cells, h, endpoint=wrap is False)
    xs = np.linspace(0.0, cells, w, endpoint=wrap is False)
    y0 = np.clip(np.floor(ys).astype(int), 0, cells - 1)
    x0 = np.clip(np.floor(xs).astype(int), 0, cells - 1)
    ty = (ys - y0)[:, None]
    tx = (xs - x0)[None, :]
    ty = ty * ty * (3 - 2 * ty)
    tx = tx * tx * (3 - 2 * tx)
    a = grid[y0][:, x0]
    b = grid[y0][:, x0 + 1]
    c = grid[y0 + 1][:, x0]
    d = grid[y0 + 1][:, x0 + 1]
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty


def _fbm(rng, shape, base_cells=4, octaves=4, wrap=True):
    total = np.zeros(shape)
    amp, norm = 1.0, 0.0
    for k in range(octaves):
        total += amp * _value_noise(rng, shape, base_cells * (2 ** k), wrap)
        norm += amp
        amp *= 0.5
    return total / norm


def _veins(rng, shape, freq, warp, wrap=True):
    """Thin marble veins: 1 on a vein, 0 elsewhere."""
    h, w = shape
    xs = np.linspace(0.0, 1.0, w, endpoint=False)[None, :]
    ys = np.linspace(0.0, 1.0, h, endpoint=False)[:, None]
    n = _fbm(rng, shape, 3, 5, wrap)
    phase = 2 * np.pi * (freq * (xs + 0.6 * ys) + warp * n)
    return np.clip(1.0 - np.abs(np.sin(phase)) * 9.0, 0.0, 1.0) ** 2


def _marble(rng, shape, base, vein, freq, warp, wrap=True):
    n = _fbm(rng, shape, 4, 4, wrap)
    v = _veins(rng, shape, freq, warp, wrap)
    tone = 0.93 + 0.1 * n
    img = base[None, None, :] * tone[..., None]
    return img * (1 - v[..., None] * 0.7) + vein[None, None, :] * (v[..., None] * 0.7)


def _save(name, rgb):
    """rgb: (h, w, 3) floats, row 0 = bottom (Blender order)."""
    os.makedirs(TEXTURE_DIR, exist_ok=True)
    path = os.path.join(TEXTURE_DIR, name)
    h, w, _ = rgb.shape
    rgba = np.concatenate([np.clip(rgb, 0.0, 1.0), np.ones((h, w, 1))], axis=2).astype(np.float32)
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    return path


def _floor_band_mask(dist, kind):
    mask = np.zeros(dist.shape, dtype=bool)
    for r0, r1, k in FLOOR_BANDS:
        if k == kind:
            mask |= (dist >= r0) & (dist < r1)
    return mask


def _floor_tile_lines(xm, ym, dist):
    """Fine grout lines on a 1 m grid outside the outermost band."""
    fx = np.abs(((xm + 0.5) % 1.0) - 0.5)
    fy = np.abs(((ym + 0.5) % 1.0) - 0.5)
    return ((fx < 0.008) | (fy < 0.008)) & (dist > FLOOR_BANDS[-1][1] + 0.05)


def make_marble_floor():
    rng = np.random.default_rng(23)
    w = int(FLOOR_SIZE_M[0] * FLOOR_PX_PER_M)
    h = int(FLOOR_SIZE_M[1] * FLOOR_PX_PER_M)
    cream = _marble(rng, (h, w), CREAM, CREAM_VEIN, 3.0, 1.6, wrap=False)
    burg = _marble(rng, (h, w), BURGUNDY, BURGUNDY_VEIN, 5.0, 1.2, wrap=False)
    xm = FLOOR_ORIGIN_M[0] + (np.arange(w)[None, :] + 0.5) / FLOOR_PX_PER_M
    ym = FLOOR_ORIGIN_M[1] + (np.arange(h)[:, None] + 0.5) / FLOOR_PX_PER_M
    dist = np.hypot(xm - FLOOR_CENTRE_M[0], ym - FLOOR_CENTRE_M[1])
    ang = np.arctan2(ym - FLOOR_CENTRE_M[1], xm - FLOOR_CENTRE_M[0])
    star = dist < 0.85 * (0.55 + 0.45 * np.abs(np.cos(4 * ang)) ** 6)
    img = cream.copy()
    img[_floor_band_mask(dist, "burgundy")] = burg[_floor_band_mask(dist, "burgundy")]
    gold_mask = _floor_band_mask(dist, "gold") | (star & (dist > 0.25))
    img[gold_mask] = GOLD
    img[_floor_tile_lines(xm, ym, dist)] = CREAM_VEIN * 0.9
    return _save("marble_floor_bands.png", img)


def make_burgundy_marble():
    rng = np.random.default_rng(31)
    return _save("marble_burgundy.png",
                 _marble(rng, (TILE_PX, TILE_PX), BURGUNDY, BURGUNDY_VEIN, 2.0, 1.4))


def make_cream_marble():
    rng = np.random.default_rng(37)
    return _save("marble_cream.png", _marble(rng, (TILE_PX, TILE_PX), CREAM, CREAM_VEIN, 2.0, 1.5))


def make_marble_textures():
    return {
        "floor": make_marble_floor(),
        "burgundy": make_burgundy_marble(),
        "cream": make_cream_marble(),
    }


def floor_uv(x, y):
    """Salon-local (x, y) in metres -> UV on marble_floor_bands.png."""
    return ((x - FLOOR_ORIGIN_M[0]) / FLOOR_SIZE_M[0], (y - FLOOR_ORIGIN_M[1]) / FLOOR_SIZE_M[1])
