"""Besto Friendo's brand images, all drawn from two sources:

  - assets/brand/source/mark-mask.png: the clasped-hands mark, traced at high resolution from the brand board
    (black = mark; the gaps between the fingers are part of the drawing and stay open);
  - scripts/brand_wordmark.py: "besto friendo" in the brand's own rounded letterforms.

Writes the app icon, adaptive icon, splash, notification and favicon images to assets/brand, the in-app white masks
(mark.png and wordmark.png, tinted at run time), and the six launcher icons people can pick in Settings → Appearance
(logo or wordmark, each dark, white or red) to assets/app-icons. Run: python scripts/brand-art.py
"""
import os, sys
from PIL import Image, ImageDraw, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
from brand_wordmark import render as render_words  # noqa: E402

INK, PAPER, RED = (11, 11, 13), (255, 255, 255), (200, 16, 46)
INK_HEX, PAPER_HEX, RED_HEX = "#0B0B0D", "#FFFFFF", "#C8102E"  # Akira Red

def out(*parts):
    path = os.path.join(ROOT, *parts)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    return path

def mark_alpha() -> Image.Image:
    """The mark as an alpha mask (255 = mark), trimmed to its edges."""
    source = Image.open(os.path.join(ROOT, "assets", "brand", "source", "mark-mask.png")).convert("L")
    return source.crop(source.getbbox())

def words_alpha(stacked: bool) -> Image.Image:
    """The wordmark as an alpha mask: one line, or "besto" over "friendo" for a square icon."""
    if not stacked:
        return render_words("besto friendo", 12)
    top, bottom = render_words("besto", 12), render_words("friendo", 12)
    gap = int(top.height * 0.16)
    block = Image.new("L", (max(top.width, bottom.width), top.height + gap + bottom.height), 0)
    block.paste(top, ((block.width - top.width) // 2, 0))
    block.paste(bottom, ((block.width - bottom.width) // 2, top.height + gap))
    return block

def fit(alpha: Image.Image, box: int) -> Image.Image:
    """Scales a mask to fit inside a square of `box` pixels, keeping its shape."""
    scale = box / max(alpha.width, alpha.height)
    return alpha.resize((max(1, round(alpha.width * scale)), max(1, round(alpha.height * scale))), Image.LANCZOS)

def compose(size: int, alpha: Image.Image, art_box: int, colour, background=None, radius: float = 0) -> Image.Image:
    """A `size` square: optional background (rounded by `radius` of the size), the art centred in `art_box`."""
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    if background is not None:
        plate = Image.new("L", (size, size), 0)
        ImageDraw.Draw(plate).rounded_rectangle((0, 0, size - 1, size - 1), radius=round(size * radius), fill=255)
        canvas.paste(background + (255,), (0, 0), plate)
    art = fit(alpha, art_box)
    layer = Image.new("RGBA", art.size, colour + (255,))
    canvas.paste(layer, ((size - art.width) // 2, (size - art.height) // 2), art)
    return canvas

def white_mask(alpha: Image.Image, width: int) -> Image.Image:
    """White art on transparent, `width` wide: for tinting in the app."""
    art = alpha.resize((width, round(alpha.height * width / alpha.width)), Image.LANCZOS)
    image = Image.new("RGBA", art.size, PAPER + (0,))
    image.putalpha(art)
    return image

# Android launcher densities: legacy icons are 48 dp, adaptive layers 108 dp with the middle 66 dp always shown.
DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}

# The icons people can pick. "default" is app.json's own icon (the dark logo); the others become launcher aliases
# (plugins/with-app-icon-choices.js). Ids are part of installed apps: add new ones, never rename.
CHOICES = [
    ("logo_white", "logo", INK, PAPER, PAPER_HEX),
    ("logo_red", "logo", PAPER, RED, RED_HEX),
    ("wordmark_dark", "wordmark", PAPER, INK, INK_HEX),
    ("wordmark_white", "wordmark", INK, PAPER, PAPER_HEX),
    ("wordmark_red", "wordmark", PAPER, RED, RED_HEX),
]
# How much of the 108 dp adaptive canvas the art may take, and of a legacy icon. The launcher shows the middle 66 dp,
# cropped to a circle on most phones, so the logo uses about two-thirds of that circle and keeps clear of its edge.
ADAPTIVE_ART = {"logo": 0.40, "wordmark": 0.56}
LEGACY_ART = {"logo": 0.56, "wordmark": 0.72}

def launcher_set(name: str, art: Image.Image, kind: str, ink, background):
    for folder, density in DENSITIES.items():
        legacy, layer = round(48 * density), round(108 * density)
        base = out("assets", "app-icons", "android", "res", f"mipmap-{folder}", f"ic_launcher_{name}")
        compose(legacy, art, round(legacy * LEGACY_ART[kind]), ink, background, 0.22).save(base + ".png")
        compose(layer, art, round(layer * ADAPTIVE_ART[kind]), ink).save(base + "_foreground.png")
        compose(layer, art, round(layer * ADAPTIVE_ART[kind]), PAPER).save(base + "_monochrome.png")
    compose(192, art, round(192 * LEGACY_ART[kind]), ink, background, 0.22).save(out("assets", "app-icons", f"preview-{name.replace('_', '-')}.png"))

if __name__ == "__main__":
    mark, line, stacked = mark_alpha(), words_alpha(False), words_alpha(True)
    # App icon (dark logo), adaptive layers, splash, notification and favicon.
    compose(1024, mark, 560, PAPER, INK).save(out("assets", "brand", "icon.png"))
    compose(1024, mark, 410, PAPER).save(out("assets", "brand", "adaptive-foreground.png"))
    compose(1024, mark, 410, PAPER).save(out("assets", "brand", "adaptive-monochrome.png"))
    compose(576, mark, 520, PAPER).save(out("assets", "brand", "splash-mark.png"))
    compose(96, mark, 86, PAPER).save(out("assets", "brand", "notification-icon.png"))
    compose(48, mark, 38, PAPER, INK, 0.2).save(out("assets", "brand", "favicon.png"))
    # White masks the app tints with the theme's logo colour.
    white_mask(mark, 512).save(out("assets", "brand", "mark.png"))
    white_mask(line, 1200).save(out("assets", "brand", "wordmark.png"))
    white_mask(stacked, 900).save(out("assets", "brand", "wordmark-stacked.png"))
    # The picker's previews, starting with the default.
    compose(192, mark, round(192 * LEGACY_ART["logo"]), PAPER, INK, 0.22).save(out("assets", "app-icons", "preview-default.png"))
    for name, kind, ink, background, _ in CHOICES:
        launcher_set(name, mark if kind == "logo" else stacked, kind, ink, background)
    print("wrote assets/brand and assets/app-icons")
