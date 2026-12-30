"""The round square's painted surroundings, from the owner's pictures N11 (sky) and N12 (distant hills).

  python3 blender/scripts/square_backdrop.py      (needs numpy and Pillow, not Blender)

Writes to assets/textures/square, in a full and a light size:
  sky_first.webp  a few pixels of the sky, shown until the real one has arrived
  sky.webp        the whole circle: column 0 looks north (-z), columns run clockwise; rows run from straight up to the horizon
  hills.webp      above: the hills with the sky and the pale mountains cut away, for the nearer strips;
                  below: the ridge with its mountains, for the farthest ones
  backdrop.json   how much brighter than its file each picture is

The game shows everything through a film-like curve that greys bright colours (app/src/scene/agxLook.ts). The pictures
are stored as the light that this curve turns back into the painting.

app/src/square/backdrop.ts hangs both around the square.
"""

import json
import os
import re

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
REFERENCES, OUT = os.path.join(ROOT, "assets", "references"), os.path.join(ROOT, "assets", "textures", "square")

SKY = dict(wide=3072, light=1536, first=96, quality=88, light_quality=82)
FULL_TURN, UPRIGHT = 360.0, 90.0
PER_DEGREE = 2172 / 240  # the whole picture spans 240 degrees
FADE = 22  # degrees over which one stretch of sky turns into the next
# (first and last column of the picture as shares of its width, bearing of the first one). Its middle and right half close the circle.
STRETCHES = ((0.0, 1.0, -5.0), (0.30, 0.985, 213.0))
HORIZON_AT = 3.0  # degrees above level where the picture's lowest row stands; the hills hide what is under it
CALM = (52.0, 72.0)  # degrees above level between which the clouds give way to plain blue: the picture has no zenith

HILLS = dict(top=170, bottom=500, ridge=(218, 418), wide=2172, light=1448, quality=88, light_quality=82)
PLAIN, EDGE = 13, (10, 60)  # how far a pixel may differ from the plain sky and still be sky; and how a mixed edge pixel is shared out
PALE, BLUISH = 138, 14  # the mountains: every colour at least this bright, and this much more blue than red
FOOT = ((0, 268), (110, 264), (420, 282), (500, 284), (620, 258), (680, 238), (760, 274), (860, 302), (960, 310), (1029, 314), (1030, 303), (1110, 306), (1190, 328), (1260, 348), (1350, 330), (1760, 285), (1822, 322), (1920, 303), (2000, 286), (2080, 276), (2172, 278))  # (column, row) where the mountains end
PALE_HILLS = (1030, 1250), (1825, 2172)
TEMPLE = (190, 300), (1340, 1780)  # rows and columns where sky shows through gaps


LOOK = os.path.join(ROOT, "app", "src", "scene", "agxLook.ts")
SHOWN_AT = 0.95  # of the painting's own brightness, so the sky does not outshine the square
BRIGHTEST = 99.8  # percentile taken as the file's white


def look_constants():
    """The curve's own numbers, read from the game so that both cannot drift apart."""
    with open(LOOK, encoding="utf-8") as file:
        text = file.read()
    number = r"-?\d+(?:\.\d+)?"

    def matrix(name):
        body = re.search(rf"const {name}: Mat3 = (\[.*?\]);", text, re.S).group(1)
        return np.array([float(n) for n in re.findall(number, body)]).reshape(3, 3).T  # columns in the game, rows here

    def single(name):
        return float(re.search(rf"{name}[:=]? ?=? ?({number})", text).group(1))

    contrast = [float(n) for n in re.findall(number, re.search(r"AGX_CONTRAST = Object\.freeze\(\[(.*?)\]", text).group(1))]
    names = ("BLENDER_LOG_MIN", "BLENDER_LOG_RANGE", "AGX_MIN_EV", "AGX_MAX_EV", "power", "shadow", "start", "pivot")
    return {name: matrix(name) for name in ("SRGB_TO_REC2020", "REC2020_TO_SRGB", "INSET", "OUTSET")}, contrast, {n: single(n) for n in names}


def curve(ev, contrast, k):
    """Stops of light to the curve's output, as agxLook.ts does it with the Punchy look."""
    v = np.clip((ev - k["BLENDER_LOG_MIN"]) / k["BLENDER_LOG_RANGE"], 0, None) ** k["power"]
    t = np.clip((v - k["pivot"]) / (k["start"] - k["pivot"]), 0, 1)
    graded = (v - k["shadow"] * 4 * t * (1 - t)) * k["BLENDER_LOG_RANGE"] + k["BLENDER_LOG_MIN"]
    return np.polyval(contrast, np.clip((graded - k["AGX_MIN_EV"]) / (k["AGX_MAX_EV"] - k["AGX_MIN_EV"]), 0, 1))


def linear(shown):
    return np.where(shown <= 0.04045, shown / 12.92, ((shown + 0.055) / 1.055) ** 2.4)


def shown(light):
    return np.where(light <= 0.0031308, light * 12.92, 1.055 * np.maximum(light, 0) ** (1 / 2.4) - 0.055)


def before_the_look(painting):
    """The light that the game's curve turns into `painting` (0 to 255)."""
    matrices, contrast, k = look_constants()
    seen = linear(painting / 255) * SHOWN_AT
    seen = np.maximum(seen @ matrices["SRGB_TO_REC2020"].T, 0) ** (1 / 2.2)
    out = seen @ np.linalg.inv(matrices["OUTSET"]).T
    stops = np.linspace(-10, 5, 4096)
    ev = np.interp(out, np.maximum.accumulate(curve(stops, contrast, k)), stops)
    return np.maximum((2.0 ** ev) @ np.linalg.inv(matrices["INSET"]).T @ matrices["REC2020_TO_SRGB"].T, 0)


def stored(painting):
    """The painting's light as file colours, and how much brighter it is than the file."""
    light = before_the_look(painting)
    scale = float(np.percentile(light.max(axis=2), BRIGHTEST))
    return shown(np.clip(light / scale, 0, 1)) * 255, scale


def smooth(low, high, x):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def picture(name):
    return np.asarray(Image.open(os.path.join(REFERENCES, name)).convert("RGB"), dtype=np.float64)


def stretch(art, wide, part):
    """One stretch of the painting laid over the whole circle: its colours, and how much of each column it fills."""
    first, last, bearing = part
    tall, across = art.shape[:2]
    columns = np.arange(wide) * FULL_TURN / wide
    along = (columns - bearing) % FULL_TURN
    span = (last - first) * across / PER_DEGREE
    rows = UPRIGHT - (np.arange(wide // 4) + 0.5) * FULL_TURN / wide
    x = np.clip(first * across + along * PER_DEGREE, 0, across - 1.001)
    y = np.clip(tall - 1 - (rows - HORIZON_AT) * PER_DEGREE, 0, tall - 1.001)
    x0, y0 = x.astype(int), y.astype(int)
    fx, fy = (x - x0)[None, :, None], (y - y0)[:, None, None]
    top = art[y0][:, x0] * (1 - fx) + art[y0][:, np.minimum(x0 + 1, across - 1)] * fx
    low = art[y0 + 1][:, x0] * (1 - fx) + art[y0 + 1][:, np.minimum(x0 + 1, across - 1)] * fx
    weight = np.where(along < span, smooth(0, FADE, along) * smooth(0, FADE, span - along), 0)
    return top * (1 - fy) + low * fy, weight[None, :, None]


def sky():
    """The full circle, without a seam: every stretch fades into the next."""
    art, wide = picture("N11-sky.png"), SKY["wide"]
    parts = [stretch(art, wide, part) for part in STRETCHES]
    total = sum(weight for _, weight in parts)
    if total.min() <= 0:
        raise ValueError("the stretches of sky leave a gap")
    round_ = sum(colours * weight for colours, weight in parts) / total
    blue = np.percentile(art[:60].reshape(-1, 3), 35, axis=0)
    rows = UPRIGHT - (np.arange(wide // 4) + 0.5) * FULL_TURN / wide
    calm = smooth(*CALM, rows)[:, None, None]
    low = rows < HORIZON_AT + 0.5
    round_[low] = round_[~low][-8:].mean(axis=(0, 1))
    return round_ * (1 - calm) + blue * calm


def neighbours(mask):
    """The mask grown by one pixel up, down, left and right."""
    grown = mask.copy()
    grown[1:] |= mask[:-1]
    grown[:-1] |= mask[1:]
    grown[:, 1:] |= mask[:, :-1]
    grown[:, :-1] |= mask[:, 1:]
    return grown


def mountains(art, sky):
    """The pale blue mountains: all of that colour that hangs together with the sky. Nearer strips must not carry them, or they stand before darker hills."""
    pale = (art.min(axis=2) > PALE) & (art[..., 2] - art[..., 0] > BLUISH)
    reached = sky.copy()
    while True:
        grown = neighbours(neighbours(reached)) & (pale | sky)
        grown |= reached
        if (grown == reached).all():
            break
        reached = grown
    # Two hills behind are nearly as pale: nothing is cut under their ridge, and no speck is left over it.
    foot = np.interp(np.arange(art.shape[1]), *zip(*FOOT))
    rows = np.arange(art.shape[0])[:, None]
    behind = np.zeros(art.shape[1], dtype=bool)
    for first, last in PALE_HILLS:
        behind[first:last] = True
    return sky | (reached & (rows < foot)) | (behind & (rows < foot - 5))


def open_sky(apart):
    """The plain sky: all of it that hangs together with the top edge, and what shows between the temple's pillars and trees."""
    pale = apart < PLAIN
    reached = np.zeros_like(pale)
    reached[0] = pale[0]
    (top, bottom), (left, right) = TEMPLE
    reached[top:bottom, left:right] |= apart[top:bottom, left:right] < PLAIN
    while True:
        grown = neighbours(reached) & pale
        if (grown == reached).all():
            return reached
        reached = grown


def hills():
    """The hills as colours and cover. Under the cut the colour runs on, so no pale line is left along the ridge."""
    art = picture("N12-hills.png")
    plain = np.median(art[:HILLS["top"] - 20].reshape(-1, 3), axis=0)
    apart = np.abs(art - plain).max(axis=2)
    sky_only = open_sky(apart)
    near = cut(art, apart, mountains(art, sky_only))[HILLS["top"]:HILLS["bottom"]]
    far = cut(art, apart, sky_only)[slice(*HILLS["ridge"])]
    return np.vstack([near, far])


def cut(art, apart, gone):
    beside = neighbours(neighbours(gone)) & ~gone
    cover = np.where(gone, 0.0, np.where(beside, smooth(*EDGE, apart), 1.0))
    sure = ~neighbours(neighbours(neighbours(gone)))
    return np.dstack([spread(art, sure), cover * 255])


def spread(art, sure):
    """The colours that surely are hills, carried over the edge into the cut-away sky."""
    result, filled = art * sure[..., None], sure.astype(float)
    for _ in range(24):
        total = sum(np.roll(filled, step, axis) for axis in (0, 1) for step in (-1, 1))
        near = sum(np.roll(result, step, axis) for axis in (0, 1) for step in (-1, 1))
        new = (filled == 0) & (total > 0)
        result[new] = near[new] / total[new][:, None]
        filled[new] = 1
    result[filled == 0] = np.median(art[sure], axis=0)
    return result


def save(pixels, name, wide, quality):
    image = Image.fromarray(np.clip(pixels + 0.5, 0, 255).astype(np.uint8))
    if image.width != wide:
        image = image.resize((wide, round(image.height * wide / image.width)), Image.LANCZOS)
    path = os.path.join(OUT, name)
    image.save(path, "WEBP", quality=quality, method=6, exact=True)
    print(f"square_backdrop {name} {image.size[0]}x{image.size[1]} bytes={os.path.getsize(path)}")


def main():
    os.makedirs(OUT, exist_ok=True)
    whole, sky_scale = stored(sky())
    ridge = hills()
    colours, hills_scale = stored(ridge[..., :3])
    ridge = np.dstack([colours, ridge[..., 3]])
    with open(os.path.join(OUT, "backdrop.json"), "w", encoding="utf-8") as file:
        file.write(json.dumps({"sky": round(sky_scale, 4), "hills": round(hills_scale, 4)}) + "\n")
    save(whole, "sky.webp", SKY["wide"], SKY["quality"])
    save(whole, "sky_light.webp", SKY["light"], SKY["light_quality"])
    soft = np.asarray(Image.fromarray(whole.astype(np.uint8)).filter(ImageFilter.GaussianBlur(12)), dtype=np.float64)
    save(soft, "sky_first.webp", SKY["first"], 80)
    save(ridge, "hills.webp", HILLS["wide"], HILLS["quality"])
    save(ridge, "hills_light.webp", HILLS["light"], HILLS["light_quality"])


if __name__ == "__main__":
    main()
