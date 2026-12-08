"""Images for bestofriendo.com (website/), made from the app's own brand art so the site and the app match.

  python scripts/website-assets.py

Writes website/img/: the wordmark, the app icon at the sizes browsers ask for, the hero's grainy wash (the Up Next
widget's black-and-white wash) and a 1200x630 share card.
"""
import os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "website", "img")
BG = (11, 11, 13)


def src(*parts):
    return os.path.join(ROOT, "assets", *parts)


def fit_width(image, width):
    return image.resize((width, round(image.height * width / image.width)), Image.LANCZOS)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    wordmark = Image.open(src("brand", "wordmark.png")).convert("RGBA")
    fit_width(wordmark, 720).save(os.path.join(OUT, "wordmark.png"), optimize=True)

    mark = Image.open(src("brand", "mark.png")).convert("RGBA")
    for width in (88, 440):
        fit_width(mark, width).save(os.path.join(OUT, f"mark-{width}.png"), optimize=True)

    icon = Image.open(src("brand", "icon.png")).convert("RGBA")
    for size in (32, 180, 192, 512):
        icon.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, f"icon-{size}.png"), optimize=True)

    wash = Image.open(src("widget", "up-next-wash.jpg")).convert("RGB")
    wash.save(os.path.join(OUT, "wash.jpg"), quality=82, optimize=True, progressive=True)

    card = Image.new("RGB", (1200, 630), BG)
    card.paste(wash.resize((1200, round(wash.height * 1200 / wash.width)), Image.LANCZOS).crop((0, 0, 1200, 630)), (0, 0))
    mark = fit_width(wordmark, 760)
    card.paste(mark, ((1200 - mark.width) // 2, (630 - mark.height) // 2), mark)
    card.save(os.path.join(OUT, "share.jpg"), quality=85, optimize=True, progressive=True)

    for name in sorted(os.listdir(OUT)):
        print(f"{name:16} {os.path.getsize(os.path.join(OUT, name)) // 1024:5} KB")
