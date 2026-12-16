import { useStrings } from "../data/languages";
import { useChapterNote } from "../data/reported-chapter";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { Anime } from "../data/anime";
import { Icon, useUI } from "../design/ui";
import { heavy } from "../design/fonts";
import { kindOf, wordsFor } from "../data/media-words";
import { FadeImage } from "./fade-image";
import { LinearGradient } from "expo-linear-gradient";
import { useHoldRepeat } from "./hold-repeat";

const noHold = () => false;

export function FollowShowsCard({ title, subtitle, surface, onPress }: { title: string; subtitle: string; surface: string; onPress: () => void }) {
  const { c, s } = useUI();
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ minHeight: 74, borderRadius: 18, backgroundColor: surface, flexDirection: "row", alignItems: "center", gap: 13, padding: 15, opacity: pressed ? 0.68 : 1 })}>
    <Icon name="notifications-outline" color={c.accent} /><View style={{ flex: 1, gap: 3 }}><Text style={s.cardTitle}>{title}</Text><Text style={s.small}>{subtitle}</Text></View><Icon name="chevron-forward" size={18} color={c.muted} />
  </Pressable>;
}

type TrackingProps = {
  anime: Anime; active?: boolean; surface?: string; busy?: boolean; early?: boolean;
  /** How long until the next episode, when it is not out yet ("2d 4h"). */
  nextIn?: string;
  /** Episodes already out that the member has not logged. */
  waiting?: number;
  onOpen: () => void; onLongPress: () => void; onLog: () => void;
  /** One more step while the log button is held; false stops the hold (the latest episode out was reached). */
  onLogHold?: () => boolean;
};

function useTrackingNote(anime: Anime, active: boolean, early: boolean, nextIn: string | undefined, waiting: number) {
  const words = wordsFor(kindOf(anime));
  const t = useStrings();
  const unit = t(words.short === "ch" ? "Ch" : "Ep");
  const next = anime.watched + 1;
  const chapter = useChapterNote(anime, active);
  const note = chapter ? chapter.replace(/^Ch /, t("Ch") + " ") : early && nextIn
    ? t("{unit} {n} in {time}").replace("{unit}", unit).replace("{n}", String(next)).replace("{time}", nextIn)
    : waiting > 1 ? t(words.short === "ch" ? "{n} new chapters out" : "{n} new episodes out").replace("{n}", String(waiting))
    : waiting === 1 ? t("{unit} {n} is out").replace("{unit}", unit).replace("{n}", String(next)) : null;
  return { words, unit, next, note };
}

/**
 * Home's tracker leads with one show: the one at the top of the list, drawn large over its banner art with a button
 * that logs the next episode. The rest follow as slim rows in one panel (ContinueTrackingList + ContinueTrackingCard).
 */
export function ContinueTrackingHero({ anime, active = false, busy = false, early = false, nextIn, waiting = 0, onOpen, onLongPress, onLog, onLogHold }: TrackingProps) {
  const { c } = useUI();
  const hold = useHoldRepeat(onLogHold ?? noHold);
  const { words, unit, next, note } = useTrackingNote(anime, active, early, nextIn, waiting);
  const share = anime.episodes > 0 ? Math.max(0, Math.min(1, anime.watched / anime.episodes)) : null;
  const t = useStrings();
  const art = anime.banner ?? anime.cover;
  const status = [`${unit} ${anime.watched}${anime.episodes ? ` of ${anime.episodes}` : ""}`, busy ? null : note].filter(Boolean).join(" · ");
  return <Pressable accessibilityRole="button" accessibilityLabel={`Up next: ${anime.title}, ${status}`} accessibilityHint="Opens rating, list, and other actions. Long press to quick log" delayLongPress={350} onLongPress={onLongPress} onPress={onOpen}
    style={({ pressed }) => ({ height: 190, borderRadius: 20, overflow: "hidden", backgroundColor: c.surface, justifyContent: "flex-end", padding: 16, opacity: pressed ? 0.85 : 1 })}>
    {!!art && <FadeImage source={{ uri: art }} contentFit="cover" blurRadius={anime.banner ? 0 : 20} accessible={false} style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }} />}
    <LinearGradient pointerEvents="none" colors={["rgba(11,11,13,0.3)", "rgba(11,11,13,0.72)", "rgba(11,11,13,0.95)"]} locations={[0, 0.45, 0.85]} style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }} />
    <Text style={{ color: c.accent, fontSize: 11, fontWeight: "800", letterSpacing: 1.2, marginBottom: 3 }}>{t("UP NEXT")}</Text>
    <Text style={{ color: "#FFFFFF", fontSize: 24, lineHeight: 28, letterSpacing: -0.4, marginBottom: 6, ...heavy() }} numberOfLines={2}>{anime.title}</Text>
    <Text style={{ color: "#D8D8DC", fontSize: 12.5, marginBottom: 10 }} numberOfLines={1}>{status}</Text>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View accessible={false} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: share != null ? "rgba(255,255,255,0.16)" : "transparent", overflow: "hidden" }}>
        {share != null && <View style={{ width: `${share * 100}%`, height: 4, borderRadius: 2, backgroundColor: c.accentFill ?? c.accent }} />}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={early ? `${words.Unit} ${next} of ${anime.title} is not out yet` : `Log ${words.unit} ${next} of ${anime.title}`} accessibilityHint={busy ? `${words.Unit} ${anime.watched} is being saved. Tap again to log more` : "Tap again quickly, or hold, to log several"} accessibilityState={{ busy }} onPress={onLog} {...hold} hitSlop={8}
        style={({ pressed }) => ({ height: 36, paddingHorizontal: 16, borderRadius: 18, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: early ? "rgba(255,255,255,0.14)" : "#FFFFFF", opacity: pressed ? 0.7 : 1 })}>
        <Icon name={early ? "time-outline" : "add"} size={16} color={early ? "#FFFFFF" : "#0B0B0D"} />
        <Text style={{ color: early ? "#FFFFFF" : "#0B0B0D", fontSize: 14, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{early && nextIn ? nextIn : t("Log {unit} {n}").replace("{unit}", unit).replace("{n}", String(next))}</Text>
      </Pressable>
    </View>
  </Pressable>;
}

/** The slim rows under the lead show: a small poster, the title, the episode with what is waiting, and a log button. */
export function ContinueTrackingList({ surface, children }: { surface: string; children: ReactNode }) {
  return <View style={{ borderRadius: 16, overflow: "hidden", backgroundColor: surface }}>{children}</View>;
}

export function ContinueTrackingCard({ anime, active = false, busy = false, early = false, nextIn, waiting = 0, last = false, onOpen, onLongPress, onLog, onLogHold }: TrackingProps & { last?: boolean }) {
  const hold = useHoldRepeat(onLogHold ?? noHold);
  const { c, s } = useUI();
  const { words, unit, next, note } = useTrackingNote(anime, active, early, nextIn, waiting);
  const share = anime.episodes > 0 ? Math.max(0, Math.min(1, anime.watched / anime.episodes)) : null;
  return <View style={{ flexDirection: "row", alignItems: "center" }}>
    {!last && <View pointerEvents="none" style={{ position: "absolute", left: 58, right: 0, bottom: 0, height: 1, backgroundColor: c.border, opacity: 0.6 }} />}
    <Pressable accessibilityRole="button" accessibilityLabel={`${anime.title}, ${words.unit} ${anime.watched}${anime.episodes ? ` of ${anime.episodes}` : ""}${note ? `, ${note}` : ""}`} accessibilityHint="Opens rating, list, and other actions. Long press to quick log" delayLongPress={350} onLongPress={onLongPress} onPress={onOpen}
      style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingLeft: 12, paddingVertical: 9, opacity: pressed ? 0.7 : 1 })}>
      <FadeImage source={anime.cover ? { uri: anime.cover } : undefined} contentFit="cover" accessible={false} style={{ width: 36, height: 51, borderRadius: 6, backgroundColor: c.background }} />
      <View style={{ flex: 1, gap: 5 }}>
        <Text style={[s.cardTitle, { fontSize: 14, lineHeight: 18 }]} numberOfLines={1}>{anime.title}</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={[s.small, { fontSize: 12 }]} numberOfLines={1}><Text style={{ color: c.accent, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{unit} {anime.watched}</Text>{anime.episodes ? ` / ${anime.episodes}` : ""}{note ? ` · ${note}` : ""}</Text>
          {share != null && !note && <View accessible={false} style={{ flex: 1, maxWidth: 110, height: 3, borderRadius: 2, backgroundColor: c.border, overflow: "hidden" }}><View style={{ width: `${share * 100}%`, height: 3, backgroundColor: c.accentFill ?? c.accent }} /></View>}
        </View>
      </View>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={early ? `${words.Unit} ${next} of ${anime.title} is not out yet` : `Log ${words.unit} ${next} of ${anime.title}`} accessibilityHint={busy ? `${words.Unit} ${anime.watched} is being saved. Tap again to log more` : "Tap again quickly, or hold, to log several"} accessibilityState={{ busy }} onPress={onLog} {...hold} style={({ pressed }) => ({ width: 52, alignSelf: "stretch", alignItems: "center", justifyContent: "center", opacity: pressed ? 0.65 : early ? 0.4 : 1 })}><Icon name={busy ? "add-circle" : "add-circle-outline"} size={24} color={c.accent} /></Pressable>
  </View>;
}
