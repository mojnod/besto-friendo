import { Fragment, memo, useMemo, useState, type ReactNode } from "react";
import { Linking, Pressable, Text, View, useWindowDimensions, type StyleProp, type TextStyle } from "react-native";
import { useUI } from "../design/ui";
import { FadeImage } from "./fade-image";

/** Shapes of pictures already loaded, by link, so a picture keeps its height when it is drawn again. */
const RATIOS = new Map<string, number>();

function rememberRatio(url: string, ratio: number) {
  if (!RATIOS.has(url) && RATIOS.size >= 500) {
    const oldest = RATIOS.keys().next().value;
    if (oldest !== undefined) RATIOS.delete(oldest);
  }
  RATIOS.set(url, ratio);
}

/**
 * Text written on AniList, shown the way AniList shows it. AniList posts, replies, messages, reviews and profile
 * bios use a small markup: img(url) / img220(url) for pictures (this is how GIFs are posted), [img(url)](link) for a
 * picture that is a link, ~!spoiler!~, links, __bold__ / **bold**, _italic_ / *italic*, <u>underline</u>,
 * ~~strikethrough~~, `code`, ~~~centred~~~, # headings, > quotes, - and 1. lists, --- rules, youtube(id) and
 * webm(url), and a little HTML (<br>, <b>, <i>, <u>, <s>, <center>, <img src>, <a href>, <hr>).
 * Pictures next to each other (a bio's gallery or banner strip) sit in a wrapping row. Anything else is shown as
 * written.
 */
export type AniListPart =
  | ({ kind: "text"; text: string; heading?: boolean } & TextStyleFlags)
  | { kind: "link"; text: string; url: string }
  | { kind: "image"; url: string; width: number | null; link?: string }
  | { kind: "center"; parts: AniListPart[] }
  | { kind: "rule" }
  | { kind: "video"; url: string; label: string }
  | { kind: "spoiler"; parts: AniListPart[] }
  | { kind: "quote"; parts: AniListPart[] }
  | { kind: "break" };

type TextStyleFlags = { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; code?: boolean };

// A linked picture ([img(url)](link)) or a bare one; groups 1-3 + 4 are the linked form, 5-7 the bare one.
const MEDIA = /\[\s*(img)(\d*%?)\(([^)\s]+)\)\s*\]\((https?:\/\/[^)\s]+)\)|(img|webm|youtube)(\d*%?)\(([^)\s]+)\)/gi;
const CENTER = /~~~([\s\S]*?)~~~/g;
const SPOILER = /~!([\s\S]*?)!~/g;
const LINK_MD = /\[([^\]]+)\]\(\s*(https?:\/\/[^)\s]+)\s*\)/g;
const LINK_HTML = /<a [^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
const URL = /(https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"])/g;

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’",
  ldquo: "“", rdquo: "”", bull: "•", middot: "·", hearts: "♥", star: "☆", times: "×", copy: "©", reg: "®", trade: "™", deg: "°",
};

/**
 * HTML character references, in one pass so "&amp;lt;" stays "&lt;". Bios spell styled letters as number codes
 * (&#x1D5CC; is a sans-serif "s", &#119810; a bold "B"); these used to print as written, a wall of codes.
 */
function decode(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] !== "#") return NAMED[ref.toLowerCase()] ?? whole;
    const code = ref[1] === "x" || ref[1] === "X" ? Number.parseInt(ref.slice(2), 16) : Number.parseInt(ref.slice(1), 10);
    return Number.isInteger(code) && code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole;
  });
}

// Tags left once links and styles are read: an <a> with no link (bios use it to colour words), <span>, <font> and
// the like. They carry nothing the app can draw, so they go rather than show as written.
const LEFTOVER_TAG = /<\/?(a|span|font|div|p|small|big|sup|sub|mark|abbr|h\d)\b[^>]*>/gi;

// `code` (1), bold (2-3), italic (4-5), ~~strikethrough~~ but never the ~~~ of a centred block (6), and the HTML
// tags AniList's editor writes: bold (7-8), italic (9-10), underline (11-12), strikethrough (13-14).
const INLINE = /`([^`\n]+)`|(__|\*\*)([\s\S]+?)\2|(?<![\w])(_|\*)(?!\s)([\s\S]+?)(?<!\s)\4(?![\w])|(?<!~)~~(?!~)([\s\S]+?)(?<!~)~~(?!~)|<(b|strong)>([\s\S]*?)<\/\7>|<(i|em)>([\s\S]*?)<\/\9>|<(u|ins)>([\s\S]*?)<\/\11>|<(s|del|strike)>([\s\S]*?)<\/\13>/gi;

function inline(text: string, out: AniListPart[], style: TextStyleFlags = {}) {
  // Markers nest (bold inside a strikethrough, and so on), so each one's inside is read again with its style added.
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > at) urls(text.slice(at, match.index), out, style);
    if (match[1] != null) out.push({ kind: "text", text: decode(match[1]), ...style, code: true });
    else {
      const bold = match[3] ?? match[8];
      const italic = match[5] ?? match[10];
      const strike = match[6] ?? match[14];
      const underline = match[12];
      if (bold != null) inline(bold, out, { ...style, bold: true });
      else if (italic != null) inline(italic, out, { ...style, italic: true });
      else if (strike != null) inline(strike, out, { ...style, strike: true });
      else if (underline != null) inline(underline, out, { ...style, underline: true });
    }
    at = match.index + match[0].length;
  }
  if (at < text.length) urls(text.slice(at), out, style);
}

function urls(text: string, out: AniListPart[], style: TextStyleFlags) {
  let at = 0;
  for (const match of text.matchAll(URL)) {
    if (match.index > at) out.push({ kind: "text", text: decode(text.slice(at, match.index).replace(LEFTOVER_TAG, "")), ...style });
    out.push({ kind: "link", text: match[1], url: match[1] });
    at = match.index + match[0].length;
  }
  if (at < text.length) out.push({ kind: "text", text: decode(text.slice(at).replace(LEFTOVER_TAG, "")), ...style });
}

function links(text: string, out: AniListPart[]) {
  const pattern = new RegExp(`${LINK_MD.source}|${LINK_HTML.source}`, "gi");
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) inline(text.slice(at, match.index), out);
    const label = match[1] ?? match[4] ?? "";
    const url = match[2] ?? match[3] ?? "";
    out.push({ kind: "link", text: decode(label.replace(/<[^>]+>/g, "")) || url, url });
    at = match.index + match[0].length;
  }
  if (at < text.length) inline(text.slice(at), out);
}

function lines(text: string, out: AniListPart[]) {
  const rows = text.replace(/<br\s*\/?>/gi, "\n").replace(/~~~/g, "").split("\n");
  rows.forEach((row, index) => {
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(row)) { out.push({ kind: "rule" }); return; }
    const clean = (value: string) => value.replace(/<\/?(center|p|div|span|h\d)[^>]*>/gi, "");
    // Lines starting with > (or &gt;, as AniList sends it) join into one quote block.
    const quote = /^\s*(?:>|&gt;)\s?(.*)$/.exec(row);
    const last = out.at(-1);
    if (quote) {
      if (last?.kind === "quote") { last.parts.push({ kind: "break" }); links(clean(quote[1]), last.parts); }
      else { const parts: AniListPart[] = []; links(clean(quote[1]), parts); out.push({ kind: "quote", parts }); }
      return;
    }
    if (index > 0 && last?.kind !== "quote") out.push({ kind: "break" });
    const heading = /^\s*#{1,5}\s+(.*)$/.exec(row);
    if (heading) { out.push({ kind: "text", text: decode(heading[1]), heading: true }); return; }
    const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(row);
    if (bullet) { out.push({ kind: "text", text: `${bullet[1]}•  ` }); links(clean(bullet[2]), out); return; }
    links(clean(row), out);
  });
}

function media(text: string, out: AniListPart[]) {
  let at = 0;
  for (const match of text.matchAll(MEDIA)) {
    if (match.index > at) lines(text.slice(at, match.index), out);
    const linked = match[1] != null;
    const kind = (linked ? match[1] : match[5]).toLowerCase();
    const sizeText = (linked ? match[2] : match[6]) ?? "";
    const size = sizeText ? Number.parseInt(sizeText, 10) : NaN;
    const target = linked ? match[3] : match[7];
    const width = Number.isFinite(size) && !sizeText.endsWith("%") ? size : null;
    if (kind === "img" && /^https?:\/\//i.test(target)) out.push({ kind: "image", url: target, width, ...(linked ? { link: match[4] } : {}) });
    else if (kind === "youtube") out.push({ kind: "video", url: /^https?:\/\//i.test(target) ? target : `https://youtu.be/${target}`, label: "YouTube video" });
    else if (kind === "webm" && /^https?:\/\//i.test(target)) out.push({ kind: "video", url: target, label: "Video" });
    at = match.index + match[0].length;
  }
  if (at < text.length) lines(text.slice(at), out);
}

/** HTML that bios use, rewritten into AniList's own markup so one parser handles both. */
function normalize(source: string): string {
  return source
    .replace(/<img\b[^>]*?src=["'](https?:\/\/[^"']+)["'][^>]*>/gi, (tag, src: string) => {
      const width = /width=["']?(\d+%?)/i.exec(tag)?.[1];
      return `img${width ?? ""}(${src})`;
    })
    // Markdown's own picture, ![alt](url), as AniList's img(url); [![](url)](link) then reads as a linked picture.
    .replace(/!\[[^\]]*\]\(\s*(https?:\/\/[^)\s]+)\s*\)/gi, "img($1)")
    .replace(/<a\b[^>]*?href=["'](https?:\/\/[^"']+)["'][^>]*>\s*(img\d*%?\([^)\s]+\))\s*<\/a>/gi, "[$2]($1)")
    .replace(/<hr\s*\/?>/gi, "\n---\n")
    .replace(/<\/?center>/gi, "~~~");
}

/** AniList markup as a list of parts (centred blocks and spoilers hold their own parts). */
export function parseAniListText(source: string): AniListPart[] {
  const text = normalize(source);
  const out: AniListPart[] = [];
  let at = 0;
  for (const match of text.matchAll(CENTER)) {
    if (match.index > at) body(text.slice(at, match.index), out);
    const inner: AniListPart[] = [];
    body(match[1], inner);
    out.push({ kind: "center", parts: inner });
    at = match.index + match[0].length;
  }
  if (at < text.length) body(text.slice(at), out);
  return out;
}

function body(source: string, out: AniListPart[]) {
  let at = 0;
  for (const match of source.matchAll(SPOILER)) {
    if (match.index > at) media(source.slice(at, match.index), out);
    const inner: AniListPart[] = [];
    media(match[1], inner);
    out.push({ kind: "spoiler", parts: inner });
    at = match.index + match[0].length;
  }
  if (at < source.length) media(source.slice(at), out);
}

/** The text with markup removed, for previews and accessibility labels. */
export function plainAniListText(source: string): string {
  const walk = (parts: AniListPart[]): string => parts.map((part) =>
    part.kind === "text" || part.kind === "link" ? part.text
      : part.kind === "break" ? "\n"
        : part.kind === "image" ? (/\.gif(\?|$)/i.test(part.url) ? "[GIF]" : "[Image]")
          : part.kind === "video" ? `[${part.label}]`
            : part.kind === "center" || part.kind === "quote" ? `\n${walk(part.parts)}\n`
              : part.kind === "rule" ? "\n"
                : "[Spoiler]").join("");
  return walk(parseAniListText(source)).replace(/\n{3,}/g, "\n\n").trim();
}

/** Wraps a pasted picture or GIF link in AniList's image markup. */
export function imageMarkup(url: string): string {
  return `img(${url.trim()})`;
}

function Picture({ url, width, link, inRow = false }: { url: string; width: number | null; link?: string; inRow?: boolean }) {
  const { c } = useUI();
  const { width: screen } = useWindowDimensions();
  const max = Math.min(screen - 40, 560);
  // A picture's shape is only known once it loads; remembering it means it never changes height when it comes back.
  const [ratio, setRatio] = useState(() => RATIOS.get(url) ?? 16 / 9);
  // In a row of pictures with no size given, each takes about half the width rather than the whole line.
  const shown = Math.min(width ?? (inRow ? Math.floor(max / 2) - 4 : max), max);
  const label = /\.gif(\?|$)/i.test(url) ? "GIF" : "Image";
  const image = <FadeImage source={{ uri: url }} accessibilityLabel={link ? undefined : label} contentFit="contain" autoplay priority="low"
    onLoad={(event) => { const { width: w, height: h } = event.source; if (w && h) { rememberRatio(url, w / h); setRatio(w / h); } }}
    style={{ width: shown, height: shown / ratio, borderRadius: 8, backgroundColor: c.surface, marginVertical: inRow ? 0 : 4 }} />;
  if (!link) return image;
  return <Pressable accessibilityRole="link" accessibilityLabel={`${label}, opens ${link}`} onPress={() => { void Linking.openURL(link).catch(() => undefined); }} style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>{image}</Pressable>;
}

function Spoiler({ parts, style }: { parts: AniListPart[]; style?: StyleProp<TextStyle> }) {
  const { c, s } = useUI();
  const [open, setOpen] = useState(false);
  if (open) return <AniListParts parts={parts} style={style} />;
  return <Pressable accessibilityRole="button" accessibilityLabel="Show spoiler" onPress={() => setOpen(true)} style={({ pressed }) => ({ alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, opacity: pressed ? 0.7 : 1, marginVertical: 2 })}>
    <Text style={[s.small, { color: c.text, fontWeight: "700" }]}>Spoiler, tap to show</Text>
  </Pressable>;
}

function AniListParts({ parts, style, center = false }: { parts: AniListPart[]; style?: StyleProp<TextStyle>; center?: boolean }) {
  const { c, s } = useUI();
  // Consecutive text runs share one Text so they wrap together; pictures and spoilers sit on their own, and pictures
  // that follow one another (with only line breaks between) share a wrapping row.
  const blocks: ReactNode[] = [];
  let run: ReactNode[] = [];
  let gallery: Extract<AniListPart, { kind: "image" }>[] = [];
  const textStyle = center ? [style, { textAlign: "center" as const }] : style;
  const flushText = () => {
    // A run of nothing but line breaks between pictures is spacing, not text.
    if (run.length && !run.every((node) => (node as { key?: string }).key?.startsWith("b"))) blocks.push(<Text key={`t${blocks.length}`} style={textStyle}>{run}</Text>);
    run = [];
  };
  const flushGallery = () => {
    if (gallery.length === 1) blocks.push(<View key={`g${blocks.length}`} style={{ alignSelf: center ? "center" : "flex-start" }}><Picture url={gallery[0].url} width={gallery[0].width} link={gallery[0].link} /></View>);
    else if (gallery.length > 1) blocks.push(<View key={`g${blocks.length}`} style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginVertical: 4, justifyContent: center ? "center" : "flex-start" }}>
      {gallery.map((image, index) => <Picture key={`${image.url}${index}`} url={image.url} width={image.width} link={image.link} inRow />)}
    </View>);
    gallery = [];
  };
  const flush = () => { flushText(); flushGallery(); };
  parts.forEach((part, index) => {
    if (part.kind === "image") { flushText(); gallery.push(part); return; }
    if (part.kind === "break" && gallery.length) return;
    if (part.kind === "text" && gallery.length && !part.text.trim()) return;
    flushGallery();
    if (part.kind === "text") {
      const decoration = part.underline && part.strike ? "underline line-through" : part.underline ? "underline" : part.strike ? "line-through" : undefined;
      run.push(<Text key={index} style={[part.bold && { fontWeight: "800" }, part.italic && { fontStyle: "italic" }, decoration && { textDecorationLine: decoration },
        part.code && { fontFamily: "monospace", backgroundColor: c.border, fontSize: 13 }, part.heading && { fontWeight: "800", fontSize: 18 }]}>{part.text}</Text>);
    }
    else if (part.kind === "link") run.push(<Text key={index} accessibilityRole="link" style={s.link} onPress={() => { void Linking.openURL(part.url).catch(() => undefined); }}>{part.text}</Text>);
    else if (part.kind === "video") run.push(<Text key={index} accessibilityRole="link" style={s.link} onPress={() => { void Linking.openURL(part.url).catch(() => undefined); }}>▶ {part.label}</Text>);
    else if (part.kind === "break") run.push(<Fragment key={`b${index}`}>{"\n"}</Fragment>);
    else if (part.kind === "rule") { flush(); blocks.push(<View key={`r${index}`} style={{ alignSelf: "stretch", height: 1, backgroundColor: c.border, marginVertical: 8 }} />); }
    else if (part.kind === "quote") { flush(); blocks.push(<View key={`q${index}`} style={{ alignSelf: "stretch", borderLeftWidth: 3, borderLeftColor: c.border, paddingLeft: 10, marginVertical: 2 }}><AniListParts parts={part.parts} style={[style, { color: c.muted }]} /></View>); }
    else if (part.kind === "center") { flush(); blocks.push(<View key={`c${index}`} style={{ alignSelf: "stretch", alignItems: "center" }}><AniListParts parts={part.parts} style={style} center /></View>); }
    else { flush(); blocks.push(<Spoiler key={`s${index}`} parts={part.parts} style={textStyle} />); }
  });
  flush();
  return <View style={{ gap: 2, alignItems: center ? "center" : "stretch" }}>{blocks.length ? blocks : <Text style={[style, { color: c.muted }]} />}</View>;
}

/** Shows AniList markup: text with links, pictures and GIFs, and tap-to-show spoilers. */
export const AniListText = memo(function AniListText({ source, style }: { source: string; style?: StyleProp<TextStyle> }) {
  const parts = useMemo(() => parseAniListText(source), [source]);
  return <AniListParts parts={parts} style={style} />;
});
