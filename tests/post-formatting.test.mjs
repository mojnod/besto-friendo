import test from "node:test";
import assert from "node:assert/strict";
import { loadModule, reactMock } from "./helpers/chart-mocks.mjs";

const text = loadModule("src/components/anilist-text.tsx", { react: reactMock });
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
  assert.deepEqual(half, [{ kind: "image", url: "https://x.com/b.png", width: null }]);
});
