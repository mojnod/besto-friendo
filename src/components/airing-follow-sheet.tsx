import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUI } from "../design/ui";
import { localDayTime } from "../data/airing-schedule";
import { airingCountdown, fetchAiringOptions, setAiringFollow, type AiringOption, type FollowState, type UpcomingOption } from "../data/home-feed";
import { CoverImage } from "./cover-image";
import { LoadingSpinner } from "./loading-spinner";
import { SheetModal } from "./sheet-modal";

type Tab = "airing" | "upcoming";
type Row = { id: number; title: string; cover?: string; episodes: number; detail: string };

/**
 * Shows to follow, in two tabs: every show airing now (dated next episodes first, then by popularity)
 * and the ones announced but not started (by popularity, with when they start). Following adds a show
 * to your watchlist, which is what puts it in the schedule row on Home; an upcoming show joins the row
 * once it airs. It only opens for people who want it, so the row itself stays quiet.
 */
export function AiringFollowSheet({ visible, onClose, onChanged }: { visible: boolean; onClose: () => void; onChanged: () => void }) {
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [tab, setTab] = useState<Tab>("airing");
  const [shows, setShows] = useState<AiringOption[] | null>(null);
  const [upcoming, setUpcoming] = useState<UpcomingOption[] | null>(null);
  const [followed, setFollowed] = useState<Map<number, FollowState>>(new Map());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!visible) return;
    const clock = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(clock);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void fetchAiringOptions().then((result) => { if (active) { setShows(result.shows); setUpcoming(result.upcoming); setFollowed(result.followed); setError(""); setNow(Date.now()); } })
      .catch(() => { if (active) setError("Shows could not be loaded. Check your connection and try again."); });
    return () => { active = false; };
  }, [visible]);

  async function toggle(show: Row) {
    if (busy != null) return;
    const state = followed.get(show.id);
    if (state === "watching") return;
    setBusy(show.id); setError("");
    try {
      await setAiringFollow(show.id, state !== "plan", show.episodes);
      setFollowed((current) => {
        const next = new Map(current);
        if (state === "plan") next.delete(show.id); else next.set(show.id, "plan");
        return next;
      });
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That change could not be saved.");
    } finally { setBusy(null); }
  }

  const rows: Row[] | null = tab === "airing"
    ? shows?.map((show) => ({ ...show, detail: `${show.nextEpisode ? `Episode ${show.nextEpisode}` : "Next episode"} · ${show.nextAt ? `${localDayTime(show.nextAt, now)} · ` : ""}${airingCountdown(show.nextAt, now)}` })) ?? null
    : upcoming?.map((show) => ({ ...show, detail: show.when })) ?? null;

  return <SheetModal visible={visible} onClose={onClose} closeLabel="Close follow shows">
    <View style={{ maxHeight: height * 0.82, backgroundColor: c.background, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 13 }}>
      <View style={{ alignSelf: "center", width: 36, height: 4, borderRadius: 2, backgroundColor: c.border, marginBottom: 12 }} />
      <Text accessibilityRole="header" style={s.sectionTitle}>Follow Shows</Text>
      <Text style={[s.small, { marginTop: 4, marginBottom: 10 }]}>{tab === "airing" ? "Follow a show to see its next episode on Home." : "Follow a show now and it joins Home once it starts airing."}</Text>
      <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: 4, padding: 4, borderRadius: 14, backgroundColor: c.surface, marginBottom: 6 }}>
        {(["airing", "upcoming"] as const).map((key) => {
          const selected = tab === key;
          return <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => setTab(key)} style={({ pressed }) => ({ flex: 1, minHeight: 36, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: selected ? c.background : "transparent", opacity: pressed ? 0.7 : 1 })}>
            <Text style={{ color: selected ? c.text : c.muted, fontSize: 13, fontWeight: selected ? "800" : "700" }}>{key === "airing" ? "Airing Now" : "Upcoming"}</Text>
          </Pressable>;
        })}
      </View>
      {!!error && <Text accessibilityRole="alert" style={[s.small, { color: c.error, paddingVertical: 6 }]}>{error}</Text>}
      {rows == null && !error && <LoadingSpinner label="Loading shows" minHeight={160} />}
      <ScrollView key={tab} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} style={{ flexShrink: 1 }} contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}>
        {rows?.map((show) => {
          const state = followed.get(show.id);
          const label = state === "watching" ? "Watching" : state === "plan" ? "Following" : "Follow";
          return <View key={show.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 9 }}>
            <CoverImage uri={show.cover} width={46} style={{ width: 46, height: 64, borderRadius: 8, backgroundColor: c.surface }} />
            <View style={{ flex: 1, gap: 3 }}>
              <Text numberOfLines={2} style={[s.cardTitle, { fontSize: 14, lineHeight: 18 }]}>{show.title}</Text>
              <Text style={[s.small, { fontSize: 12 }]}>{show.detail}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={`${label} ${show.title}`} accessibilityState={{ disabled: state === "watching" || busy != null }} disabled={state === "watching" || busy != null} onPress={() => void toggle(show)} style={({ pressed }) => ({ minWidth: 92, minHeight: 34, paddingHorizontal: 14, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: state ? c.accentSoft : "transparent", borderWidth: 1.5, borderColor: state ? "transparent" : c.text, opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ color: state ? c.accent : c.text, fontSize: 13, fontWeight: "800" }}>{label}</Text>
            </Pressable>
          </View>;
        })}
        {rows != null && !rows.length && <Text style={s.body}>{tab === "airing" ? "No airing shows are listed yet." : "No upcoming shows are listed yet."}</Text>}
      </ScrollView>
    </View>
  </SheetModal>;
}
