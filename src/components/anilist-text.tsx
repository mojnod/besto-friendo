import { useStrings } from "../data/languages";
import { Translatable } from "./translation";
import { Fragment, memo, useEffect, useMemo, useState, type ReactNode } from "react";
import { Linking, Platform, Pressable, Text, View, useWindowDimensions, type StyleProp, type TextStyle } from "react-native";
import { Image as ExpoImage } from "expo-image";
import { EncodingType, readAsStringAsync } from "expo-file-system/legacy";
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

/** Pictures this wide or smaller (emoji, sparkles) are drawn inside the line of text. */
const INLINE_PICTURE = 32;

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
  | ({ kind: "link"; text: string; url: string } & TextStyleFlags)
  | { kind: "media"; id: number; type: "anime" | "manga"; url: string }
  | { kind: "image"; url: string; width: number | null; widthPercent?: number; height?: number; link?: string }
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
// AniList allows a space before the size and before the bracket (img 220(url), img32% (url)).
const MEDIA = /\[\s*(img)\s?(\d+(?:\.\d+)?(?:px|%)?)?\s?\(\s*((?:[^()\s]|\([^()\s]*\))+)\s*\)\s*\]\(\s*(https?:\/\/(?:[^()\s]|\([^()\s]*\))+)\s*\)|(img|webm|youtube)\s?(\d+(?:\.\d+)?(?:px|%)?)?\s?\(\s*((?:[^()\s]|\([^()\s]*\))+)\s*\)/gi;
/** One picture in AniList's markup, for splitting a link around several pictures. */
const PICTURE = /img\s?(?:\d+(?:\.\d+)?(?:px|%)?)?\s?\(\s*(?:[^()\s]|\([^()\s]*\))+\s*\)/gi;
// A web address written without https:// counts when it has a path or a common ending ([Sauce](seiga.nicovideo.jp/seiga/im1)).
const LINK_MD = /\[([^[\]]+)\]\(\s*(https?:\/\/(?:[^()\s]|\([^()\s]*\))+|\/[^)\s]*|#[^)\s]*|(?:www\.)?(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^)\s]*|(?:www\.)?(?:[a-z0-9-]+\.)+(?:com|net|org|io|co|jp|me|dev|app|moe|tv|gg|xyz|cafe|art)(?![\w.]))\s*\)/g;
/** A bare anilist.co title link, which AniList draws as a small card. */
const MEDIA_LINK = /^https?:\/\/anilist\.co\/(anime|manga)\/(\d+)(?:\/[^\s?#]*)?$/i;
/** @Name links to that user's profile, as on AniList: after a space, a tag or the start of the text. */
const MENTION = /(?<![^\s>])@([A-Za-z0-9]+)/g;
const LINK_HTML = /<a\b[^>]*?\bhref\s*=\s*(?:"(\s*https?:\/\/[^"]+\s*)"|'(\s*https?:\/\/[^']+\s*)'|(\s*https?:\/\/[^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
const URL = /(https?:\/\/[^\s<>()\uE000]+[^\s<>().,!?;:'"\uE000])/g;

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", zwj: "\u200D", zwnj: "\u200C", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’",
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

// Tags left once links and styles are read: an <a> with no link (bios use it to colour words), <span>, <font>,
// <table>, <input> and the like. AniList drops tags it doesn't draw and keeps their text, and so does the app.
const LEFTOVER_TAG = /<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/gi;

/** HTML style tags and the style each one turns on. */
const STYLE_TAGS: Record<string, keyof StyleCounts> = { b: "b", strong: "b", i: "i", em: "i", u: "u", ins: "u", s: "s", del: "s", strike: "s" };
type StyleCounts = { b: number; i: number; s: number; u: number };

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
  /** Bold, italic, strikethrough and underline turned on so far; a style can start on one line and end on another. */
  style: StyleCounts;
  styleRe: RegExp;
  /** Characters written with a backslash (\* \_), shown as written. */
  escapes: string[];
  escapeRe: RegExp;
  /** Heights given to pictures with <img height>, by picture link. */
  heights: Map<string, number>;
  spoilerOpen: string;
  spoilerClose: string;
};

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function pickSentinel(source: string, base: string): string {
  let token = base;
  while (source.includes(token)) token += base;
  return token;
}

/** Text as shown: tags dropped, character references read and backslashed characters put back. */
function plain(text: string, ctx: ParseContext): string {
  return decode(text.replace(LEFTOVER_TAG, "")).replace(ctx.escapeRe, (_, id: string) => ctx.escapes[Number(id)] ?? "");
}

/** www.site.com and name@site.com, which AniList links like full addresses. */
const WWW = /(?<![\w/.@-])(www\.[^\s<>()]+[^\s<>().,!?;:'"])/;
const EMAIL = /(?<![\w.+-])([\w.+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})(?![\w-])/i;

function pushPlain(text: string, out: AniListPart[], style: TextStyleFlags, ctx: ParseContext) {
  text = text.replace(LEFTOVER_TAG, "");
  let at = 0;
  for (const match of text.matchAll(new RegExp(`${URL.source}|${MENTION.source}|${WWW.source}|${EMAIL.source}`, "gi"))) {
    if (match.index > at) {
      const clean = plain(text.slice(at, match.index), ctx);
      if (clean) out.push({ kind: "text", text: clean, ...style });
    }
    const title = match[1] ? MEDIA_LINK.exec(match[1]) : null;
    if (title) out.push({ kind: "media", id: Number(title[2]), type: title[1].toLowerCase() as "anime" | "manga", url: match[1] });
    else if (match[1]) out.push({ kind: "link", text: match[1], url: match[1], ...style });
    else if (match[2]) out.push({ kind: "link", text: `@${match[2]}`, url: `https://anilist.co/user/${match[2]}`, ...style });
    else if (match[3]) out.push({ kind: "link", text: match[3], url: `https://${match[3]}`, ...style });
    else out.push({ kind: "link", text: match[4], url: `mailto:${match[4]}`, ...style });
    at = match.index + match[0].length;
  }
  if (at < text.length) {
    const clean = plain(text.slice(at), ctx);
    if (clean) out.push({ kind: "text", text: clean, ...style });
  }
}

/** The styles turned on at this point in the text. */
function currentStyle(ctx: ParseContext): TextStyleFlags {
  const { b, i, s, u } = ctx.style;
  return { ...(b ? { bold: true } : {}), ...(i ? { italic: true } : {}), ...(s ? { strike: true } : {}), ...(u ? { underline: true } : {}) };
}

/** Reads text, turning styles on and off at their markers, which were paired when the text was prepared. */
function styled(text: string, ctx: ParseContext, each: (piece: string, style: TextStyleFlags) => void) {
  let at = 0;
  for (const match of text.matchAll(ctx.styleRe)) {
    if (match.index > at) each(text.slice(at, match.index), currentStyle(ctx));
    const key = match[1] as keyof StyleCounts;
    ctx.style[key] = Math.max(0, ctx.style[key] + (match[2] === "+" ? 1 : -1));
    at = match.index + match[0].length;
  }
  if (at < text.length) each(text.slice(at), currentStyle(ctx));
}

function inline(text: string, out: AniListPart[], style: TextStyleFlags = {}, ctx: ParseContext) {
  styled(text, ctx, (piece, look) => urls(piece, out, { ...style, ...look }, ctx));
}

function urls(text: string, out: AniListPart[], style: TextStyleFlags, ctx: ParseContext) {
  let at = 0;
  for (const match of text.matchAll(ctx.inlineRe)) {
    if (match.index > at) pushPlain(text.slice(at, match.index), out, style, ctx);
    const codeText = ctx.inlines[Number(match[1])];
    if (codeText) out.push({ kind: "text", text: codeText, ...style, code: true });
    at = match.index + match[0].length;
  }
  if (at < text.length) pushPlain(text.slice(at), out, style, ctx);
}

function links(text: string, out: AniListPart[], style: TextStyleFlags, ctx: ParseContext) {
  const pattern = new RegExp(`${LINK_MD.source}|${LINK_HTML.source}`, "gi");
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > at) inline(text.slice(at, match.index), out, style, ctx);
    const rawLabel = match[1] ?? match[6] ?? "";
    const written = decode((match[2] ?? match[3] ?? match[4] ?? match[5] ?? "").trim());
    // Links within AniList (/user/Name) lead to its site; a # link leads nowhere, so its words stay plain.
    const url = /^https?:\/\//i.test(written) ? written : written.startsWith("/") ? `https://anilist.co${written}` : written.startsWith("#") ? null : `https://${written}`;
    at = match.index + match[0].length;
    if (!url) { inline(rawLabel, out, style, ctx); continue; }
    const words = plain(rawLabel.replace(ctx.styleRe, "").replace(ctx.inlineRe, (_, idx: string) => ctx.inlines[Number(idx)] ?? ""), ctx).trim();
    const title = (!words || words === url) ? MEDIA_LINK.exec(url) : null;
    if (title) {
      styled(rawLabel, ctx, () => undefined);
      out.push({ kind: "media", id: Number(title[2]), type: title[1].toLowerCase() as "anime" | "manga", url });
      continue;
    }
    if (!words) { out.push({ kind: "link", text: url, url, ...style, ...currentStyle(ctx) }); styled(rawLabel, ctx, () => undefined); continue; }
    // A link keeps the look of the text around it, such as a heading's size, and its words can be styled too.
    styled(rawLabel, ctx, (piece, look) => {
      let from = 0;
      const add = (text: string, code: boolean) => { if (text) out.push({ kind: "link", text, url, ...style, ...look, ...(code ? { code: true } : {}) }); };
      for (const code of piece.matchAll(ctx.inlineRe)) {
        add(plain(piece.slice(from, code.index), ctx), false);
        add(ctx.inlines[Number(code[1])] ?? "", true);
        from = code.index + code[0].length;
      }
      add(plain(piece.slice(from), ctx), false);
    });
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

/** A line that draws a rule: ---, ***, ___ (spaces allowed between, as in * * *). */
const RULE_LINE = /^\s*(?:([-*_])(?:[ \t]*\1){2,}|\+{3,})\s*$/;

function lines(text: string, out: AniListPart[], ctx: ParseContext) {
  const rows = text.replace(/<br\s*\/?>/gi, "\n").split("\n");
  const clean = (value: string) => value.replace(/<\/?(center|p|div|span|h\d)\b[^>]*>/gi, "");
  rows.forEach((raw, index) => {
    let row = raw;
    // A heading runs to the end of its line, so the line after a picture in it is still heading text.
    if (index > 0) ctx.heading = 0;
    const marked = ctx.headingRe.exec(row);
    if (marked) { ctx.heading = Number(marked[1]); row = row.slice(marked[0].length); }
    if (RULE_LINE.test(row)) { out.push({ kind: "rule" }); return; }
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
    const height = ctx.heights.get(target);
    if (kind === "img" && /^https?:\/\//i.test(target)) {
      out.push({ kind: "image", url: target, width, ...(widthPercent !== undefined ? { widthPercent } : {}), ...(height ? { height } : {}), ...(linked ? { link: decode(match[4]) } : {}) });
    }
    else if (kind === "youtube") out.push({ kind: "video", url: /^https?:\/\//i.test(target) ? target : `https://youtu.be/${target}`, label: "YouTube video" });
    else if (kind === "webm" && /^https?:\/\//i.test(target)) out.push({ kind: "video", url: target, label: "Video" });
    // Not a picture after all (img (lol)): the words stay.
    else lines(match[0], out, ctx);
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

function convertContainers(source: string, br: string, spoilerOpen: string, spoilerClose: string): string {
  const stack: { tag: string; centered: boolean }[] = [];
  let centerDepth = 0;
  let tildeOpen = false;
  let out = "";
  let at = 0;
  const matches = [...source.matchAll(new RegExp(`~~~|<(\\/?)(center|div|p)\\b([^>]*)>|${escapeRegExp(spoilerOpen)}|${escapeRegExp(spoilerClose)}`, "gi"))];
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    out += source.slice(at, match.index);
    if (match[0] === spoilerOpen) {
      stack.push({ tag: "spoiler", centered: false });
      out += match[0];
    } else if (match[0] === spoilerClose) {
      // A spoiler closes the boxes opened inside it (~!<p align="center">img(…)!~ is a centred spoiler).
      const idx = stack.map((entry) => entry.tag).lastIndexOf("spoiler");
      if (idx !== -1) {
        for (const frame of stack.splice(idx).reverse()) {
          if (!frame.centered) continue;
          centerDepth -= 1;
          out += centerDepth === 0 && !tildeOpen ? "~~~" : br;
        }
      }
      out += match[0];
    } else if (match[0] === "~~~") {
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

/** [text][ref] and [ref] links whose address is given on a line of its own ([ref]: https://…), as in Markdown. */
function referenceLinks(text: string): string {
  const targets = new Map<string, string>();
  text = text.replace(/^[ \t]{0,3}\[([^\]\n]+)\]:[ \t]*<?(https?:\/\/[^\s>]+|\/[^\s>]*)>?(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?[ \t]*$\n?/gim, (_whole, name: string, url: string) => {
    targets.set(name.trim().toLowerCase(), url);
    return "";
  });
  if (!targets.size) return text;
  return text.replace(/\[([^[\]\n]+)\](?:\[([^[\]\n]*)\])?(?!\(|:)/g, (whole, label: string, name?: string) => {
    const url = targets.get((name || label).trim().toLowerCase());
    return url ? `[${label}](${url})` : whole;
  });
}

/** A Markdown table (| a | b | over |---|---|) as lines of its cells, which fit a phone better than columns. */
function flattenTables(text: string): string {
  return text.replace(/^([ \t]*\|?[^\n|]*\|[^\n]*)\n[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*\n((?:[ \t]*\|?[^\n|]*\|[^\n]*(?:\n|$))*)/gm,
    (_whole, head: string, rows: string) => [head, ...rows.split("\n").filter((row) => row.trim())]
      .map((row) => row.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim()).filter(Boolean).join("   ")).join("\n") + (rows.endsWith("\n") ? "\n" : ""));
}

/** <h1> 100 Days <h1>: a second opening tag closes the first, and a heading left open ends at the next blank line. */
function closeHeadings(text: string): string {
  let out = "";
  let at = 0;
  let open: string | null = null;
  for (const match of text.matchAll(/<(\/?)h([1-6])\b[^>]*>|\n[ \t]*\n/gi)) {
    out += text.slice(at, match.index);
    at = match.index + match[0].length;
    if (!match[0].startsWith("<")) {
      if (open) out += `</h${open}>`;
      open = null;
    } else if (match[1]) {
      open = null;
    } else {
      if (open) out += `</h${open}>`;
      open = match[2];
    }
    out += match[0];
  }
  return out + text.slice(at) + (open ? `</h${open}>` : "");
}

/**
 * Pairs the bold, italic and strikethrough markers (** __ * _ ~~) the way Markdown does, along with the HTML style
 * tags, and swaps each for a style marker. A style can then cover links and pictures and run onto the next line of a
 * paragraph, as on AniList. An HTML tag left open styles the rest, as in a browser.
 */
function pairStyles(text: string, mark: string): string {
  const token = (key: keyof StyleCounts, on: boolean) => `${mark}S${key}${on ? "+" : "-"}${mark}`;
  text = text.replace(/<(\/?)(b|strong|i|em|u|ins|s|del|strike)(?:\s[^<>]*)?>/gi, (_, close: string, tag: string) => token(STYLE_TAGS[tag.toLowerCase()], !close));
  // Markers can't sit inside links, pictures, tags or the app's own markers: those become stand-ins of the same length
  // (letters for words, spaces for markers) so the rules about what is next to a marker still work.
  const markEsc = escapeRegExp(mark);
  const guard = new RegExp(`${markEsc}[^${escapeRegExp(mark[0])}]*${markEsc}|<[^<>]*>|\\]\\(\\s*(?:[^()\\s]|\\([^()\\s]*\\))*\\s*\\)|${URL.source}|${MEDIA.source}`, "gi");
  const mask = text.replace(guard, (found) => found.startsWith(mark) || found.startsWith("<") ? " ".repeat(found.length)
    : found.startsWith("]") ? "]" + "a".repeat(found.length - 1) : "a".repeat(found.length));
  const space = (char: string | undefined) => !char || /\s/.test(char);
  // Punctuation as AniList's Markdown reader sees it: symbols such as ⊙ count as letters, so (⊙_⊙) keeps its _.
  const punct = (char: string | undefined) => !!char && /[!-/:-@[-`{-~\p{P}]/u.test(char);
  type Run = { char: string; start: number; length: number; left: number; right: number; open: boolean; close: boolean };
  const edits: { at: number; length: number; text: string }[] = [];
  const pair = (from: number, to: number) => {
    const runs: Run[] = [];
    for (const found of mask.slice(from, to).matchAll(/\*+|_+|~+/g)) {
      const char = found[0][0];
      if (char === "~" && found[0].length !== 2) continue;
      const start = from + found.index;
      const before = start > from ? mask[start - 1] : undefined;
      const after = start + found[0].length < to ? mask[start + found[0].length] : undefined;
      const leftFlank = !space(after) && (!punct(after) || space(before) || punct(before));
      // A marker starting a line can close one left open on the line above (__Finally!\n__img(…)), and one ending a
      // line can close after a space (#__~~~Title __), as AniList's reader allows.
      const lineStart = before === "\n";
      const lineEnd = after === undefined || after === "\n";
      const rightFlank = lineStart || (lineEnd && !!before) || (!space(before) && (!punct(before) || space(after) || punct(after)));
      // A double ** or __ pairs even with spaces inside it (__ welcome __ is bold on AniList).
      const word = (ch: string | undefined) => !!ch && /[\p{L}\p{N}]/u.test(ch);
      const loose = found[0].length === 2 && char !== "~" && !(char === "_" && word(before) && word(after));
      runs.push({ char, start, length: found[0].length, left: 0, right: 0,
        open: (char === "_" ? leftFlank && (!rightFlank || lineStart || punct(before)) : leftFlank) || (loose && !lineEnd),
        close: (char === "_" ? rightFlank && (lineStart || !leftFlank || punct(after)) : rightFlank) || (loose && !!before && !lineStart) });
    }
    const left = (run: Run) => run.length - run.left - run.right;
    runs.forEach((closer, c) => {
      while (closer.close && left(closer) > 0) {
        let found = -1;
        for (let o = c - 1; o >= 0; o--) {
          const opener = runs[o];
          if (opener.char !== closer.char || !opener.open || left(opener) <= 0) continue;
          if ((opener.close || closer.open) && (opener.length + closer.length) % 3 === 0 && !(opener.length % 3 === 0 && closer.length % 3 === 0)) continue;
          found = o;
          break;
        }
        if (found < 0) break;
        const opener = runs[found];
        const size = closer.char === "~" ? 2 : Math.min(left(opener), left(closer)) >= 2 ? 2 : 1;
        const key = closer.char === "~" ? "s" : size === 2 ? "b" : "i";
        edits.push({ at: opener.start + opener.length - opener.right - size, length: size, text: token(key, true) });
        opener.right += size;
        edits.push({ at: closer.start + closer.left, length: size, text: token(key, false) });
        closer.left += size;
        // Markers between a pair can no longer pair up.
        for (let k = found + 1; k < c; k++) runs[k].open = runs[k].close = false;
      }
    });
  };
  // Paragraphs: a blank line ends one, a heading is one, and a quote or list line starts one.
  const headingLine = new RegExp(`^[ \\t]*(?:~~~)?${markEsc}H\\d`);
  let start = 0;
  let at = 0;
  for (const line of text.split("\n")) {
    const end = at + line.length;
    if (!line.trim()) { pair(start, at); start = end + 1; }
    else if (headingLine.test(line)) { pair(start, at); pair(at, end); start = end + 1; }
    else if (/^\s*(?:>|&gt;|[-*+]\s|\d+\.\s)/.test(line)) { pair(start, at); start = at; }
    at = end + 1;
  }
  pair(start, text.length);
  for (const edit of edits.sort((a, b) => b.at - a.at)) text = text.slice(0, edit.at) + edit.text + text.slice(edit.at + edit.length);
  return text;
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
  const escapes: string[] = [];
  const heights = new Map<string, number>();
  // A box read on its own (<details>, a right-aligned block) gets back the code and backslashes stashed so far.
  const unstash = (value: string) => value
    .replace(new RegExp(`${escapeRegExp(mark)}([BIX])(\\d+)${escapeRegExp(mark)}`, "g"), (_, kind: string, id: string) =>
      kind === "B" ? `\n\`\`\`\n${blocks[Number(id)] ?? ""}\n\`\`\`\n` : kind === "I" ? `\`\`${inlines[Number(id)] ?? ""}\`\`` : `\\${escapes[Number(id)] ?? ""}`);
  const stashDetail = (label: string, body: string) => {
    const id = details.length;
    details.push({ label, body: unstash(body) });
    return `${br}${mark}D${id}${mark}${br}`;
  };
  const stashRight = (body: string) => {
    const id = rights.length;
    rights.push(unstash(body));
    return `${br}${mark}R${id}${mark}${br}`;
  };

  let text = stripReferenceComments(source.replace(/\r\n?/g, "\n")).replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "");
  text = referenceLinks(text);
  // A line of nothing but #s is an empty heading, which shows nothing.
  text = text.replace(/^[ \t]*#{1,6}[ \t]*$/gm, "");
  text = flattenTables(text);
  text = text.replace(/^[ \t]*```[^\n`]*\n([\s\S]*?)^[ \t]*```[ \t]*$/gm, (_whole, code: string) => stashBlock(code.replace(/\n$/, "")));
  // Lines indented four spaces (or a tab) after a blank line are a code block, as in Markdown; indented markup is not.
  text = text.replace(/(^|\n[ \t]*\n)((?:(?: {4}|\t)[^\n]*(?:\n|$))+)/g, (whole, before: string, block: string) => {
    if (!block.trim() || /<|img\s?\d*%?\s?\(|~~~|\]\(|~!/i.test(block)) return whole;
    const code = block.replace(/\n$/, "").split("\n").map((line) => line.replace(/^(?: {4}|\t)/, "")).join("\n");
    return `${before}${stashBlock(code)}${block.endsWith("\n") ? "\n" : ""}`;
  });
  // Title\n=== and Title\n--- are headings (even --), as in Markdown.
  text = text.replace(/^(?![ \t]*(?:[#>]|&gt;|[-*+][ \t]|\d+\.[ \t]|~~~|<|img\s?\d*%?\s?\())([^\n]*\S[^\n]*)\n[ \t]*(=+|-{2,})[ \t]*$/gim,
    (whole, title: string, underline: string) => RULE_LINE.test(title) ? whole : `${underline[0] === "=" ? "#" : "##"} ${title.trim()}`);
  text = text.replace(/<\/?[a-z][a-z0-9]*(?=[\s/>])[^>]*>/gi, (tag) =>
    tag.includes("\n") ? tag.replace(/\s*\n\s*/g, " ").replace(/\s+>/g, ">") : tag
  );
  text = text.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_whole, body: string) => {
    const unwrapped = /^\s*<code\b[^>]*>([\s\S]*?)<\/code>\s*$/i.exec(body)?.[1] ?? body;
    const cleaned = decode(unwrapped.replace(/<br\s*\/?>/gi, "\n").replace(LEFTOVER_TAG, "")).replace(/^\n+|\n+$/g, "");
    return stashBlock(cleaned);
  });
  text = text.replace(/(`+)(?!`)((?:[^\n]|\n(?![ \t]*\n))+?)(?<!`)\1(?!`)|<code\b[^>]*>([\s\S]*?)<\/code>/gi, (whole, delim?: string, backtickBody?: string, htmlCodeBody?: string) => {
    if (delim && backtickBody !== undefined) {
      backtickBody = backtickBody.replace(/\n/g, " ");
      const content = delim.length >= 2 && backtickBody.length >= 2 && backtickBody.startsWith(" ") && backtickBody.endsWith(" ") && backtickBody.trim()
        ? backtickBody.slice(1, -1)
        : backtickBody;
      return stashInline(decode(content));
    }
    if (htmlCodeBody === undefined || /<a\b[^>]*\bhref\s*=/i.test(htmlCodeBody)) return whole;
    const cleaned = decode(htmlCodeBody.replace(/<br\s*\/?>/gi, "\n").replace(LEFTOVER_TAG, ""));
    return cleaned.includes("\n") ? stashBlock(cleaned.replace(/^\n+|\n+$/g, "")) : stashInline(cleaned);
  });

  // A backslash shows the next character as written (\* \_ \#), as in ¯\\_(ツ)_/¯.
  text = text.replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, (_, char: string) => {
    escapes.push(char);
    return `${mark}X${escapes.length - 1}${mark}`;
  });
  // <https://…> is a plain link; an <a> holding just ">" is a word, not the start of a quote.
  text = text.replace(/<(https?:\/\/[^\s<>]+)>/gi, "$1").replace(/(<a\b(?![^>]*\bhref)[^>]*>)\s*(?:>|&gt;)/gi, "$1&#62;");
  text = stripBareAnchors(text);
  // Translate a small set of inline styles into the tags already handled by the text renderer.
  text = text.replace(/<span\b([^>]*)>([^<]*)<\/span>/gi, (_tag, attrs: string, body: string) => {
    if (/font-weight\s*:\s*(?:bold|[7-9]00)\b/i.test(attrs)) body = "<b>" + body + "</b>";
    if (/font-style\s*:\s*italic\b/i.test(attrs)) body = "<i>" + body + "</i>";
    if (/text-decoration\s*:\s*underline\b/i.test(attrs)) body = "<u>" + body + "</u>";
    return body;
  });
  text = text
    .replace(/<im(?:g|age)\b[^>]*>/gi, (tag) => {
      const srcMatch = /(?:^|\s)src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
      const src = (srcMatch?.[1] ?? srcMatch?.[2] ?? srcMatch?.[3]?.replace(/\/$/, "") ?? "").trim().replace(/^\/\//, "https://")
        .replaceAll("(", "%28").replaceAll(")", "%29").replace(/\s/g, "%20");
      if (!/^https?:\/\/\S+$/i.test(src)) return "";
      const heightMatch = /(?:^|\s)height\s*=\s*["']?(\d+(?:\.\d+)?)(?:px)?["']?(?=[\s/>])/i.exec(tag);
      if (heightMatch) heights.set(normaliseImageUrl(decode(src)), Number(heightMatch[1]));
      const widthMatch = /(?:^|\s)width\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
      const cssWidth = /(?:^|[;\s\x22\x27])width\s*:\s*(\d+(?:\.\d+)?(?:px|%))/i.exec(tag)?.[1];
      const rawWidth = (widthMatch?.[1] ?? widthMatch?.[2] ?? widthMatch?.[3]?.replace(/\/$/, "") ?? cssWidth ?? "").trim();
      const sizeMatch = /^(\d+(?:\.\d+)?(?:px|%)?)$/i.exec(rawWidth);
      return `img${sizeMatch?.[1] ?? ""}(${src})`;
    })
    // A link to /activity/1 (no site) is on anilist.co, so pictures inside it link there too.
    .replace(/\]\(\s*(\/(?!\/)[^()\s]*)\s*\)/g, "](https://anilist.co$1)")
    // Markdown's own picture, ![alt](url), as AniList's img(url); [![](url)](link) then reads as a linked picture.
    .replace(/(?<!(?:^|[^~])~)!\[[^\]]*\]\(\s*<?((?:https?:)?\/\/(?:[^()\s>]|\([^()\s>]*\))+)>?(?:\s+(?:"[^"]*"|\x27[^\x27]*\x27))?\s*\)/gi, "img($1)")
    .replace(
      /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>\s*(img(?:\d+(?:\.\d+)?(?:px|%)?)?\(\s*(?:[^()\s]|\([^()\s]*\))+\s*\))\s*<\/a>/gi,
      (whole, q1: string | undefined, q2: string | undefined, q3: string | undefined, imgPart: string) => {
        const href = decode((q1 ?? q2 ?? q3 ?? "").trim()).trim();
        return /^https?:\/\/\S+$/i.test(href) ? `[${imgPart}](${href})` : whole;
      }
    )
    // A link around pictures and words ([<img><img>](link), [Playlist img22(…)](link)) links each piece.
    .replace(/\[([^[\]]*?img\s?(?:\d+(?:\.\d+)?(?:px|%)?)?\s?\(\s*(?:[^()\s]|\([^()\s]*\))+\s*\)[^[\]]*)\]\(\s*(https?:\/\/(?:[^()\s]|\([^()\s]*\))+)\s*\)/gi,
      (whole, inner: string, href: string) => inner.replace(PICTURE, "").trim() || (inner.match(PICTURE)?.length ?? 0) > 1 ? linkEachPiece(inner, href) : whole)
    // A link's words can run onto a second line; an empty [](…) shows nothing.
    .replace(/\[([^[\]\n]*\n[^[\]]*?)\]\((?=\s*(?:https?:\/\/|\/|www\.))/g, (_whole, label: string) => `[${label.replace(/\s*\n\s*/g, " ")}](`)
    .replace(/(?<![!\]])\[\s*\]\(\s*(?:[^()\s]|\([^()\s]*\))*\s*\)/g, "");
  text = closeHeadings(text)
    .replace(/<hr\b[^>]*>/gi, `${br}---${br}`)
    .replace(/<h([1-6])\b([^>]*)>([\s\S]*?)<\/h[1-6]>/gi, (_whole, level: string, attrs: string, inner: string) => {
      const centered = isCenteredTag("h", attrs) || /<(?:center|(?:div|p)\b[^>]*\balign\s*=\s*["']?center)/i.test(inner);
      const body = inner
        .replace(/<\/?(?:center|div|p)\b[^>]*>/gi, " ")
        .replace(/<br\s*\/?>/gi, " ")
        .replace(/\s*\n\s*/g, " ")
        .trim();
      if (!body) return br;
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
  // ~! and !~ that pair up are spoilers; marking them now keeps them apart from ~~~ (~~~~!…!~~~~ is a centred spoiler).
  const spoilerOpen = `${mark}SO${mark}`;
  const spoilerClose = `${mark}SC${mark}`;
  {
    const opens: number[] = [];
    const pairs: [number, number][] = [];
    for (const token of text.matchAll(/~!|!~/g)) {
      if (token[0] === "~!") opens.push(token.index);
      else if (opens.length && opens.at(-1)! + 2 <= token.index) pairs.push([opens.pop()!, token.index]);
    }
    const marks = pairs.flatMap(([open, close]) => [[open, spoilerOpen], [close, spoilerClose]] as [number, string][]).sort((a, b) => b[0] - a[0]);
    for (const [index, token] of marks) text = text.slice(0, index) + token + text.slice(index + 2);
  }
  text = convertLists(text, br);
  text = convertContainers(text, br, spoilerOpen, spoilerClose);
  text = convertBlockquotes(text, br);
  text = resolveBreaks(text, br);

  const markEsc = escapeRegExp(mark);
  // AniList reads #Title as a heading too, with or without a space after the #s; #Title# drops the closing #s.
  text = text.replace(/^([ \t]*(?:~~~)?)(#{1,6})(?!#)([ \t]*)(?=\S)([^\n]*)$/gm, (_whole, space: string, hashes: string, gap: string, rest: string) =>
    `${space}${mark}H${hashes.length}${mark}${!gap || /\s#+\s*$/.test(rest) ? rest.replace(/\s*#+\s*$/, "") || rest : rest}`);
  text = pairStyles(text, mark);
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
      markersRe: new RegExp(`^[ \\t]*(?:${markEsc}H\\d${markEsc})?(?:${markEsc}S[bisu][+-]${markEsc}|_{1,3}|\\*{1,3}|[ \\t])*$`),
      heading: 0,
      style: { b: 0, i: 0, s: 0, u: 0 },
      styleRe: new RegExp(`${markEsc}S([bisu])([+-])${markEsc}`, "g"),
      escapes,
      escapeRe: new RegExp(`${markEsc}X(\\d+)${markEsc}`, "g"),
      heights,
      spoilerOpen,
      spoilerClose,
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

type Box = { kind: "text"; text: string } | { kind: "center" | "spoiler" | "root"; nodes: Box[]; quoted?: boolean };

/**
 * Splits text into its ~~~centred~~~ blocks and ~!spoilers!~, which can hold each other (a centred spoiler holding a
 * centred title). A ~~~ with nothing to close it is shown as written. A heading, bold or italic marker written just
 * before a block's ~~~ (#__~~~Title__~~~) belongs to the centred text, as on AniList.
 */
function boxes(text: string, ctx: ParseContext): Box[] {
  const root: Box = { kind: "root", nodes: [] };
  const stack: Extract<Box, { nodes: Box[] }>[] = [root];
  const top = () => stack[stack.length - 1];
  const addText = (value: string) => {
    if (!value) return;
    const last = top().nodes.at(-1);
    if (last?.kind === "text") last.text += value;
    else top().nodes.push({ kind: "text", text: value });
  };
  const close = () => { const node = stack.pop()!; top().nodes.push(node); };
  const tokens = [...text.matchAll(new RegExp(`~~~|${escapeRegExp(ctx.spoilerOpen)}|${escapeRegExp(ctx.spoilerClose)}`, "g"))];
  let at = 0;
  tokens.forEach((token, index) => {
    addText(text.slice(at, token.index));
    at = token.index + token[0].length;
    if (token[0] === ctx.spoilerOpen) { stack.push({ kind: "spoiler", nodes: [] }); return; }
    if (token[0] === ctx.spoilerClose) {
      if (!stack.some((frame) => frame.kind === "spoiler")) return;
      while (top().kind !== "spoiler") close();
      close();
      return;
    }
    if (top().kind === "center") { close(); return; }
    // A ~~~ opens a centred block only when another closes it before the spoiler it is in ends.
    let depth = 0;
    let closes = false;
    for (const later of tokens.slice(index + 1)) {
      if (later[0] === ctx.spoilerOpen) depth += 1;
      else if (later[0] === ctx.spoilerClose) { if (!depth) break; depth -= 1; }
      else if (!depth) { closes = true; break; }
    }
    if (!closes) { addText("~~~"); return; }
    const centre: Box = { kind: "center", nodes: [] };
    const parent = top();
    const last = parent.nodes.at(-1);
    if (last?.kind === "text") {
      // Markers opening this block's line, right before its ~~~ …
      const cutAt = last.text.lastIndexOf("\n");
      let lead = last.text.slice(cutAt + 1);
      // … and a quote's > (>~~~Hello~~~), or a quote on the line above that this line carries on, quote the block.
      const quoteMark = /^\s*(?:>|&gt;)\s?/.exec(lead);
      const rest = quoteMark ? lead.slice(quoteMark[0].length) : lead;
      const above = cutAt >= 0 ? last.text.slice(0, cutAt).split("\n").at(-1) ?? "" : "";
      const onlyMarkers = !rest.trim() || ctx.markersRe.test(rest);
      if (onlyMarkers && (quoteMark || /^\s*(?:>|&gt;)\s*\S/.test(above))) centre.quoted = true;
      if (onlyMarkers && (quoteMark || rest.trim())) {
        lead = rest;
        last.text = last.text.slice(0, cutAt + 1);
        if (!last.text) parent.nodes.pop();
        if (lead.trim()) centre.nodes.push({ kind: "text", text: lead.trim() });
      }
    } else if (last?.kind === "center") {
      // … or at the start of the line where the previous block closed (~~~A\n#~~~~~~B~~~).
      const tail = last.nodes.at(-1);
      const line = tail?.kind === "text" ? /\n([^\n]*)$/.exec(tail.text) : null;
      if (tail?.kind === "text" && line?.[1].trim() && ctx.markersRe.test(line[1])) {
        tail.text = tail.text.slice(0, line.index);
        centre.nodes.push({ kind: "text", text: line[1].trim() });
      }
    }
    stack.push(centre);
  });
  addText(text.slice(at));
  while (stack.length > 1) close();
  return root.nodes;
}

/** A box's contents without the blank lines at its start and end. */
function trimmed(nodes: Box[], pattern: RegExp): Box[] {
  const list = [...nodes];
  const first = list[0];
  if (first?.kind === "text") list[0] = { kind: "text", text: first.text.replace(new RegExp(`^(?:${pattern.source})`), "") };
  const last = list.at(-1);
  if (last?.kind === "text") list[list.length - 1] = { kind: "text", text: last.text.replace(new RegExp(`(?:${pattern.source.replace(/\^|\$/g, "")})$`), "") };
  return list;
}

function emitBoxes(nodes: Box[], out: AniListPart[], ctx: ParseContext, depth: number) {
  // Text on the next line after a spoiler (or on the line before it) stays on its own line, not beside the spoiler.
  const lineBreak = () => { const last = out.at(-1); if (last && last.kind !== "break") out.push({ kind: "break" }); };
  nodes.forEach((node, index) => {
    if (node.kind === "text") {
      const afterSpoiler = out.at(-1)?.kind === "spoiler" && /^[ \t]*\n/.test(node.text) && !!node.text.trim();
      if (afterSpoiler) lineBreak();
      expandContainers(afterSpoiler ? node.text.replace(/^[ \t]*\n/, "") : node.text, out, ctx, depth);
      return;
    }
    if (node.kind === "center") {
      ctx.heading = 0;
      const inner: AniListPart[] = [];
      emitBoxes(trimmed(node.nodes, /\n+/), inner, ctx, depth);
      const box: AniListPart = { kind: "center", parts: inner };
      const previous = out.at(-1);
      if (!inner.length) { /* nothing to show */ }
      else if (!node.quoted) out.push(box);
      else if (previous?.kind === "quote") previous.parts.push(box);
      else out.push({ kind: "quote", parts: [box] });
      ctx.heading = 0;
      return;
    }
    if (node.kind !== "spoiler") return;
    const before = nodes[index - 1];
    if (before?.kind === "text" && /\n[ \t]*$/.test(before.text) && (out.at(-1)?.kind === "text" || out.at(-1)?.kind === "link")) lineBreak();
    // ~!{Label} names the spoiler, as some AniList bios use it.
    let contents = node.nodes;
    let label: string | undefined;
    const first = contents[0];
    const named = first?.kind === "text" ? /^\s*\{([^{}\n]{1,60})\}/.exec(first.text) : null;
    if (first?.kind === "text" && named) {
      label = plain(named[1], ctx).trim() || undefined;
      contents = [{ kind: "text", text: first.text.slice(named[0].length) }, ...contents.slice(1)];
    }
    // A heading on the line where the spoiler starts is not part of what it hides.
    const heading = ctx.heading;
    ctx.heading = 0;
    const inner: AniListPart[] = [];
    emitBoxes(trimmed(contents, /\s*\n+\s*/), inner, ctx, depth);
    ctx.heading = heading;
    out.push({ kind: "spoiler", ...(label ? { label } : {}), parts: inner });
  });
}

function parseAniListTextInner(source: string, depth: number): AniListPart[] {
  const { text, ctx } = prepare(source);
  const out: AniListPart[] = [];
  emitBoxes(boxes(text, ctx), out, ctx, depth);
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

/**
 * Pulls > quotes out before pictures and lines are read, so a quote keeps its pictures, and the lines that follow it
 * up to a blank line stay in it, as in Markdown. A quote inside a quote (>>) nests.
 */
function quotes(source: string, out: AniListPart[], ctx: ParseContext, depth = 0) {
  const rows = source.split("\n");
  const isQuote = (row: string) => /^\s*(?:>|&gt;)/.test(row);
  const ends = (row: string) => !row.trim() || /^\s*(?:#|-{3,}\s*$|\*{3,}\s*$|_{3,}\s*$|~~~|```|[-*+•]\s|\d+\.\s)/.test(row) || ctx.headingRe.test(row);
  let plain: string[] = [];
  const flushPlain = () => {
    if (plain.length) media(plain.join("\n"), out, ctx);
    plain = [];
  };
  for (let index = 0; index < rows.length; index++) {
    if (!isQuote(rows[index]) || depth >= 4) { plain.push(rows[index]); continue; }
    // A line break before the quote belongs to the text above it.
    if (plain.length) plain.push("");
    flushPlain();
    const quoted: string[] = [];
    while (index < rows.length && (isQuote(rows[index]) || (quoted.length && !ends(rows[index])))) {
      quoted.push(rows[index].replace(/^\s*(?:>|&gt;) ?/, ""));
      index++;
    }
    index--;
    const parts: AniListPart[] = [];
    quotes(quoted.join("\n"), parts, ctx, depth + 1);
    if (parts.length) out.push({ kind: "quote", parts });
  }
  if (plain.length && plain.at(-1) === "" && out.at(-1)?.kind === "quote") plain.shift();
  flushPlain();
}

function body(source: string, out: AniListPart[], ctx: ParseContext) {
  quotes(source, out, ctx);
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
  // Sized like AniList's own headings next to its body text, so a line that fits on the website fits here too.
  1: { fontSize: 19, lineHeight: 24 },
  2: { fontSize: 17, lineHeight: 22 },
  3: { fontSize: 15, lineHeight: 20 },
  4: { fontSize: 14, lineHeight: 19 },
  5: { fontSize: 13, lineHeight: 18 },
  6: { fontSize: 13, lineHeight: 18 },
};

const RASTER = /\.(?:png|jpe?g|gif|webp|avif|bmp|ico)(?:[?#]|$)/i;
const BLANK_CHECKS = new Map<string, Promise<boolean>>();

/**
 * Android draws SVGs, but not ones that carry HTML inside a <foreignObject> (many bio "cards", like Spotify data
 * cards), which load as an empty box. The start of the copy expo-image already saved tells, with no second download.
 */
function drawsBlank(url: string): Promise<boolean> {
  if (Platform.OS !== "android" || RASTER.test(url)) return Promise.resolve(false);
  let check = BLANK_CHECKS.get(url);
  if (!check) {
    check = (async () => {
      const path = await ExpoImage.getCachePathAsync(url);
      if (!path) return false;
      const head = atob(await readAsStringAsync(path.startsWith("file://") ? path : `file://${path}`, { encoding: EncodingType.Base64, position: 0, length: 16384 }));
      return /<svg[\s>]/i.test(head) && /<foreignObject[\s>]/i.test(head);
    })().catch(() => false);
    BLANK_CHECKS.set(url, check);
  }
  return check;
}

function Picture({ url, width, widthPercent, link, inRow = false, maxWidth, visible = true }: { url: string; width: number | null; widthPercent?: number; link?: string; inRow?: boolean; maxWidth?: number; visible?: boolean }) {
  const { c } = useUI();
  const { width: screen } = useWindowDimensions();
  const max = Math.max(80, Math.min(maxWidth ?? (screen - 84), 560));
  // A picture's shape is only known once it loads; remembering it means it never changes height when it comes back.
  const [ratio, setRatio] = useState(() => RATIOS.get(url) ?? 4 / 3);
  const [attempt, setAttempt] = useState<"initial" | "retry" | "failed">("initial");
  const [blank, setBlank] = useState(false);
  const t = useStrings();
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
    onLoad={(event) => {
      const { width: w, height: h } = event.source;
      if (w > 0 && h > 0) { rememberRatio(url, w / h); setRatio(w / h); }
      void drawsBlank(url).then((yes) => { if (yes) setBlank(true); });
    }}
    style={frame} />;
  // A tap opens the picture full screen (or its link, when it has one); holding it offers share, save and open.
  const actions = () => showImageActions(url, link ? { link, openLink: openAniListUrl } : undefined);
  // A picture the phone can't draw opens on the web instead of sitting there as an empty box.
  if (blank) return <Pressable accessibilityRole="link" accessibilityLabel={t("This picture only shows on the web")} onPress={() => openAniListUrl(link ?? url)} onLongPress={actions}
    style={({ pressed }) => ({ width: shown, maxWidth: "100%", marginVertical: inRow ? 0 : 4, paddingVertical: 12, paddingHorizontal: 12, borderRadius: 8, borderWidth: 1, borderColor: c.border,
      backgroundColor: c.surface, flexDirection: "row", alignItems: "center", gap: 8, opacity: pressed ? 0.75 : 1 })}>
    <Text style={{ flex: 1, color: c.muted, fontSize: 13 }}>{t("This picture only shows on the web")}</Text>
    <Text style={{ color: c.accent, fontSize: 13, fontWeight: "700" }}>{t("Open in browser")}</Text>
  </Pressable>;
  if (!link && shown < 32) return <Pressable onLongPress={actions} style={{ maxWidth: "100%" }}>{image}</Pressable>;
  return <Pressable accessibilityRole={link ? "link" : "imagebutton"} accessibilityLabel={link ? `${label}, opens ${link}` : `${label}, opens full screen`}
    onPress={() => { if (link) openAniListUrl(link); else openImageViewer(url); }} onLongPress={actions}
    style={({ pressed }) => ({ maxWidth: "100%", opacity: pressed ? 0.75 : 1 })}>{image}</Pressable>;
}

/** A short spoiler in the middle of a sentence, hidden behind a small label in the line, as on AniList. */
function InlineSpoiler({ label, children }: { label: string; children: ReactNode }) {
  const { c } = useUI();
  const [open, setOpen] = useState(false);
  if (open) return <Text onPress={() => setOpen(false)}>{children}</Text>;
  return <Text accessibilityRole="button" accessibilityLabel={label} onPress={() => setOpen(true)}
    style={{ backgroundColor: c.surface, color: c.muted, fontWeight: "700" }}>{` ${label} `}</Text>;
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

/**
 * Lines made only of text, links and emoji-sized pictures, with at least one picture: each such line's first part
 * index maps to the line, and its other parts (and the line breaks around it) to "skip".
 */
function inlineRows(parts: AniListPart[]): Map<number, AniListPart[] | "skip"> {
  const rows = new Map<number, AniListPart[] | "skip">();
  const small = (part: AniListPart) => part.kind === "image" && !!part.width && part.width <= INLINE_PICTURE && part.widthPercent === undefined;
  const fits = (part: AniListPart) => small(part) || part.kind === "text" || (part.kind === "link" && !youtubeVideoId(part.url));
  // Line breaks end a line, and so do blocks (quotes, rules, centred text, big pictures), which sit on their own.
  const block = (part: AniListPart) => part.kind !== "text" && part.kind !== "link" && part.kind !== "break" && !small(part);
  let start = 0;
  for (let index = 0; index <= parts.length; index++) {
    if (index < parts.length && parts[index].kind !== "break" && !block(parts[index])) continue;
    const line = parts.slice(start, index);
    const words = line.filter((part) => part.kind !== "image" && (part.kind !== "text" || part.text.trim()));
    if (line.some(small) && words.length && line.every(fits)) {
      rows.set(start, line);
      for (let at = start + 1; at < index; at++) rows.set(at, "skip");
      if (index < parts.length && parts[index].kind === "break") rows.set(index, "skip");
      if (start > 0 && parts[start - 1].kind === "break") rows.set(start - 1, "skip");
    }
    start = index + 1;
  }
  return rows;
}

/** A row's pieces with neighbouring text and links grouped, pictures on their own. */
function groupWords(line: AniListPart[]): (AniListPart | AniListPart[])[] {
  const out: (AniListPart | AniListPart[])[] = [];
  for (const piece of line) {
    const last = out.at(-1);
    if (piece.kind === "image") out.push(piece);
    else if (Array.isArray(last)) last.push(piece);
    else out.push([piece]);
  }
  return out;
}

/** Box-drawing characters (═══, ╭──╮) used as decorative rules. */
const RULE_CHARACTERS = /[\u2500-\u257F]+/g;

/**
 * Bold text draws box-drawing rules at normal weight: Android thickens them in bold, while AniList's site shows them
 * thin beside a bold heading.
 */
function thinRules(text: string, bold: boolean | undefined): ReactNode {
  if (!bold || !RULE_CHARACTERS.test(text)) return text;
  RULE_CHARACTERS.lastIndex = 0;
  const pieces: ReactNode[] = [];
  let at = 0;
  for (const match of text.matchAll(RULE_CHARACTERS)) {
    if (match.index > at) pieces.push(text.slice(at, match.index));
    pieces.push(<Text key={match.index} style={{ fontWeight: "400" }}>{match[0]}</Text>);
    at = match.index + match[0].length;
  }
  if (at < text.length) pieces.push(text.slice(at));
  return pieces;
}

/** A spoiler of a few words with text beside it on its line, which sits in the line instead of on its own. */
export function isInlineSpoiler(parts: AniListPart[], index: number): boolean {
  const part = parts[index];
  if (part?.kind !== "spoiler" || part.label || !part.parts.length || !part.parts.every((piece) => piece.kind === "text" || piece.kind === "link")) return false;
  const words = (piece: AniListPart | undefined) => piece?.kind === "link" || (piece?.kind === "text" && !!piece.text.trim());
  return words(parts[index - 1]) || words(parts[index + 1]);
}

function AniListParts({ parts, style, align = "left", maxWidth, visible = true }: { parts: AniListPart[]; style?: StyleProp<TextStyle>; align?: "left" | "center" | "right"; maxWidth?: number; visible?: boolean }) {
  const { c } = useUI();
  const t = useStrings();
  const linkColor = postLinkColor(c.background);
  // Consecutive text runs share one Text so they wrap together; pictures and spoilers sit on their own, and pictures
  // that follow one another (with at most a single line break between) share a wrapping row.
  const blocks: ReactNode[] = [];
  let run: ReactNode[] = [];
  let runHasContent = false;
  let gallery: Extract<AniListPart, { kind: "image" }>[] = [];
  let galleryBreaks = 0;
  // Centred and right-aligned text spans the whole width and aligns inside it: shrunk to its measured width, Android can
  // draw a line that only just fits a hair narrower and push its last word onto a line that never shows.
  const textStyle = align === "left" ? style : [style, { textAlign: align, alignSelf: "stretch" as const }];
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
  const textNode = (part: Extract<AniListPart, { kind: "text" }>, key: number | string) => {
    const decoration = part.underline && part.strike ? "underline line-through" : part.underline ? "underline" : part.strike ? "line-through" : undefined;
    const headingStyle = part.heading ? (HEADING_STYLES[part.headingLevel ?? 3] ?? HEADING_STYLES[3]) : undefined;
    // Weights as on AniList: headings are set apart by size, bold is bold.
    return <Text key={key} style={[part.bold && { fontWeight: "700" }, part.italic && { fontStyle: "italic" }, decoration && { textDecorationLine: decoration },
      part.code && { fontFamily: "monospace", backgroundColor: c.border, fontSize: 13 }, part.heading && { fontWeight: part.bold ? "700" : "500", ...headingStyle }]}>{thinRules(part.text, part.bold)}</Text>;
  };
  const linkNode = (part: Extract<AniListPart, { kind: "link" | "video" }>, key: number | string) => {
    const look: TextStyleFlags = part.kind === "link" ? part : {};
    const linkHeading = look.heading ? (HEADING_STYLES[look.headingLevel ?? 3] ?? HEADING_STYLES[3]) : undefined;
    return <Text key={key} accessibilityRole="link" onPress={() => openAniListUrl(part.url)}
      style={[{ color: linkColor }, linkHeading, look.heading && { fontWeight: "500" }, look.bold && { fontWeight: "700" }, look.italic && { fontStyle: "italic" },
        look.strike && { textDecorationLine: "line-through" }, look.code && { fontFamily: "monospace", backgroundColor: c.border, fontSize: 13 }]}>
      {part.kind === "link" ? part.text : "▶ " + part.label}
    </Text>;
  };
  // A line of text with emoji-sized pictures in it (sparkles around a title) is laid out as a wrapping row, so the
  // pictures sit beside the words as on AniList. (Pictures placed inside a Text make Android re-measure the text on
  // every frame of a GIF, which froze the app.)
  const rows = inlineRows(parts);
  const drawRow = (line: AniListPart[], key: string) => {
    flush();
    blocks.push(<View key={key} style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: justify, alignSelf: "stretch", columnGap: 4 }}>
      {groupWords(line).map((group, at) => Array.isArray(group)
        // Neighbouring words stay in one Text, so "~~Fan~~art" reads as one word.
        ? <Text key={`w${at}`} style={[textStyle, { flexShrink: 1 }]}>{group.map((piece, n) => piece.kind === "text" ? textNode(piece, n) : piece.kind === "link" ? linkNode(piece, n) : null)}</Text>
        : group.kind === "image" ? <Picture key={`p${at}`} url={group.url} width={group.width} link={group.link} maxWidth={maxWidth} visible={visible} inRow /> : null)}
    </View>);
  };
  parts.forEach((part, index) => {
    const row = rows.get(index);
    if (row === "skip") return;
    if (row) { drawRow(row, `row${index}`); return; }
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
      run.push(textNode(part, index));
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
        run.push(linkNode(part, index));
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
    else if (part.kind === "quote") { flush(); blocks.push(<View key={`q${index}`} style={{ alignSelf: "stretch", borderLeftWidth: 3, borderLeftColor: c.border, paddingLeft: 10, marginVertical: 2 }}><AniListParts parts={part.parts} style={[style, { color: c.muted, fontStyle: "italic" }]} align={align} maxWidth={maxWidth ? Math.max(80, maxWidth - 13) : undefined} visible={visible} /></View>); }
    else if (part.kind === "center") { flush(); blocks.push(<View key={`c${index}`} style={{ alignSelf: "stretch", alignItems: "center" }}><AniListParts parts={part.parts} style={style} maxWidth={maxWidth} align="center" visible={visible} /></View>); }
    else if (part.kind === "right") { flush(); blocks.push(<View key={`rt${index}`} style={{ alignSelf: "stretch", alignItems: "flex-end" }}><AniListParts parts={part.parts} style={style} maxWidth={maxWidth} align="right" visible={visible} /></View>); }
    else if (isInlineSpoiler(parts, index)) {
      runHasContent = true;
      run.push(<InlineSpoiler key={`is${index}`} label={t("Spoiler")}>
        {part.parts.map((piece, n) => piece.kind === "text" ? textNode(piece, n) : piece.kind === "link" ? linkNode(piece, n) : null)}
      </InlineSpoiler>);
    }
    else { flush(); blocks.push(<Spoiler key={`s${index}`} parts={part.parts} label={part.label} style={textStyle} maxWidth={maxWidth} visible={visible} />); }
  });
  flush();
  return <View style={{ gap: 2, alignItems: align === "center" ? "center" : align === "right" ? "flex-end" : "stretch", ...(align !== "left" ? { alignSelf: "stretch" as const } : {}) }}>{blocks.length ? blocks : <Text style={[style, { color: c.muted }]} />}</View>;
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
