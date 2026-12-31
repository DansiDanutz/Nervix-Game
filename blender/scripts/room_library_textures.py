"""Pictures for the evidence library (room_library.py): cut from the owner's painting of the room or drawn here.

    python room_library_textures.py <room-fake-real.png> <corner textures folder> <out folder>
"""

import os
import sys

import cv2
import numpy as np

PAINTING, CORNER, OUT = sys.argv[1:4]
painting = cv2.imread(PAINTING)
rng = np.random.default_rng(11)


def save(name, img, quality=88):
    cv2.imwrite(os.path.join(OUT, name), np.clip(img, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, quality])


def flat(quad, wide, high):
    """The part of the painting inside `quad` (clockwise from top left), seen square on."""
    target = np.float32([(0, 0), (wide, 0), (wide, high), (0, high)])
    return cv2.warpPerspective(painting, cv2.getPerspectiveTransform(np.float32(quad), target), (wide, high), flags=cv2.INTER_CUBIC)


def noise(high, wide, cells_y, cells_x):
    """Smooth noise in 0..1 that repeats at the edges."""
    grid = rng.random((cells_y, cells_x)).astype(np.float32)
    padded = np.pad(grid, 2, mode="wrap")
    big = cv2.resize(padded, (round((cells_x + 4) * wide / cells_x), round((cells_y + 4) * high / cells_y)), interpolation=cv2.INTER_CUBIC)
    y, x = round(2 * high / cells_y), round(2 * wide / cells_x)
    return np.clip(big[y:y + high, x:x + wide], 0, 1)


def tint(value, dark, light):
    """`value` 0..1 between two colours given as hex."""
    rgb = [np.float32([int(c[i:i + 2], 16) for i in (5, 3, 1)]) for c in (dark, light)]
    return rgb[0] + (rgb[1] - rgb[0]) * value[..., None]


def rug():
    """One quarter of the painted rug, mirrored: the weave stays sharp and the sun patches stay out."""
    whole = flat([(497, 676), (1136, 676), (1396, 863), (241, 865)], 2048, 1280)
    quarter = whole[640:, :1024].astype(np.float32)
    light = cv2.GaussianBlur(quarter.mean(axis=2), (0, 0), 170)
    quarter *= (light.mean() / light)[..., None]
    low = np.hstack([quarter, quarter[:, ::-1]])
    save("rug.jpg", np.vstack([low[::-1], low]))


def pictures():
    """Atlas: cork board on the left half, the two rosettes top right, three framed papers under them."""
    sheet = np.zeros((1024, 2048, 3), np.uint8)
    sheet[:, :1024] = flat([(1273, 314), (1521, 211), (1521, 548), (1273, 528)], 1024, 1024)
    for i, x in enumerate((553, 1104)):
        r = 61
        sheet[:512, 1024 + 512 * i:1536 + 512 * i] = flat([(x - r, 341 - r), (x + r, 341 - r), (x + r, 341 + r), (x - r, 341 + r)], 512, 512)
    papers = ([(95, 121), (194, 154), (191, 342), (94, 322)], [(274, 368), (342, 383), (340, 517), (274, 519)], [(373, 440), (415, 443), (414, 549), (373, 552)])
    for i, quad in enumerate(papers):
        sheet[512:, 1024 + 341 * i:1365 + 341 * i] = flat(quad, 341, 512)
    save("pictures.jpg", sheet, 90)


def floor():
    """Four by four worn terracotta tiles with pale joints."""
    size, tile = 1024, 256
    out = np.zeros((size, size, 3), np.float32)
    fine, cloud, streak = noise(size, size, 256, 256), noise(size, size, 14, 14), noise(size, size, 60, 10)
    y, x = np.mgrid[0:size, 0:size]
    edge = np.minimum(np.minimum(x % tile, tile - 1 - x % tile), np.minimum(y % tile, tile - 1 - y % tile)).astype(np.float32)
    wobble = edge + (noise(size, size, 60, 60) - 0.5) * 3
    for j in range(4):
        for i in range(4):
            here = np.s_[j * tile:(j + 1) * tile, i * tile:(i + 1) * tile]
            tone = rng.uniform(0.3, 0.75)
            value = np.clip(tone + (cloud[here] - 0.5) * 0.7 + (streak[here] - 0.5) * 0.2 + (fine[here] - 0.5) * 0.16, 0, 1)
            out[here] = tint(value, "#9c4a2c", "#dc8d62")
    bevel = np.clip((wobble - 5) / 9, 0, 1)[..., None]
    out *= 0.72 + 0.28 * bevel
    joint = np.clip((wobble - 1.6) / 2, 0, 1)[..., None]
    save("floor.jpg", out * joint + tint(0.4 + 0.4 * fine, "#8a6a50", "#c2a282") * (1 - joint))


def wood():
    """Walnut, the grain along x."""
    high, wide = 512, 1024
    bend = noise(high, wide, 3, 3) * 26
    y = (np.arange(high)[:, None] + bend) % high
    line, thin = noise(high, wide, 46, 3), noise(high, wide, 200, 8)
    rows, cols = y.astype(int) % high, np.broadcast_to(np.arange(wide), (high, wide))
    value = 0.5 + (line[rows, cols] - 0.5) * 0.75 + (thin[rows, cols] - 0.5) * 0.45 + (noise(high, wide, 5, 3) - 0.5) * 0.4
    save("wood.jpg", tint(np.clip(value, 0, 1), "#53260f", "#a85f30"))


BINDINGS = ("#7a1f26", "#8d2b2c", "#5e1a24", "#2c4a35", "#3b5a3c", "#23405a", "#a9713a", "#c2914f", "#8a4a24", "#6b2f1c", "#1f4a49", "#b9a06a", "#7b2a3a", "#40583a", "#94512c", "#54342a")


def books():
    """Sixteen spines side by side: leather with raised bands and gold lines."""
    sheet = np.zeros((512, 1024, 3), np.float32)
    for i, colour in enumerate(BINDINGS):
        x = (np.arange(64) - 31.5) / 32
        round_ = (0.55 + 0.6 * np.sqrt(np.clip(1 - x * x, 0, 1)))[None, :, None]
        spine = tint(np.full((512, 64), 0.0), colour, colour) * round_ * (0.86 + 0.28 * noise(512, 64, 90, 12)[..., None])
        gold = tint(np.full((512, 64), 0.0), "#dcae58", "#dcae58") * round_
        for level in ((0.06, 0.09, 0.24, 0.27, 0.8, 0.94) if i % 3 else (0.05, 0.3, 0.32, 0.7, 0.72, 0.95)):
            at = int(level * 512)
            spine[at:at + 5] = gold[at:at + 5]
        if i % 2:  # a title made of short gold strokes, not letters
            for k in range(5):
                a = int(512 * 0.4) + k * 20
                inset = 14 + int(rng.integers(0, 8))
                spine[a:a + 6, inset:64 - inset] = gold[a:a + 6, inset:64 - inset]
        sheet[:, i * 64:(i + 1) * 64] = spine
    save("books.jpg", sheet, 90)


def warm(name, out, dark, light, keep):
    """A corner texture moved toward the painting's paler stone."""
    img = cv2.imread(os.path.join(CORNER, name)).astype(np.float32)
    grey = img.mean(axis=2) / 255
    low, high = np.percentile(grey, (2, 98))
    save(out, img * keep + tint(np.clip((grey - low) / (high - low), 0, 1), dark, light) * (1 - keep))


os.makedirs(OUT, exist_ok=True)
rug(), pictures(), floor(), wood(), books()
warm("wall.jpg", "stone.jpg", "#9c7550", "#ecd0a6", 0.2)
warm("plaster.jpg", "plaster.jpg", "#d9b48c", "#f3dcbc", 0.25)
