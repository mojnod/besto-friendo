import test from "node:test";
import assert from "node:assert/strict";
import { loadModule, reactMock } from "./helpers/chart-mocks.mjs";

const pushed = [];
const openedExternal = [];
const text = loadModule("src/components/anilist-text.tsx", {
  react: reactMock,
  "react-native": { Linking: { openURL: async (url) => { openedExternal.push(url); } } },
  "expo-router": { router: { push: (target) => { pushed.push(target); } } },
  "../data/image-url": loadModule("src/data/image-url.ts"),
});
const composer = loadModule("src/components/post-composer.tsx", { "./anilist-text": text });
const plain = (value) => JSON.parse(JSON.stringify(value));

test("formatting wraps the selection with AniList's markup and keeps the words selected", () => {
  const result = composer.applyMarkup("so good", { start: 3, end: 7 }, "__", "__");
  assert.equal(result.text, "so __good__");
  assert.deepEqual(plain(result.selection), { start: 5, end: 9 });
  const empty = composer.applyMarkup("hi ", { start: 3, end: 3 }, "<u>", "</u>");
  assert.equal(empty.text, "hi <u></u>");
  assert.deepEqual(plain(empty.selection), { start: 6, end: 6 });
});

test("line markers go at the start of the cursor's line", () => {
  assert.equal(composer.applyMarkup("one\ntwo", { start: 6, end: 6 }, "> ", "").text, "one\n> two");
  assert.equal(composer.applyMarkup("item", { start: 2, end: 2 }, "1. ", "").text, "1. item");
});

test("links, pictures and videos use the markup AniList's editor writes", () => {
  assert.equal(composer.linkMarkup("link", "https://anilist.co", "AniList"), "[AniList](https://anilist.co)");
  assert.equal(composer.linkMarkup("link", "https://anilist.co"), "[link](https://anilist.co)");
  assert.equal(composer.linkMarkup("image", "https://i.imgur.com/a.gif"), "img(https://i.imgur.com/a.gif)");
  assert.equal(composer.linkMarkup("youtube", "https://youtu.be/abc"), "youtube(https://youtu.be/abc)");
  assert.equal(composer.linkMarkup("webm", "https://x.com/a.webm"), "webm(https://x.com/a.webm)");
});

test("underline, strikethrough and code are drawn, and nest with bold", () => {
  const parts = plain(text.parseAniListText("<u>under</u> ~~gone~~ `code` ~~__both__~~"));
  assert.deepEqual(parts.filter((part) => part.text?.trim()), [
    { kind: "text", text: "under", underline: true },
    { kind: "text", text: "gone", strike: true },
    { kind: "text", text: "code", code: true },
    { kind: "text", text: "both", strike: true, bold: true },
  ]);
});

test("strikethrough never eats a centred block", () => {
  const parts = plain(text.parseAniListText("~~~middle~~~"));
  assert.equal(parts[0].kind, "center");
  assert.equal(parts[0].parts[0].text, "middle");
  assert.equal(parts[0].parts[0].strike, undefined);
});

test("quotes join into one block and lists get bullets", () => {
  const parts = plain(text.parseAniListText("> first\n> second\n- item\nafter"));
  assert.equal(parts[0].kind, "quote");
  assert.deepEqual(parts[0].parts.map((part) => part.kind === "break" ? "\n" : part.text).join(""), "first\nsecond");
  assert.equal(text.plainAniListText("- item"), "•  item");
  assert.equal(text.plainAniListText("&gt; quoted"), "quoted");
});

test("a link with spaces inside its brackets still opens", () => {
  const parts = plain(text.parseAniListText("[YouTube]( https://www.youtube.com/@x )"));
  assert.deepEqual(parts, [{ kind: "link", text: "YouTube", url: "https://www.youtube.com/@x" }]);
});

test("bios' number codes become the letters they stand for, and &amp;lt; stays escaped once", () => {
  const parts = plain(text.parseAniListText("&#119810;&#x1D5CC; &amp;lt; &hellip; &#xZZ;"));
  assert.equal(parts.map((part) => part.text).join(""), "\u{1D402}\u{1D5CC} &lt; … &#xZZ;");
});

test("an <a> with no link is dropped, a real link still opens", () => {
  const parts = plain(text.parseAniListText('<a>♡ </a>hi <a href="https://anilist.co">AniList</a>'));
  assert.equal(parts.filter((part) => part.kind === "text").map((part) => part.text).join(""), "♡ hi ");
  assert.deepEqual(parts.at(-1), { kind: "link", text: "AniList", url: "https://anilist.co" });
});

test("markdown pictures, linked or not, and percentage widths", () => {
  const linked = plain(text.parseAniListText("[![](https://x.com/a.png)](https://y.com)"));
  assert.deepEqual(linked, [{ kind: "image", url: "https://x.com/a.png", width: null, link: "https://y.com" }]);
  const half = plain(text.parseAniListText('<img src="https://x.com/b.png" width="50%" align="left">'));
  assert.deepEqual(half, [{ kind: "image", url: "https://x.com/b.png", width: null, widthPercent: 50 }]);
});

test("markdown reference comments are stripped completely", () => {
  assert.deepEqual(plain(text.parseAniListText("[//]: <> (Image of Clock)")), []);
  assert.equal(text.plainAniListText("[//]: <> (Image of Clock)"), "");
  assert.deepEqual(plain(text.parseAniListText("[//]: # (hidden)\n[note]: # (also hidden)\nhello")), [
    { kind: "text", text: "hello" },
  ]);
});

test("+++ renders as a horizontal rule alongside ---, ***, and ___", () => {
  assert.deepEqual(plain(text.parseAniListText("+++")), [{ kind: "rule" }]);
  assert.deepEqual(plain(text.parseAniListText("top\n+++\nbottom")), [
    { kind: "text", text: "top" },
    { kind: "rule" },
    { kind: "text", text: "bottom" },
  ]);
});

test("unquoted/src-less img tags, multiline tags, whitespace, and px/decimal widths", () => {
  assert.deepEqual(plain(text.parseAniListText("<img width=100%>")), []);
  assert.equal(text.plainAniListText("hi <img width=100%> there"), "hi  there");
  assert.deepEqual(plain(text.parseAniListText("<img width=100% src=https://x.com/a.png>")), [
    { kind: "image", url: "https://x.com/a.png", width: null, widthPercent: 100 },
  ]);
  assert.deepEqual(
    plain(text.parseAniListText("<img\n  width = 220px\n  src = https://x.com/a.png?w=1&amp;h=2\n>")),
    [{ kind: "image", url: "https://x.com/a.png?w=1&h=2", width: 220 }],
  );
  assert.deepEqual(
    plain(text.parseAniListText("[ img50.5%( https://x.com/a.png ) ]( https://anilist.co/anime/1 )")),
    [{ kind: "image", url: "https://x.com/a.png", width: null, widthPercent: 50.5, link: "https://anilist.co/anime/1" }],
  );
  assert.deepEqual(
    plain(text.parseAniListText("<a href = https://anilist.co/manga/2><img width=220px src=https://x.com/b.png></a>")),
    [{ kind: "image", url: "https://x.com/b.png", width: 220, link: "https://anilist.co/manga/2" }],
  );
});

test("HTML code tags strip bare anchors and inline backticks work inside headings", () => {
  const htmlCode = plain(text.parseAniListText("<code><a>❤️</a> hi, i'm <a>nick</a>! <a>❤️</a></code>"));
  assert.deepEqual(htmlCode, [{ kind: "text", text: "❤️ hi, i'm nick! ❤️", code: true }]);

  const headingBackticks = plain(text.parseAniListText("### `desperately trying to fix my sleep schedule to no avail`"));
  assert.deepEqual(headingBackticks, [
    { kind: "text", text: "desperately trying to fix my sleep schedule to no avail", heading: true, headingLevel: 3, code: true },
  ]);

  const headingMixed = plain(text.parseAniListText("# <code><a>❤️</a> hi</code> **bold** [link](https://x.com)"));
  assert.deepEqual(headingMixed, [
    { kind: "text", text: "❤️ hi", heading: true, headingLevel: 1, code: true },
    { kind: "text", text: " ", heading: true, headingLevel: 1 },
    { kind: "text", text: "bold", heading: true, headingLevel: 1, bold: true },
    { kind: "text", text: " ", heading: true, headingLevel: 1 },
    { kind: "link", text: "link", url: "https://x.com", heading: true, headingLevel: 1 },
  ]);

  assert.deepEqual(plain(text.parseAniListText("<h6>six</h6>")), [{ kind: "text", text: "six", heading: true, headingLevel: 6 }]);
  assert.deepEqual(plain(text.parseAniListText("###### six")), [{ kind: "text", text: "six", heading: true, headingLevel: 6 }]);
  assert.deepEqual(plain(text.parseAniListText("` padded ` `punct!`")), [
    { kind: "text", text: " padded ", code: true },
    { kind: "text", text: " " },
    { kind: "text", text: "punct!", code: true },
  ]);
});

test("pre and fenced code blocks preserve literal syntax without leaking HTML", () => {
  assert.deepEqual(plain(text.parseAniListText("<pre><code><a>❤️</a>\nline 2</code></pre>")), [
    { kind: "code", text: "❤️\nline 2" },
  ]);
  assert.deepEqual(plain(text.parseAniListText("```html\n<div align=\"center\">\n~~~hi~~~\n</div>\n```")), [
    { kind: "code", text: "<div align=\"center\">\n~~~hi~~~\n</div>" },
  ]);
});

test("paragraphs, nested centered blocks, blockquotes, HTML lists, ordered lists, and unquoted links", () => {
  assert.deepEqual(plain(text.parseAniListText("<p>A</p><p>B</p>")), [
    { kind: "text", text: "A" },
    { kind: "break" },
    { kind: "text", text: "B" },
  ]);
  assert.equal(text.plainAniListText("<p>A</p><p>B</p>"), "A\nB");

  const nestedCenter = plain(text.parseAniListText("<center><div\nalign=\"center\">\n<p align=center>Hi</p>\n</div></center>"));
  assert.deepEqual(nestedCenter, [{ kind: "center", parts: [{ kind: "text", text: "Hi" }] }]);

  const quote = plain(text.parseAniListText("<blockquote><p>first</p><p>second</p></blockquote>"));
  assert.deepEqual(quote, [
    { kind: "quote", parts: [{ kind: "text", text: "first" }, { kind: "break" }, { kind: "text", text: "second" }] },
  ]);

  const ul = plain(text.parseAniListText("<ul><li>one</li><li>two</li></ul>"));
  assert.deepEqual(ul, [
    { kind: "text", text: "•  " },
    { kind: "text", text: "one" },
    { kind: "break" },
    { kind: "text", text: "•  " },
    { kind: "text", text: "two" },
  ]);

  const ol = plain(text.parseAniListText("<ol><li>first</li><li>second</li></ol>"));
  assert.deepEqual(ol, [
    { kind: "text", text: "1. " },
    { kind: "text", text: "first" },
    { kind: "break" },
    { kind: "text", text: "2. " },
    { kind: "text", text: "second" },
  ]);

  assert.deepEqual(plain(text.parseAniListText("1. **item**")), [
    { kind: "text", text: "1. " },
    { kind: "text", text: "item", bold: true },
  ]);

  assert.deepEqual(plain(text.parseAniListText("<a href = https://anilist.co/user/nick>nick</a>")), [
    { kind: "link", text: "nick", url: "https://anilist.co/user/nick" },
  ]);
});

test("parseAniListRoute maps AniList URLs in-app and returns null for external URLs", () => {
  assert.deepEqual(plain(text.parseAniListRoute("https://anilist.co/anime/1535/Death-Note")), {
    pathname: "/anime/[id]",
    params: { id: "1535" },
  });
  assert.deepEqual(plain(text.parseAniListRoute("https://anilist.co/manga/30002/Berserk/")), {
    pathname: "/anime/[id]",
    params: { id: "30002" },
  });
  assert.deepEqual(plain(text.parseAniListRoute("https://anilist.co/character/40/Lelouch")), {
    pathname: "/character/[id]",
    params: { id: "40" },
  });
  assert.deepEqual(plain(text.parseAniListRoute("https://anilist.co/staff/95065")), {
    pathname: "/staff/[id]",
    params: { id: "95065" },
  });
  assert.deepEqual(plain(text.parseAniListRoute("https://anilist.co/studio/11/Madhouse")), {
    pathname: "/studio/[id]",
    params: { id: "11" },
  });
  assert.deepEqual(plain(text.parseAniListRoute("https://anilist.co/user/Some%20User/")), {
    pathname: "/profile/[id]",
    params: { id: "Some User" },
  });
  assert.deepEqual(plain(text.parseAniListRoute("https://anilist.co/activity/987654")), {
    pathname: "/post/[key]",
    params: { key: "987654" },
  });
  assert.deepEqual(plain(text.parseAniListRoute("https://anilist.co/forum/thread/555/comment/888")), {
    pathname: "/forum/[id]",
    params: { id: "555" },
  });

  assert.equal(text.parseAniListRoute("https://anilist.co/anime/trending"), null);
  assert.equal(text.parseAniListRoute("https://myanimelist.net/anime/1535"), null);
  assert.equal(text.parseAniListRoute("https://www.youtube.com/@x"), null);
  assert.equal(text.parseAniListRoute("https://evil-anilist.co/anime/1"), null);

  pushed.length = 0;
  openedExternal.length = 0;
  text.openAniListUrl("https://anilist.co/anime/1535");
  text.openAniListUrl("https://example.com/about");
  assert.deepEqual(plain(pushed), [{ pathname: "/anime/[id]", params: { id: "1535" } }]);
  assert.deepEqual(openedExternal, ["https://example.com/about"]);
});

test("details/summary collapsible sections and right-aligned blocks parse cleanly", () => {
  const details = plain(text.parseAniListText("<details><summary>My Top 5</summary>\n**Steins;Gate**</details>"));
  assert.deepEqual(details, [{ kind: "spoiler", label: "My Top 5", parts: [{ kind: "text", text: "Steins;Gate", bold: true }] }]);
  const right = plain(text.parseAniListText('<p align="right">signed</p>'));
  assert.deepEqual(right, [{ kind: "right", parts: [{ kind: "text", text: "signed" }] }]);
});

test("bio image markup handles relative hosts, CSS size, parentheses and Markdown titles", () => {
  const html = text.parseAniListText('<img style="width: 50%" src="//i.example/a(1).png?a=1&amp;b=2">');
  assert.deepEqual(plain(html), [{ kind: "image", url: "https://i.example/a%281%29.png?a=1&b=2", width: null, widthPercent: 50 }]);
  const markdown = text.parseAniListText('![cover](https://i.example/1.jpg "Cover")');
  assert.deepEqual(plain(markdown), [{ kind: "image", url: "https://i.example/1.jpg", width: null }]);
  assert.equal(text.parseAniListText("img(//i.example/2.gif)")[0].url, "https://i.example/2.gif");
});

test("styled bio spans reuse the supported inline formats", () => {
  const [part] = text.parseAniListText('<span style="font-weight:700;font-style:italic;text-decoration:underline">Hello</span>');
  assert.equal(part.text, "Hello");
  assert.ok(part.bold && part.italic && part.underline);
});

const words = (parts) => parts.flatMap((part) => part.parts ? words(part.parts) : part.kind === "text" ? [part.text] : []).join("");

test("headings need no space after the #s and can sit around a centred block", () => {
  const [heading] = text.parseAniListText("#Title");
  assert.deepEqual([heading.text, heading.heading, heading.headingLevel], ["Title", true, 1]);
  const parts = text.parseAniListText("#__~~~Anime I Plan To Watch __\n#~~~~~~___(Winter 2027)~~~___\n##~~~Thanks for the nomination~~~");
  assert.deepEqual(plain(parts.map((part) => part.kind)), ["center", "center", "center"]);
  assert.equal(words(parts), "Anime I Plan To Watch (Winter 2027)Thanks for the nomination");
  assert.ok(!words(parts).includes("#") && !words(parts).includes("_"));
  const [title, season, thanks] = parts.map((part) => part.parts[0]);
  assert.ok(title.bold && title.headingLevel === 1);
  assert.ok(season.bold && season.italic && season.headingLevel === 1);
  assert.equal(thanks.headingLevel, 2);
  const [inside] = text.parseAniListText("~~~# My __List__~~~");
  assert.ok(inside.parts.every((part) => part.headingLevel === 1));
  assert.equal(words([inside]), "My List");
});

test("a link in brackets keeps the brackets as text and opens the post in the app", () => {
  const parts = text.parseAniListText("Nominated [[POST](https://anilist.co/activity/1226355943)]");
  assert.deepEqual(plain(parts), [
    { kind: "text", text: "Nominated [" },
    { kind: "link", text: "POST", url: "https://anilist.co/activity/1226355943" },
    { kind: "text", text: "]" },
  ]);
  assert.deepEqual(plain(text.parseAniListRoute("https://anilist.co/activity/1226355943")), { pathname: "/post/[key]", params: { key: "1226355943" } });
});

test("a link around pictures and several lines links each piece and leaves no HTML behind", () => {
  const parts = text.parseAniListText('<a href="https://decomytree.net/t/x"> img15(https://e.co/a.gif) ↪ DECORATE ↩ img15(https://e.co/a.gif)\nimg250(https://e.co/tree.png)</a>');
  const flat = parts.flatMap((part) => part.parts ?? [part]);
  assert.ok(!words(parts).includes("<") && !words(parts).includes("href"));
  assert.deepEqual(plain(flat.filter((part) => part.kind === "image").map((part) => part.link)), Array(3).fill("https://decomytree.net/t/x"));
  assert.deepEqual(plain(flat.filter((part) => part.kind === "link")), [{ kind: "link", text: "↪ DECORATE ↩", url: "https://decomytree.net/t/x" }]);
});

test("bare AniList title links become title cards, other links stay links", () => {
  const parts = text.parseAniListText("~~~https://anilist.co/anime/189323/Shangri-La-Frontier-Season-3/\nhttps://anilist.co/manga/30013\nhttps://anilist.co/user/someone~~~");
  const inner = parts[0].parts.filter((part) => part.kind !== "break");
  assert.deepEqual(plain(inner), [
    { kind: "media", id: 189323, type: "anime", url: "https://anilist.co/anime/189323/Shangri-La-Frontier-Season-3/" },
    { kind: "media", id: 30013, type: "manga", url: "https://anilist.co/manga/30013" },
    { kind: "link", text: "https://anilist.co/user/someone", url: "https://anilist.co/user/someone" },
  ]);
  const [linked] = text.parseAniListText("[Frieren](https://anilist.co/anime/154587)");
  assert.equal(linked.kind, "link");
});

test("title cards describe the format, status and season", () => {
  const t = (value) => value;
  assert.equal(text.mediaCardDetails({ type: "TV", releaseStatus: "NOT_YET_RELEASED", season: "Winter", year: 2027 }, t), "TV · Not Yet Released · Winter 2027");
  assert.equal(text.mediaCardDetails({ kind: "manga", type: "MANGA", releaseStatus: "RELEASING", season: "Spring", year: 2019 }, t), "Manga · Releasing · 2019");
  assert.equal(text.postLinkColor("#0B0B0D"), "#3DB4F2");
  assert.equal(text.postLinkColor("#FFFFFF"), "#1C7FB8");
});

test("plain http pictures load over https, as Chrome upgrades them on anilist.co", () => {
  const [picture] = text.parseAniListText("img250(http://i.ibb.co/m5tw3Y6L/a.jpg)");
  assert.equal(picture.url, "https://i.ibb.co/m5tw3Y6L/a.jpg");
});

test("spoilers can hold other spoilers and take a {label}, without a heading on their line leaking in", () => {
  const parts = text.parseAniListText("###### ~!{Credits} ~!{Images used} Art by [Alya](https://pixiv.net/a) !~\nThanks AniList !~");
  const outer = parts.find((part) => part.kind === "spoiler");
  assert.equal(outer.label, "Credits");
  const inner = outer.parts.find((part) => part.kind === "spoiler");
  assert.equal(inner.label, "Images used");
  assert.ok(inner.parts.some((part) => part.kind === "link" && part.text === "Alya"));
  assert.ok(words(outer.parts).includes("Thanks AniList") && !words(outer.parts).includes("!~") && !words(outer.parts).includes("{"));
  assert.ok(outer.parts.every((part) => !part.heading));
  const [plain] = text.parseAniListText("~!secret!~");
  assert.deepEqual([plain.kind, plain.label, plain.parts[0].text], ["spoiler", undefined, "secret"]);
});

test("links keep the heading's size and open addresses written without https", () => {
  const parts = text.parseAniListText("# I will post [this umbrella](https://anilist.co/character/1) daily\n[Sauce](seiga.nicovideo.jp/seiga/im10976924) and [site](example.com) but not [file](notes.txt)");
  const heading = parts.find((part) => part.kind === "link" && part.text === "this umbrella");
  assert.deepEqual([heading.heading, heading.headingLevel], [true, 1]);
  const sauce = parts.find((part) => part.kind === "link" && part.text === "Sauce");
  assert.equal(sauce.url, "https://seiga.nicovideo.jp/seiga/im10976924");
  assert.equal(sauce.heading, undefined);
  assert.equal(parts.find((part) => part.kind === "link" && part.text === "site").url, "https://example.com");
  assert.ok(!parts.some((part) => part.kind === "link" && part.text === "file"));
});

test("a quote keeps its pictures and the lines after it, up to a blank line", () => {
  const parts = text.parseAniListText("> Joining late.\nFeel free to stop by\nimg40(https://e.co/wave.webp)\n\nafter");
  assert.equal(parts[0].kind, "quote");
  assert.deepEqual(plain(parts[0].parts.filter((part) => part.kind !== "break").map((part) => part.kind)), ["text", "text", "image"]);
  assert.equal(words(parts.slice(1)), "after");
});

test("double markers pair with spaces inside, but not inside a word", () => {
  const [center] = text.parseAniListText("#~~~__ welcome __~~~");
  assert.deepEqual([center.parts[0].text, center.parts[0].bold], [" welcome ", true]);
  assert.deepEqual(plain(text.parseAniListText("file__name__here.txt")), [{ kind: "text", text: "file__name__here.txt" }]);
});

test("a spoiler keeps the line after it on its own line", () => {
  const parts = text.parseAniListText("~!23933221!~\nES/EN/DE (mexico)");
  assert.deepEqual(plain(parts.map((part) => part.kind)), ["spoiler", "break", "text"]);
  assert.equal(text.isInlineSpoiler(parts, 0), false);
  const inline = text.parseAniListText("a ~!x!~ b");
  assert.equal(text.isInlineSpoiler(inline, 1), true);
});

test("pictures read their own width and sit centred right after ~~~", () => {
  const [picture] = text.parseAniListText('<img src="https://a.co/x.png?w=1&width=900" width="300">');
  assert.deepEqual([picture.kind, picture.width], ["image", 300]);
  const [center] = text.parseAniListText("~~~![](https://a.co/x.gif)~~~");
  assert.deepEqual(plain(center), { kind: "center", parts: [{ kind: "image", url: "https://a.co/x.gif", width: null }] });
  assert.equal(text.parseAniListText("a&zwj;b")[0].text, "a‍b");
});

test("a picture linked to a short anilist.co address opens it", () => {
  const parts = plain(text.parseAniListText("[img198(https://a.co/x/preview) ](/activity/1227329795) [img170(https://a.co/y/preview) ](/activity/1227154196)"));
  assert.deepEqual(parts.filter((part) => part.kind === "image").map((part) => part.link), ["https://anilist.co/activity/1227329795", "https://anilist.co/activity/1227154196"]);
  assert.ok(!parts.some((part) => part.kind === "text" && part.text.trim()));
});
