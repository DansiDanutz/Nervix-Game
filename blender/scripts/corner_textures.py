"""Turn the painted reference pictures into small game textures for the cafe corner.

    blender --background --factory-startup --python blender/scripts/corner_textures.py

Reads assets/references, writes assets/textures/corner: a repeating colour picture, a normal map and a roughness
map per surface (all derived from the picture itself), and one cut-out per plant sheet. Prints how well each
picture's edges met before and after the repair.
"""

import os

import bpy
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SOURCES, OUT = os.path.join(ROOT, "assets", "references"), os.path.join(ROOT, "assets", "textures", "corner")
SIZE, ROUGH_SIZE, JPEG_QUALITY, NORMAL_QUALITY = 1024, 256, 86, 78

# saturation and value are applied in linear light; depth scales the normal map; rough is (average, spread)
# joint is (widest gap in pixels, how much darker it gets, how deep it is cut) for pictures of laid stones
SURFACES = {
    "wall": dict(file="N01-limestone-wall.png", saturation=0.95, value=0.72, depth=4.0, joint=(9, 0.55, 0.5), rough=(0.85, 0.12)),
    "plaster": dict(file="N02-plaster.png", size=512, saturation=0.9, value=0.75, depth=2.0, rough=(0.9, 0.08)),
    "roof": dict(file="N03-roof-tiles.png", saturation=1.1, value=0.62, depth=1.5, rough=(0.65, 0.15)),
    "canvas": dict(file="N04-teal-canvas.png", size=512, saturation=1.15, value=0.65, even=True, depth=2.0, rough=(0.85, 0.1)),
    "paving": dict(file="A03-paving.png", saturation=0.95, value=0.82, depth=5.0, joint=(9, 0.6, 0.6), rough=(0.8, 0.15)),
}
PLANTS = {"bougainvillea": ("N06-bougainvillea.png", (960, 640)), "olive": ("N07-olive-branches.png", (768, 512))}
PAPER, BARE_PAPER = 0.90, 0.965  # the sheet: anything lighter than the first that touches the border or bare paper
BLEED_STEPS = 12


def read(file, size=None):
    img = bpy.data.images.load(os.path.join(SOURCES, file))
    if size:
        img.scale(*size)
    wide, high = img.size
    data = np.empty(wide * high * 4, dtype=np.float32)
    img.pixels.foreach_get(data)
    bpy.data.images.remove(img)
    return data.reshape(high, wide, 4)[:, :, :3].astype(float)


def write(name, rgb, alpha=None, quality=JPEG_QUALITY):
    high, wide = rgb.shape[:2]
    img = bpy.data.images.new(name, wide, high, alpha=alpha is not None)
    full = np.dstack([np.clip(rgb, 0, 1), np.ones((high, wide)) if alpha is None else alpha])
    img.pixels.foreach_set(full.astype(np.float32).ravel())
    img.file_format = "JPEG" if alpha is None else "PNG"
    path = os.path.join(OUT, name + (".jpg" if alpha is None else ".png"))
    img.save(filepath=path, quality=quality)
    print(f"TEXTURE {os.path.basename(path)} {wide}x{high} {os.path.getsize(path) // 1024} KB")


def edge_jump(rgb):
    """How far the opposite edges differ, as a multiple of the usual step between neighbouring pixels."""
    sideways = np.abs(rgb[:, 0] - rgb[:, -1]).mean() / np.abs(np.diff(rgb, axis=1)).mean()
    upward = np.abs(rgb[0] - rgb[-1]).mean() / np.abs(np.diff(rgb, axis=0)).mean()
    return max(sideways, upward)


def frequencies(high, wide):
    return np.meshgrid(2 * np.pi * np.fft.fftfreq(wide), 2 * np.pi * np.fft.fftfreq(high))


def make_periodic(rgb):
    """Moisan's periodic part: removes the jump across the edges and leaves the painting's detail alone."""
    high, wide = rgb.shape[:2]
    fx, fy = frequencies(high, wide)
    laplace = 2 * np.cos(fx) + 2 * np.cos(fy) - 4
    laplace[0, 0] = 1
    parts = []
    for k in range(3):
        u, border = rgb[:, :, k], np.zeros((high, wide))
        border[0] += u[-1] - u[0]
        border[-1] += u[0] - u[-1]
        border[:, 0] += u[:, -1] - u[:, 0]
        border[:, -1] += u[:, 0] - u[:, -1]
        smooth = np.fft.fft2(border) / laplace
        smooth[0, 0] = 0
        parts.append(u - np.fft.ifft2(smooth).real)
    return np.dstack(parts)


def soften(field, radius):
    fx, fy = frequencies(*field.shape)
    return np.fft.ifft2(np.fft.fft2(field) * np.exp(-(fx ** 2 + fy ** 2) * radius ** 2 / 2)).real


def to_linear(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_display(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def grade(rgb, saturation, value):
    linear = to_linear(rgb)
    peak = linear.max(axis=2, keepdims=True)
    return to_display(np.maximum(peak + (linear - peak) * saturation, 0) * value)


def relief(rgb):
    """Height from brightness; the broad shading is removed so a dark stone does not read as a hole."""
    grey = soften(rgb @ (0.3, 0.59, 0.11), 0.8)
    return grey - soften(grey, 30)


def widest(field, reach):
    """The largest value within `reach` pixels, wrapping at the edges."""
    for axis in (0, 1):
        field = np.max([np.roll(field, step, axis) for step in range(-reach, reach + 1)], axis=0)
    return field


def joints(rgb, gap):
    """0 on the stones, 1 in the thin dark lines between them (a closing minus the picture)."""
    grey = soften(rgb @ (0.3, 0.59, 0.11), 0.8)
    closed = -widest(-widest(grey, gap // 2 + 1), gap // 2 + 1)
    line = closed - grey
    low, high = np.percentile(line, (70, 97))
    return soften(np.clip((line - low) / (high - low), 0, 1), 1.0)


def surface(name, spec):
    size = spec.get("size", SIZE)
    raw = read(spec["file"], (size, size))
    rgb = make_periodic(raw)
    print(f"SEAM {name} before={edge_jump(raw):.2f} after={edge_jump(rgb):.2f} (1 = like any two neighbours)")
    if spec.get("even"):  # a plain cloth has no light or dark side
        grey = rgb.mean(axis=2)
        rgb = rgb * (grey.mean() / soften(grey, 60))[:, :, None]
    height, shade = relief(rgb), 1.0
    if "joint" in spec:
        gap, darker, deep = spec["joint"]
        line = joints(rgb, gap)
        shade = (1 - darker * line)[:, :, None]
        height = height - deep * (0.5 * line + 0.5 * soften(line, 3))  # the wide part rounds the stones' edges
    write(name, shade * grade(rgb, spec["saturation"], spec["value"]))
    slope_x, slope_y = (np.roll(height, -1, axis) - np.roll(height, 1, axis) for axis in (1, 0))
    normal = np.dstack([-slope_x * spec["depth"], -slope_y * spec["depth"], np.ones_like(height)])
    write(f"{name}_normal", normal / np.linalg.norm(normal, axis=2, keepdims=True) * 0.5 + 0.5, quality=NORMAL_QUALITY)
    average, spread = spec["rough"]
    step = size // ROUGH_SIZE
    rough = average - np.clip(height / (3 * height.std()), -1, 1) * spread  # worn high spots are smoother
    rough = rough.reshape(ROUGH_SIZE, step, ROUGH_SIZE, step).mean(axis=(1, 3))
    write(f"{name}_rough", np.dstack([np.ones_like(rough), rough, np.zeros_like(rough)]))


def grown(mask):
    out = mask.copy()
    out[1:] |= mask[:-1]
    out[:-1] |= mask[1:]
    out[:, 1:] |= mask[:, :-1]
    out[:, :-1] |= mask[:, 1:]
    return out


def sheet_mask(rgb):
    """The white paper reached from the border or from bare paper between leaves, so pale flower centres stay."""
    light = rgb.min(axis=2) > PAPER
    paper = rgb.min(axis=2) > BARE_PAPER
    paper[[0, -1]] = light[[0, -1]]
    paper[:, [0, -1]] = light[:, [0, -1]]
    while True:
        wider = grown(paper) & light
        if wider.sum() == paper.sum():
            return paper
        paper = wider


def plant(name, file, size):
    rgb = read(file, size)
    paper = sheet_mask(rgb)
    near = grown(paper) & ~paper
    alpha = np.where(paper, 0.0, 1.0)
    alpha[near] = np.clip((1 - rgb.min(axis=2)[near]) / 0.5, 0, 1)
    solid = alpha > 0.98
    colour, known = np.where(solid[:, :, None], rgb, 0), solid.astype(float)
    for _ in range(BLEED_STEPS):  # push the plant's own colour outward, so no white fringe shows
        total, weight = colour * known[:, :, None], known.copy()
        for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            total = total + np.roll(colour * known[:, :, None], step, axis)
            weight = weight + np.roll(known, step, axis)
        fresh = (known == 0) & (weight > 0)
        colour[fresh] = (total / np.maximum(weight, 1)[:, :, None])[fresh]
        known[fresh] = 1
    colour[known == 0] = rgb[solid].mean(axis=0)
    print(f"CUTOUT {name} covers {alpha.mean():.0%} of the sheet")
    write(name, colour, alpha)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for key, value in SURFACES.items():
        surface(key, value)
    for key, value in PLANTS.items():
        plant(key, *value)
