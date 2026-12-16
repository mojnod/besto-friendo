import { useStrings } from "../data/languages";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { BulkChange } from "../data/bulk-library";
import { showDialog } from "../design/dialog";
import { Icon, useUI, type IconName } from "../design/ui";
import { RatingScale, useRatingLabel } from "./rating-scale";
import { scoreScale, snapScore } from "../data/score-format";
import { SheetModal } from "./sheet-modal";
import { InlineSpinner } from "./loading-spinner";

/**
 * The library's select-mode actions, docked where the rating buttons usually sit: mark the selected titles watched,
 * like them, give them all one rating (picked on a sheet first), or remove them (asked first). Every title in the
 * library is already planned, watching or watched, so there is no Planned here.
 */
export function LibraryBulkBar({ kind, count, progress, onApply }: { kind: "anime" | "manga"; count: number; progress: { done: number; total: number } | null; onApply: (change: BulkChange) => void }) {
  const t = useStrings();
  const rate = t(count === 1 ? "Rate {n} Title" : "Rate {n} Titles").replace("{n}", String(count));
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const [rating, setRating] = useState<number | null>(null);
  const ratingLabel = useRatingLabel();
  const fallback = snapScore(8) ?? scoreScale().initial;
  const busy = progress != null;
  const disabled = busy || count === 0;
  const action = (icon: IconName, label: string, onPress: () => void) => <Pressable key={label} accessibilityRole="button" accessibilityLabel={`${t(label)}, ${t("{n} selected").replace("{n}", String(count))}`} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => ({ flex: 1, minHeight: 56, alignItems: "center", justifyContent: "center", gap: 3, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 })}>
    <Icon name={icon} size={21} />
    <Text style={{ color: c.text, fontSize: 11, fontWeight: "800" }}>{t(label)}</Text>
  </Pressable>;
  return <>
    <View style={{ borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, overflow: "hidden" }}>
      {busy ? <View accessibilityLiveRegion="polite" style={{ minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 }}>
        <InlineSpinner color={c.accent} />
        <Text style={[s.small, { color: c.text }]}>{t("Saving {n} of {total}…").replace("{n}", String(progress.done)).replace("{total}", String(progress.total))}</Text>
      </View> : <View style={{ flexDirection: "row" }}>
        {action("eye-outline", kind === "manga" ? "Read" : "Watched", () => onApply({ kind: "watched" }))}
        {action("heart-outline", "Like", () => onApply({ kind: "like" }))}
        {action("star-outline", "Rate", () => setRating(8))}
        {action("trash-outline", "Remove", () => showDialog(t(count === 1 ? "Remove {n} title from your library?" : "Remove {n} titles from your library?").replace("{n}", String(count)), t("This clears status, progress, ratings, likes and dates. Your reviews stay."), [
          { text: t("Cancel"), style: "cancel" },
          { text: t("Remove"), style: "destructive", onPress: () => onApply({ kind: "remove" }) },
        ]))}
      </View>}
    </View>
    <SheetModal visible={rating != null} onClose={() => setRating(null)} closeLabel="Close bulk rating" grabber>
      <View style={{ backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, paddingBottom: insets.bottom + 24, gap: 16 }}>
        <Text accessibilityRole="header" style={s.sectionTitle}>{rate}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
          <Icon name="star" size={24} color={c.accent} />
          <Text style={{ color: c.accent, fontSize: 30, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{ratingLabel(rating ?? fallback)}</Text>
        </View>
        <RatingScale value={rating} onChange={setRating} />
        <Text style={s.small}>{t("Every selected title gets this rating, replacing any rating it has. Titles that have not aired yet are left as they are.")}</Text>
        <Pressable accessibilityRole="button" onPress={() => { const score = rating ?? fallback; setRating(null); onApply({ kind: "rate", score }); }}
          style={({ pressed }) => ({ minHeight: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: (c.accentFill ?? c.accent), opacity: pressed ? 0.75 : 1 })}>
          <Text style={{ color: c.accentText, fontSize: 15, fontWeight: "800" }}>{rate}</Text>
        </Pressable>
      </View>
    </SheetModal>
  </>;
}
