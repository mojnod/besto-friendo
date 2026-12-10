"""
Builds the website's archetype pages: /archetypes/ (all twelve) and /archetypes/<id> (one each), plus a 1200x630
share picture per archetype. Names, families, colours and copy come from the app's own taxonomy
(src/data/besto-type/taxonomy.ts), so the site never says something the app does not. The anime picks and the longer
description are written here.

Run from the repo root after changing an archetype or its art:  python scripts/archetype-pages.py
"""
import html
import json
import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "website"
TAXONOMY = (ROOT / "src/data/besto-type/taxonomy.ts").read_text(encoding="utf-8")
STYLES_VERSION = re.search(r'styles\.css\?v=([^"]+)"', (SITE / "index.html").read_text(encoding="utf-8")).group(1)
SCRIPT_VERSION = re.search(r'site\.js\?v=([^"]+)"', (SITE / "index.html").read_text(encoding="utf-8")).group(1)
LASTMOD = "2026-12-09"


def parse(kind):
    rows = re.findall(r"\{ id: \"([a-z-]+)\", ([^\n]+?) \},?\n", TAXONOMY.split(f"export const {kind}")[1].split("];")[0] + "\n")
    out = []
    for ident, rest in rows:
        fields = dict(re.findall(r'(\w+): "((?:[^"\\]|\\.)*)"', rest))
        fields["id"] = ident
        out.append(fields)
    return out


FAMILIES = {f["id"]: f for f in parse("FAMILIES")}
ARCHETYPES = parse("ARCHETYPES")
assert len(FAMILIES) == 4 and len(ARCHETYPES) == 12, (len(FAMILIES), len(ARCHETYPES))

# What each type is like beyond the app's one-liner, and well-known anime that fit it.
EXTRA = {
    "mastermind": ("Masterminds watch with a notepad in their heads. The best episode is the one where a plan three arcs old finally snaps shut, and the best rival is one who is thinking just as far ahead.",
                   ["Death Note", "Code Geass", "Kaguya-sama: Love Is War", "The Promised Neverland", "Classroom of the Elite"]),
    "lorekeeper": ("Lorekeepers fall for the world first and the story second. They read the wiki, trace the family trees and notice when a throwaway line in episode two explains everything in season three.",
                   ["Attack on Titan", "Fullmetal Alchemist: Brotherhood", "Made in Abyss", "Legend of the Galactic Heroes", "Frieren: Beyond Journey's End"]),
    "philosopher": ("Philosophers want a story that argues with them. Symbolism, moral grey areas and endings that refuse to explain themselves are a feature, not a flaw.",
                    ["Neon Genesis Evangelion", "Psycho-Pass", "Mushishi", "Ghost in the Shell: Stand Alone Complex", "Vinland Saga"]),
    "empath": ("Empaths feel a show more than they follow it. A character's slow recovery, a quiet apology or a goodbye done right will stay with them longer than any plot twist.",
               ["Your Lie in April", "Violet Evergarden", "Clannad: After Story", "March Comes in Like a Lion", "A Silent Voice"]),
    "romantic": ("Romantics live for the moment two people finally understand each other. Chemistry, longing and the long road to a confession are the whole point.",
                 ["Fruits Basket", "Horimiya", "Toradora!", "Kimi ni Todoke", "Your Name."]),
    "comfort-seeker": ("Comfort Seekers watch to feel better. Low stakes, kind people, good food and a slow afternoon are exactly what they came for, and rewatching is half the fun.",
                       ["Laid-Back Camp", "Non Non Biyori", "Barakamon", "Natsume's Book of Friends", "Aria the Animation"]),
    "hypebeast": ("Hypebeasts want the moment the whole fandom loses its mind. Power-ups, rivalries and a fight animated so well it trends for a week.",
                  ["Jujutsu Kaisen", "Demon Slayer", "Haikyu!!", "My Hero Academia", "One-Punch Man"]),
    "dreamer": ("Dreamers watch to leave this world behind. New lands, strange magic and a long road ahead are their favourite kind of story.",
                ["Delicious in Dungeon", "Mushoku Tensei: Jobless Reincarnation", "Magi: The Labyrinth of Magic", "The Ancient Magus' Bride", "Spirited Away"]),
    "chaos-enjoyer": ("Chaos Enjoyers want to be surprised into laughing. Parody, nonsense and a show that breaks its own rules every episode are what they recommend to everyone.",
                      ["Gintama", "KonoSuba: God's Blessing on This Wonderful World!", "Nichijou", "The Disastrous Life of Saiki K.", "Pop Team Epic"]),
    "connoisseur": ("Connoisseurs watch with their eyes and ears open. They know the studio, the director and the composer, and a single beautifully drawn shot can make their week.",
                    ["Mob Psycho 100", "Sound! Euphonium", "Ping Pong the Animation", "Mononoke", "Blue Period"]),
    "thrill-seeker": ("Thrill Seekers want their heart rate up. Horror, survival and stories where nobody is safe keep them watching long past midnight.",
                      ["Parasyte: The Maxim", "Higurashi: When They Cry", "Another", "Tokyo Ghoul", "Chainsaw Man"]),
    "eccentric": ("Eccentrics collect the titles nobody else has heard of, and the ones nobody can explain. Surreal, experimental and proudly strange is where they feel at home.",
                  ["FLCL", "Serial Experiments Lain", "Paranoia Agent", "The Tatami Galaxy", "Kaiba"]),
}
assert set(EXTRA) == {a["id"] for a in ARCHETYPES}

DISCORD_ICON = '<svg viewBox="0 0 127.14 96.36" width="18" height="14" fill="currentColor" aria-hidden="true"><path d="M107.7 8.07A105.15 105.15 0 0 0 81.47 0a72.06 72.06 0 0 0-3.36 6.83 97.68 97.68 0 0 0-29.11 0A72.37 72.37 0 0 0 45.64 0a105.89 105.89 0 0 0-26.25 8.09C2.79 32.65-1.71 56.6.54 80.21a105.73 105.73 0 0 0 32.17 16.15 77.7 77.7 0 0 0 6.89-11.11 68.42 68.42 0 0 1-10.85-5.18c.91-.66 1.8-1.34 2.66-2a75.57 75.57 0 0 0 64.32 0c.87.71 1.76 1.39 2.66 2a68.68 68.68 0 0 1-10.87 5.19 77 77 0 0 0 6.89 11.1 105.25 105.25 0 0 0 32.19-16.14c2.64-27.38-4.51-51.11-18.9-72.15ZM42.45 65.69C36.18 65.69 31 60 31 53s5-12.74 11.43-12.74S54 46 53.89 53s-5.05 12.69-11.44 12.69Zm42.24 0C78.41 65.69 73.25 60 73.25 53s5-12.74 11.44-12.74S96.23 46 96.12 53s-5.04 12.69-11.43 12.69Z"/></svg>'
KOFI_ICON = '<svg viewBox="0 0 32 26" width="21" height="17" aria-hidden="true"><path d="M23.5 3.5H5.5a3.5 3.5 0 0 0-3.5 3.5v7.5a8.5 8.5 0 0 0 8.5 8.5h5a8.5 8.5 0 0 0 8.43-7.5h.57a5.5 5.5 0 0 0 0-11h-1Zm1 8.5h-.5V7h.5a2.5 2.5 0 0 1 0 5Z" fill="#fff" stroke="#1e1e1e" stroke-width="2.6" stroke-linejoin="round"/><path d="M13 18.4s-4.4-2.8-4.4-5.7a2.65 2.65 0 0 1 4.4-1.6 2.65 2.65 0 0 1 4.4 1.6c0 2.9-4.4 5.7-4.4 5.7Z" fill="#ff5e5b"/></svg><span>Ko-fi</span>'
MENU_ICON = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'

e = html.escape


def page(*, title, description, path, og_image, body, jsonld):
    url = f"https://bestofriendo.com{path}"
    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{e(title)}</title>
  <meta name="description" content="{e(description)}">
  <meta name="theme-color" content="#0b0b0d">
  <link rel="canonical" href="{url}">
  <link rel="icon" href="/img/icon-32.png" sizes="32x32" type="image/png">
  <link rel="apple-touch-icon" href="/img/icon-180.png">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Besto Friendo">
  <meta property="og:url" content="{url}">
  <meta property="og:title" content="{e(title)}">
  <meta property="og:description" content="{e(description)}">
  <meta property="og:image" content="https://bestofriendo.com{og_image}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{e(title)}">
  <meta name="twitter:description" content="{e(description)}">
  <meta name="twitter:image" content="https://bestofriendo.com{og_image}">
  <script type="application/ld+json">
{json.dumps(jsonld, indent=2, ensure_ascii=False)}
  </script>
  <link rel="preload" href="/fonts/bricolage-800.woff" as="font" type="font/woff" crossorigin>
  <link rel="stylesheet" href="/styles.css?v={STYLES_VERSION}">
</head>
<body>
  <!-- Generated by scripts/archetype-pages.py. Edit that, not this file. -->
  <header class="top">
    <div class="wrap">
      <a class="brand" href="/" aria-label="Besto Friendo home"><span class="mark-wrap"><img class="mark" src="/img/mark-88.png" alt="" width="88" height="75"></span><img class="word" src="/img/wordmark.png" alt="Besto Friendo" width="720" height="92"></a>
      <button class="menu-button" type="button" aria-label="Menu" aria-expanded="false" aria-controls="site-nav">{MENU_ICON}</button>
      <nav id="site-nav" aria-label="Site">
        <a href="/#features">Features</a>
        <a href="/archetypes/" aria-current="page">Archetypes</a>
        <a href="/#support">Support</a>
        <a href="/privacy">Privacy</a>
        <a class="nav-discord" href="https://discord.gg/v4PjpxPG97">Join Discord</a>
        <a class="nav-kofi" href="https://ko-fi.com/bestofriendoapp">Support on Ko-fi</a>
      </nav>
      <div class="header-actions">
        <a class="discord-icon" href="https://discord.gg/v4PjpxPG97" aria-label="Join Besto Friendo on Discord" title="Join Discord">{DISCORD_ICON}</a>
        <a class="kofi" href="https://ko-fi.com/bestofriendoapp" aria-label="Support Besto Friendo on Ko-fi" title="Support on Ko-fi">{KOFI_ICON}</a>
      </div>
    </div>
  </header>

  <main>
{body}
  </main>

  <footer>
    <div class="wrap">
      <span>Besto Friendo is an independent app, not affiliated with AniList.</span>
      <nav aria-label="Footer">
        <a href="/privacy">Privacy</a>
        <a href="https://discord.gg/v4PjpxPG97">Discord</a>
        <a href="https://github.com/mojnod/besto-friendo">GitHub</a>
        <a href="mailto:support@bestofriendo.com">support@bestofriendo.com</a>
      </nav>
    </div>
  </footer>

  <script src="/site.js?v={SCRIPT_VERSION}"></script>
</body>
</html>
"""


def crumbs(*items):
    return {"@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "name": name, "item": f"https://bestofriendo.com{path}"} for i, (name, path) in enumerate(items)]}


def render_cta(show_index_link=True):
    extra = '\n            <a class="button ghost" href="/archetypes/">See all twelve archetypes</a>' if show_index_link else ""
    return f"""      <section class="arch-cta">
        <div class="wrap">
          <h2>Find out which one you are</h2>
          <p class="section-lede">Besto Friendo reads your Besto Type from your AniList: what you watch and read, and how you rate it. You get a main type, a second one beside it and a taste chart across twelve themes, all worked out on your phone.</p>
          <p>Closed beta for Android: join the <a href="https://groups.google.com/g/bestofriendo">Google Group</a>, opt in on <a href="https://play.google.com/apps/testing/com.bestofriendo.app">Google Play Testing</a>, then install from <a href="https://play.google.com/store/apps/details?id=com.bestofriendo.app">Google Play</a>.</p>
          <div class="actions">
            <a class="button primary" href="https://groups.google.com/g/bestofriendo">Join Closed Beta</a>
            <a class="button ghost" href="https://discord.gg/v4PjpxPG97">Join Discord</a>{extra}
          </div>
        </div>
      </section>"""


def art_tag(a, cls, size):
    w, h = size
    return f'<img class="{cls}" src="/img/archetypes/large/{a["id"]}.webp" alt="{e(a["name"])}, the Besto Type character" width="{w}" height="{h}" decoding="async">'


def build():
    (SITE / "archetypes").mkdir(exist_ok=True)
    (SITE / "img/archetypes/large").mkdir(parents=True, exist_ok=True)
    (SITE / "img/archetypes/share").mkdir(parents=True, exist_ok=True)
    big = ImageFont.truetype(str(SITE / "fonts/bricolage-800.woff"), 76)
    mid = ImageFont.truetype(str(SITE / "fonts/bricolage-800.woff"), 34)
    small = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 30)

    sizes = {}
    for a in ARCHETYPES:
        art = Image.open(ROOT / f"assets/besto-type/{a['id']}-half.webp").convert("RGBA")
        art.save(SITE / f"img/archetypes/large/{a['id']}.webp", "WEBP", quality=86, method=6)
        sizes[a["id"]] = art.size

        # Share picture: the character on a soft glow in the family colour, the name on the left.
        fam = FAMILIES[a["family"]]
        col = tuple(int(fam["color"][i:i + 2], 16) for i in (1, 3, 5))
        card = Image.new("RGB", (1200, 630), (11, 11, 13))
        glow = Image.new("RGB", (1200, 630), col)
        mask = Image.new("L", (1200, 630), 0)
        ImageDraw.Draw(mask).ellipse((640, 120, 1260, 820), fill=120)
        card.paste(glow, (0, 0), mask.filter(ImageFilter.GaussianBlur(120)))
        fig = art.copy()
        fig.thumbnail((560, 600), Image.LANCZOS)
        card.paste(fig, (1200 - fig.width - 60, 630 - fig.height), fig)
        d = ImageDraw.Draw(card)
        d.text((70, 150), fam["name"].upper(), font=mid, fill=fam["color"])
        y = 200
        for line in ([a["name"]] if d.textlength(a["name"], font=big) < 600 else a["name"].split(" ", 1)):
            d.text((66, y), line, font=big, fill="#FFFFFF")
            y += 88
        words, line, lines = a["loves"].split(), "", []
        for w_ in words:
            if d.textlength(line + " " + w_, font=small) > 560 and line:
                lines.append(line)
                line = w_
            else:
                line = (line + " " + w_).strip()
        lines.append(line)
        for ln in lines[:3]:
            d.text((70, y + 20), ln, font=small, fill="#C9CBD2")
            y += 42
        d.text((70, 560), "bestofriendo.com", font=small, fill="#8E919A")
        card.save(SITE / f"img/archetypes/share/{a['id']}.jpg", quality=88, optimize=True)

    # One page per archetype.
    for a in ARCHETYPES:
        fam = FAMILIES[a["family"]]
        more, picks = EXTRA[a["id"]]
        siblings = [s for s in ARCHETYPES if s["family"] == a["family"] and s["id"] != a["id"]]
        path = f"/archetypes/{a['id']}"
        title = f"{a['name']} — Besto Type anime personality | Besto Friendo"
        description = f"{a['name']} is one of the twelve Besto Type anime personalities, in {fam['name']}. {a['blurb']} Loves: {a['loves'][0].lower() + a['loves'][1:]}"
        sib_html = "\n".join(
            f'            <a class="arch-sibling" href="/archetypes/{s["id"]}"><img src="/img/archetypes/{s["id"]}.webp" alt="" width="160" height="240" decoding="async"><span>{e(s["name"])}</span></a>'
            for s in siblings)
        picks_html = "\n".join(f"            <li>{e(p)}</li>" for p in picks)
        body = f"""    <div class="arch-hero fam-{a['family']}">
      <div class="wrap">
        <div class="arch-copy">
          <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/archetypes/">Archetypes</a></nav>
          <p class="arch-family">{e(fam['name'])}</p>
          <h1>{e(a['name'])}</h1>
          <p class="lede">{e(a['blurb'])}</p>
        </div>
        {art_tag(a, 'arch-art', sizes[a['id']])}
      </div>
    </div>

    <section class="arch-body fam-{a['family']}">
      <div class="wrap">
        <div class="arch-grid">
          <div>
            <h2>What {e(a['name'])} loves</h2>
            <p>{e(a['loves'])}</p>
            <p>{e(more)}</p>
          </div>
          <div class="arch-picks">
            <h2>Anime a {e(a['short'])} tends to love</h2>
            <ul>
{picks_html}
            </ul>
          </div>
        </div>
        <h2 class="arch-sib-title">Also in {e(fam['name'])}</h2>
        <p class="section-lede">{e(fam['tagline'])}.</p>
        <div class="arch-siblings">
{sib_html}
        </div>
      </div>
    </section>

{render_cta(True)}"""
        jsonld = {"@context": "https://schema.org", "@graph": [
            {"@type": "WebPage", "@id": f"https://bestofriendo.com{path}", "url": f"https://bestofriendo.com{path}", "name": title,
             "description": description, "isPartOf": {"@id": "https://bestofriendo.com/#website"},
             "primaryImageOfPage": f"https://bestofriendo.com/img/archetypes/share/{a['id']}.jpg"},
            crumbs(("Home", "/"), ("Archetypes", "/archetypes/"), (a["name"], path))]}
        (SITE / f"archetypes/{a['id']}.html").write_text(
            page(title=title, description=description, path=path, og_image=f"/img/archetypes/share/{a['id']}.jpg", body=body, jsonld=jsonld),
            encoding="utf-8", newline="\n")

    # The index of all twelve.
    groups = []
    for fid, fam in FAMILIES.items():
        cards = "\n".join(
            f'''          <a class="arch-card" href="/archetypes/{a["id"]}">
            <img src="/img/archetypes/{a["id"]}.webp" alt="" width="160" height="240" decoding="async">
            <span class="arch-card-name">{e(a["name"])}</span>
            <span class="arch-card-blurb">{e(a["blurb"])}</span>
          </a>''' for a in ARCHETYPES if a["family"] == fid)
        groups.append(f"""        <div class="arch-group fam-{fid}">
          <h2>{e(fam['name'])}</h2>
          <p class="section-lede">{e(fam['tagline'])}.</p>
          <div class="arch-cards">
{cards}
          </div>
        </div>""")
    body = f"""    <section class="arch-index">
      <div class="wrap">
        <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / Archetypes</nav>
        <h1>The twelve Besto Type archetypes</h1>
        <p class="lede">Every anime and manga fan is a mix of all twelve. Your Besto Type is the archetype you lean towards most, read from what you watch and how you rate it, with your second strongest beside it.</p>
{chr(10).join(groups)}
      </div>
    </section>

{render_cta(False)}"""
    jsonld = {"@context": "https://schema.org", "@graph": [
        {"@type": "CollectionPage", "@id": "https://bestofriendo.com/archetypes/", "url": "https://bestofriendo.com/archetypes/",
         "name": "The twelve Besto Type archetypes", "isPartOf": {"@id": "https://bestofriendo.com/#website"},
         "hasPart": [{"@type": "WebPage", "name": a["name"], "url": f"https://bestofriendo.com/archetypes/{a['id']}"} for a in ARCHETYPES]},
        crumbs(("Home", "/"), ("Archetypes", "/archetypes/"))]}
    (SITE / "archetypes/index.html").write_text(
        page(title="The 12 Besto Type anime personalities — which one are you? | Besto Friendo",
             description="Twelve anime personality types in four families, from the Mastermind to the Eccentric. See what each one loves, which anime fit it, and find yours with Besto Friendo.",
             path="/archetypes/", og_image="/img/share.jpg", body=body, jsonld=jsonld),
        encoding="utf-8", newline="\n")

    # Sitemap: the two hand-written pages plus everything generated here.
    urls = [("/", ["/img/hero-friends.webp", "/img/screens/besto-type.webp"]), ("/archetypes/", [])]
    urls += [(f"/archetypes/{a['id']}", [f"/img/archetypes/large/{a['id']}.webp"]) for a in ARCHETYPES]
    urls += [("/privacy", [])]
    out = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">']
    for path, imgs in urls:
        out.append(f"  <url>\n    <loc>https://bestofriendo.com{path}</loc>\n    <lastmod>{LASTMOD}</lastmod>")
        out += [f"    <image:image><image:loc>https://bestofriendo.com{i}</image:loc></image:image>" for i in imgs]
        out.append("  </url>")
    out.append("</urlset>\n")
    (SITE / "sitemap.xml").write_text("\n".join(out), encoding="utf-8", newline="\n")
    print("built", len(ARCHETYPES), "archetype pages, the index and the sitemap")


if __name__ == "__main__":
    build()
