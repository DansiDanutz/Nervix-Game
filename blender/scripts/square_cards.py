"""Even out the baked light on painted leaves.

A cut-out card is mostly holes, and a hole bakes black. On a card only a few pixels wide in the light picture
those holes darken the leaves beside them, and a whole branch can turn black. Every card keeps its own light,
but no part of it falls far below what its lit part receives, and no card falls far below the others.
"""

import numpy as np

from corner_light import LIGHT_UV

CARDS = ("corner_game_bougainvillea", "corner_game_olive_branch")
LIT, WITHIN, BESIDE_OTHERS = 80, 0.75, 0.7  # percentile taken as a card's light; the darkest allowed, of its own and of the typical card


def floors(levels):
    """The least light on each card, from each card's own light (cards x 3)."""
    typical = np.median(levels, axis=0)
    return np.maximum(levels * WITHIN, typical * BESIDE_OTHERS)


def texels(quad, size):
    """The pixels a card covers. `quad`: its four corners in pixels, in order."""
    a, b, c, d = quad
    across, along = (int(max(np.linalg.norm(p - q), np.linalg.norm(r - s)) * 1.5) + 2 for p, q, r, s in ((a, b, d, c), (a, d, b, c)))
    u, v = np.meshgrid(np.linspace(0, 1, across), np.linspace(0, 1, along))
    u, v = u[..., None], v[..., None]
    spots = (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v
    spots = np.clip(spots.reshape(-1, 2).astype(int), 0, size - 1)
    return np.unique(spots, axis=0)


def lift(mesh, rgb):
    """Corrects `rgb` (rows x columns x 3) in place for every card of the joined `mesh`."""
    kinds = {i for i, mat in enumerate(mesh.materials) if mat and mat.name.split(".")[0].endswith(CARDS)}
    size = rgb.shape[0]
    uv = np.empty(len(mesh.loops) * 2, dtype=np.float32)
    mesh.uv_layers[LIGHT_UV].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2) * size
    covered = [texels(uv[list(p.loop_indices)], size) for p in mesh.polygons if p.material_index in kinds and len(p.loop_indices) == 4]
    if not covered:
        return
    levels = np.array([np.percentile(rgb[t[:, 1], t[:, 0]], LIT, axis=0) for t in covered])
    for spots, least in zip(covered, floors(levels)):
        rgb[spots[:, 1], spots[:, 0]] = np.maximum(rgb[spots[:, 1], spots[:, 0]], least)
    print(f"square_cards cards={len(covered)} darkest={levels.max(axis=1).min():.4f} typical={np.median(levels):.4f}")
