"""Builds the "besto friendo" wordmark from rounded geometric letterforms (b, e, n set the style; s, t, o, f, r, i, d
drawn to match: same x-height 49.5-121, ascender 26.5, ~24-unit stems, tight 3.5-unit spacing). The b has
a plain round counter. Output: a white-on-transparent mask PNG, to be tinted dark, white or red."""
import math, re, sys
from PIL import Image, ImageChops, ImageDraw

def flatten(d, steps=24):
    """Absolute M/L/H/V/C/Q/Z path -> list of polygons (lists of points)."""
    toks = re.findall(r"[MLHVCQZ]|-?\d*\.?\d+", d)
    polys, cur, pos, i, cmd = [], [], (0.0, 0.0), 0, None
    def num():
        nonlocal i
        v = float(toks[i]); i += 1; return v
    while i < len(toks):
        if re.match(r"[A-Z]", toks[i]): cmd = toks[i]; i += 1
        if cmd == "M":
            if cur: polys.append(cur)
            pos = (num(), num()); cur = [pos]; cmd = "L"
        elif cmd == "L": pos = (num(), num()); cur.append(pos)
        elif cmd == "H": pos = (num(), pos[1]); cur.append(pos)
        elif cmd == "V": pos = (pos[0], num()); cur.append(pos)
        elif cmd == "C":
            p1, p2, p3 = (num(), num()), (num(), num()), (num(), num())
            p0 = pos
            for k in range(1, steps + 1):
                t = k / steps; u = 1 - t
                cur.append((u**3*p0[0]+3*u*u*t*p1[0]+3*u*t*t*p2[0]+t**3*p3[0], u**3*p0[1]+3*u*u*t*p1[1]+3*u*t*t*p2[1]+t**3*p3[1]))
            pos = p3
        elif cmd == "Q":
            p1, p2 = (num(), num()), (num(), num()); p0 = pos
            for k in range(1, steps + 1):
                t = k / steps; u = 1 - t
                cur.append((u*u*p0[0]+2*u*t*p1[0]+t*t*p2[0], u*u*p0[1]+2*u*t*p1[1]+t*t*p2[1]))
            pos = p2
        elif cmd == "Z":
            if cur: polys.append(cur); cur = []
    if cur: polys.append(cur)
    return polys

def ellipse(cx, cy, rx, ry, n=96):
    return [(cx + rx * math.cos(2 * math.pi * k / n), cy + ry * math.sin(2 * math.pi * k / n)) for k in range(n)]

def s_outline(width=62, top=49.5, bottom=123, thick=23.5, thin=18.5, start=22, end=-158, steps=160):
    """The s: two elliptical lobes drawn as one stroke that is `thick` where it runs up and down and `thin` across the
    top, middle and bottom (as the e's horizontals are thinner than its sides), ending in cuts square to the
    stroke, which come out diagonal like the e's tail. Returned as small quads so tight curves always fill cleanly."""
    rx = (width - thick) / 2
    middle = (top + bottom) / 2
    ry = (middle - (top + thin / 2)) / 2
    upper, lower = (width / 2, top + thin / 2 + ry), (width / 2, bottom - thin / 2 - ry)
    points = []
    for k in range(steps + 1):  # upper lobe: from the top-right terminal, over the top and down the left to the middle
        angle = math.radians(start + (270 - start) * k / steps)
        points.append((upper[0] + rx * math.cos(angle), upper[1] - ry * math.sin(angle), -rx * math.sin(angle), -ry * math.cos(angle)))
    for k in range(1, steps + 1):  # lower lobe: from the middle, down the right and along the bottom to the terminal
        angle = math.radians(90 + (end - 90) * k / steps)
        points.append((lower[0] + rx * math.cos(angle), lower[1] - ry * math.sin(angle), rx * math.sin(angle), ry * math.cos(angle)))
    edges = []
    for x, y, dx, dy in points:
        length = math.hypot(dx, dy) or 1
        tx, ty = dx / length, dy / length
        half = (thin + (thick - thin) * abs(ty)) / 2
        edges.append(((x - ty * half, y + tx * half), (x + ty * half, y - tx * half)))
    return [[a0, a1, b1, b0] for (a0, b0), (a1, b1) in zip(edges, edges[1:])]

B_OUT = "M0 26.5H25V52C28 50.4 31.5 49.5 35 49.5C54.7 49.5 70.5 65.5 70.5 85.3C70.5 105.1 54.7 121 35 121C31.5 121 28 120.5 25 119.4V121H0V26.5Z"
E = "M34.5 49.5C14.2 49.5 0 64.8 0 86.2C0 108.2 15.7 123 37.9 123C51.8 123 62.4 116.4 67.3 104.8L46.2 96.2C44.2 100.7 40.9 102.8 36.6 102.8C29.7 102.8 24.7 99.2 22.6 92.7H67.3C67.8 89.9 68 87.3 68 84.9C68 64.6 54.8 49.5 34.5 49.5Z"
E_HOLE = "M22.7 79.6C24.6 73.3 28.6 69.8 34.4 69.8C40.4 69.8 44.4 73.3 45.9 79.6H22.7Z"
N = "M0 121V84C0 62.2 12.5 49.5 32.5 49.5C53 49.5 66 62.4 66 84V121H41V85C41 76.5 38.2 72 32.5 72C26.7 72 24 76.5 24 85V121H0Z"
R = "M0 121V84C0 62.2 12.5 49.5 32.5 49.5H44V72H32.5C26.7 72 24 76.5 24 85V121H0Z"
T = ["M9 31H33V121H9Z", "M0 51.5H44V72H0Z"]
F = ["M9 121V54C9 37 19 26.5 37 26.5H46V48H39C35 48 33 50.5 33 55V121H9Z", "M0 51.5H42V72H0Z"]

def mirror(polys, width):
    return [[(width - x, y) for x, y in p] for p in polys]

# Each glyph: (advance width, [(polygons, "add"|"cut")])
b = (70.5, [(flatten(B_OUT), "add"), ([ellipse(35, 85.3, 12.5, 13)], "cut")])
GLYPHS = {
    "b": b,
    "d": (70.5, [(mirror(flatten(B_OUT), 70.5), "add"), ([ellipse(35.5, 85.3, 12.5, 13)], "cut")]),
    "e": (68, [(flatten(E), "add"), (flatten(E_HOLE), "cut")]),
    "n": (66, [(flatten(N), "add")]),
    "r": (44, [(flatten(R), "add")]),
    "o": (68, [([ellipse(34, 86.25, 34, 36.75)], "add"), ([ellipse(34, 86.25, 12, 13.5)], "cut")]),
    "i": (24, [(flatten("M0 51.5H24V121H0Z"), "add"), ([ellipse(12, 37.5, 11.5, 11.5)], "add")]),
    "t": (44, [(sum((flatten(p) for p in T), []), "add")]),
    "f": (46, [(sum((flatten(p) for p in F), []), "add")]),
    "s": (62, [(s_outline(), "add")]),
}

def render(text, scale, gap=3.5, space=22):
    width = sum(GLYPHS[ch][0] if ch != " " else space for ch in text) + gap * (len(text) - 1)
    top, bottom = 24, 124
    W, H = int((width + 4) * scale), int((bottom - top) * scale)
    out = Image.new("L", (W, H), 0)
    x = 2.0
    for ch in text:
        if ch == " ":
            x += space + gap; continue
        adv, parts = GLYPHS[ch]
        glyph = Image.new("L", (W, H), 0)
        for polys, mode in parts:
            layer = Image.new("L", (W, H), 0)
            d = ImageDraw.Draw(layer)
            for p in polys:
                d.polygon([((px + x) * scale, (py - top) * scale) for px, py in p], fill=255)
            glyph = ImageChops.lighter(glyph, layer) if mode == "add" else ImageChops.subtract(glyph, layer)
        out = ImageChops.lighter(out, glyph)
        x += adv + gap
    return out.crop(out.getbbox())

if __name__ == "__main__":
    big = render("besto friendo", 12)
    final = big.resize((big.width // 3, big.height // 3), Image.LANCZOS)
    mask = Image.new("RGBA", final.size, (255, 255, 255, 0)); mask.putalpha(final)
    mask.save(sys.argv[1] if len(sys.argv) > 1 else "wordmark.png")
    preview = Image.new("RGB", (final.width // 3 + 40, final.height // 3 + 40), (255, 255, 255))
    small = final.resize((final.width // 3, final.height // 3), Image.LANCZOS)
    preview.paste((11, 11, 13), (20, 20), small)
    preview.save("wordmark-preview.png")
    print(final.size)
