"""Draw the recap share cards' wash: the Besto Type card's sweep of grainy light, reshaped for a story and a post.

The Besto Type card's wash (scripts/type-wash.py) is landscape; cropping it to a 9:16 story would blow the grain up
and cut the arc off. This draws the same kind of light (a broad arc with a sharp lit edge, a long spill and a bright
ridge, shifting from one colour into another along its length) at the cards' own shapes. The card tints it with the
member's Besto Type colours at run time (`tintColor`), the strongest family first:
  assets/recap-wash/band-<shape>.webp    the arc's first stretch, tinted with the strongest family's colour
  assets/recap-wash/band-2-<shape>.webp  the rest of the arc and a faint swell opposite, tinted with the second's
  assets/recap-wash/core-<shape>.webp    the bright ridge, tinted with a near-white version of the first colour
Grain is baked into the alpha, so it is strongest where the light is and fades out with it.

  python scripts/recap-wash.py [--preview out.png]
"""
import argparse
import os

import numpy as np
from PIL import Image

WIDTH = 720  # about 335 dp wide on screen
# Each shape: its height, and the circle whose arc is the light (centre and radius in widths). The story's arc runs
# up from the bottom right and across the lower half; the post's runs up the right side. Both leave the top left,
# where the period and the headline sit, mostly dark.
SHAPES = {
    "story": (1280, (-0.55, 2.35), 1.55),
    "square": (720, (-0.35, 1.45), 1.2),
}
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "recap-wash")


def fields(height, centre, radius, seed=11):
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:height, 0:WIDTH].astype(np.float32)
    u, v = x / WIDTH, y / WIDTH
    tall = height / WIDTH

    # Slow waves bend the plane so the band flows rather than tracing a ruled arc (as on the Besto Type card).
    wu = u + 0.05 * np.sin(v * 3.1 + 0.7) + 0.03 * np.sin(v * 7.3 + u * 2.0)
    wv = v + 0.06 * np.sin(u * 2.6 + 1.9) + 0.025 * np.sin(u * 6.1 - v * 3.0)
    d = np.hypot(wu - centre[0], wv - centre[1]) - radius  # < 0 inside the circle, > 0 outside

    band = np.exp(-(d / np.where(d > 0, 0.28, 0.10)) ** 2)
    core = np.exp(-((d + 0.015) / np.where(d > -0.015, 0.07, 0.032)) ** 2)
    # A fainter swell high on the right, so the card is not lit from one side only.
    d2 = np.hypot(wu - 1.15, wv + 0.1) - 0.5
    swell = 0.4 * np.exp(-(d2 / np.where(d2 > 0, 0.24, 0.11)) ** 2)

    # Brightest towards the right, dimming as the arc reaches the left edge.
    along = np.clip(0.3 + 0.8 * u + 0.15 * (v / tall), 0, 1.1)
    band *= along
    core *= along ** 1.6

    # Cross-fade along the arc: the first colour holds the right, the second takes over towards the left.
    t = np.clip((u - 0.2) / 0.6, 0, 1)
    t = t * t * (3 - 2 * t)
    first = band * t
    second = np.maximum(band * (1 - t), swell)

    def grain(img, amount):
        noise = rng.standard_normal(img.shape).astype(np.float32)
        return np.clip(img + noise * amount * (0.06 + np.sqrt(np.clip(img, 0, 1))), 0, 1)

    return grain(first, 0.2), grain(second, 0.2), grain(core, 0.22)


LEVELS = 24


def save(mask, name):
    index = np.round(mask * (LEVELS - 1)).astype(np.uint8)
    img = Image.fromarray(index, "P")
    img.putpalette([255, 255, 255] * LEVELS)
    alphas = bytes(round(i / (LEVELS - 1) * 255) for i in range(LEVELS))
    img.info["transparency"] = alphas
    img.convert("RGBA").save(os.path.join(OUT, name), lossless=True, method=6)


# The four Besto Type family colours, in pairs; opacities as in recap-story-card.tsx.
PAIRS = [("#6E9BF5", "#5FC97A"), ("#E86FA3", "#6E9BF5"), ("#F08E3E", "#E86FA3"), ("#5FC97A", "#F08E3E")]


def composite(masks, pair):
    first, second, core = masks
    base = np.array([0x0B, 0x0B, 0x0D], np.float32) / 255
    rgb = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255
    col, col2 = rgb(pair[0]), rgb(pair[1])
    img = np.broadcast_to(base, first.shape + (3,)).copy()
    for mask, colour, opacity in ((second, col2, 0.6), (first, col, 0.6), (core, col + (1 - col) * 0.75, 0.28)):
        m = mask[..., None] * opacity
        img = img * (1 - m) + colour * m
    return (img * 255).astype(np.uint8)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--preview")
    args = parser.parse_args()
    os.makedirs(OUT, exist_ok=True)
    for old in os.listdir(OUT):
        os.remove(os.path.join(OUT, old))
    made = {}
    for shape, (height, centre, radius) in SHAPES.items():
        masks = fields(height, centre, radius)
        made[shape] = masks
        for name, mask in zip(("band", "band-2", "core"), masks):
            save(mask, f"{name}-{shape}.webp")
    if args.preview:
        story = np.concatenate([composite(made["story"], p) for p in PAIRS], 1)
        square = np.concatenate([composite(made["square"], p) for p in PAIRS], 1)
        pad = np.zeros((40, story.shape[1], 3), np.uint8)
        sheet = np.concatenate([story, pad, square], 0)
        Image.fromarray(sheet).resize((sheet.shape[1] // 3, sheet.shape[0] // 3)).save(args.preview)
