import { Attribution, DraftTranslation } from "./translation";
import { useStrings } from "../data/languages";
import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Icon, useUI, type IconName } from "../design/ui";
import { POST_MAX_LENGTH } from "../data/anilist/activity";
import { messageOf } from "../data/error-message";
import { AniListText, imageMarkup } from "./anilist-text";
import { InlineSpinner } from "./loading-spinner";

const IMAGE_LINK = /^https?:\/\/\S+$/i;

type Selection = { start: number; end: number };
type LinkKind = "image" | "link" | "youtube" | "webm";

/**
 * Wraps the selection in AniList markup, or drops the pair at the cursor with the cursor between them. Line markers
 * (# , 1. , - , >) have no closing half and go at the start of the line.
 */
export function applyMarkup(text: string, selection: Selection, before: string, after: string): { text: string; selection: Selection } {
  const start = Math.max(0, Math.min(selection.start, selection.end, text.length));
  const end = Math.min(text.length, Math.max(selection.start, selection.end));
  if (!after) {
    const lineStart = text.lastIndexOf("\n", start - 1) + 1;
    const next = `${text.slice(0, lineStart)}${before}${text.slice(lineStart)}`;
    return { text: next, selection: { start: start + before.length, end: end + before.length } };
  }
  const next = `${text.slice(0, start)}${before}${text.slice(start, end)}${after}${text.slice(end)}`;
  return { text: next, selection: { start: start + before.length, end: end + before.length } };
}

/** The markup AniList's own editor writes for a link, picture or video. */
export function linkMarkup(kind: LinkKind, url: string, label = ""): string {
  const target = url.trim();
  if (kind === "image") return imageMarkup(target);
  if (kind === "youtube") return `youtube(${target})`;
  if (kind === "webm") return `webm(${target})`;
  return `[${label.trim() || "link"}](${target})`;
}

const FORMATS: { label: string; icon?: IconName; glyph?: string; before: string; after: string }[] = [
  { label: "Bold", icon: "format-bold", before: "__", after: "__" },
  { label: "Italic", icon: "format-italic", before: "_", after: "_" },
  { label: "Underline", glyph: "U", before: "<u>", after: "</u>" },
  { label: "Strikethrough", icon: "format-strikethrough", before: "~~", after: "~~" },
  { label: "Spoiler", icon: "eye-off-outline", before: "~!", after: "!~" },
  { label: "Header", icon: "format-heading", before: "# ", after: "" },
];
const BLOCKS: typeof FORMATS = [
  { label: "Numbered list", icon: "format-list-ordered", before: "1. ", after: "" },
  { label: "Bulleted list", icon: "format-list-unordered", before: "- ", after: "" },
  { label: "Center", glyph: "≡", before: "~~~", after: "~~~" },
  { label: "Quote", icon: "format-quote", before: "> ", after: "" },
  { label: "Code", icon: "format-code", before: "`", after: "`" },
];
const LINKS: { kind: LinkKind; label: string; icon: IconName; placeholder: string }[] = [
  { kind: "link", label: "Link", icon: "link-outline", placeholder: "Paste a link" },
  { kind: "image", label: "Image or GIF", icon: "image-outline", placeholder: "Paste a GIF or image link" },
  { kind: "youtube", label: "YouTube video", icon: "logo-youtube", placeholder: "Paste a YouTube link" },
  { kind: "webm", label: "Video", icon: "video-outline", placeholder: "Paste a .webm or .mp4 link" },
];

/**
 * Writing box for posts, replies and profile messages, with the same formatting buttons as AniList's editor and the
 * same markup: __bold__, _italic_, <u>underline</u>, ~~strike~~, ~!spoiler!~, # header, links, img(), youtube(),
 * webm(), lists, ~~~center~~~, > quote and `code`. Pictures and GIFs are pasted as links (Tenor, Giphy, Imgur …).
 */
export function PostComposer({ placeholder, submitLabel = "Post", onSubmit, autoFocus = false, compact = false, scrolling = false }: {
  placeholder: string;
  submitLabel?: string;
  onSubmit: (text: string) => Promise<void>;
  autoFocus?: boolean;
  compact?: boolean;
  scrolling?: boolean;
}) {
  const { c, s } = useUI();
  const t = useStrings();
  const [draft, setDraft] = useState<{ original: string; code: string } | null>(null);
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [linkKind, setLinkKind] = useState<LinkKind | null>(null);
  const [formatOpen, setFormatOpen] = useState(false);
  const [selection, setSelection] = useState<Selection>({ start: 0, end: 0 });
  // Set for one render after a button, so the cursor lands inside the markup; then the input owns it again.
  const [placed, setPlaced] = useState<Selection | undefined>(undefined);
  const [preview, setPreview] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(autoFocus);
  const [focusOnOpen, setFocusOnOpen] = useState(false);
  const touchingTools = useRef(false);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(blurTimer.current), []);
  if (scrolling && open) {
    setOpen(false); setPreview(false); setFormatOpen(false);
  }
  const trimmed = text.trim();
  const hasMarkup = /https?:\/\/(?:www\.|m\.|music\.)?(?:youtu\.be|youtube(?:-nocookie)?\.com)\/|img[\d.]*%?\(|~!|youtube\(|webm\(|__|\*\*|~~|<(?:u|b|i|img|a|strong|em)\b|`|\]\(|^\s*(#|>|- |1\. )/im.test(text);

  function format(before: string, after: string) {
    const result = applyMarkup(text, selection, before, after);
    setText(result.text.slice(0, POST_MAX_LENGTH)); setSelection(result.selection); setPlaced(result.selection);
    setPreview(false); setError("");
  }

  function addLink() {
    const url = link.trim();
    if (!linkKind) return;
    if (!IMAGE_LINK.test(url)) { setError("Paste a link that starts with https://"); return; }
    const { start, end } = selection;
    const chosen = text.slice(Math.min(start, end), Math.max(start, end));
    const markup = linkMarkup(linkKind, url, linkLabel || chosen);
    // Pictures and videos sit on their own line, as on AniList; a link replaces the selected words.
    const block = linkKind !== "link";
    const from = Math.min(start, end, text.length);
    const to = linkKind === "link" ? Math.max(start, end) : from;
    const lead = block && from > 0 && text[from - 1] !== "\n" ? "\n" : "";
    const tail = block ? "\n" : "";
    const next = `${text.slice(0, from)}${lead}${markup}${tail}${text.slice(to)}`;
    const cursor = from + lead.length + markup.length + tail.length;
    setText(next.slice(0, POST_MAX_LENGTH)); setSelection({ start: cursor, end: cursor }); setPlaced({ start: cursor, end: cursor });
    setLink(""); setLinkLabel(""); setLinkKind(null); setError("");
  }

  async function submit() {
    if (!trimmed || sending) return;
    setSending(true); setError("");
    try { await onSubmit(trimmed); setDraft(null); setText(""); setPreview(false); setFormatOpen(false); setLinkKind(null); setSelection({ start: 0, end: 0 }); setOpen(false); }
    catch (cause) { setOpen(true); setError(messageOf(cause, "That could not be posted. Try again.")); }
    finally { setSending(false); }
  }

  const formatButton = (item: { label: string; icon?: IconName; glyph?: string }, onPress: () => void, selected = false) =>
    <Pressable key={item.label} accessibilityRole="button" accessibilityLabel={item.label} accessibilityState={{ selected }} onPress={onPress} hitSlop={4}
      style={({ pressed }) => ({ width: 38, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: selected ? c.accentSoft : "transparent", opacity: pressed ? 0.6 : 1 })}>
      {item.icon ? <Icon name={item.icon} size={16} color={selected ? c.accent : c.text} />
        : <Text style={{ color: selected ? c.accent : c.text, fontSize: 16, fontWeight: "800", textDecorationLine: item.glyph === "U" ? "underline" : "none" }}>{item.glyph}</Text>}
    </Pressable>;
  const tool = (icon: IconName, label: string, onPress: () => void, selected = false) =>
    <Pressable accessibilityRole="button" accessibilityLabel={t(label)} accessibilityState={{ selected }} onPress={onPress} hitSlop={6} style={({ pressed }) => ({ height: 34, paddingHorizontal: 10, borderRadius: 17, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: selected ? c.accentSoft : "transparent", opacity: pressed ? 0.6 : 1 })}>
      <Icon name={icon} size={17} color={selected ? c.accent : c.muted} />
      {!compact && !hasMarkup && <Text style={[s.small, { color: selected ? c.accent : c.muted }]}>{t(label)}</Text>}
    </Pressable>;

  // A toolbar tap can blur the input. Give its action time to run before folding a reply.
  function blurred() {
    clearTimeout(blurTimer.current);
    blurTimer.current = setTimeout(() => {
      if (touchingTools.current) { touchingTools.current = false; return; }
      if (compact || !trimmed) { setOpen(false); setFormatOpen(false); setPreview(false); }
    }, 200);
  }

  if (!open) return <Pressable accessibilityRole="button" accessibilityLabel={t(placeholder)} onPress={() => { setOpen(true); setFocusOnOpen(true); }}
    style={({ pressed }) => ({ minHeight: compact ? 42 : 48, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, opacity: pressed ? 0.8 : 1 })}>
    <Icon name="create-outline" size={18} color={c.muted} />
    <Text numberOfLines={1} style={[s.body, { flex: 1, color: trimmed ? c.text : c.muted }]}>{trimmed || t(placeholder)}</Text>
  </Pressable>;

  return <View onTouchStart={() => { touchingTools.current = true; }} onTouchEnd={() => { setTimeout(() => { touchingTools.current = false; }, 250); }}
    style={{ gap: 8, padding: 12, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
    {preview && trimmed
      ? <View style={{ minHeight: 60 }}><AniListText mode="preview" source={trimmed} style={[s.body, { color: c.text }]} /></View>
      : <TextInput value={text} onChangeText={setText} selection={placed} onSelectionChange={(event) => { setSelection(event.nativeEvent.selection); if (placed) setPlaced(undefined); }} placeholder={t(placeholder)} placeholderTextColor={c.muted} multiline autoFocus={autoFocus || focusOnOpen} onFocus={() => clearTimeout(blurTimer.current)} onBlur={blurred} maxLength={POST_MAX_LENGTH}
        accessibilityLabel={t(placeholder)} style={[s.body, { color: c.text, minHeight: compact ? 40 : 64, maxHeight: 220, textAlignVertical: "top", padding: 0 }]} />}
    {formatOpen && <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={{ alignItems: "center", gap: 2, paddingVertical: 2 }}
      style={{ marginHorizontal: -4, borderRadius: 12, backgroundColor: c.background }}>
      {FORMATS.map((item) => formatButton(item, () => format(item.before, item.after)))}
      <View style={{ width: 1, height: 20, marginHorizontal: 4, backgroundColor: c.border }} />
      {LINKS.map((item) => formatButton(item, () => { setLinkKind(linkKind === item.kind ? null : item.kind); setLink(""); setLinkLabel(""); setError(""); }, linkKind === item.kind))}
      <View style={{ width: 1, height: 20, marginHorizontal: 4, backgroundColor: c.border }} />
      {BLOCKS.map((item) => formatButton(item, () => format(item.before, item.after)))}
    </ScrollView>}
    {linkKind && <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <TextInput key={linkKind} value={link} onChangeText={setLink} placeholder={LINKS.find((item) => item.kind === linkKind)?.placeholder} placeholderTextColor={c.muted} autoCapitalize="none" autoCorrect={false} keyboardType="url" autoFocus onSubmitEditing={addLink}
          accessibilityLabel={LINKS.find((item) => item.kind === linkKind)?.placeholder} style={[s.body, { flex: 1, color: c.text, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: c.background }]} />
        <Pressable accessibilityRole="button" accessibilityLabel={t("Add")} onPress={addLink} style={{ minHeight: 38, justifyContent: "center", paddingHorizontal: 8 }}><Text style={s.link}>{t("Add")}</Text></Pressable>
      </View>
      {linkKind === "link" && selection.start === selection.end && <TextInput value={linkLabel} onChangeText={setLinkLabel} placeholder={t("Link text (optional)")} placeholderTextColor={c.muted} onSubmitEditing={addLink}
        accessibilityLabel={t("Link text")} style={[s.body, { color: c.text, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: c.background }]} />}
    </View>}
    {draft ? <>
      {!!draft.code && <Attribution code={draft.code} />}
      <Pressable accessibilityRole="button" disabled={sending} hitSlop={5} onPress={() => { setText(draft.original); setDraft(null); setPlaced(undefined); setPreview(false); }}><Text style={s.link}>{t("Restore draft")}</Text></Pressable>
    </> : !sending && !preview && !formatOpen && <DraftTranslation preview={result => <AniListText mode="preview" source={result} style={s.body} />} text={text} limit={POST_MAX_LENGTH} adopt={(translated, code) => {
      setDraft({ original: text, code }); setText(translated); setPlaced(undefined); setPreview(false);
    }} />}
    {!!error && <Text accessibilityRole="alert" style={[s.small, { color: c.error }]}>{error}</Text>}
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 2 }}>
      {tool("text", "Format", () => { setFormatOpen((open) => !open); setLinkKind(null); setError(""); }, formatOpen)}
      {tool("image-outline", "GIF", () => { setFormatOpen(true); setLinkKind(linkKind === "image" ? null : "image"); setLink(""); setError(""); }, linkKind === "image")}
      {tool("eye-off-outline", "Spoiler", () => format("~!", "!~"))}
      {hasMarkup && tool("eye-outline", "Preview", () => setPreview((open) => !open), preview)}
      <View style={{ marginLeft: "auto", maxWidth: "100%", flexDirection: "row", alignItems: "center" }}>
        {text.length > POST_MAX_LENGTH - 200 && <Text style={[s.small, { marginRight: 8 }]}>{POST_MAX_LENGTH - text.length}</Text>}
        <Pressable accessibilityRole="button" accessibilityLabel={t(submitLabel)} accessibilityState={{ disabled: !trimmed || sending }} disabled={!trimmed || sending} onPress={() => void submit()}
          style={({ pressed }) => ({ minHeight: 36, minWidth: 64, flexShrink: 1, paddingHorizontal: 16, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: trimmed ? (c.accentFill ?? c.accent) : c.border, opacity: pressed ? 0.75 : 1 })}>
          {sending ? <InlineSpinner color="#FFFFFF" /> : <Text style={{ color: trimmed ? "#FFFFFF" : c.muted, fontWeight: "800", fontSize: 14 }}>{t(submitLabel)}</Text>}
        </Pressable>
      </View>
    </View>
  </View>;
}
