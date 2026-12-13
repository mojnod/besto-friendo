import { useEffect, useState, type ReactNode } from "react";
import { Image, Linking, Pressable, Text, View } from "react-native";
import { useTheme } from "../design/theme";
import { useUI } from "../design/ui";
import { useLanguages, useStrings } from "../data/languages";
import { languageName, listenTranslation, translator } from "../data/translation";
import { LanguagePicker } from "./language-picker";
import { InlineSpinner } from "./loading-spinner";

const errors: Record<string, string> = {
  WIFI: "Connect to Wi-Fi to download the model.", OFFLINE: "Connect to download the language model.",
  STORAGE: "Free up storage and try again.", DOWNLOAD: "Download interrupted. Try again.",
  UNSUPPORTED: "Language not supported", SAME: "Same language",
};

export function Attribution({ code, onRestore }: { code: string; onRestore?: () => void }) {
  const { s } = useUI();
  const { dark } = useTheme();
  const { locale } = useLanguages();
  const t = useStrings();
  return <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, rowGap: 1, paddingVertical: 3 }}>
    <Text style={[s.small, { fontSize: 12 }]}>{languageName(code, locale)}</Text>
    {onRestore && <Action label={t("Show original")} onPress={onRestore} />}
    <Pressable accessibilityRole="link" accessibilityLabel="Google Translate" onPress={() => void Linking.openURL("https://translate.google.com")}>
      <Image style={{ width: 132, height: 12 }} source={dark ? require("../../assets/translation/white-regular.png") : require("../../assets/translation/color-regular.png")} />
    </Pressable>
  </View>;
}

function Action({ label, onPress, accessibilityLabel }: { label: string; onPress: () => void; accessibilityLabel?: string }) {
  const { s } = useUI();
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} hitSlop={4} onPress={onPress} style={{ minHeight: 28, justifyContent: "center", alignSelf: "flex-start" }}>
    <Text style={[s.link, { fontSize: 13, fontWeight: "500" }]}>{label}</Text>
  </Pressable>;
}

type Options = {
  source: string; visible?: boolean; names?: string[]; postId?: string;
  mode?: "post" | "description" | "manual" | "compose";
  target?: string; children: (text: string) => ReactNode;
  onEdit?: (text: string, code: string) => void; limit?: number;
};

export function Translatable(props: Options) {
  const prefs = useLanguages();
  const target = props.target ?? prefs.target;
  const automatic = props.mode === "post" ? prefs.posts : props.mode === "description" && prefs.descriptions;
  if (!translator || !props.source || (!prefs.show && !automatic && !props.postId && !props.onEdit)) return props.children(props.source);
  return <TranslationSession key={target + ":" + props.source} {...props} target={target} automatic={automatic} />;
}

function TranslationSession({ source, visible = true, children, postId, target, names, automatic, onEdit, limit }: Options & { target: string; automatic: boolean }) {
  const { s, c } = useUI();
  const prefs = useLanguages();
  const t = useStrings();
  const [detected, setDetected] = useState("");
  const [manual, setManual] = useState("");
  const [choose, setChoose] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [original, setOriginal] = useState(false);
  const [attempt, setAttempt] = useState<{ mobile: boolean } | null>(null);
  const code = manual || detected;
  const supported = !!translator?.languages.includes(code);
  const ready = supported && code !== target;
  const protectedNames = JSON.stringify(names ?? []);
  const composing = !!onEdit;
  const requested = !!attempt || (automatic && !original);
  useEffect(() => {
    if (!visible || !translator || detected || (!prefs.show && !automatic && !composing)) return;
    let active = true;
    const timer = setTimeout(() => {
      void translator?.inspect(source, target, JSON.parse(protectedNames)).then(result => {
        if (active) setDetected(result);
      }).catch(() => { if (active) setDetected("und"); });
    }, composing ? 0 : 350);
    return () => { active = false; clearTimeout(timer); };
  }, [source, target, visible, protectedNames, detected, prefs.show, automatic, composing]);
  useEffect(() => {
    if (!postId) return;
    return listenTranslation(postId, () => { setChoose(true); setError(""); });
  }, [postId]);
  useEffect(() => {
    if (!requested || !visible || !ready || value || error || !translator) return;
    let active = true;
    const timer = setTimeout(() => {
      setBusy("Translating…");
      void translator?.translate(source, code, target, {
        names: JSON.parse(protectedNames), manual: !!manual, wifi: prefs.wifi && !attempt?.mobile,
        active: () => active, onDownload: () => { if (active) setBusy("Downloading model…"); },
      }).then(result => {
        if (active) { setValue(result); setBusy(""); }
      }).catch(cause => {
        if (active) { setError(cause?.code ?? cause?.message ?? "FAILED"); setBusy(""); }
      });
    }, attempt ? 0 : 400);
    return () => { active = false; clearTimeout(timer); };
  }, [requested, visible, ready, value, error, source, code, target, protectedNames, manual, prefs.wifi, attempt]);
  function start(mobile = false) {
    setOriginal(false);
    setError("");
    setAttempt({ mobile });
  }
  const ambiguous = detected && !supported;
  const show = !!value && !original;
  const conversion = code.startsWith("zh-") && target.startsWith("zh-");
  const restore = () => { setOriginal(true); setAttempt(null); };
  return <>
    {children(show ? value : source)}
    {show && (conversion ? <Action label={t("Show original")} onPress={restore} /> : <Attribution code={code} onRestore={restore} />)}
    {show && onEdit && (limit && value.length > limit
      ? <Text style={s.small}>{t("Translation exceeds the post limit.")}</Text>
      : <Action label={t("Edit translation")} onPress={() => onEdit(value, conversion ? "" : code)} />)}
    {show ? null : busy ? <View accessible accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <InlineSpinner color={c.muted} /><Text style={[s.small, { flex: 1 }]}>{t(busy)}{busy === "Downloading model…" ? " " + t("Models download on first use, about 30 MB each. Translation works offline afterwards.") : ""}</Text>
      </View> : <>
        {!!error && <Text accessibilityRole="alert" style={s.small}>{t(errors[error] ?? "Translation unavailable. Try again.")}</Text>}
        {error === "WIFI" && <Action label={t("Use mobile data once")} onPress={() => start(true)} />}
        {choose || (onEdit && (!ready || manual)) ? <>
          {!supported && detected !== "und" && !!detected && <Text style={s.small}>{t("Language not supported")}</Text>}
          <LanguagePicker label="Translate from" value={manual} onChange={from => { setManual(from); setValue(""); setAttempt(null); setError(""); }} />
          {code === target && <Text style={s.small}>{t("Same language")}</Text>}
        </> : !!ambiguous && !postId && prefs.show && <Action label="•••" accessibilityLabel={t("Choose the source language")} onPress={() => setChoose(true)} />}
        {ready && (prefs.show || onEdit || choose || error || original) && <Action label={t(conversion ? "Convert script" : "Translate with Google")} onPress={() => start()} />}
      </>}
  </>;
}

export function DraftTranslation({ text, limit, adopt, preview }: { preview: (text: string) => ReactNode; text: string; limit: number; adopt: (text: string, code: string) => void }) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("en");
  const t = useStrings();
  const { s } = useUI();
  if (!translator || !text.trim()) return null;
  return open ? <>
    <LanguagePicker label="Translate into" value={target} onChange={setTarget} />
    <Translatable source={text} target={target} mode="compose" onEdit={adopt} limit={limit}>
      {result => result !== text ? <><Text style={s.small}>{t("Preview only. Choose Edit translation to use it.")}</Text>{preview(result)}</> : null}
    </Translatable>
    <Action label={t("Cancel")} onPress={() => setOpen(false)} />
  </> : <Action label={t("Translate text")} onPress={() => setOpen(true)} />;
}
