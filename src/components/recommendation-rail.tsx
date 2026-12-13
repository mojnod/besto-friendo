import { useStrings } from "../data/languages";
import { useCallback, useEffect, useRef, useState } from "react";
import { router, useFocusEffect } from "expo-router";
import { CoverImage } from "./cover-image";
import { LayoutAnimation, Modal, Pressable, Text, UIManager, View, useWindowDimensions } from "react-native";
import { applyRecommendationAction, fetchHomeRecommendations, readCachedHomeRecommendations, undoRecommendationAction, type HomeRecommendation } from "../data/home-feed";
import { mergeKeepingOrder, paintSaved, receiveFresh } from "../data/recommendation-order";
import { raised, Icon, useUI } from "../design/ui";
import { useLibraryData, useNoticeActions } from "../data/app-data";
import { RecommendationSkeleton } from "./home-skeletons";
import { useReducedMotion } from "../design/motion";
import type { Anime } from "../data/anime";

type Action = "watchlist" | "watched" | "remove";
const actions = [
  { key: "watchlist", label: "Watchlist", icon: "bookmark-outline" },
  { key: "watched", label: "Watched", icon: "checkmark-circle-outline" },
  { key: "remove", label: "Remove", icon: "close-outline" },
] as const;
const VISIBLE_PICKS = 3;
const NOTICES: Record<Action, string> = { remove: "Removed from recommendations", watchlist: "Added to your watchlist", watched: "Marked as watched" };
const MANGA_NOTICES: Record<Action, string> = { ...NOTICES, watchlist: "Added to your reading list", watched: "Marked as read" };
/** A manga is read, and goes on a reading list. */
const noticeFor = (action: Action, anime: Anime) => (anime.kind === "manga" ? MANGA_NOTICES : NOTICES)[action];
const labelFor = (action: (typeof actions)[number], anime: Anime) => anime.kind !== "manga" ? action.label
  : action.key === "watchlist" ? "Reading list" : action.key === "watched" ? "Read" : action.label;
const openTitle = (id: number) => router.push({ pathname: "/anime/[id]", params: { id: String(id) } });
/** Watched is the moment to rate it, so it goes straight to Quick Log. */
const openQuickLogToRate = (id: number) => router.push({ pathname: "/quick-log", params: { id: String(id) } });
const actionError = (cause: unknown) => cause instanceof Error ? cause.message : "Could not save that change.";

export { mergeKeepingOrder };

// Saved recommendations contain English reasons. Keep titles opaque and localize only known templates.
export function recommendationReason(reason: string, t: (key: string) => string) {
  const fit = /^Fits your (.+) side$/.exec(reason);
  if (fit) return t("Fits your {type} side").replace("{type}", () => t(fit[1]));
  if (reason.startsWith("Because you liked ")) return t("Because you liked {title}").replace("{title}", () => reason.slice("Because you liked ".length));
  if (reason.startsWith("We think you'd rate it ")) return t("We think you'd rate it {score}").replace("{score}", reason.slice("We think you'd rate it ".length));
  if (reason.startsWith("Explore ")) return t("Explore {genre}").replace("{genre}", () => t(reason.slice(8)));
  const related = /^Also recommended for (\d+) more titles? you (watched|read)$/.exec(reason);
  if (related) {
    const key = "Also recommended for {n} more titles you " + related[2];
    return t(key) === key ? reason : t(key).replace("{n}", related[1]);
  }
  return t(reason);
}

export function RecommendationRail({ refreshToken = 0 }: { refreshToken?: number }) {
  const t = useStrings();
  const { c, s } = useUI();
  const reducedMotion = useReducedMotion();
  const { library } = useLibraryData();
  const { showNotice } = useNoticeActions();
  const [items, setItems] = useState<HomeRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(new Set<number>());
  const actionNumber = useRef(0);
  const focused = useRef(false);
  useFocusEffect(useCallback(() => { focused.current = true; return () => { focused.current = false; actionNumber.current += 1; }; }, []));
  useEffect(() => { UIManager.setLayoutAnimationEnabledExperimental?.(true); }, []);
  const resolvedIds = useRef(new Set<number>());
  const requestSerial = useRef(0);
  // The token this rail last acted on. Only a new one is a pull to refresh; coming back to the tab
  // with the same token is an ordinary visit and may use a list fetched in the last few hours.
  const handledToken = useRef(refreshToken);

  const refresh = useCallback(async () => {
    const serial = ++requestSerial.current;
    try {
      const next = await fetchHomeRecommendations();
      if (serial === requestSerial.current) {
        const filtered = next.filter((item) => !resolvedIds.current.has(item.anime.id));
        // Keep what is on screen in its order and only add picks that are new: a fresh list is
        // ranked again from scratch, and swapping it in made cards jump or vanish under the finger.
        setItems((current) => mergeKeepingOrder(current, filtered));
        setError(null);
      }
    } catch {
      if (serial === requestSerial.current) setError("Could not load your picks. Try again.");
    } finally {
      if (serial === requestSerial.current) setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    const serial = ++requestSerial.current;
    const force = refreshToken !== handledToken.current;
    handledToken.current = refreshToken;
    // Show the last picks this device saw while fresh ones load.
    let fresh = false;
    void readCachedHomeRecommendations().then((cached) => {
      if (active && !fresh && cached?.length && serial === requestSerial.current) { setItems((current) => paintSaved(current, cached, resolvedIds.current)); setLoading(false); }
    }).catch(() => undefined);
    // A pull to refresh is the member asking for something else: it draws a new shuffle and shows it whole.
    // An ordinary visit keeps the cards already on screen in place.
    void fetchHomeRecommendations({ force, reshuffle: force }).then((next) => { fresh = true; if (active && serial === requestSerial.current) { setItems((current) => force ? next.filter((item) => !resolvedIds.current.has(item.anime.id)) : receiveFresh(current, next, resolvedIds.current)); setError(null); } })
      .catch(() => { if (active && serial === requestSerial.current) setError("Could not load your picks. Try again."); })
      .finally(() => { if (active && serial === requestSerial.current) setLoading(false); });
    return () => { active = false; };
  }, [refreshToken]));

  async function act(item: HomeRecommendation, action: Action) {
    const id = item.anime.id;
    if (pending.current.has(id)) return;
    const serial = ++actionNumber.current;
    pending.current.add(id);
    setError(null);
    const remaining = items.length - 1;
    if (remaining === 0) setLoading(true);
    const position = Math.max(0, items.findIndex((entry) => entry.anime.id === id));
    const restore = () => {
      resolvedIds.current.delete(id);
      setItems((current) => current.some((entry) => entry.anime.id === id) ? current
        : [...current.slice(0, position), item, ...current.slice(position)]);
    };
    resolvedIds.current.add(id);
    if (!reducedMotion) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setItems((current) => current.filter((entry) => entry.anime.id !== id));
    try {
      const previous = await applyRecommendationAction(item, action);
      showNotice(t(noticeFor(action, item.anime)), async () => {
        await undoRecommendationAction(item, action, previous);
        restore();
      });
      // The next cards are the ones that were already next. The saved list is marked stale by the
      // write, so the next visit ranks again; ask now only when the cards are about to run out.
      if (remaining <= VISIBLE_PICKS) void refresh();
      if (action === "watched" && focused.current && serial === actionNumber.current) openQuickLogToRate(id);
    } catch (cause) {
      restore();
      setError(actionError(cause));
      if (remaining === 0) setLoading(false);
    } finally {
      pending.current.delete(id);
    }
  }

  if (loading && !items.length) return <RecommendationSkeleton />;
  if (error && !items.length) return <Pressable accessibilityRole="button" onPress={() => void refresh()} style={{ minHeight: 50, justifyContent: "center" }}><Text style={s.link}>{t(error)} {t("Tap to retry.")}</Text></Pressable>;
  if (!items.length) return <Text style={s.small}>{t("Rate a few more anime to unlock personal recommendations.")}</Text>;

  return <View style={{ gap: 11 }}>
    <View style={{ gap: 12 }}>
      {items.slice(0, VISIBLE_PICKS).map((item) => {
        const savedAnime = library.find((anime) => anime.id === item.anime.id);
        return <RecommendationCard key={item.anime.id} item={item} savedAnime={savedAnime} onOpen={() => openTitle(item.anime.id)} onAction={(action) => void act(item, action)} />;
      })}
    </View>
    {error && <Text accessibilityLiveRegion="polite" style={[s.small, { color: c.accent }]}>{t(error)}</Text>}
  </View>;
}

/** One pick: poster, match, reasons and the three actions. Shared by the Home rail and the Search popup. */
export function RecommendationCard({ item, popup = false, disabled = false, savedAnime, onOpen, onAction }: { item: HomeRecommendation; popup?: boolean; disabled?: boolean; savedAnime?: Anime; onOpen: () => void; onAction: (action: Action) => void }) {
  const t = useStrings();
  const { c, s } = useUI();
  return <View style={{ width: "100%", padding: 11, borderRadius: 16, ...raised(c), ...(popup && { backgroundColor: c.surface }), gap: 11 }}>
    <View style={{ flexDirection: "row", gap: 11, minHeight: 124 }}>
      <Pressable accessibilityRole="link" accessibilityLabel={"Open " + item.anime.title} onPress={onOpen} style={{ width: 86, height: 124 }}>
        <RecommendationPoster anime={item.anime} />
      </Pressable>
      <View style={{ flex: 1, gap: 5 }}>
        {/* No group average here: a sub-8 average beside "52% rated this 8+" reads as a contradiction. */}
        {item.confidence && <Text style={[s.small, { color: c.accent, fontWeight: "800", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.7 }]}>{t(item.confidence + " match")}</Text>}
        <Pressable accessibilityRole="link" onPress={onOpen}><Text numberOfLines={2} style={[s.cardTitle, { fontSize: 15, lineHeight: 19 }]}>{item.anime.title}</Text></Pressable>
        {item.reasons.slice(0, 3).map((reason) => <Text key={reason} numberOfLines={2} style={[s.small, { fontSize: 11, lineHeight: 15 }]}><Text style={{ color: c.accent }}>• </Text>{recommendationReason(reason, t)}</Text>)}
      </View>
    </View>
    {item.personalized ? <View style={{ flexDirection: "row", gap: 5, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 9 }}>
      {actions.map((action) => {
        const active = action.key === "watchlist" ? savedAnime?.status === "planned" : action.key === "watched" ? savedAnime?.status === "completed" : false;
        const label = t(labelFor(action, item.anime));
        return <Pressable key={action.key} accessibilityRole="button" accessibilityLabel={label + " " + item.anime.title} accessibilityState={{ disabled, selected: active }} disabled={disabled} onPress={() => onAction(action.key)} style={({ pressed }) => ({ flex: 1, height: 39, borderRadius: 8, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 3, backgroundColor: active ? c.accentSoft : "transparent", opacity: pressed ? 0.55 : 1 })}>
          <Icon name={action.icon} size={15} color={active ? c.accent : c.muted} /><Text style={[s.small, { fontSize: 10, fontWeight: "700", color: active ? c.text : c.muted }]}>{label}</Text>
        </Pressable>;
      })}
    </View> : <Text style={[s.small, { fontSize: 11 }]}>{t("Sign in and rate shows for picks made for you.")}</Text>}
  </View>;
}

/**
 * A pick opened from a poster (Search's For You grid), centred over a dimmed screen, with the same
 * three actions as on Home. Tapping outside or Back closes it. The owner removes the pick from its
 * list on `onResolved` and puts it back on `onRestored` (Undo).
 */
export function RecommendationPopup({ item, onClose, onResolved, onCommitted, onRestored }: { item: HomeRecommendation | null; onClose: () => void; onResolved: (id: number) => void; onCommitted: () => void; onRestored: (item: HomeRecommendation, failed?: boolean) => void }) {
  const t = useStrings();
  const { width } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const { library } = useLibraryData();
  const { showNotice } = useNoticeActions();
  const pending = useRef(new Set<number>());
  const actionNumber = useRef(0);
  const focused = useRef(false);
  useFocusEffect(useCallback(() => { focused.current = true; return () => { focused.current = false; actionNumber.current += 1; }; }, []));
  // Kept while the popup fades out, so the card does not vanish mid-animation.
  const [shown, setShown] = useState(item);
  if (item && item !== shown) setShown(item);
  const leave = (then: () => void) => { onClose(); setTimeout(then, 140); };
  async function act(action: Action) {
    if (!item || pending.current.has(item.anime.id)) return;
    const pick = item;
    const id = pick.anime.id;
    const version = ++actionNumber.current;
    pending.current.add(id);
    onResolved(id);
    onClose();
    try {
      const previous = await applyRecommendationAction(pick, action);
      onCommitted();
      showNotice(t(noticeFor(action, pick.anime)), async () => {
        await undoRecommendationAction(pick, action, previous);
        onRestored(pick);
      });
      if (action === "watched" && focused.current && actionNumber.current === version) openQuickLogToRate(id);
    } catch (cause) {
      onRestored(pick, true);
      showNotice(t(actionError(cause)));
    } finally {
      pending.current.delete(id);
    }
  }
  return <Modal visible={item !== null} transparent statusBarTranslucent animationType={reducedMotion ? "none" : "fade"} onRequestClose={onClose}>
    <Pressable accessibilityRole="button" accessibilityLabel={t("Close recommendation")} onPress={onClose} style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 16, backgroundColor: "#000000A8" }}>
      {/* Taps on the card stay on the card instead of closing the popup. */}
      <Pressable accessible={false} style={{ width: Math.min(420, width - 32), gap: 10 }}>
        {shown && <RecommendationCard popup item={shown} disabled={!item} savedAnime={library.find((anime) => anime.id === shown.anime.id)} onOpen={() => leave(() => openTitle(shown.anime.id))} onAction={(action) => void act(action)} />}
      </Pressable>
    </Pressable>
  </Modal>;
}

function RecommendationPoster({ anime }: { anime: HomeRecommendation["anime"] }) {
  const { c } = useUI();
  const [failedCover, setFailedCover] = useState<string | null>(null);
  return <View style={{ width: 86, height: 124, borderRadius: 8, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: c.surface }}>
    {(!anime.cover || failedCover === anime.cover) && <Text style={{ color: c.text, fontSize: 34, fontWeight: "300" }}>{anime.motif}</Text>}
    {anime.cover && <CoverImage uri={anime.cover} width={86} onError={() => setFailedCover(anime.cover ?? null)} onLoad={() => setFailedCover(null)} style={{ position: "absolute", left: 0, top: 0, width: 86, height: 124, opacity: failedCover === anime.cover ? 0 : 1 }} />}
  </View>;
}
