import { useCallback, useEffect, useRef, useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Icon, useUI } from "../design/ui";
import { useNoticeActions } from "../data/app-data";
import { loadQuickLogEntry, quickLogSession, saveQuickLogEntry } from "../data/quick-log";
import { loadBestoProfile } from "../data/besto-type";
import { holdPersonaReveal, takePendingPersonaReveal } from "../data/persona-progress";
import { fetchQuickRateCandidates, QUICK_RATE_REASON_LABEL, suppressQuickRate, type QuickRateCandidate, type QuickRateSkip } from "../data/quick-rate";
import { RatingScale } from "../components/rating-scale";
import { LoadingSpinner } from "../components/loading-spinner";
import { StepTransition } from "../design/motion";
import { FadeImage } from "../components/fade-image";

/**
 * Rate shows one card at a time. Titles you watched but never rated come first, which is
 * how an import gets its scores. `?source=import` keeps the session to those titles.
 */
export default function QuickRate() {
  const { source } = useLocalSearchParams<{ source?: string }>();
  const onlyLibrary = source === "import" || source === "library";
  const { c, s } = useUI();
  const { showNotice } = useNoticeActions();
  const insets = useSafeAreaInsets();
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [queue, setQueue] = useState<QuickRateCandidate[]>([]);
  const [score, setScore] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [rated, setRated] = useState(0);
  const [error, setError] = useState("");
  const [hadPersona, setHadPersona] = useState<boolean | null>(null);
  // False once a fetch comes back empty: nothing is left to rate.
  const [more, setMore] = useState(true);
  const actionInFlight = useRef(false);
  const current = queue[0] ?? null;

  const refill = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const batch = await fetchQuickRateCandidates(24, onlyLibrary);
      setQueue(batch);
      setMore(batch.length > 0);
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load shows to rate."); }
    finally { setLoading(false); }
  }, [onlyLibrary]);

  // A rating here can be the one that unlocks the Besto Type; the reveal waits for the end of the session instead of interrupting it.
  useEffect(() => holdPersonaReveal(), []);

  useEffect(() => {
    let active = true;
    void quickLogSession().then(async (accountId) => {
      if (!active) return;
      setUserId(accountId);
      if (!accountId) { setLoading(false); return; }
      void loadBestoProfile(accountId, { own: true }).then((profile) => { if (active) setHadPersona(Boolean(profile && profile.overall.confidence !== "none")); }).catch(() => undefined);
      await refill();
    }).catch(() => { if (active) { setUserId(null); setLoading(false); } });
    return () => { active = false; };
  }, [refill]);

  function next() {
    setScore(null);
    const remaining = queue.slice(1);
    setQueue(remaining);
    // Rated titles are on the list and skipped ones are remembered, so the next batch continues
    // where this one ended.
    if (!remaining.length && more) void refill();
  }

  async function saveRating() {
    if (!userId || !current || score == null || actionInFlight.current) return;
    actionInFlight.current = true;
    setBusy(true); setError("");
    try {
      const previous = await loadQuickLogEntry(userId, current.id);
      await saveQuickLogEntry(userId, current.id, previous, { ...previous, score }, false, current.episodes ?? 0);
      setRated((count) => count + 1);
      next();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save this rating."); }
    finally { actionInFlight.current = false; setBusy(false); }
  }

  async function skip(reason: QuickRateSkip) {
    if (!userId || !current || actionInFlight.current) return;
    actionInFlight.current = true;
    setBusy(true); setError("");
    try { await suppressQuickRate(userId, current.id, reason); next(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not skip this show."); }
    finally { actionInFlight.current = false; setBusy(false); }
  }

  async function finish() {
    if (rated > 0) showNotice(`${rated} ${rated === 1 ? "rating" : "ratings"} saved`);
    // A session can be what unlocks the Besto Type; then its reveal opens.
    const profile = rated > 0 && userId ? await loadBestoProfile(userId, { own: true, force: true }).catch(() => null) : null;
    const persona = profile && profile.overall.confidence !== "none";
    // Taken here so the reveal held back during the session does not open a second time on the way out.
    const unlocked = takePendingPersonaReveal();
    if (unlocked || (persona && hadPersona === false)) router.replace("/besto-type-reveal" as never);
    else router.back();
  }

  const title = onlyLibrary ? "Rate your shows" : "Quick rate";
  return <View style={{ flex: 1, backgroundColor: c.background }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingTop: insets.top + 4, paddingBottom: 8 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close quick rate" onPress={() => void finish()} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Icon name="close" size={22} /></Pressable>
      <Text accessibilityRole="header" style={[s.title, { flex: 1, fontSize: 22 }]}>{title}</Text>
      {rated > 0 && <Text style={[s.small, { fontVariant: ["tabular-nums"] }]}>{rated} rated</Text>}
    </View>
    <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 20, gap: 18, paddingBottom: insets.bottom + 40, maxWidth: 620, width: "100%", alignSelf: "center" }}>
      {userId === null && <Text style={s.body}>Sign in to rate shows.</Text>}
      {loading && <View style={{ minHeight: 200, alignItems: "center", justifyContent: "center" }}><LoadingSpinner /></View>}
      {!!error && <Text accessibilityRole="alert" style={[s.small, { color: c.accent }]}>{error}</Text>}
      {!loading && userId && !current && <View style={{ gap: 12, padding: 20, borderRadius: 18, backgroundColor: c.surface }}>
        <Text style={s.cardTitle}>{onlyLibrary ? "Every show in your library has a rating." : "You're all caught up."}</Text>
        <Text style={s.small}>{rated > 0 ? `You rated ${rated} ${rated === 1 ? "show" : "shows"} this session.` : "Nothing left to rate right now."}</Text>
        {!onlyLibrary && <Button title="Load More" icon="refresh" secondary onPress={() => void refill()} />}
        <Button title="Done" icon="checkmark" onPress={() => void finish()} />
      </View>}
      {!loading && current && <StepTransition changeKey={current.id} style={{ gap: 18 }}>
        <View style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
          <Pressable accessibilityRole="link" accessibilityLabel={`Open ${current.title}`} onPress={() => router.push({ pathname: "/anime/[id]", params: { id: String(current.id) } })}>
            <FadeImage source={current.cover ? { uri: current.cover } : undefined} contentFit="cover" accessibilityLabel={`${current.title} cover`} style={{ width: 104, height: 148, borderRadius: 12, backgroundColor: c.surface }} />
          </Pressable>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={[s.small, { color: c.accent, fontWeight: "800" }]}>{QUICK_RATE_REASON_LABEL[current.reason]}</Text>
            <Text numberOfLines={3} style={[s.cardTitle, { fontSize: 19, lineHeight: 25 }]}>{current.title}</Text>
            <Text style={s.small}>{[current.year, current.episodes ? `${current.episodes} ${current.episodes === 1 ? "episode" : "episodes"}` : null].filter(Boolean).join(" · ")}</Text>
            <Text style={[s.small, { fontVariant: ["tabular-nums"] }]}>{queue.length} left in this batch</Text>
          </View>
        </View>
        <View style={{ gap: 8 }}>
          <Text style={s.cardTitle}>{score == null ? "Your rating" : `Your rating · ${Number.isInteger(score) ? score.toFixed(1) : String(score)}`}</Text>
          <RatingScale value={score} onChange={setScore} />
        </View>
        <Button title={busy ? "Saving…" : "Save Rating"} icon="checkmark" compact disabled={score == null || busy} onPress={() => void saveRating()} />
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void skip("unknown")} style={({ pressed }) => ({ flex: 1, minHeight: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: c.surface, opacity: busy ? 0.5 : pressed ? 0.7 : 1 })}><Text style={{ color: c.text, fontWeight: "700" }}>Haven&apos;t Seen It</Text></Pressable>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void skip("skipped")} style={({ pressed }) => ({ flex: 1, minHeight: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: c.surface, opacity: busy ? 0.5 : pressed ? 0.7 : 1 })}><Text style={{ color: c.text, fontWeight: "700" }}>Skip</Text></Pressable>
        </View>
      </StepTransition>}
    </ScrollView>
  </View>;
}
