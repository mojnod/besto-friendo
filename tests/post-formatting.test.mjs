import test from "node:test";
import assert from "node:assert/strict";
import { loadModule, reactMock } from "./helpers/chart-mocks.mjs";

const pushed = [];
const openedExternal = [];
const text = loadModule("src/components/anilist-text.tsx", {
  react: reactMock,
  "react-native": { Linking: { openURL: async (url) => { openedExternal.push(url); } } },
  "expo-router": { router: { push: (target) => { pushed.push(target); } } },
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
    { kind: "link", text: "link", url: "https://x.com" },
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
    params: { key: "activity:987654" },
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
