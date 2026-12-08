"""Draw the Besto Type card's light wash: a sweeping band of light with heavy grain, as two alpha masks.

The card tints them at run time (`tintColor`), so one set of files serves every pair of colours:
  assets/wash/band.png    the upper half of the sweep, tinted with the strongest archetype's family colour
  assets/wash/band-2.png  the lower half and the far swell, tinted with the second archetype's colour; the two
                          halves cross-fade along the arc, so the light shifts from one colour into the other
  assets/wash/core.png    the bright ridge inside it, tinted with a near-white version of the first colour

The grain is baked into the alpha rather than laid over the top, so it is strongest where the light is and fades
out with it, the way it does in a printed or film gradient. The masks are drawn at the card's pixel size on a 3x
phone so the grain lands one speck per pixel; scaled up, it would go soft.

  python scripts/type-wash.py [--preview out.png]
"""
import argparse
import os

import numpy as np
from PIL import Image

W, H = 1110, 720  # about 370 x 240 dp at 3x; the card crops it with `cover`
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "wash")


def fields(seed=11):
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    u, v = x / H, y / H  # square units, u runs 0 .. 1.54

    # Bend the plane with slow waves so the band flows instead of tracing a ruled arc.
    wu = u + 0.06 * np.sin(v * 3.1 + 0.7) + 0.035 * np.sin(v * 7.3 + u * 2.0)
    wv = v + 0.07 * np.sin(u * 2.6 + 1.9) + 0.03 * np.sin(u * 6.1 - v * 3.0)

    # Distance from a large circle whose arc sweeps from the bottom left up across the top right.
    cx, cy, r = 1.75, 1.55, 1.18
    d = np.hypot(wu - cx, wv - cy) - r  # < 0 inside the circle, > 0 outside

    # Light falls off softly outward and sharply inward, which gives the band a lit edge and a long spill.
    width = np.where(d > 0, 0.30, 0.11)
    band = np.exp(-(d / width) ** 2)
    core = np.exp(-((d + 0.015) / np.where(d > -0.015, 0.075, 0.035)) ** 2)

    # A second, fainter swell in the opposite corner, so the card is not lit from one side only.
    d2 = np.hypot(wu + 0.25, wv - 1.35) - 0.62
    swell = 0.38 * np.exp(-(d2 / np.where(d2 > 0, 0.26, 0.12)) ** 2)

    # Brightest towards the top right, dimming as the arc comes down the left side.
    along = np.clip(0.35 + 0.65 * (u / 1.54) + 0.25 * (1 - v), 0, 1.1)
    band *= along
    swell *= along
    core *= along ** 1.6

    # Cross-fade along the arc: the first colour holds the top right, the second takes over as the arc comes down.
    t = np.clip((u / 1.54 - v * 0.55 - 0.05) / 0.55, 0, 1)
    t = t * t * (3 - 2 * t)
    first = band * t
    second = np.maximum(band * (1 - t), swell)

    def grain(img, amount):
        noise = rng.standard_normal(img.shape).astype(np.float32)
        # Grain scales with the light, with a floor so the dark parts are not perfectly clean either.
        g = img + noise * amount * (0.06 + np.sqrt(np.clip(img, 0, 1)))
        return np.clip(g, 0, 1)

    return grain(first, 0.20), grain(second, 0.20), grain(core, 0.22)


LEVELS = 24  # the grain already dithers between steps, so 24 alpha levels look smooth and the files shrink by half


def save(mask, name):
    # An indexed PNG: LEVELS entries, all white, each with its own transparency. A third the size of grey+alpha.
    index = np.round(mask * (LEVELS - 1)).astype(np.uint8)
    img = Image.fromarray(index, "P")
    img.putpalette([255, 255, 255] * LEVELS)
    alphas = bytes(round(i / (LEVELS - 1) * 255) for i in range(LEVELS))
    img.save(os.path.join(OUT, name), optimize=True, transparency=alphas)


def preview(first, second, core, path):
    """Pairs of family colours over the card's dark fill, composited the way the card does it."""
    pairs = [("#6E9BF5", "#5FC97A"), ("#E86FA3", "#6E9BF5"), ("#F08E3E", "#E86FA3"), ("#5FC97A", "#F08E3E")]
    base = np.array([0x15, 0x15, 0x18], np.float32) / 255
    rgb = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255
    tiles = []
    for one, two in pairs:
        col, col2 = rgb(one), rgb(two)
        light = col + (1 - col) * 0.75
        img = base
        for mask, colour, opacity in ((second, col2, 0.5), (first, col, 0.5), (core, light, 0.22)):
            a = mask[..., None] * opacity
            img = img * (1 - a) + colour * a
        tiles.append((img * 255).astype(np.uint8))
    top = np.concatenate(tiles[:2], 1)
    bottom = np.concatenate(tiles[2:], 1)
    Image.fromarray(np.concatenate([top, bottom], 0)).resize((W, H)).save(path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--preview")
    args = parser.parse_args()
    os.makedirs(OUT, exist_ok=True)
    first, second, core = fields()
    save(first, "band.png")
    save(second, "band-2.png")
    save(core, "core.png")
    if args.preview:
        preview(first, second, core, args.preview)
