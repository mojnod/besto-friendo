"""The Up Next widget's background: the Besto Type card's grainy light wash (assets/wash, drawn by
scripts/type-wash.py), coloured and flattened onto the widget's dark base. Android widgets cannot tint images at run
time the way the card does, so the colours are baked in here.

  python scripts/widget-wash.py
"""
import os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = (17, 18, 20)
FIRST, SECOND = (236, 236, 238), (120, 120, 126)  # black and white: a bright band over a dimmer grey one


def lift(rgb, amount):
    return tuple(round(c + (255 - c) * amount) for c in rgb)


def layer(canvas, mask_name, rgb, opacity):
    mask = Image.open(os.path.join(ROOT, "assets", "wash", mask_name)).convert("RGBA").getchannel("A")
    if mask.getextrema() == (255, 255):  # a palette mask without alpha: its brightness is the light
        mask = Image.open(os.path.join(ROOT, "assets", "wash", mask_name)).convert("L")
    alpha = mask.point(lambda a: round(a * opacity))
    colour = Image.new("RGBA", canvas.size, rgb + (255,))
    canvas.paste(colour, (0, 0), alpha)


if __name__ == "__main__":
    first = Image.open(os.path.join(ROOT, "assets", "wash", "band.png"))
    canvas = Image.new("RGBA", first.size, BASE + (255,))
    layer(canvas, "band-2.png", SECOND, 0.8)
    layer(canvas, "band.png", FIRST, 0.7)
    layer(canvas, "core.png", (255, 255, 255), 0.3)
    out = os.path.join(ROOT, "assets", "widget", "up-next-wash.jpg")
    canvas.convert("RGB").save(out, quality=90)
    print("wrote", out, os.path.getsize(out) // 1024, "KB")
