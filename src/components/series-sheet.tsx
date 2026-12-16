import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Anime } from "../data/anime";
import { useStrings } from "../data/languages";
import { displayScore, spokenScore, useScoreFormat } from "../data/score-format";
import type { SeriesGroup } from "../data/series";
import { Icon, useUI } from "../design/ui";
import { CoverImage } from "./cover-image";
import { SheetModal } from "./sheet-modal";

const STATUS_WORDS: Record<NonNullable<Anime["status"]>, string> = { watching: "Watching", completed: "Completed", on_hold: "On hold", dropped: "Dropped", planned: "Planned" };

/**
 * A series from the Library's series view: its overall rating (the average of the seasons you rated) over its
 * seasons, ranked by your own rating of each. Each season is still its own AniList entry: tap one to rate or log it.
 */
export function SeriesSheet({ group, onClose, onOpen }: { group: SeriesGroup | null; onClose: () => void; onOpen: (season: Anime) => void }) {
  const t = useStrings();
  const { c, s } = useUI();
  const format = useScoreFormat();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const rated = group?.seasons.filter((season) => season.score != null).length ?? 0;
  return <SheetModal visible={group != null} onClose={onClose} closeLabel="Close series" grabber estimatedPanelHeight={Math.min(height * 0.8, 560)}>
    {/* SheetModal draws only the backdrop: the panel is ours, filled to the screen's bottom edge. */}
    {group && <View style={{ backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 28, paddingBottom: 20 + insets.bottom, gap: 14, maxHeight: height * 0.8 }}>
      <View style={{ gap: 4 }}>
        <Text accessibilityRole="header" numberOfLines={2} style={s.sectionTitle}>{[...group.seasons].sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || a.id - b.id)[0].title}</Text>
        <Text style={s.small}>{t("{n} titles in this series").replace("{n}", String(group.seasons.length))}</Text>
      </View>
      <View accessible accessibilityLabel={group.score == null ? "Overall: not rated yet" : `Overall ${spokenScore(group.score, format)}, the average of ${rated} rated`} style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 14, backgroundColor: c.accentSoft }}>
        <Icon name="star" size={20} color={c.accent} />
        <Text style={{ color: c.accent, fontSize: 24, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{group.score == null ? "—" : displayScore(group.score, format)}</Text>
        <Text style={[s.small, { flex: 1 }]}>{group.score == null ? t("Rate a season to give the series an overall score.") : t(rated === 1 ? "Overall: from the one title you rated." : "Overall: the average of the {n} titles you rated.").replace("{n}", String(rated))}</Text>
      </View>
      <ScrollView showsVerticalScrollIndicator={false} style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 8 }}>
        {group.seasons.map((season, index) => <Pressable key={season.id} accessibilityRole="button" accessibilityLabel={`${index + 1}. ${season.title}, ${season.score != null ? spokenScore(season.score, format) : "not rated"}`} accessibilityHint="Opens rating and log actions for this title"
          onPress={() => onOpen(season)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, opacity: pressed ? 0.7 : 1 })}>
          <Text style={{ width: 22, textAlign: "center", color: season.score != null && index < 3 ? c.accent : c.muted, fontWeight: "800" }}>{index + 1}</Text>
          <View style={{ width: 40, height: 57, borderRadius: 6, overflow: "hidden", backgroundColor: c.background }}>{season.cover ? <CoverImage uri={season.cover} width={40} style={{ width: "100%", height: "100%" }} /> : null}</View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text numberOfLines={2} style={[s.cardTitle, { fontSize: 14, lineHeight: 19 }]}>{season.title}</Text>
            <Text style={s.small}>{[season.year, season.status ? t(STATUS_WORDS[season.status]) : null].filter(Boolean).join(" · ")}</Text>
          </View>
          <Text style={{ color: season.score != null ? c.accent : c.muted, fontSize: 16, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{season.score != null ? displayScore(season.score, format) : "—"}</Text>
        </Pressable>)}
      </ScrollView>
    </View>}
  </SheetModal>;
}
