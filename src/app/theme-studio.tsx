import { useEffect, useMemo, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { router, useNavigation } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Icon, useUI } from "../design/ui";
import { palettes, useTheme, type Palette } from "../design/theme";
import { contrastIssues, coordinated, generateTokens, HEX, mix, TOKEN_LABELS, tokensFromPreset, type CustomTheme, type Token } from "../design/custom-theme";
import { showDialog } from "../design/dialog";
import { messageOf } from "../data/error-message";
import { ThemeStudioPreview, type ThemePreviewScreen } from "../components/theme-studio-preview";
import { ColorPicker } from "../design/color-picker";

const id = () => "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => { const n = Math.floor(Math.random() * 16); return (char === "x" ? n : (n & 3) | 8).toString(16); });
const SWATCHES = ["#F0B84B", "#EF735E", "#ED78AC", "#BB8CEF", "#8F9FFF", "#65B9EF", "#4FC6CA", "#4EBD93", "#9EC35B", "#BA956E", "#ABB4C3", "#E3DCCB"];
type EditSnapshot = { draft: CustomTheme; selected: Token; hex: string; mode: string };
function Panel({ children }: { children: React.ReactNode }) {
  const { c } = useUI();
  return <View style={{ gap: 10, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>{children}</View>;
}
function Choice({ label, selected = false, onPress, disabled = false }: { label: string; selected?: boolean; onPress: () => void; disabled?: boolean }) {
  const { c } = useUI();
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ minHeight: 36, paddingHorizontal: 10, borderRadius: 8, justifyContent: "center", backgroundColor: selected ? c.accentSoft : "transparent", borderWidth: 1, borderColor: selected ? c.accent : c.border, opacity: disabled ? 0.5 : pressed ? 0.75 : 1 })}><Text style={{ color: selected ? c.accent : c.text, fontSize: 13, fontWeight: "600" }}>{label}</Text></Pressable>;
}
export default function ThemeStudio() {
  const theme = useTheme();
  return <Studio key={theme.userId ?? "preview"} />;
}
function Studio() {
  const app = useTheme();
  const { c, s } = useUI();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const scroll = useRef<ScrollView>(null);
  const [tab, setTab] = useState<"Colors" | "Preview" | "Saved">("Colors");
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [rolesOpen, setRolesOpen] = useState(false);
  const [contrastOpen, setContrastOpen] = useState<boolean | null>(null);
  const [moreTheme, setMoreTheme] = useState<string | null>(null);
  const [draft, setDraft] = useState<CustomTheme>(() => app.custom ?? { version: 2, id: id(), name: "My theme", dark: app.dark, tokens: tokensFromPreset(app.palette) });
  const [baseline, setBaseline] = useState(draft);
  const [history, setHistory] = useState<EditSnapshot[]>([]);
  const [mode, setMode] = useState("Basic");
  const [screen, setScreen] = useState<ThemePreviewScreen>("Home");
  const [selected, setSelected] = useState<Token>("accent");
  const [hex, setHex] = useState(draft.tokens.accent);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const leave = useRef(false);
  const gestureStart = useRef<EditSnapshot | null>(null);
  // A valid Basic input may intentionally differ from the generated accent.
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline) || !HEX.test(hex);
  const editable = app.plus;
  const issues = useMemo(() => contrastIssues(draft.tokens, draft.dark), [draft.tokens, draft.dark]);
  const contrastVisible = contrastOpen ?? issues.length > 0;
  const invalid = !HEX.test(hex);
  const pickerColor = invalid ? draft.tokens[selected] : hex;
  const adjusted = mode === "Basic" && !invalid && hex.toUpperCase() !== draft.tokens.accent;
  useEffect(() => navigation.addListener("beforeRemove", (event) => {
    if (leave.current || !dirty) return;
    event.preventDefault();
    if (busy) return;
    showDialog("Discard theme changes?", "Your active theme will stay as it is.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => { leave.current = true; navigation.dispatch(event.data.action); } },
    ]);
  }), [navigation, dirty, busy]);

  function change(next: CustomTheme) {
    if (!editable || busy) return;
    if (!gestureStart.current) setHistory((old) => [...old.slice(-39), { draft, selected, hex, mode }]);
    setDraft(next);
    if (next.tokens[selected] !== draft.tokens[selected]) setHex(next.tokens[selected]);
    setNotice(null);
  }
  function color(value: string) {
    if (!editable || busy) return;
    if (!HEX.test(value)) { setHex(value); return; }
    const tokens = mode === "Basic" ? generateTokens(value, draft.dark) : { ...draft.tokens, [selected]: value.toUpperCase() };
    change({ ...draft, tokens });
    // The picker must follow the user's input, never its contrast-adjusted output.
    setHex(value.toUpperCase());
  }
  function replace(next: CustomTheme) {
    const open = () => { setDraft(next); setBaseline(next); setHistory([]); setSelected("accent"); setHex(next.tokens.accent); setNotice(null); setTab("Colors"); scroll.current?.scrollTo({ y: 0, animated: false }); };
    if (dirty) showDialog("Discard current draft?", "Your saved themes will stay as they are.", [{ text: "Keep editing", style: "cancel" }, { text: "Discard", style: "destructive", onPress: open }]);
    else open();
  }
  async function run(action: () => Promise<void>, success: string) {
    if (busy) return;
    setBusy(true); setNotice(null);
    try { await action(); setNotice(success); }
    catch (error) { setNotice(messageOf(error, "Could not save. Your draft is still here.")); }
    finally { setBusy(false); }
  }
  async function save(apply: boolean) {
    if (!editable || invalid || !draft.name.trim() || (apply && issues.length)) return;
    await run(async () => {
      const saved = { ...draft, name: draft.name.trim() };
      const current = app.library.themes.find((item) => item.id === saved.id);
      if (current && current.id === baseline.id && JSON.stringify(current) !== JSON.stringify(baseline)) throw new Error("This theme changed since you opened it. Your draft is kept. Open the saved theme again to edit the synced copy.");
      const exists = !!current;
      const themes = exists ? app.library.themes.map((item) => item.id === saved.id ? saved : item) : [...app.library.themes, saved];
      await app.saveLibrary({ ...app.library, themes, selection: apply ? { kind: "custom", id: saved.id } : app.library.selection });
      setDraft(saved); setBaseline(saved); setHistory([]);
    }, apply ? "Theme applied. Your colors are ready." : "Theme saved.");
  }
  function remove(theme: CustomTheme) {
    showDialog(`Delete ${theme.name}?`, "This removes the saved theme from this phone.", [{ text: "Keep theme", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => void run(async () => {
      await app.saveLibrary({ ...app.library, themes: app.library.themes.filter((item) => item.id !== theme.id), selection: app.library.selection.kind === "custom" && app.library.selection.id === theme.id ? { kind: "preset", id: "classic" } : app.library.selection });
    }, "Theme deleted.") }]);
  }
  const selectToken = (token: Token) => { setSelected(token); setHex(draft.tokens[token]); setRolesOpen(false); };
  const inputStyle = { minHeight: 40, borderRadius: 8, borderWidth: 1, borderColor: c.border, paddingHorizontal: 10, paddingVertical: 6, color: c.text, backgroundColor: c.background, fontSize: 14 };
  return <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.background }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
    <View accessibilityRole="tablist" style={{ flexDirection: "row", paddingLeft: 16 + (insets.left ?? 0), paddingRight: 16 + (insets.right ?? 0), borderBottomWidth: 1, borderColor: c.border }}>{(["Colors", "Preview", "Saved"] as const).map((name) => <Pressable key={name} accessibilityRole="tab" accessibilityLabel={name} accessibilityState={{ selected: tab === name }} onPress={() => { setTab(name); scroll.current?.scrollTo({ y: 0, animated: false }); }} style={{ flex: 1, minHeight: 42, alignItems: "center", justifyContent: "center", borderBottomWidth: 2, borderColor: tab === name ? c.accent : "transparent" }}><Text style={{ color: tab === name ? c.accent : c.muted, fontSize: 14, fontWeight: tab === name ? "700" : "500" }}>{name}{name === "Saved" ? ` (${app.library.themes.length})` : ""}</Text></Pressable>)}</View>
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" nestedScrollEnabled showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 16 + (tab === "Saved" ? insets.bottom : 0), paddingLeft: 16 + (insets.left ?? 0), paddingRight: 16 + (insets.right ?? 0), gap: 12, maxWidth: 620, width: "100%", alignSelf: "center" }}>
    {tab === "Preview" && <>
    <View style={{ flexDirection: "row", gap: 8 }}>{(["Home", "Charts", "Profile"] as const).map((label) => <Choice key={label} label={label} selected={screen === label} onPress={() => setScreen(label)} />)}</View>
    <ThemeStudioPreview theme={draft} screen={screen} onScreenChange={setScreen} height={Math.max(260, Math.min(560, height - 240 - insets.bottom))} horizontalInset={16} />
    <Text style={s.small}>Live preview · Sample content</Text>
    </>}
    {tab === "Colors" && <>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{["Basic", "Advanced"].map((label) => <Choice key={label} label={label} selected={mode === label} onPress={() => { setMode(label); selectToken("accent"); }} />)}<View style={{ flex: 1 }} />
      <Button title="Undo" secondary compact disabled={!editable || busy || !history.length} onPress={() => { const previous = history[history.length - 1]; if (previous) { setDraft(previous.draft); setSelected(previous.selected); setHex(previous.hex); setMode(previous.mode); setHistory((old) => old.slice(0, -1)); } }} />
      <Button title="Reset" secondary compact disabled={!editable || busy} onPress={() => { change(baseline); setHex(baseline.tokens[selected]); }} />
    </View>
    <Panel>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><TextInput accessibilityLabel="Theme name" value={draft.name} editable={editable && !busy} onChangeText={(name) => change({ ...draft, name })} maxLength={40} placeholder="Theme name" placeholderTextColor={c.muted} style={[inputStyle, { flex: 1, minWidth: 0 }]} />{[true, false].map((dark) => <Choice key={String(dark)} label={dark ? "Dark" : "Light"} selected={draft.dark === dark} onPress={() => {
        const primary = mode === "Basic" && !invalid ? hex : draft.tokens.accent;
        change({ ...draft, dark, tokens: generateTokens(primary, dark) }); setSelected("accent"); setHex(primary);
      }} disabled={!editable || busy} />)}</View>
      {mode === "Advanced" && <Pressable accessibilityRole="button" accessibilityLabel="Choose color role" accessibilityState={{ expanded: rolesOpen }} onPress={() => setRolesOpen(!rolesOpen)} style={{ minHeight: 36, flexDirection: "row", alignItems: "center", gap: 6 }}><Text style={s.cardTitle}>{TOKEN_LABELS[selected]}</Text><Icon name="chevron-down" size={15} /></Pressable>}
      {mode === "Advanced" && rolesOpen && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{(Object.keys(TOKEN_LABELS) as Token[]).map((token) => <Choice key={token} label={TOKEN_LABELS[token]} selected={selected === token} onPress={() => selectToken(token)} />)}</View>}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: pickerColor, borderWidth: 1, borderColor: c.border }} />
        <TextInput accessibilityLabel={`${TOKEN_LABELS[selected]} HEX color`} editable={editable && !busy} value={hex} onChangeText={(value) => { if (HEX.test(value)) color(value); else setHex(value); }} autoCapitalize="characters" autoCorrect={false} maxLength={7} placeholder="#RRGGBB" placeholderTextColor={c.muted} style={[inputStyle, { flex: 1, fontVariant: ["tabular-nums"] }]} />
      </View>
      {invalid && <Text accessibilityRole="alert" style={s.small}>Enter # followed by six hexadecimal digits. The preview keeps the last valid color.</Text>}
      <ColorPicker value={pickerColor} disabled={!editable || busy} onChange={color} onGestureStart={() => { gestureStart.current = { draft, selected, hex, mode }; }} onGestureEnd={() => { const previous = gestureStart.current; gestureStart.current = null; if (previous) setHistory((old) => [...old.slice(-39), previous]); }} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 2 }}>{SWATCHES.map((value) => <Pressable key={value} accessibilityRole="button" accessibilityLabel={`Choose ${value}`} disabled={!editable || busy} onPress={() => color(value)} style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}><View style={{ width: 24, height: 24, borderRadius: 8, backgroundColor: value, borderWidth: pickerColor === value ? 2 : 1, borderColor: pickerColor === value ? c.text : c.border }} /></Pressable>)}</ScrollView>
      {mode === "Basic" && <Text style={s.small}>Pick any color. Basic adjusts the preview for readability.</Text>}
      {adjusted && <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}><View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: draft.tokens.accent }} /><Text style={s.small}>Preview {draft.tokens.accent} · contrast adjusted</Text><Choice label="Keep exact" disabled={!editable || busy} onPress={() => { change({ ...draft, tokens: { ...draft.tokens, accent: hex.toUpperCase() } }); setMode("Advanced"); setHex(hex.toUpperCase()); }} /></View>}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Starting presets" accessibilityState={{ expanded: presetsOpen }} onPress={() => setPresetsOpen(!presetsOpen)} style={{ minHeight: 36, flexDirection: "row", alignItems: "center", gap: 6 }}><Text style={s.small}>Starting presets</Text><Icon name={presetsOpen ? "chevron-up" : "chevron-down"} size={15} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Color suggestions" accessibilityState={{ expanded: suggestionsOpen }} onPress={() => setSuggestionsOpen(!suggestionsOpen)} style={{ minHeight: 36, flexDirection: "row", alignItems: "center", gap: 6 }}><Text style={s.small}>Color suggestions</Text><Icon name={suggestionsOpen ? "chevron-up" : "chevron-down"} size={15} /></Pressable>
      </View>
      {presetsOpen && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>{(Object.keys(palettes) as Palette[]).map((key) => <Choice key={key} label={palettes[key].label} onPress={() => void run(async () => {
        const tokens = tokensFromPreset(key); change({ ...draft, dark: palettes[key].dark, tokens }); setHex(tokens[selected]);
      }, `Started from ${palettes[key].label}.`)} disabled={!editable || busy} />)}</ScrollView>}
      {suggestionsOpen && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{[-40, 40, 150].map((degrees) => coordinated(pickerColor, degrees)).concat([mix(pickerColor, "#FFFFFF", 0.2), mix(pickerColor, "#000000", 0.25)]).map((value, i) => <Pressable key={i} accessibilityRole="button" accessibilityLabel={`Suggested color ${value}`} disabled={!editable || busy} onPress={() => color(value)} style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}><View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: value, borderWidth: 1, borderColor: c.border }} /></Pressable>)}</View>}
    </Panel>
    <Panel>
      <Pressable accessibilityRole="button" accessibilityLabel="Contrast details" accessibilityState={{ expanded: contrastVisible }} onPress={() => setContrastOpen(!contrastVisible)} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 28 }}><Icon name={issues.length ? "alert-circle-outline" : "checkmark-circle-outline"} size={17} color={c.accent} /><Text style={[s.small, { flex: 1 }]}>{issues.length ? `${issues.length} contrast ${issues.length === 1 ? "issue" : "issues"} · fix before applying` : "Contrast checked"}</Text><Icon name={contrastVisible ? "chevron-up" : "chevron-down"} size={15} /></Pressable>
      {contrastVisible && <><Text style={s.small}>{issues.length ? "You can save a draft. Fix these colors before applying. Text needs 4.5:1; control boundaries need 3:1." : "Text meets 4.5:1 and control boundaries meet 3:1 on the checked surfaces."}</Text>
      {issues.map((issue) => <View key={issue.token} style={{ gap: 5 }}><Text style={s.small}>{TOKEN_LABELS[issue.token]}: {issue.ratio.toFixed(2)}:1 on {issue.background}; needs {issue.target}:1.</Text>{issue.suggestion ? <Button title={`Use ${issue.suggestion}`} secondary compact disabled={!editable || busy} onPress={() => change({ ...draft, tokens: { ...draft.tokens, [issue.token]: issue.suggestion! } })} /> : <Text style={s.small}>Choose more similar background brightnesses so one foreground can work across them.</Text>}</View>)}</>}
    </Panel>
    </>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={s.body}>{notice}</Text>}
    {tab === "Saved" && <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Text style={[s.cardTitle, { flex: 1 }]}>Your themes <Text style={s.small}>{app.library.themes.length}/20</Text></Text></View>
      {!app.library.themes.length && <Text style={s.small}>Your saved palettes will live here, ready for your next mood.</Text>}
      {app.library.themes.map((theme) => <Panel key={theme.id}>
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}><View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: theme.tokens.accent, borderWidth: 1, borderColor: c.border }} /><Text style={[s.cardTitle, { flex: 1 }]}>{theme.name}</Text>{app.custom?.id === theme.id && <Text style={s.meta}>Active</Text>}</View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Button title="Edit" secondary compact disabled={!editable || busy} onPress={() => replace(theme)} />
          <Button title="Apply" compact disabled={!editable || busy || contrastIssues(theme.tokens, theme.dark).length > 0} onPress={() => void run(() => app.saveLibrary({ ...app.library, selection: { kind: "custom", id: theme.id } }), "Theme applied.")} />
          <Pressable accessibilityRole="button" accessibilityLabel={`More actions for ${theme.name}`} accessibilityState={{ expanded: moreTheme === theme.id }} onPress={() => setMoreTheme(moreTheme === theme.id ? null : theme.id)} style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}><Icon name="ellipsis-horizontal" size={18} /></Pressable>
          {moreTheme === theme.id && <><Button title="Duplicate" secondary compact disabled={!editable || busy || app.library.themes.length >= 20} onPress={() => void run(() => app.saveLibrary({ ...app.library, themes: [...app.library.themes, { ...theme, id: id(), name: `${Array.from(theme.name).slice(0, 35).join("")} copy` }] }), "Theme duplicated.")} /><Button title="Delete" secondary compact disabled={!editable || busy} onPress={() => remove(theme)} /></>}
        </View>
      </Panel>)}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}><Button title="New Theme" secondary compact disabled={!editable || busy || app.library.themes.length >= 20} onPress={() => replace({ version: 2, id: id(), name: "My theme", dark: app.dark, tokens: app.custom?.tokens ?? tokensFromPreset(app.palette) })} />
      <Button title="Use Default Theme" secondary compact disabled={busy} onPress={() => app.setPalette("classic")} /></View>
      {app.syncError && <Text accessibilityRole="alert" style={s.small}>Your themes could not be saved on this phone. {app.syncError}</Text>}
    </View>}
  </ScrollView>
    {tab !== "Saved" && <View style={{ borderTopWidth: 1, borderColor: c.border, backgroundColor: c.background, paddingHorizontal: 16, paddingTop: 8, paddingBottom: Math.max(8, insets.bottom), flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 }}>
      <View style={{ flex: 1, maxWidth: 330 }}><Button title={busy ? "Saving…" : "Save & apply"} compact disabled={!editable || busy || invalid || !draft.name.trim() || issues.length > 0} onPress={() => void save(true)} /></View>
      <Button title="Save" secondary compact disabled={!editable || busy || invalid || !draft.name.trim()} onPress={() => void save(false)} />
      <Pressable accessibilityRole="button" accessibilityLabel="Cancel theme editing" disabled={busy} onPress={() => router.back()} style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}><Icon name="close" size={22} /></Pressable>
    </View>}
  </KeyboardAvoidingView>;
}
