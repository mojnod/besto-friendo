import { useImperativeHandle, useRef, useState, type RefObject } from "react";
import { FlatList, Pressable, ScrollView, Text, View } from "react-native";
import { useLibraryData } from "../data/app-data";
import type { Anime } from "../data/anime";
import { messageOf } from "../data/error-message";
import { useStrings } from "../data/languages";
import { placementRows, type Candidate, type Tier } from "../data/placement";
import { getCachedQuickLogEntry, libraryStatus, loadQuickLogEntry, saveQuickLogEntry } from "../data/quick-log";
import { displayScore, useScoreFormat } from "../data/score-format";
import { Button, Icon, useUI } from "../design/ui";
import { FadeImage } from "./fade-image";
import { RatingScale } from "./rating-scale";

type Props = {
  title: Candidate; tiers: Tier[]; draft: number; onDraft: (score: number) => void;
  onClose: () => void; onApply: () => void; ladderBack: RefObject<(() => void) | null>;
};

export function RatingLadder({ title, tiers, draft, onDraft, onClose, onApply, ladderBack }: Props) {
  const { libraryUserId, updateQuickLog } = useLibraryData();
  const format = useScoreFormat();
  const t = useStrings();
  const { c, s } = useUI();
  const [group, setGroup] = useState<Tier | null>(null);
  const [edit, setEdit] = useState<{ item: Anime; score: number; original: number } | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const rows = placementRows(tiers, draft);
  const label = (score: number) => displayScore(score, format);
  const back = () => {
    if (saving) return;
    setError("");
    if (edit) setEdit(null);
    else if (group) setGroup(null);
    else onClose();
  };
  useImperativeHandle(ladderBack, () => back);
  const startEdit = (item: Anime, score: number) => setEdit({ item, score, original: score });

  async function savePastRating() {
    if (!edit || !libraryUserId || pending.current) return;
    const { item, score } = edit;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      const entry = getCachedQuickLogEntry(libraryUserId, item.id) ?? await loadQuickLogEntry(libraryUserId, item.id);
      const result = await saveQuickLogEntry(libraryUserId, item.id, entry, { ...entry, score }, Boolean(item.airing), item.episodes);
      updateQuickLog(item.id, { status: libraryStatus(result.status), watched: result.episodes, favorite: result.favorite, following: result.following, score: result.score });
      setSaved(item.title + " · " + label(result.score ?? score));
      setGroup(null);
      setEdit(null);
    } catch (cause) {
      setError(messageOf(cause, "That rating could not be saved."));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  const cover = (item: Candidate) => <FadeImage source={item.cover ? { uri: item.cover } : undefined} contentFit="cover"
    style={{ width: 28, height: 40, borderRadius: 5, backgroundColor: c.background }} />;
  const panel = { width: "100%" as const, maxWidth: 580, alignSelf: "center" as const, paddingHorizontal: 16 };
  return <>
    <View style={[panel, { flexDirection: "row", alignItems: "center", gap: 10 }]}>
      <Text style={[s.sectionTitle, { flex: 1 }]}>{edit ? t("Edit rating") : group ? label(group.score) : t("Rating placement")}</Text>
      <Pressable accessibilityRole="button" disabled={saving} onPress={back} style={{ minHeight: 48, justifyContent: "center" }}>
        <Text style={s.link}>{t(edit || group ? "Back" : "Cancel")}</Text>
      </Pressable>
    </View>
    {group && !edit ? <FlatList data={group.titles} keyExtractor={item => String(item.id)} contentContainerStyle={panel}
      renderItem={({ item }) => <Pressable accessibilityRole="button" onPress={() => startEdit(item, group.score)}
        style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 9 }}>
        {cover(item)}<Text style={[s.body, { flex: 1 }]}>{item.title}</Text>
        <Icon name="chevron-forward" color={c.muted} size={16} />
      </Pressable>} /> : <>
      <ScrollView key={edit?.item.id ?? "ladder"} contentContainerStyle={[panel, { gap: 12, paddingBottom: 16 }]}>
        <Text style={s.cardTitle}>{edit?.item.title ?? title.title}</Text>
        <Text accessibilityLiveRegion="polite" style={[s.sectionTitle, { color: c.accent }]}>{label(edit?.score ?? draft)}</Text>
        <View pointerEvents={saving ? "none" : "auto"}>
          <RatingScale value={edit?.score ?? draft} onChange={score => edit ? setEdit({ ...edit, score }) : onDraft(score)} />
        </View>
        {edit ? <>
          <Text style={s.body}>{t("Current rating")} · {label(edit.original)}</Text>
          <Text style={s.small}>{t("Saving updates this title on AniList immediately. Your other rating stays in the editor.")}</Text>
          {!!error && <Text accessibilityRole="alert" style={s.body}>{error}</Text>}
        </> : <>
          <Text style={s.small}>{t("Move the slider to see where this title fits. Tap a score row to edit a past rating.")}</Text>
          {!!saved && <Text accessibilityLiveRegion="polite" style={s.link}>{t("Saved")} · {saved}</Text>}
          <View style={{ backgroundColor: c.surface, padding: 5, borderRadius: 18 }}>
            {rows.map(({ score, titles }) => {
              const current = score === draft;
              const item = current ? title : titles[0];
              return <Pressable key={current ? "current" : score} accessibilityRole={titles.length ? "button" : "text"}
                disabled={!titles.length} onPress={() => titles.length === 1 ? startEdit(titles[0], score) : setGroup({ score, titles })}
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", padding: 8, gap: 10, borderRadius: 12,
                  backgroundColor: current ? c.accentSoft : "transparent", opacity: pressed ? 0.65 : 1 })}>
                <Text style={{ color: current ? c.accent : c.text, width: 46, fontVariant: ["tabular-nums"], fontWeight: "800" }}>{label(score)}</Text>
                {cover(item)}
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={[s.body, current && { fontWeight: "800" }]}>{item.title}</Text>
                  {current && <Text style={[s.small, { color: c.accent }]}>{t("Now rating")}</Text>}
                  {titles.length > (current ? 0 : 1) && <Text style={s.small}>{current ? t("Tied with") + " " : ""}{titles.length === 1 ? titles[0].title : t("{n} titles").replace("{n}", String(titles.length))}</Text>}
                </View>
                {!!titles.length && <Icon name="chevron-forward" size={16} color={c.muted} />}
              </Pressable>;
            })}
          </View>
        </>}
      </ScrollView>
      <View style={[panel, { paddingVertical: 8 }]}>
        {edit ? <Button title={saving ? "Saving…" : "Save to AniList"} disabled={saving || edit.score === edit.original || !libraryUserId} onPress={() => void savePastRating()} />
          : <Button title={t("Use rating") + " · " + label(draft)} onPress={onApply} />}
      </View>
    </>}
  </>;
}
