import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNoticeActions } from "../data/app-data";
import { formatBucketScore } from "../data/rating-buckets";
import { deleteDiaryActivity, type DiaryDeletion, type DiaryShowDay } from "../data/watch-diary";
import { showDialog } from "../design/dialog";
import { Icon, useUI } from "../design/ui";
import { LoadingSpinner } from "./loading-spinner";
import { SheetModal } from "./sheet-modal";

/** `noun` names the line in the delete confirmation. */
type Option = { key: string; label: string; noun?: string; detail?: string; deletion?: DiaryDeletion; editDates?: boolean };

/**
 * A diary card's lines and what can be done with each: logged episodes and ratings can be deleted (from the diary,
 * the title's history and the feed), and watch dates open Quick Log, where they are kept.
 */
export function diaryOptions(card: DiaryShowDay): Option[] {
  const options: Option[] = [];
  const ratings = card.activities.filter((activity) => activity.kind === "rated" || activity.kind === "rating");
  if (ratings.length) {
    const last = ratings[ratings.length - 1];
    options.push({ key: "ratings", label: ratings.length === 1 ? last.label : "Ratings", noun: ratings.length === 1 ? "this rating" : "these ratings", detail: last.to != null ? formatBucketScore(last.to) : undefined, deletion: { ratings: true, episodes: false } });
  }
  for (const activity of card.activities) {
    if (activity.kind === "episode") options.push({ key: activity.id, label: activity.label, noun: `“${activity.label}”`, deletion: { ratings: false, episodes: true, sessionSequence: activity.sessionSequence } });
    else if (activity.kind === "started" || activity.kind === "completed") options.push({ key: activity.id, label: activity.label, editDates: true });
  }
  return options;
}

export function DiaryEntrySheet({ card, onClose, onChanged }: { card: DiaryShowDay | null; onClose: () => void; onChanged: () => void }) {
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { showNotice } = useNoticeActions();
  const [busy, setBusy] = useState(false);
  // Keep the last card while the sheet slides away.
  const [shown, setShown] = useState(card);
  if (card && card !== shown) setShown(card);
  const options = shown ? diaryOptions(shown) : [];
  const deletable = options.filter((option) => option.deletion);
  const close = () => { if (!busy) onClose(); };

  function remove(what: DiaryDeletion, label: string) {
    if (!shown || busy) return;
    const target = shown;
    showDialog(`Delete ${label}?`, "It is removed from your diary, this show's history and your feed. Your current rating, status and episode progress stay as they are.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => {
        setBusy(true);
        void deleteDiaryActivity(target, what).then((count) => {
          showNotice(count ? "Deleted from your diary." : "Nothing left to delete. Your diary is up to date.");
          onChanged(); onClose();
        }, (cause: unknown) => showNotice(cause instanceof Error ? cause.message : "Could not delete this diary entry."))
          .finally(() => setBusy(false));
      } },
    ]);
  }
  const go = (pathname: "/quick-log" | "/title-history") => {
    if (!shown) return;
    const params = pathname === "/quick-log" ? { id: String(shown.animeId) } : { id: String(shown.animeId), title: shown.title };
    onClose();
    setTimeout(() => router.push({ pathname, params }), 140);
  };
  const date = shown ? new Date(`${shown.day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" }) : "";
  const action = (label: string, accessibilityLabel: string, onPress: () => void, danger = false) => <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} disabled={busy} onPress={onPress} hitSlop={4}
    style={({ pressed }) => ({ minHeight: 40, paddingHorizontal: 12, borderRadius: 12, justifyContent: "center", backgroundColor: c.background, opacity: busy ? 0.5 : pressed ? 0.7 : 1 })}>
    <Text style={{ color: danger ? c.error : c.text, fontSize: 13, fontWeight: "800" }}>{label}</Text>
  </Pressable>;

  return <SheetModal visible={Boolean(card)} onClose={close} closeLabel="Close diary entry options" grabber>
    <View style={{ backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: insets.bottom + 20, gap: 14 }}>
      <View style={{ gap: 2 }}>
        <Text accessibilityRole="header" numberOfLines={2} style={s.sectionTitle}>{shown?.title}</Text>
        <Text style={s.small}>{date}</Text>
      </View>
      {busy ? <LoadingSpinner label="Deleting" minHeight={120} /> : <View style={{ gap: 10 }}>
        {options.map((option) => <View key={option.key} style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}>
          <Text numberOfLines={2} style={[s.body, { flex: 1 }]}>{option.label}{option.detail ? <Text style={{ color: c.accent, fontWeight: "800" }}> {option.detail}</Text> : null}</Text>
          {option.deletion ? action("Delete", `Delete ${option.label}`, () => remove(option.deletion!, option.noun ?? option.label), true)
            : option.editDates ? action("Edit dates", `Edit watch dates for ${option.label}`, () => go("/quick-log")) : null}
        </View>)}
      </View>}
      {!busy && deletable.length > 1 && <Pressable accessibilityRole="button" onPress={() => remove({ ratings: deletable.some((option) => option.deletion!.ratings), episodes: true }, "everything logged this day")}
        style={({ pressed }) => ({ minHeight: 48, borderRadius: 14, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8, backgroundColor: c.background, opacity: pressed ? 0.7 : 1 })}>
        <Icon name="trash-outline" size={17} color={c.error} /><Text style={{ color: c.error, fontWeight: "800" }}>Delete everything from this day</Text>
      </Pressable>}
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => go("/title-history")} style={({ pressed }) => ({ minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, opacity: busy ? 0.5 : pressed ? 0.7 : 1 })}>
        <Icon name="time-outline" size={16} color={c.link ?? c.accent} /><Text style={s.link}>Full history for this show</Text>
      </Pressable>
    </View>
  </SheetModal>;
}
