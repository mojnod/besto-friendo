import { useStrings } from "../data/languages";
import { Translatable } from "./translation";
import { Fragment, memo, useEffect, useMemo, useState, type ReactNode } from "react";
import { Linking, Pressable, Text, View, useWindowDimensions, type StyleProp, type TextStyle } from "react-native";
import { router } from "expo-router";
import { useUI } from "../design/ui";
import { youtubeThumbnail, youtubeVideoId } from "../data/youtube";
import { VideoPreview } from "./video-preview";
import { FadeImage } from "./fade-image";
import { CoverImage } from "./cover-image";
import { openImageViewer, showImageActions } from "./image-viewer-model";
import { normaliseImageUrl } from "../data/image-url";
import { cachedMedia, getOneMedia } from "../data/anilist/media-cache";
import { type Anime } from "../data/anime";

/** AniList's link blue, a shade darker on a light background so it stays readable on white. */
export function postLinkColor(background: string | undefined): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(background ?? "")?.[1];
  if (!hex) return "#3DB4F2";
  const [r, g, b] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? "#1C7FB8" : "#3DB4F2";
}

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
  | ({ kind: "text"; text: string; heading?: boolean; headingLevel?: number } & TextStyleFlags)
  | { kind: "link"; text: string; url: string }
  | { kind: "media"; id: number; type: "anime" | "manga"; url: string }
  | { kind: "image"; url: string; width: number | null; widthPercent?: number; link?: string }
  | { kind: "center"; parts: AniListPart[] }
  | { kind: "right"; parts: AniListPart[] }
  | { kind: "rule" }
  | { kind: "code"; text: string }
  | { kind: "video"; url: string; label: string }
  | { kind: "spoiler"; label?: string; parts: AniListPart[] }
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

type TextStyleFlags = { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; code?: boolean; heading?: boolean; headingLevel?: number };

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
    return { pathname: "/post/[key]", params: { key: second } };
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

// Allow parentheses in filenames like photo(1).png without ending the image early.
// A linked picture ([img(url)](link)) or a bare one; groups 1-3 + 4 are the linked form, 5-7 the bare one.
const MEDIA = /\[\s*(img)(\d+(?:\.\d+)?(?:px|%)?)?\(\s*((?:[^()\s]|\([^()\s]*\))+)\s*\)\s*\]\(\s*(https?:\/\/[^)\s]+)\s*\)|(img|webm|youtube)(\d+(?:\.\d+)?(?:px|%)?)?\(\s*((?:[^()\s]|\([^()\s]*\))+)\s*\)/gi;
const CENTER = /~~~([\s\S]*?)~~~/g;
const SPOILER = /~!([\s\S]*?)!~/g;
const LINK_MD = /\[([^[\]]+)\]\(\s*(https?:\/\/[^)\s]+)\s*\)/g;
/** A bare anilist.co title link, which AniList draws as a small card. */
const MEDIA_LINK = /^https?:\/\/(?:www\.)?anilist\.co\/(anime|manga)\/(\d+)(?:\/[^\s/?#]*)?\/?$/i;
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
  details: { label: string; body: string }[];
  rights: string[];
  blockRe: RegExp;
  blockSingleRe: RegExp;
  inlineRe: RegExp;
  detailRe: RegExp;
  rightRe: RegExp;
  headingRe: RegExp;
  /** A line holding nothing but a heading marker and bold or italic markers. */
  markersRe: RegExp;
  /** The heading level of the line being read, carried across pictures and links on that line. */
  heading: number;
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
    const title = MEDIA_LINK.exec(match[1]);
    if (title) out.push({ kind: "media", id: Number(title[2]), type: title[1].toLowerCase() as "anime" | "manga", url: match[1] });
    else out.push({ kind: "link", text: match[1], url: match[1] });
    at = match.index + match[0].length;
  }
  if (at < text.length) {
    const clean = decode(text.slice(at).replace(LEFTOVER_TAG, ""));
    if (clean) out.push({ kind: "text", text: clean, ...style });
  }
}

function inline(text: string, out: AniListPart[], style: TextStyleFlags = {}, ctx: ParseContext) {
  // Markers nest (bold inside a strikethrough, and so on), so each one's inside is read again with its style added.
  // ___both___ and ***both*** are bold and italic at once.
  text = text.replace(/(___|\*\*\*)(?![\s_*])([\s\S]+?)(?<![\s_*])\1/g, "<b><i>$2</i></b>");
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
  rows.forEach((raw, index) => {
    let row = raw;
    // A heading runs to the end of its line, so the line after a picture in it is still heading text.
    if (index > 0) ctx.heading = 0;
    const marked = ctx.headingRe.exec(row);
    if (marked) { ctx.heading = Number(marked[1]); row = row.slice(marked[0].length); }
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
    const canBreakAfterLast = last != null && (last.kind === "text" || last.kind === "link" || last.kind === "media" || last.kind === "image" || last.kind === "video" || last.kind === "break");
    if (index > 0 && canBreakAfterLast && !rowIsBlockOnly) out.push({ kind: "break" });
    if (ctx.heading) { emitLine(clean(row), out, { heading: true, headingLevel: ctx.heading }, ctx); return; }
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
    const isPercent = sizeText.endsWith("%");
    const target = normaliseImageUrl(decode(linked ? match[3] : match[7]));
    const width = Number.isFinite(size) && size > 0 && !isPercent ? size : null;
    const widthPercent = Number.isFinite(size) && size > 0 && isPercent ? Math.min(100, size) : undefined;
    if (kind === "img" && /^https?:\/\//i.test(target)) {
      out.push({ kind: "image", url: target, width, ...(widthPercent !== undefined ? { widthPercent } : {}), ...(linked ? { link: decode(match[4]) } : {}) });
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
const isRightTag = (attrs: string) =>
  /\balign\s*=\s*(?:"\s*right\s*"|'\s*right\s*'|right\b)|text-align\s*:\s*right\b/i.test(attrs);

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
  const details: { label: string; body: string }[] = [];
  const rights: string[] = [];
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
  const stashDetail = (label: string, body: string) => {
    const id = details.length;
    details.push({ label, body });
    return `${br}${mark}D${id}${mark}${br}`;
  };
  const stashRight = (body: string) => {
    const id = rights.length;
    rights.push(body);
    return `${br}${mark}R${id}${mark}${br}`;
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
  // Translate a small set of inline styles into the tags already handled by the text renderer.
  text = text.replace(/<span\b([^>]*)>([^<]*)<\/span>/gi, (_tag, attrs: string, body: string) => {
    if (/font-weight\s*:\s*(?:bold|[7-9]00)\b/i.test(attrs)) body = "<b>" + body + "</b>";
    if (/font-style\s*:\s*italic\b/i.test(attrs)) body = "<i>" + body + "</i>";
    if (/text-decoration\s*:\s*underline\b/i.test(attrs)) body = "<u>" + body + "</u>";
    return body;
  });
  text = text
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const srcMatch = /(?:^|\s)src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
      const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3]?.replace(/\/$/, "") ?? "").trim().replace(/^\/\//, "https://").replaceAll("(", "%28").replaceAll(")", "%29");
      if (!/^https?:\/\/\S+$/i.test(src)) return "";
      const widthMatch = /\bwidth\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
      const cssWidth = /(?:^|[;\s\x22\x27])width\s*:\s*(\d+(?:\.\d+)?(?:px|%))/i.exec(tag)?.[1];
      const rawWidth = (widthMatch?.[1] ?? widthMatch?.[2] ?? widthMatch?.[3]?.replace(/\/$/, "") ?? cssWidth ?? "").trim();
      const sizeMatch = /^(\d+(?:\.\d+)?(?:px|%)?)$/i.exec(rawWidth);
      return `img${sizeMatch?.[1] ?? ""}(${src})`;
    })
    // Markdown's own picture, ![alt](url), as AniList's img(url); [![](url)](link) then reads as a linked picture.
    .replace(/!\[[^\]]*\]\(\s*<?((?:https?:)?\/\/(?:[^()\s>]|\([^()\s>]*\))+)>?(?:\s+(?:"[^"]*"|\x27[^\x27]*\x27))?\s*\)/gi, "img($1)")
    .replace(
      /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>\s*(img(?:\d+(?:\.\d+)?(?:px|%)?)?\(\s*(?:[^()\s]|\([^()\s]*\))+\s*\))\s*<\/a>/gi,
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
  // A link around pictures or several lines (<a href="…">img(…) DECORATE\nimg(…)</a>) links each piece.
  text = text.replace(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi,
    (whole, q1: string | undefined, q2: string | undefined, q3: string | undefined, inner: string) => {
      const href = decode((q1 ?? q2 ?? q3 ?? "").trim()).trim();
      if (!/^https?:\/\/\S+$/i.test(href) || !/\n|\bimg(?:\d+(?:\.\d+)?(?:px|%)?)?\(/i.test(inner)) return whole;
      return linkEachPiece(inner, href);
    });
  text = text.replace(/<details\b[^>]*>([\s\S]*?)<\/details>/gi, (_whole, inner: string) => {
    const summaryMatch = /<summary\b[^>]*>([\s\S]*?)<\/summary>/i.exec(inner);
    const label = decode((summaryMatch?.[1] ?? "Details").replace(/<[^>]+>/g, "")).trim() || "Details";
    const bodyText = summaryMatch ? inner.slice(0, summaryMatch.index) + inner.slice(summaryMatch.index + summaryMatch[0].length) : inner;
    return stashDetail(label, bodyText.trim());
  });
  text = text.replace(/<(div|p)\b([^>]*)>([\s\S]*?)<\/\1>/gi, (whole, _tag: string, attrs: string, inner: string) => {
    if (!isRightTag(attrs)) return whole;
    return stashRight(inner.trim());
  });
  text = convertLists(text, br);
  text = convertContainers(text, br);
  text = convertBlockquotes(text, br);
  text = resolveBreaks(text, br);

  const markEsc = escapeRegExp(mark);
  // AniList reads #Title as a heading too, with or without a space after the #s.
  text = text.replace(/^([ \t]*(?:~~~)?)(#{1,6})(?!#)[ \t]*(?=\S)/gm, (_whole, space: string, hashes: string) => `${space}${mark}H${hashes.length}${mark}`);
  return {
    text,
    ctx: {
      blocks,
      inlines,
      details,
      rights,
      blockRe: new RegExp(`${markEsc}B(\\d+)${markEsc}`, "g"),
      blockSingleRe: new RegExp(`^\\s*${markEsc}B(\\d+)${markEsc}\\s*$`),
      inlineRe: new RegExp(`${markEsc}I(\\d+)${markEsc}`, "g"),
      detailRe: new RegExp(`${markEsc}D(\\d+)${markEsc}`, "g"),
      rightRe: new RegExp(`${markEsc}R(\\d+)${markEsc}`, "g"),
      headingRe: new RegExp(`^\\s*${markEsc}H(\\d)${markEsc}`),
      markersRe: new RegExp(`^[ \\t]*(?:${markEsc}H\\d${markEsc})?(?:_{1,3}|\\*{1,3})*[ \\t]*$`),
      heading: 0,
    },
  };
}

function expandContainers(source: string, out: AniListPart[], ctx: ParseContext, depth: number) {
  const tokenRe = new RegExp(`${ctx.detailRe.source}|${ctx.rightRe.source}`, "g");
  let at = 0;
  for (const match of source.matchAll(tokenRe)) {
    if (match.index > at) body(source.slice(at, match.index), out, ctx);
    if (match[1] !== undefined) {
      const detail = ctx.details[Number(match[1])];
      if (detail) out.push({ kind: "spoiler", label: detail.label, parts: depth < 4 ? parseAniListTextInner(detail.body, depth + 1) : [{ kind: "text" as const, text: detail.body }] });
    } else if (match[2] !== undefined) {
      const rightBody = ctx.rights[Number(match[2])];
      if (rightBody !== undefined) {
        const inner: AniListPart[] = depth < 4 ? parseAniListTextInner(rightBody, depth + 1) : [{ kind: "text" as const, text: rightBody }];
        if (inner.length) out.push({ kind: "right", parts: inner });
      }
    }
    at = match.index + match[0].length;
  }
  if (at < source.length) body(source.slice(at), out, ctx);
}

/** Wraps each picture and each line of text in a link to href, for an <a> around more than one line of text. */
function linkEachPiece(inner: string, href: string): string {
  const picture = /\bimg(\d+(?:\.\d+)?(?:px|%)?)?\(\s*((?:[^()\s]|\([^()\s]*\))+)\s*\)/gi;
  const linkText = (value: string) => {
    const words = value.replace(/<[^>]+>/g, "").replace(/[[\]]/g, "");
    if (!words.trim()) return value;
    const lead = /^\s*/.exec(words)?.[0] ?? "";
    const trail = /\s*$/.exec(words)?.[0] ?? "";
    return `${lead}[${words.trim()}](${href})${trail}`;
  };
  return inner.split("\n").map((line) => {
    let at = 0;
    let result = "";
    for (const match of line.matchAll(picture)) {
      result += linkText(line.slice(at, match.index)) + `[${match[0]}](${href})`;
      at = match.index + match[0].length;
    }
    return result + linkText(line.slice(at));
  }).join("\n");
}

type CentredPiece = { outside: string; inner?: string };

/**
 * Splits text at its ~~~centred~~~ blocks. Headings and bold or italic markers written just outside a block's ~~~
 * (#__~~~Title__~~~, or ~~~___Season___ on the next line) belong to the centred text, as on AniList.
 */
function centredPieces(text: string, ctx: ParseContext): CentredPiece[] {
  const pieces: CentredPiece[] = [];
  let at = 0;
  for (const match of text.matchAll(CENTER)) {
    pieces.push({ outside: text.slice(at, match.index), inner: match[1] });
    at = match.index + match[0].length;
  }
  const tail: CentredPiece = { outside: text.slice(at) };
  const closers = /^(?:_{1,3}|\*{1,3}|~~)+[ \t]*$/;
  [...pieces, tail].forEach((piece, index, all) => {
    const prev = all[index - 1];
    // Markers closing the previous block's line, right after its ~~~.
    const end = piece.outside.indexOf("\n");
    const head = end < 0 ? piece.outside : piece.outside.slice(0, end);
    if (prev?.inner !== undefined && head && closers.test(head) && (end >= 0 || piece.inner === undefined)) {
      prev.inner += head.trim();
      piece.outside = piece.outside.slice(head.length);
    }
    if (piece.inner === undefined) return;
    // Markers opening this block's line, right before its ~~~ …
    const cut = piece.outside.lastIndexOf("\n");
    const lead = piece.outside.slice(cut + 1);
    if (lead && ctx.markersRe.test(lead)) {
      piece.inner = lead.trim() + piece.inner;
      piece.outside = piece.outside.slice(0, cut + 1);
    } else if (!piece.outside && prev?.inner !== undefined) {
      // … or at the start of the line where the previous block closed (~~~A\n#~~~~~~B~~~).
      const last = /\n([^\n]*)$/.exec(prev.inner);
      if (last?.[1].trim() && ctx.markersRe.test(last[1])) {
        prev.inner = prev.inner.slice(0, last.index);
        piece.inner = last[1].trim() + piece.inner;
      }
    }
  });
  return [...pieces, tail];
}

function parseAniListTextInner(source: string, depth: number): AniListPart[] {
  const { text, ctx } = prepare(source);
  const out: AniListPart[] = [];
  const pieces = centredPieces(text, ctx);
  for (const piece of pieces) {
    if (piece.outside) expandContainers(piece.outside, out, ctx, depth);
    if (piece.inner === undefined) continue;
    ctx.heading = 0;
    const inner: AniListPart[] = [];
    expandContainers(piece.inner.replace(/^\n+|\n+$/g, ""), inner, ctx, depth);
    if (inner.length) out.push({ kind: "center", parts: inner });
    ctx.heading = 0;
  }
  return out;
}

/** AniList markup as a list of parts (centred blocks and spoilers hold their own parts). */
export function parseAniListText(source: string): AniListPart[] {
  if (!source) return [];
  try {
    return parseAniListTextInner(source, 0);
  } catch {
    return [{ kind: "text", text: source }];
  }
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
              : part.kind === "center" || part.kind === "right" || part.kind === "quote" ? `\n${walk(part.parts)}\n`
                : part.kind === "rule" ? "\n"
                  : part.kind === "spoiler" && part.label ? `[${part.label}]` : "[Spoiler]").join("");
  return walk(parseAniListText(source)).replace(/\n{3,}/g, "\n\n").trim();
}

/** Wraps a pasted picture or GIF link in AniList's image markup. */
export function imageMarkup(url: string): string {
  return `img(${url.trim()})`;
}

const MAX_IMAGE_HEIGHT = 480;
/** Browser headers so hosts behind Cloudflare/hotlink guards (such as Discord CDN) do not reject OkHttp/Glide. */
const EXTERNAL_IMAGE_HEADERS: Record<string, string> = {
  "User-Agent": "Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
};
const HEADING_STYLES: Record<number, { fontSize: number; lineHeight: number }> = {
  1: { fontSize: 22, lineHeight: 28 },
  2: { fontSize: 19, lineHeight: 25 },
  3: { fontSize: 17, lineHeight: 23 },
  4: { fontSize: 15, lineHeight: 21 },
  5: { fontSize: 14, lineHeight: 20 },
  6: { fontSize: 13, lineHeight: 19 },
};

function Picture({ url, width, widthPercent, link, inRow = false, maxWidth, visible = true }: { url: string; width: number | null; widthPercent?: number; link?: string; inRow?: boolean; maxWidth?: number; visible?: boolean }) {
  const { c } = useUI();
  const { width: screen } = useWindowDimensions();
  const max = Math.max(80, Math.min(maxWidth ?? (screen - 84), 560));
  // A picture's shape is only known once it loads; remembering it means it never changes height when it comes back.
  const [ratio, setRatio] = useState(() => RATIOS.get(url) ?? 4 / 3);
  const [attempt, setAttempt] = useState<"initial" | "retry" | "failed">("initial");
  const source = useMemo(() => attempt === "retry" ? { uri: url } : { uri: url, headers: EXTERNAL_IMAGE_HEADERS }, [url, attempt]);
  // Percentage widths (e.g. img50%, <img width="33%">) scale against the container so multi-column bio galleries match the web.
  const target = widthPercent !== undefined
    ? Math.max(24, Math.floor(max * (widthPercent / 100)) - (inRow && widthPercent < 95 ? 4 : 0))
    : (width ?? (inRow ? Math.floor((max - 6) / 2) : max));
  const shown = Math.min(target, max);
  const height = Math.min(shown / ratio, MAX_IMAGE_HEIGHT);
  const label = /\.gif(\?|$)/i.test(url) ? "GIF" : "Image";
  // Small inline pictures (emoji, sparkles) get no backing, which would draw them as dark dots while they load.
  const frame = { width: shown, maxWidth: "100%" as const, height, borderRadius: 8, backgroundColor: shown < 32 ? undefined : c.surface, marginVertical: inRow ? 0 : 4 };
  if (attempt === "failed") return null;
  const image = <FadeImage key={attempt} source={source} onError={() => setAttempt(attempt === "initial" ? "retry" : "failed")} accessibilityLabel={link ? undefined : label} contentFit="contain" allowDownscaling autoplay={visible} transition={0} priority={visible ? "high" : "low"}
    onLoad={(event) => { const { width: w, height: h } = event.source; if (w > 0 && h > 0) { rememberRatio(url, w / h); setRatio(w / h); } }}
    style={frame} />;
  // A tap opens the picture full screen (or its link, when it has one); holding it offers share, save and open.
  const actions = () => showImageActions(url, link ? { link, openLink: openAniListUrl } : undefined);
  if (!link && shown < 32) return <Pressable onLongPress={actions} style={{ maxWidth: "100%" }}>{image}</Pressable>;
  return <Pressable accessibilityRole={link ? "link" : "imagebutton"} accessibilityLabel={link ? `${label}, opens ${link}` : `${label}, opens full screen`}
    onPress={() => { if (link) openAniListUrl(link); else openImageViewer(url); }} onLongPress={actions}
    style={({ pressed }) => ({ maxWidth: "100%", opacity: pressed ? 0.75 : 1 })}>{image}</Pressable>;
}

function Spoiler({ parts, label, style, maxWidth, visible = true }: { parts: AniListPart[]; label?: string; style?: StyleProp<TextStyle>; maxWidth?: number; visible?: boolean }) {
  const { c, s } = useUI();
  const [open, setOpen] = useState(false);
  const t = useStrings();
  if (label) {
    return <View style={{ marginVertical: 3, gap: 6 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${t(open ? "Hide" : "Show")} ${label}`} accessibilityState={{ expanded: open }} onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => ({ alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, opacity: pressed ? 0.7 : 1 })}>
        <Text style={[s.small, { color: c.text, fontWeight: "700" }]}>{open ? "▾" : "▸"} {label}</Text>
      </Pressable>
      {open && <View style={{ paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: c.border }}>
        <AniListParts parts={parts} style={style} maxWidth={maxWidth ? Math.max(80, maxWidth - 12) : undefined} visible={visible} />
      </View>}
    </View>;
  }
  if (open) return <AniListParts parts={parts} style={style} maxWidth={maxWidth} visible={visible} />;
  return <Pressable accessibilityRole="button" accessibilityLabel={t("Show spoiler")} onPress={() => setOpen(true)} style={({ pressed }) => ({ alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, opacity: pressed ? 0.7 : 1, marginVertical: 2 })}>
    <Text style={[s.small, { color: c.text, fontWeight: "700" }]}>{t("Spoiler, tap to show")}</Text>
  </Pressable>;
}

function AniListParts({ parts, style, align = "left", maxWidth, visible = true }: { parts: AniListPart[]; style?: StyleProp<TextStyle>; align?: "left" | "center" | "right"; maxWidth?: number; visible?: boolean }) {
  const { c } = useUI();
  const linkColor = postLinkColor(c.background);
  // Consecutive text runs share one Text so they wrap together; pictures and spoilers sit on their own, and pictures
  // that follow one another (with at most a single line break between) share a wrapping row.
  const blocks: ReactNode[] = [];
  let run: ReactNode[] = [];
  let runHasContent = false;
  let gallery: Extract<AniListPart, { kind: "image" }>[] = [];
  let galleryBreaks = 0;
  const textStyle = align === "left" ? style : [style, { textAlign: align }];
  const justify = align === "center" ? "center" : align === "right" ? "flex-end" : "flex-start";
  const flushText = () => {
    // A run of nothing but line breaks or whitespace between pictures is spacing, not text.
    if (run.length && runHasContent) blocks.push(<Text key={`t${blocks.length}`} style={textStyle}>{run}</Text>);
    run = [];
    runHasContent = false;
  };
  const flushGallery = () => {
    if (gallery.length === 1) blocks.push(<View key={`g${blocks.length}`} style={{ alignSelf: justify, maxWidth: "100%" }}><Picture key={gallery[0].url} url={gallery[0].url} width={gallery[0].width} widthPercent={gallery[0].widthPercent} link={gallery[0].link} maxWidth={maxWidth} visible={visible} /></View>);
    else if (gallery.length > 1) blocks.push(<View key={`g${blocks.length}`} style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginVertical: 4, justifyContent: justify, maxWidth: "100%" }}>
      {gallery.map((image, index) => <Picture key={`${image.url}${index}`} url={image.url} width={image.width} widthPercent={image.widthPercent} link={image.link} maxWidth={maxWidth} visible={visible} inRow />)}
    </View>);
    gallery = [];
    galleryBreaks = 0;
  };
  const flush = () => { flushText(); flushGallery(); };
  parts.forEach((part, index) => {
    if (part.kind === "image") { flushText(); galleryBreaks = 0; gallery.push(part); return; }
    if (part.kind === "break" && gallery.length) {
      galleryBreaks += 1;
      if (galleryBreaks >= 2) flushGallery();
      return;
    }
    if (part.kind === "text" && gallery.length && !part.text.trim()) return;
    flushGallery();
    if (part.kind === "text") {
      if (part.text.trim()) runHasContent = true;
      const decoration = part.underline && part.strike ? "underline line-through" : part.underline ? "underline" : part.strike ? "line-through" : undefined;
      const headingStyle = part.heading ? (HEADING_STYLES[part.headingLevel ?? 3] ?? HEADING_STYLES[3]) : undefined;
      run.push(<Text key={index} style={[part.bold && { fontWeight: "800" }, part.italic && { fontStyle: "italic" }, decoration && { textDecorationLine: decoration },
        part.code && { fontFamily: "monospace", backgroundColor: c.border, fontSize: 13 }, part.heading && { fontWeight: "800", ...headingStyle }]}>{part.text}</Text>);
    }
    else if (part.kind === "link" || part.kind === "video") {
      const id = youtubeVideoId(part.url);
      if (id) {
        flush();
        const caption = part.kind === "link" && part.text !== part.url ? part.text : null;
        blocks.push(<View key={`youtube:${index}:${id}`} style={{ width: "100%", marginVertical: 4, gap: 4 }}>
          <VideoPreview url={part.url} thumbnail={youtubeThumbnail(id)} site="YouTube" visible={visible}
            label={caption ? `Play ${caption} on YouTube` : "Play YouTube video"} />
          {caption && <Text style={textStyle}>{caption}</Text>}
        </View>);
      } else {
        runHasContent = true;
        run.push(<Text key={index} accessibilityRole="link" style={{ color: linkColor, fontWeight: "600" }} onPress={() => openAniListUrl(part.url)}>
          {part.kind === "link" ? part.text : "▶ " + part.label}
        </Text>);
      }
    }
    else if (part.kind === "media") { flush(); blocks.push(<MediaCard key={`m${index}:${part.id}`} id={part.id} type={part.type} url={part.url} width={maxWidth} />); }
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
    else if (part.kind === "quote") { flush(); blocks.push(<View key={`q${index}`} style={{ alignSelf: "stretch", borderLeftWidth: 3, borderLeftColor: c.border, paddingLeft: 10, marginVertical: 2 }}><AniListParts parts={part.parts} style={[style, { color: c.muted }]} maxWidth={maxWidth ? Math.max(80, maxWidth - 13) : undefined} visible={visible} /></View>); }
    else if (part.kind === "center") { flush(); blocks.push(<View key={`c${index}`} style={{ alignSelf: "stretch", alignItems: "center" }}><AniListParts parts={part.parts} style={style} maxWidth={maxWidth} align="center" visible={visible} /></View>); }
    else if (part.kind === "right") { flush(); blocks.push(<View key={`rt${index}`} style={{ alignSelf: "stretch", alignItems: "flex-end" }}><AniListParts parts={part.parts} style={style} maxWidth={maxWidth} align="right" visible={visible} /></View>); }
    else { flush(); blocks.push(<Spoiler key={`s${index}`} parts={part.parts} label={part.label} style={textStyle} maxWidth={maxWidth} visible={visible} />); }
  });
  flush();
  return <View style={{ gap: 2, alignItems: align === "center" ? "center" : align === "right" ? "flex-end" : "stretch" }}>{blocks.length ? blocks : <Text style={[style, { color: c.muted }]} />}</View>;
}

const RELEASE_STATUS: Record<string, string> = {
  NOT_YET_RELEASED: "Not Yet Released", RELEASING: "Releasing", FINISHED: "Finished", CANCELLED: "Cancelled", HIATUS: "Hiatus",
};
const FORMAT_NAMES: Record<string, string> = { TV_SHORT: "TV Short", MOVIE: "Movie", SPECIAL: "Special", MUSIC: "Music", NOVEL: "Light Novel", ONE_SHOT: "One Shot", MANGA: "Manga" };

/** The line under a title card: format, release status and season, as AniList shows it. */
export function mediaCardDetails(anime: Anime, t: (text: string) => string): string {
  const format = anime.type ? FORMAT_NAMES[anime.type] ?? anime.type : null;
  const status = anime.releaseStatus ? RELEASE_STATUS[anime.releaseStatus] : null;
  const season = anime.kind !== "manga" && anime.year ? `${t(anime.season)} ${anime.year}` : anime.year ? String(anime.year) : null;
  return [format && t(format), status && t(status), season].filter(Boolean).join(" · ");
}

/**
 * A bare anilist.co title link, drawn as a small card like on AniList. Every card in view asks at once, and the
 * title cache sends those together as one request, reusing titles it already has.
 */
const MediaCard = memo(function MediaCard({ id, type, url, width }: { id: number; type: "anime" | "manga"; url: string; width?: number }) {
  const { c } = useUI();
  const t = useStrings();
  const [anime, setAnime] = useState<Anime | null | undefined>(() => cachedMedia(id) ?? undefined);
  useEffect(() => {
    if (anime) return;
    let live = true;
    void getOneMedia(id).then((found) => { if (live) setAnime(found); }).catch(() => { if (live) setAnime(null); });
    return () => { live = false; };
  }, [id, anime]);
  if (anime === null) {
    return <Text accessibilityRole="link" style={{ color: postLinkColor(c.background), fontWeight: "600" }} onPress={() => openAniListUrl(url)}>{url}</Text>;
  }
  const details = anime ? mediaCardDetails(anime, t) : "";
  return <Pressable
    accessibilityRole="link"
    accessibilityLabel={anime ? `${anime.title}${details ? `, ${details}` : ""}` : type === "manga" ? "Manga" : "Anime"}
    onPress={() => openAniListUrl(url)}
    // A set width: inside a centred block the card would otherwise shrink to its cover.
    style={({ pressed }) => ({ flexDirection: "row", width: Math.min(width ?? 320, 420), maxWidth: "100%", marginVertical: 4, borderRadius: 6, overflow: "hidden",
      backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, opacity: pressed ? 0.7 : 1 })}
  >
    <View style={{ width: 54, height: 76, backgroundColor: anime?.color || c.border }}>
      {anime?.cover ? <CoverImage uri={anime.cover} width={54} style={{ width: 54, height: 76 }} /> : null}
    </View>
    <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: 12, paddingVertical: 8, gap: 4 }}>
      <Text numberOfLines={2} style={{ color: c.text, fontSize: 14, fontWeight: "700" }}>{anime ? anime.title : " "}</Text>
      {details ? <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12 }}>{details}</Text> : null}
    </View>
  </Pressable>;
});

/** Shows AniList markup: text with links, pictures and GIFs, and tap-to-show spoilers. */
type ContentProps = { source: string; style?: StyleProp<TextStyle>; visible?: boolean };
export const AniListText = memo(function AniListText({ source, style, visible = true, mode, names, postId }: ContentProps & {
  mode?: "post" | "preview"; names?: string[]; postId?: string;
}) {
  if (mode === "preview") return <RenderedText source={source} style={style} visible={visible} />;
  return <Translatable source={source} mode={mode} names={names} postId={postId} visible={visible}>
    {text => <RenderedText source={text} style={style} visible={visible} />}
  </Translatable>;
});

const RenderedText = memo(function RenderedText({ source, style, visible = true }: ContentProps) {
  const parts = useMemo(() => parseAniListText(source), [source]);
  const [containerWidth, setContainerWidth] = useState<number | undefined>(undefined);
  return <View
    onLayout={(event) => {
      const next = Math.floor(event.nativeEvent.layout.width);
      if (next > 0 && next !== containerWidth) setContainerWidth(next);
    }}
    style={{ width: "100%" }}
  >
    <AniListParts parts={parts} style={style} maxWidth={containerWidth} visible={visible} />
  </View>;
});
