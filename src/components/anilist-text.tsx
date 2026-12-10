import { Fragment, memo, useMemo, useState, type ReactNode } from "react";
import { Linking, Pressable, Text, View, useWindowDimensions, type StyleProp, type TextStyle } from "react-native";
import { router } from "expo-router";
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
  | { kind: "code"; text: string }
  | { kind: "video"; url: string; label: string }
  | { kind: "spoiler"; parts: AniListPart[] }
  | { kind: "quote"; parts: AniListPart[] }
  | { kind: "break" };

export type AniListRoute =
  | { pathname: "/anime/[id]"; params: { id: string } }
  | { pathname: "/character/[id]"; params: { id: string } }
  | { pathname: "/staff/[id]"; params: { id: string } }
  | { pathname: "/studio/[id]"; params: { id: string } }
  | { pathname: "/profile/[id]"; params: { id: string } }
  | { pathname: "/post/[key]"; params: { key: string } }
  | { pathname: "/forum/[id]"; params: { id: string } };

type TextStyleFlags = { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; code?: boolean; heading?: boolean };

/** Maps an AniList URL to an in-app Expo Router destination, or null for external URLs. */
export function parseAniListRoute(url: string): AniListRoute | null {
  const match = /^https?:\/\/(?:www\.)?anilist\.co(\/[^?#]*)?(?:[?#].*)?$/i.exec(url.trim());
  if (!match) return null;
  const parts = (match[1] ?? "").split("/").filter(Boolean);
  if (!parts.length) return null;
  const head = parts[0].toLowerCase();
  const second = parts[1];
  const third = parts[2];
  if ((head === "anime" || head === "manga") && second && /^\d+$/.test(second) && parts.length <= 3) {
    return { pathname: "/anime/[id]", params: { id: second } };
  }
  if (head === "character" && second && /^\d+$/.test(second) && parts.length <= 3) {
    return { pathname: "/character/[id]", params: { id: second } };
  }
  if (head === "staff" && second && /^\d+$/.test(second) && parts.length <= 3) {
    return { pathname: "/staff/[id]", params: { id: second } };
  }
  if (head === "studio" && second && /^\d+$/.test(second) && parts.length <= 3) {
    return { pathname: "/studio/[id]", params: { id: second } };
  }
  if (head === "user" && second && parts.length === 2) {
    try {
      return { pathname: "/profile/[id]", params: { id: decodeURIComponent(second) } };
    } catch {
      return null;
    }
  }
  if (head === "activity" && second && /^\d+$/.test(second) && parts.length === 2) {
    return { pathname: "/post/[key]", params: { key: `activity:${second}` } };
  }
  if (head === "forum" && second?.toLowerCase() === "thread" && third && /^\d+$/.test(third)) {
    return { pathname: "/forum/[id]", params: { id: third } };
  }
  return null;
}

/** Navigates in-app for recognized AniList URLs, otherwise opens externally. */
export function openAniListUrl(url: string) {
  const route = parseAniListRoute(url);
  if (route) router.push(route);
  else void Linking.openURL(url).catch(() => undefined);
}

// A linked picture ([img(url)](link)) or a bare one; groups 1-3 + 4 are the linked form, 5-7 the bare one.
const MEDIA = /\[\s*(img)(\d+(?:\.\d+)?(?:px|%)?)?\(\s*([^)\s]+)\s*\)\s*\]\(\s*(https?:\/\/[^)\s]+)\s*\)|(img|webm|youtube)(\d+(?:\.\d+)?(?:px|%)?)?\(\s*([^)\s]+)\s*\)/gi;
const CENTER = /~~~([\s\S]*?)~~~/g;
const SPOILER = /~!([\s\S]*?)!~/g;
const LINK_MD = /\[([^\]]+)\]\(\s*(https?:\/\/[^)\s]+)\s*\)/g;
const LINK_HTML = /<a\b[^>]*?\bhref\s*=\s*(?:"(\s*https?:\/\/[^"]+\s*)"|'(\s*https?:\/\/[^']+\s*)'|(\s*https?:\/\/[^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
const URL = /(https?:\/\/[^\s<>()\uE000]+[^\s<>().,!?;:'"\uE000])/g;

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
const LEFTOVER_TAG = /<\/?(a|span|font|div|p|small|big|sup|sub|mark|abbr|h\d|img|blockquote|ul|ol|li|pre|code|b|strong|i|em|u|ins|s|del|strike)\b[^>]*>/gi;

// Bold (1-2), italic (3-4), ~~strikethrough~~ but never the ~~~ of a centred block (5), and the HTML
// tags AniList's editor writes: bold (6-7), italic (8-9), underline (10-11), strikethrough (12-13).
const INLINE = /(__|\*\*)([\s\S]+?)\1|(?<![\w])(_|\*)(?!\s)([\s\S]+?)(?<!\s)\3(?![\w])|(?<!~)~~(?!~)([\s\S]+?)(?<!~)~~(?!~)|<(b|strong)(?:\s[^>]*)?>([\s\S]*?)<\/\6>|<(i|em)(?:\s[^>]*)?>([\s\S]*?)<\/\8>|<(u|ins)(?:\s[^>]*)?>([\s\S]*?)<\/\10>|<(s|del|strike)(?:\s[^>]*)?>([\s\S]*?)<\/\12>/gi;

type ParseContext = {
  blocks: string[];
  inlines: string[];
  blockRe: RegExp;
  blockSingleRe: RegExp;
  inlineRe: RegExp;
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function pickSentinel(source: string, base: string): string {
  let token = base;
  while (source.includes(token)) token += base;
  return token;
}

function pushPlain(text: string, out: AniListPart[], style: TextStyleFlags) {
  let at = 0;
  for (const match of text.matchAll(URL)) {
    if (match.index > at) {
      const clean = decode(text.slice(at, match.index).replace(LEFTOVER_TAG, ""));
      if (clean) out.push({ kind: "text", text: clean, ...style });
    }
    out.push({ kind: "link", text: match[1], url: match[1] });
    at = match.index + match[0].length;
  }
  if (at < text.length) {
    const clean = decode(text.slice(at).replace(LEFTOVER_TAG, ""));
    if (clean) out.push({ kind: "text", text: clean, ...style });
  }
}

function inline(text: string, out: AniListPart[], style: TextStyleFlags = {}, ctx: ParseContext) {
  // Markers nest (bold inside a strikethrough, and so on), so each one's inside is read again with its style added.
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > at) urls(text.slice(at, match.index), out, style, ctx);
    const bold = match[2] ?? match[7];
    const italic = match[4] ?? match[9];
    const strike = match[5] ?? match[13];
    const underline = match[11];
    if (bold != null) inline(bold, out, { ...style, bold: true }, ctx);
    else if (italic != null) inline(italic, out, { ...style, italic: true }, ctx);
    else if (strike != null) inline(strike, out, { ...style, strike: true }, ctx);
    else if (underline != null) inline(underline, out, { ...style, underline: true }, ctx);
    at = match.index + match[0].length;
  }
  if (at < text.length) urls(text.slice(at), out, style, ctx);
}

function urls(text: string, out: AniListPart[], style: TextStyleFlags, ctx: ParseContext) {
  let at = 0;
  for (const match of text.matchAll(ctx.inlineRe)) {
    if (match.index > at) pushPlain(text.slice(at, match.index), out, style);
    const codeText = ctx.inlines[Number(match[1])];
    if (codeText) out.push({ kind: "text", text: codeText, ...style, code: true });
    at = match.index + match[0].length;
  }
  if (at < text.length) pushPlain(text.slice(at), out, style);
}

function links(text: string, out: AniListPart[], style: TextStyleFlags, ctx: ParseContext) {
  const pattern = new RegExp(`${LINK_MD.source}|${LINK_HTML.source}`, "gi");
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) inline(text.slice(at, match.index), out, style, ctx);
    const rawLabel = match[1] ?? match[6] ?? "";
    const url = decode((match[2] ?? match[3] ?? match[4] ?? match[5] ?? "").trim());
    const label = decode(rawLabel.replace(/<[^>]+>/g, "")).replace(ctx.inlineRe, (_, idx: string) => ctx.inlines[Number(idx)] ?? "");
    out.push({ kind: "link", text: label || url, url });
    at = match.index + match[0].length;
  }
  if (at < text.length) inline(text.slice(at), out, style, ctx);
}

function emitLine(text: string, out: AniListPart[], style: TextStyleFlags, ctx: ParseContext) {
  let at = 0;
  let hasBlock = false;
  for (const match of text.matchAll(ctx.blockRe)) {
    hasBlock = true;
    const before = text.slice(at, match.index);
    if (before.trim()) links(before, out, style, ctx);
    const block = ctx.blocks[Number(match[1])];
    if (block !== undefined) out.push({ kind: "code", text: block });
    at = match.index + match[0].length;
  }
  if (!hasBlock) {
    links(text, out, style, ctx);
  } else if (at < text.length) {
    const rest = text.slice(at);
    if (rest.trim()) links(rest, out, style, ctx);
  }
}

function lines(text: string, out: AniListPart[], ctx: ParseContext) {
  const rows = text.replace(/<br\s*\/?>/gi, "\n").replace(/~~~/g, "").split("\n");
  const clean = (value: string) => value.replace(/<\/?(center|p|div|span|h\d)\b[^>]*>/gi, "");
  rows.forEach((row, index) => {
    if (/^\s*(-{3,}|\*{3,}|_{3,}|\+{3,})\s*$/.test(row)) { out.push({ kind: "rule" }); return; }
    // Lines starting with > (or &gt;, as AniList sends it) join into one quote block.
    const quote = /^\s*(?:>|&gt;)\s?(.*)$/.exec(row);
    const last = out.at(-1);
    if (quote) {
      if (last?.kind === "quote") { last.parts.push({ kind: "break" }); emitLine(clean(quote[1]), last.parts, {}, ctx); }
      else { const parts: AniListPart[] = []; emitLine(clean(quote[1]), parts, {}, ctx); out.push({ kind: "quote", parts }); }
      return;
    }
    const rowIsBlockOnly = ctx.blockSingleRe.test(row);
    const canBreakAfterLast = last != null && (last.kind === "text" || last.kind === "link" || last.kind === "image" || last.kind === "video" || last.kind === "break");
    if (index > 0 && canBreakAfterLast && !rowIsBlockOnly) out.push({ kind: "break" });
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(row);
    if (heading) { emitLine(clean(heading[1]), out, { heading: true }, ctx); return; }
    const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(row);
    if (bullet) { out.push({ kind: "text", text: `${bullet[1]}•  ` }); emitLine(clean(bullet[2]), out, {}, ctx); return; }
    const ordered = /^(\s*)(\d+)\.\s+(.*)$/.exec(row);
    if (ordered) { out.push({ kind: "text", text: `${ordered[1]}${ordered[2]}. ` }); emitLine(clean(ordered[3]), out, {}, ctx); return; }
    emitLine(clean(row), out, {}, ctx);
  });
}

function media(text: string, out: AniListPart[], ctx: ParseContext) {
  let at = 0;
  for (const match of text.matchAll(MEDIA)) {
    if (match.index > at) lines(text.slice(at, match.index), out, ctx);
    const linked = match[1] != null;
    const kind = (linked ? match[1] : match[5]).toLowerCase();
    const sizeText = (linked ? match[2] : match[6]) ?? "";
    const size = sizeText ? Number.parseFloat(sizeText) : NaN;
    const target = decode(linked ? match[3] : match[7]);
    const width = Number.isFinite(size) && size > 0 && !sizeText.endsWith("%") ? size : null;
    if (kind === "img" && /^https?:\/\//i.test(target)) {
      out.push({ kind: "image", url: target, width, ...(linked ? { link: decode(match[4]) } : {}) });
    }
    else if (kind === "youtube") out.push({ kind: "video", url: /^https?:\/\//i.test(target) ? target : `https://youtu.be/${target}`, label: "YouTube video" });
    else if (kind === "webm" && /^https?:\/\//i.test(target)) out.push({ kind: "video", url: target, label: "Video" });
    at = match.index + match[0].length;
  }
  if (at < text.length) lines(text.slice(at), out, ctx);
}

function stripReferenceComments(source: string): string {
  return source
    .replace(/(?:\n[ \t]*\[\/\/\]:[ \t]*(?:<>|#)[ \t]*\([^\n]*\)[ \t]*(?=\n|$)|^[ \t]*\[\/\/\]:[ \t]*(?:<>|#)[ \t]*\([^\n]*\)[ \t]*\n?)/gm, "")
    .replace(/(?:\n[ \t]*\[[^\]]+\]:[ \t]*#[ \t]*\([^\n]*\)[ \t]*(?=\n|$)|^[ \t]*\[[^\]]+\]:[ \t]*#[ \t]*\([^\n]*\)[ \t]*\n?)/gm, "");
}

function stripBareAnchors(source: string): string {
  return source.replace(
    /(<a\b[^>]*?\bhref\s*=\s*(?:"\s*https?:\/\/[^"]*"|'\s*https?:\/\/[^']*'|https?:\/\/[^\s>]+)(?:(?!<a\b)[\s\S])*?<\/a>)|<\/?a\b[^>]*>/gi,
    (_whole, withHref?: string) => withHref ?? ""
  );
}

const isCenteredTag = (tag: string, attrs: string) =>
  tag === "center" || /\balign\s*=\s*(?:"\s*center\s*"|'\s*center\s*'|center\b)|text-align\s*:\s*center\b/i.test(attrs);

function convertLists(source: string, br: string): string {
  const cleaned = source
    .replace(/(<(?:ul|ol)\b[^>]*>)\s+(?=<li\b)/gi, "$1")
    .replace(/(<\/li>)\s+(?=<(?:li|\/ul|\/ol)\b)/gi, "$1")
    .replace(/(<li\b[^>]*>)[ \t]*\n[ \t]*/gi, "$1")
    .replace(/[ \t]*\n[ \t]*(<\/li>)/gi, "$1");
  const stack: { type: "ul" | "ol"; index: number }[] = [];
  let out = "";
  let at = 0;
  for (const match of cleaned.matchAll(/<(\/?)(ul|ol|li)\b([^>]*)>/gi)) {
    out += cleaned.slice(at, match.index);
    const closing = Boolean(match[1]);
    const tag = match[2].toLowerCase() as "ul" | "ol" | "li";
    const attrs = match[3] ?? "";
    if (!closing && (tag === "ul" || tag === "ol")) {
      const startMatch = tag === "ol" ? /\bstart\s*=\s*["']?(\d+)/i.exec(attrs) : null;
      const start = startMatch ? Number.parseInt(startMatch[1], 10) : 1;
      stack.push({ type: tag, index: (Number.isFinite(start) ? start : 1) - 1 });
      out += br;
    } else if (closing && (tag === "ul" || tag === "ol")) {
      const idx = stack.map((entry) => entry.type).lastIndexOf(tag);
      if (idx !== -1) stack.splice(idx);
      out += br;
    } else if (!closing && tag === "li") {
      if (!stack.length) stack.push({ type: "ul", index: 0 });
      const top = stack[stack.length - 1];
      top.index += 1;
      const indent = "  ".repeat(stack.length - 1);
      out += `${br}${indent}${top.type === "ol" ? `${top.index}. ` : "- "}`;
    } else if (closing && tag === "li") {
      out += br;
    }
    at = match.index + match[0].length;
  }
  out += cleaned.slice(at);
  return out;
}

function convertContainers(source: string, br: string): string {
  const stack: { tag: string; centered: boolean }[] = [];
  let centerDepth = 0;
  let tildeOpen = false;
  let out = "";
  let at = 0;
  const matches = [...source.matchAll(/~~~|<(\/?)(center|div|p)\b([^>]*)>/gi)];
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    out += source.slice(at, match.index);
    if (match[0] === "~~~") {
      if (tildeOpen) {
        tildeOpen = false;
        if (centerDepth === 0) out += "~~~";
      } else if (matches.slice(i + 1).some((later) => later[0] === "~~~")) {
        tildeOpen = true;
        if (centerDepth === 0) out += "~~~";
      } else {
        out += "~~~";
      }
    } else {
      const closing = Boolean(match[1]);
      const tag = match[2].toLowerCase();
      const attrs = match[3] ?? "";
      if (!closing) {
        const centered = isCenteredTag(tag, attrs);
        stack.push({ tag, centered });
        if (centered) {
          centerDepth += 1;
          out += centerDepth === 1 && !tildeOpen ? "~~~" : br;
        } else {
          out += br;
        }
      } else {
        const idx = stack.map((entry) => entry.tag).lastIndexOf(tag);
        if (idx === -1) {
          out += br;
        } else {
          for (const frame of stack.splice(idx).reverse()) {
            if (frame.centered) {
              centerDepth -= 1;
              out += centerDepth === 0 && !tildeOpen ? "~~~" : br;
            } else {
              out += br;
            }
          }
        }
      }
    }
    at = match.index + match[0].length;
  }
  out += source.slice(at);
  if (centerDepth > 0 && !tildeOpen) out += "~~~";
  return out;
}

function resolveBreaks(source: string, br: string): string {
  const brEsc = escapeRegExp(br);
  return source
    .replace(new RegExp(`((?:^|${brEsc}|\\n)[ \\t]*(?:- |\\d+\\. ))(?:${brEsc})+`, "g"), "$1")
    .replace(new RegExp(`${brEsc}(?:[ \\t]*${brEsc})+`, "g"), br)
    .replace(new RegExp(`(^|\\n|~~~)[ \\t]*(?:${brEsc})+`, "g"), "$1")
    .replace(new RegExp(`(?:${brEsc})+[ \\t]*(?=\\n|~~~|$)`, "g"), "")
    .replace(new RegExp(`(?:${brEsc})+`, "g"), "\n");
}

function convertBlockquotes(source: string, br: string): string {
  let out = source;
  const innerPattern = /<blockquote\b[^>]*>((?:(?!<blockquote\b)[\s\S])*?)<\/blockquote>/gi;
  while (innerPattern.test(out)) {
    innerPattern.lastIndex = 0;
    out = out.replace(innerPattern, (_whole, inner: string) => {
      const body = resolveBreaks(inner.replace(/<br\s*\/?>/gi, "\n").replace(/~~~/g, ""), br).replace(/^[ \t]*\n|\n[ \t]*$/g, "");
      const quoted = body.split("\n").map((line) => `> ${line}`).join("\n");
      return `${br}${quoted}${br}`;
    });
  }
  return out;
}

/** HTML and AniList syntax normalization with code spans/blocks protected from further markup parsing. */
function prepare(source: string): { text: string; ctx: ParseContext } {
  const mark = pickSentinel(source, "\uE000");
  const br = pickSentinel(source, "\uE001");
  const blocks: string[] = [];
  const inlines: string[] = [];
  const stashBlock = (value: string) => {
    const id = blocks.length;
    blocks.push(value);
    return `${mark}B${id}${mark}`;
  };
  const stashInline = (value: string) => {
    const id = inlines.length;
    inlines.push(value);
    return `${mark}I${id}${mark}`;
  };

  let text = stripReferenceComments(source.replace(/\r\n?/g, "\n"));
  text = text.replace(/^[ \t]*```[^\n`]*\n([\s\S]*?)^[ \t]*```[ \t]*$/gm, (_whole, code: string) => stashBlock(code.replace(/\n$/, "")));
  text = text.replace(/<\/?[a-z][a-z0-9]*(?=[\s/>])[^>]*>/gi, (tag) =>
    tag.includes("\n") ? tag.replace(/\s*\n\s*/g, " ").replace(/\s+>/g, ">") : tag
  );
  text = text.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_whole, body: string) => {
    const unwrapped = /^\s*<code\b[^>]*>([\s\S]*?)<\/code>\s*$/i.exec(body)?.[1] ?? body;
    const cleaned = decode(unwrapped.replace(/<br\s*\/?>/gi, "\n").replace(LEFTOVER_TAG, "")).replace(/^\n+|\n+$/g, "");
    return stashBlock(cleaned);
  });
  text = text.replace(/(`+)(?!`)([^\n]+?)(?<!`)\1(?!`)|<code\b[^>]*>([\s\S]*?)<\/code>/gi, (whole, delim?: string, backtickBody?: string, htmlCodeBody?: string) => {
    if (delim && backtickBody !== undefined) {
      const content = delim.length >= 2 && backtickBody.length >= 2 && backtickBody.startsWith(" ") && backtickBody.endsWith(" ") && backtickBody.trim()
        ? backtickBody.slice(1, -1)
        : backtickBody;
      return stashInline(decode(content));
    }
    if (htmlCodeBody === undefined || /<a\b[^>]*\bhref\s*=/i.test(htmlCodeBody)) return whole;
    const cleaned = decode(htmlCodeBody.replace(/<br\s*\/?>/gi, "\n").replace(LEFTOVER_TAG, ""));
    return cleaned.includes("\n") ? stashBlock(cleaned.replace(/^\n+|\n+$/g, "")) : stashInline(cleaned);
  });

  text = stripBareAnchors(text);
  text = text
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
      const src = decode((srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3] ?? "").trim()).trim();
      if (!/^https?:\/\/\S+$/i.test(src)) return "";
      const widthMatch = /\bwidth\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
      const rawWidth = (widthMatch?.[1] ?? widthMatch?.[2] ?? widthMatch?.[3] ?? "").trim();
      const sizeMatch = /^(\d+(?:\.\d+)?(?:px|%)?)$/i.exec(rawWidth);
      return `img${sizeMatch?.[1] ?? ""}(${src})`;
    })
    // Markdown's own picture, ![alt](url), as AniList's img(url); [![](url)](link) then reads as a linked picture.
    .replace(/!\[[^\]]*\]\(\s*(https?:\/\/[^)\s]+)\s*\)/gi, "img($1)")
    .replace(
      /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>\s*(img(?:\d+(?:\.\d+)?(?:px|%)?)?\(\s*[^)\s]+\s*\))\s*<\/a>/gi,
      (whole, q1: string | undefined, q2: string | undefined, q3: string | undefined, imgPart: string) => {
        const href = decode((q1 ?? q2 ?? q3 ?? "").trim()).trim();
        return /^https?:\/\/\S+$/i.test(href) ? `[${imgPart}](${href})` : whole;
      }
    )
    .replace(/<hr\b[^>]*>/gi, `${br}---${br}`)
    .replace(/<h([1-6])\b([^>]*)>([\s\S]*?)<\/h[1-6]>/gi, (_whole, level: string, attrs: string, inner: string) => {
      const centered = isCenteredTag("h", attrs) || /<(?:center|(?:div|p)\b[^>]*\balign\s*=\s*["']?center)/i.test(inner);
      const body = inner
        .replace(/<\/?(?:center|div|p)\b[^>]*>/gi, " ")
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/\s*\n\s*/g, " ")
        .trim();
      const heading = `${"#".repeat(Number(level))} ${body}`;
      return centered ? `${br}<center>${heading}</center>${br}` : `${br}${heading}${br}`;
    });
  text = convertLists(text, br);
  text = convertContainers(text, br);
  text = convertBlockquotes(text, br);
  text = resolveBreaks(text, br);

  const markEsc = escapeRegExp(mark);
  return {
    text,
    ctx: {
      blocks,
      inlines,
      blockRe: new RegExp(`${markEsc}B(\\d+)${markEsc}`, "g"),
      blockSingleRe: new RegExp(`^\\s*${markEsc}B(\\d+)${markEsc}\\s*$`),
      inlineRe: new RegExp(`${markEsc}I(\\d+)${markEsc}`, "g"),
    },
  };
}

/** AniList markup as a list of parts (centred blocks and spoilers hold their own parts). */
export function parseAniListText(source: string): AniListPart[] {
  const { text, ctx } = prepare(source);
  const out: AniListPart[] = [];
  let at = 0;
  for (const match of text.matchAll(CENTER)) {
    if (match.index > at) body(text.slice(at, match.index), out, ctx);
    const inner: AniListPart[] = [];
    body(match[1].replace(/^\n+|\n+$/g, ""), inner, ctx);
    if (inner.length) out.push({ kind: "center", parts: inner });
    at = match.index + match[0].length;
  }
  if (at < text.length) body(text.slice(at), out, ctx);
  return out;
}

function body(source: string, out: AniListPart[], ctx: ParseContext) {
  let at = 0;
  for (const match of source.matchAll(SPOILER)) {
    if (match.index > at) media(source.slice(at, match.index), out, ctx);
    const inner: AniListPart[] = [];
    media(match[1].replace(/^\n+|\n+$/g, ""), inner, ctx);
    out.push({ kind: "spoiler", parts: inner });
    at = match.index + match[0].length;
  }
  if (at < source.length) media(source.slice(at), out, ctx);
}

/** The text with markup removed, for previews and accessibility labels. */
export function plainAniListText(source: string): string {
  const walk = (parts: AniListPart[]): string => parts.map((part) =>
    part.kind === "text" || part.kind === "link" ? part.text
      : part.kind === "code" ? `\n${part.text}\n`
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
  return <Pressable accessibilityRole="link" accessibilityLabel={`${label}, opens ${link}`} onPress={() => { openAniListUrl(link); }} style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>{image}</Pressable>;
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
  let runHasContent = false;
  let gallery: Extract<AniListPart, { kind: "image" }>[] = [];
  const textStyle = center ? [style, { textAlign: "center" as const }] : style;
  const flushText = () => {
    // A run of nothing but line breaks or whitespace between pictures is spacing, not text.
    if (run.length && runHasContent) blocks.push(<Text key={`t${blocks.length}`} style={textStyle}>{run}</Text>);
    run = [];
    runHasContent = false;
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
      if (part.text.trim()) runHasContent = true;
      const decoration = part.underline && part.strike ? "underline line-through" : part.underline ? "underline" : part.strike ? "line-through" : undefined;
      run.push(<Text key={index} style={[part.bold && { fontWeight: "800" }, part.italic && { fontStyle: "italic" }, decoration && { textDecorationLine: decoration },
        part.code && { fontFamily: "monospace", backgroundColor: c.border, fontSize: 13 }, part.heading && { fontWeight: "800", fontSize: 18 }]}>{part.text}</Text>);
    }
    else if (part.kind === "link") {
      runHasContent = true;
      run.push(<Text key={index} accessibilityRole="link" style={s.link} onPress={() => { openAniListUrl(part.url); }}>{part.text}</Text>);
    }
    else if (part.kind === "video") {
      runHasContent = true;
      run.push(<Text key={index} accessibilityRole="link" style={s.link} onPress={() => { void Linking.openURL(part.url).catch(() => undefined); }}>▶ {part.label}</Text>);
    }
    else if (part.kind === "break") run.push(<Fragment key={`b${index}`}>{"\n"}</Fragment>);
    else if (part.kind === "rule") { flush(); blocks.push(<View key={`r${index}`} style={{ alignSelf: "stretch", height: 1, backgroundColor: c.border, marginVertical: 8 }} />); }
    else if (part.kind === "code") {
      flush();
      blocks.push(
        <View key={`cd${index}`} style={{ alignSelf: "stretch", padding: 10, borderRadius: 8, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, marginVertical: 4 }}>
          <Text style={[style, { color: c.text, fontFamily: "monospace", fontSize: 13, lineHeight: 18 }]}>{part.text}</Text>
        </View>
      );
    }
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
