import { keepIfSame, keepIfSameJson } from "../data/same-content";
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { router, useFocusEffect } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { GestureDetector, type GestureType } from "react-native-gesture-handler";
import { FlatList, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useCatalogData, useLibraryData, useNoticeActions } from "../data/app-data";
import { isBlocked, useBlockedUsers } from "../data/blocks";
import { type Anime } from "../data/anime";
import { type AiringStory, airingCountdown, fetchFollowedAiring, readCachedFollowedAiring, visibleAiringStories } from "../data/home-feed";
import { fetchWeeklySchedule } from "../data/airing-schedule";
import { scheduleCalendarDays } from "../data/schedule-calendar";
import { ScheduleCalendarPreview } from "./schedule-calendar";
import { ReviewPreview } from "./review-preview";
import { usePosterQuickAction } from "./poster-quick-actions";
import { getActiveQuickLogUserId, getCachedQuickLogLibrary, libraryIsFresh, loadQuickLogLibrary, logNextQuickLogEpisode, nextQuickLogProgress, quickLogSession, readCachedQuickLogLibrary, subscribeQuickLogChanges } from "../data/quick-log";
import { ContinueTrackingCard, ContinueTrackingHero, ContinueTrackingList, FollowShowsCard } from "./continue-tracking-card";
import { raised, Icon, Section, useUI, type IconName } from "../design/ui";
import { RecommendationRail } from "../components/recommendation-rail";
import { BestoTypeHomeCard } from "./besto-type-card";
import { FriendsActivity } from "./friends-activity";
import { AroundSkeleton, ScheduleSkeleton, TrackerSkeleton } from "../components/home-skeletons";
import { defaultHomePreferences, loadHomePreferences, type HomeSection } from "../data/home-preferences";
import { POSTS_PER_KIND, fetchTrending, getCachedTrending, type Trending, type TrendingReview } from "../data/trending";
import { UserAvatar } from "./user-avatar";
import { PosterRail } from "./app-ui";
import { AiringFollowSheet } from "./airing-follow-sheet";
import { loadAiredInfo, notYetAired, type AiredInfo } from "../data/aired-episodes";
import { showDialog } from "../design/dialog";
import { dragLockHandlers, sidewaysScrollerGesture } from "../design/drag-lock";
import { countdownArcSource, countdownProgress } from "../design/countdown-arc";
import { continueTracking, trackingCandidates } from "../data/continue-tracking";
import { rememberReviewPreview } from "../data/feed-preview";
import { CoverImage } from "./cover-image";
import { FadeImage } from "./fade-image";

type HomeCalendar = Awaited<ReturnType<typeof fetchWeeklySchedule>> & { at: number };

const countdownFromNow = (nextAt: string | null) => airingCountdown(nextAt, Date.now());
function openAnime(id: number) {
  router.push({ pathname: "/anime/[id]", params: { id: String(id) } });
}
const emptyTrending: Trending = { anime: [], manga: [], reviews: [] };
const keepIfSameLibrary = (next: Anime[]) => (current: Anime[]) => {
  if (current === next) return current;
  if (current.length === 0 || next.length === 0) return current.length === next.length ? current : next;
  return keepIfSameJson(next)(current);
};

const starterLinks = [
  { label: "Browse anime", icon: "search-outline", href: "/search" },
  { label: "Rate a show", icon: "star-outline", href: "/quick-rate" },
  { label: "Find friends", icon: "people-outline", href: "/feature/people" },
] as const;

function TodayStarter({ showPicks }: { showPicks: boolean }) {
  const { c, s } = useUI();
  const { catalog } = useCatalogData();
  const picks = useMemo(() => showPicks ? catalog.filter((anime) => anime.cover && !anime.unreleased)
    .sort((a, b) => (b.members ?? 0) - (a.members ?? 0) || b.community - a.community).slice(0, 3) : [], [catalog, showPicks]);
  return <View style={{ gap: 20 }}>
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>Get started</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {starterLinks.map(({ label, icon, href }) => <Pressable key={href} accessibilityRole="link" onPress={() => router.push(href)}
          style={({ pressed }) => ({ minHeight: 44, flexGrow: 1, justifyContent: "center", alignItems: "center", flexDirection: "row", gap: 6, paddingHorizontal: 9, paddingVertical: 8, borderRadius: 12, ...raised(c), opacity: pressed ? 0.65 : 1 })}>
          <Icon name={icon} size={16} color={c.accent} /><Text style={[s.cardTitle, { fontSize: 12 }]}>{label}</Text>
        </Pressable>)}
      </View>
    </View>
    {!!picks.length && <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>Popular anime</Text>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {picks.map((anime) => <Pressable key={anime.id} accessibilityRole="link" accessibilityLabel={`Open ${anime.title}`} onPress={() => openAnime(anime.id)}
          style={({ pressed }) => ({ flex: 1, minWidth: 0, maxWidth: 190, gap: 6, opacity: pressed ? 0.7 : 1 })}>
          <CoverImage uri={anime.cover} width={190} style={{ width: "100%", aspectRatio: 2 / 3, borderRadius: 10, backgroundColor: c.surface }} />
          <Text numberOfLines={2} style={[s.cardTitle, { fontSize: 12 }]}>{anime.title}</Text>
        </Pressable>)}
      </View>
    </View>}
  </View>;
}

/** A small heading over one of Trending's sideways rails. */
function RailHeading({ icon, title }: { icon: IconName; title: string }) {
  const { c } = useUI();
  return <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
    <Icon name={icon} size={15} color={c.muted} />
    <Text accessibilityRole="header" style={{ color: c.text, fontSize: 15, fontWeight: "700" }}>{title}</Text>
  </View>;
}

/** A sideways rail that snaps card by card and hands vertical drags back to the page. */
function TrendingRail<T extends { key: string }>({ items, width, pageSwipeGesture, render }: { items: T[]; width: number; pageSwipeGesture: GestureType; render: (item: T) => ReactNode }) {
  const gesture = useMemo(() => sidewaysScrollerGesture(pageSwipeGesture), [pageSwipeGesture]);
  return <GestureDetector gesture={gesture}><FlatList showsVerticalScrollIndicator={false} horizontal {...dragLockHandlers} data={items} keyExtractor={(item) => item.key} renderItem={({ item }) => <>{render(item)}</>}
    showsHorizontalScrollIndicator={false} snapToInterval={width + 10} decelerationRate="fast" style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 20 }}
    initialNumToRender={3} maxToRenderPerBatch={2} windowSize={3} removeClippedSubviews /></GestureDetector>;
}

const REVIEW_CARD_HEIGHT = 176;

/** A trending review as a pull quote over its show's blurred poster, so each card carries the show's colours. */
const TrendingReviewCard = memo(function TrendingReviewCard({ item, width }: { item: TrendingReview; width: number }) {
  const { c } = useUI();
  const openReview = () => {
    rememberReviewPreview({ id: item.id, animeId: item.malId, userId: item.userId, username: item.username, avatarUrl: item.avatarUrl, summary: item.summary,
      content: "", createdAt: item.createdAt, score: item.score, likeCount: item.likeCount, ratingAmount: 0, likedByMe: false, dislikedByMe: false, private: false, siteUrl: null, spoilerFree: false }, item.anime, item.cover);
    router.push({ pathname: "/anime/[id]/review/[reviewId]", params: { id: String(item.malId), reviewId: item.id } });
  };
  return <Pressable accessibilityRole="link" accessibilityLabel={`Review of ${item.anime} by ${item.username}${item.score != null ? `, rated ${item.score.toFixed(1)}` : ""}`} onPress={openReview}
    style={({ pressed }) => ({ width, height: REVIEW_CARD_HEIGHT, borderRadius: 16, overflow: "hidden", ...raised(c), opacity: pressed ? 0.8 : 1 })}>
    {!!item.cover && <FadeImage source={{ uri: item.cover }} recyclingKey={`${item.key}-backdrop`} cachePolicy="memory-disk" contentFit="cover" blurRadius={18} accessible={false} style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }} />}
    <LinearGradient pointerEvents="none" colors={["#000000A6", "#000000D9"]} style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0 }} />
    <View style={{ flex: 1, padding: 12, gap: 8, justifyContent: "space-between" }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
        <FadeImage source={item.cover ? { uri: item.cover } : undefined} recyclingKey={item.key} accessible={false} cachePolicy="memory-disk" contentFit="cover" style={{ width: 30, height: 43, borderRadius: 4, backgroundColor: "#FFFFFF26" }} />
        <Text numberOfLines={2} style={{ flex: 1, minWidth: 0, color: "#FFFFFF", fontSize: 14, lineHeight: 18, fontWeight: "800" }}>{item.anime}</Text>
        {item.score != null && <View style={{ flexDirection: "row", alignItems: "center", flexShrink: 0, gap: 3, paddingHorizontal: 7, minHeight: 22, borderRadius: 8, backgroundColor: "#00000080" }}>
          <Icon name="star" size={11} color={c.accent} /><Text style={{ color: c.accent, fontSize: 13, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{item.score.toFixed(1)}</Text>
        </View>}
      </View>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 4 }}>
        <Text style={{ color: c.accent, fontSize: 26, lineHeight: 26, fontWeight: "900" }}>“</Text>
        <ReviewPreview content={item.summary} lines={3} style={{ flex: 1, color: "#FFFFFFE6", fontSize: 14, lineHeight: 20 }} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <UserAvatar userId={item.userId} url={item.avatarUrl} name={item.username} size={18} />
        <Text numberOfLines={1} style={{ flex: 1, color: "#FFFFFFB3", fontSize: 12 }}>{item.username}</Text>
        {item.likeCount > 0 && <><Icon name="arrow-up" size={12} color={c.accent} /><Text style={{ color: "#FFFFFFB3", fontSize: 12, fontVariant: ["tabular-nums"] }}>{item.likeCount}</Text></>}
      </View>
    </View>
  </Pressable>;
});

export function TodayFeed({ activePane, pageSwipeGesture, refreshToken = 0, onRefreshComplete }: { activePane: boolean; pageSwipeGesture: GestureType; refreshToken?: number; onRefreshComplete?: () => void }) {
  const { library, updateQuickLog } = useLibraryData();
  const { showNotice } = useNoticeActions();
  const openPosterQuickAction = usePosterQuickAction();
  useBlockedUsers();
  const { c, s } = useUI();
  const { width: windowWidth } = useWindowDimensions();
  // Narrow enough that the next card peeks in and the rail reads as swipeable.
  const railCardWidth = Math.min(280, Math.round(windowWidth * 0.7));
  const [stories, setStories] = useState<AiringStory[]>([]);
  const [followOpen, setFollowOpen] = useState(false);
  const [seenEpisodeKeys, setSeenEpisodeKeys] = useState<Set<string>>(new Set());
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [calendar, setCalendar] = useState<HomeCalendar | null>(null);
  const [calendarFollowing, setCalendarFollowing] = useState(false);
  const calendarLoaded = useRef(false);
  const [savedLibrary, setSavedLibrary] = useState<Anime[]>([]);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [airingLoading, setAiringLoading] = useState(true);
  const [calendarLoading, setCalendarLoading] = useState(true);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [aroundLoading, setAroundLoading] = useState(true);
  const [airingFailed, setAiringFailed] = useState(false);
  const [calendarFailed, setCalendarFailed] = useState(false);
  const [libraryFailed, setLibraryFailed] = useState(false);
  const [trackerError, setTrackerError] = useState("");
  const [pendingProgress, setPendingProgress] = useState<ReadonlyMap<number, number>>(() => new Map());
  const progressingRef = useRef(new Map<number, number>());
  const [now, setNow] = useState(0);
  const [preferences, setPreferences] = useState(defaultHomePreferences);
  const seasonalEnabledRef = useRef(preferences.enabled.seasonal);
  const calendarInFlight = useRef(false);
  const [trending, setTrending] = useState<Trending>(() => getCachedTrending() ?? emptyTrending);
  const calendarEntries = useMemo(() => !calendar ? [] : calendarFollowing ? calendar.entries.filter((entry) => calendar.followed.has(entry.id)) : calendar.entries, [calendar, calendarFollowing]);
  const calendarDays = useMemo(() => calendar ? scheduleCalendarDays(calendarEntries, calendar.at) : [], [calendar, calendarEntries]);
  // Made once, so the carousel's gesture is not rebuilt every time the feed updates.
  const storiesGesture = useMemo(() => sidewaysScrollerGesture(pageSwipeGesture), [pageSwipeGesture]);
  const visibleStories = useMemo(() => visibleAiringStories(stories, seenEpisodeKeys), [stories, seenEpisodeKeys]);
  const candidates = useMemo(() => trackingCandidates(signedIn === null ? [] : signedIn ? savedLibrary : library), [signedIn, savedLibrary, library]);
  const surface = c.surface;
  // Check every candidate before choosing the cards, so caught-up shows leave room for a next episode.
  const [airedInfo, setAiredInfo] = useState<ReadonlyMap<number, AiredInfo>>(() => new Map());
  const watching = useMemo(() => continueTracking(candidates, airedInfo, now).slice(0, TRACKER_SHOWN), [candidates, airedInfo, now]);
  const trackedIds = useMemo(() => candidates.map((anime) => anime.id).sort((a, b) => a - b).join(","), [candidates]);
  useEffect(() => {
    if (!trackedIds) return;
    let active = true;
    void loadAiredInfo(trackedIds.split(",").map(Number)).then((info) => {
      if (active) setAiredInfo((current) => {
        if (current.size !== info.size) return info;
        for (const [id, schedule] of info) if (current.get(id) !== schedule) return info;
        return current;
      });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [trackedIds, refreshToken]);

  useEffect(() => {
    seasonalEnabledRef.current = preferences.enabled.seasonal;
    if (!preferences.enabled.seasonal || calendarLoaded.current || calendarInFlight.current) return;
    let active = true;
    calendarInFlight.current = true;
    void fetchWeeklySchedule("background", false).then((result) => {
      if (active) { calendarLoaded.current = true; setCalendar({ ...result, at: Date.now() }); setCalendarFailed(false); }
    }).catch(() => { if (active) setCalendarFailed(true); })
      .finally(() => { calendarInFlight.current = false; if (active) setCalendarLoading(false); });
    return () => { active = false; };
  }, [preferences.enabled.seasonal]);

  // After following or unfollowing in the airing list, refresh the row.
  function reloadAiring() {
    void fetchFollowedAiring().then((items) => { setStories(items); setAiringFailed(false); }).catch(() => undefined);
  }

  // Past the latest aired episode of a show still airing: asked first, since it is almost always a mis-tap and the
  // schedule is the only thing that can say so. "Log anyway" is there for a schedule that is late or wrong.
  function addTrackerEpisode(anime: Anime) {
    const info = airedInfo.get(anime.id);
    if (!notYetAired(anime.watched, info)) { void logTrackerEpisode(anime); return; }
    showDialog(`Episode ${anime.watched + 1} is not out yet`, `${anime.title} airs episode ${anime.watched + 1} in ${countdownFromNow(info!.nextAt)}.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Log anyway", onPress: () => void logTrackerEpisode(anime) },
    ]);
  }

  async function logTrackerEpisode(anime: Anime) {
    if (progressingRef.current.has(anime.id)) return;
    progressingRef.current.set(anime.id, nextQuickLogProgress(anime));
    setPendingProgress(new Map(progressingRef.current));
    setTrackerError("");
    try {
      if (!signedIn) throw new Error("Sign in to update your episode progress.");
      const result = await logNextQuickLogEpisode(anime);
      if (!result) return;
      const { entry } = result;
      const status = entry.status === "completed" ? "completed" : "watching";
      setSavedLibrary((current) => current.map((item) => item.id === anime.id ? { ...item, status, watched: entry.episodes } : item));
      updateQuickLog(anime.id, { status, watched: entry.episodes, favorite: entry.favorite, following: entry.following, score: entry.score });
      showNotice(`Episode ${entry.episodes} logged`);
    } catch (cause) {
      setTrackerError(cause instanceof Error ? cause.message : "Episode progress could not be saved.");
    } finally {
      progressingRef.current.delete(anime.id);
      setPendingProgress(new Map(progressingRef.current));
    }
  }

  async function openScheduleStory(story: AiringStory) {
    if (story.kind !== "upcoming") {
      const nextSeen = new Set(seenEpisodeKeys);
      nextSeen.add(story.key);
      setSeenEpisodeKeys(nextSeen);
      if (viewerId) await AsyncStorage.setItem(`besto:airing-seen:${viewerId}`, JSON.stringify([...nextSeen])).catch(() => undefined);
    }
    openAnime(story.id);
  }

  // Data read again here only replaces what is shown when it changed (keepIfSameJson): a refresh that brought back the
  // same library and schedule as new arrays redrew the whole feed for each, often while another screen was open.
  // Home refreshes whenever it comes into view. Coming back from a page opened and closed (Notifications, a title) with
  // nothing saved meanwhile, that is a full download of the library and the feeds for the screen to look the same, on
  // top of the transition back. Within a minute of a finished refresh, and with no pull to refresh and no save since,
  // Home keeps what it has.
  const homeRefreshedAt = useRef(0);
  const homeRefreshedToken = useRef(-1);
  useEffect(() => subscribeQuickLogChanges((userId) => {
    homeRefreshedAt.current = 0;
    if (userId !== getActiveQuickLogUserId()) return;
    const next = getCachedQuickLogLibrary(userId);
    if (next && libraryIsFresh(userId)) setSavedLibrary(next);
  }), []);
  useFocusEffect(useCallback(() => {
    let active = true;
    // Each of these redraws the whole feed: the clock only moves when a minute has passed, and the settings only when
    // they changed. Coming back to Home redrew it twice for nothing.
    queueMicrotask(() => { if (active) setNow((current) => Date.now() - current >= 60_000 ? Date.now() : current); });
    // Home Settings changes must apply on return even when the content cache is still fresh.
    void loadHomePreferences().then((value) => { if (active) { seasonalEnabledRef.current = value.enabled.seasonal; setPreferences((current) => JSON.stringify(current) === JSON.stringify(value) ? current : value); } });
    if (Date.now() - homeRefreshedAt.current < HOME_FRESH_MS && homeRefreshedToken.current === refreshToken && (!seasonalEnabledRef.current || calendarLoaded.current)) {
      const clock = setInterval(() => setNow(Date.now()), 60000);
      return () => { active = false; clearInterval(clock); };
    }
    const refreshTasks: Promise<unknown>[] = [];
    const pulled = refreshToken > 0 && refreshToken !== homeRefreshedToken.current;
    setAroundLoading(true);
    let aroundPending = 2;
    const finishAroundLoading = () => {
      aroundPending -= 1;
      if (active && aroundPending === 0) setAroundLoading(false);
    };
    const timer = setInterval(() => setNow(Date.now()), 60000);
    const showTrending = (items: Trending) => { if (active) setTrending(keepIfSameJson(items)); };
    refreshTasks.push(fetchTrending(pulled, showTrending).then(showTrending).catch(() => undefined).finally(finishAroundLoading));
    // Show the last schedule this device saw right away; the refresh replaces it.
    let airingFresh = false;
    refreshTasks.push(readCachedFollowedAiring().then((cached) => {
      if (active && !airingFresh && cached) { setStories(keepIfSameJson(cached)); setAiringLoading(false); }
    }).catch(() => undefined));
    if (seasonalEnabledRef.current && !calendarInFlight.current) {
      calendarInFlight.current = true;
      refreshTasks.push(fetchWeeklySchedule("background", pulled).then((result) => {
        if (active) { calendarLoaded.current = true; setCalendar({ ...result, at: Date.now() }); setCalendarFailed(false); }
      }).catch(() => { if (active) setCalendarFailed(true); })
        .finally(() => { calendarInFlight.current = false; if (active) setCalendarLoading(false); }));
    }
    const homeLibrary = quickLogSession().then(async (id) => {
      const seenKey = id ? `besto:airing-seen:${id}` : null;
      const rawSeen = seenKey ? await AsyncStorage.getItem(seenKey).catch(() => null) : null;
      let seen = new Set<string>();
      try {
        const parsed: unknown = rawSeen ? JSON.parse(rawSeen) : [];
        if (Array.isArray(parsed)) seen = new Set(parsed.filter((key): key is string => typeof key === "string"));
      } catch { /* Ignore malformed local seen-state and use an empty set. */ }
      if (active) {
        setViewerId(id); setSeenEpisodeKeys(keepIfSame(seen));
      }
      if (!id) return { id, titles: [] as Anime[], failed: false };
      const cached = await readCachedQuickLogLibrary(id);
      if (active && cached) { setSignedIn(true); setSavedLibrary(keepIfSameLibrary(cached)); setLibraryLoading(false); }
      if (!pulled && cached && libraryIsFresh(id)) return { id, titles: cached, failed: false };
      try { return { id, titles: await loadQuickLogLibrary(id, { priority: cached ? "background" : "foreground", force: pulled }), failed: false }; }
      catch { return { id, titles: cached ?? [] as Anime[], failed: true }; }
    }).then(({ id, titles, failed }) => {
      if (active) { setSignedIn(Boolean(id)); setSavedLibrary(keepIfSameLibrary(titles)); setLibraryFailed(failed); }
    }).catch(() => {
      if (active) { setSignedIn(false); setLibraryFailed(true); }
    }).finally(() => { if (active) setLibraryLoading(false); finishAroundLoading(); });
    refreshTasks.push(homeLibrary);
    refreshTasks.push(homeLibrary.then(() => fetchFollowedAiring()).then((items) => {
      airingFresh = true;
      if (active) { setStories(keepIfSameJson(items)); setAiringFailed(false); }
    }).catch(() => { if (active) setAiringFailed(true); })
      .finally(() => { if (active) setAiringLoading(false); }));
    if (refreshToken > 0) void Promise.all(refreshTasks).then(() => { if (active) onRefreshComplete?.(); });
    void Promise.allSettled(refreshTasks).then(() => { if (active) { homeRefreshedAt.current = Date.now(); homeRefreshedToken.current = refreshToken; } });
    return () => { active = false; clearInterval(timer); };
  }, [refreshToken, onRefreshComplete]));


  // Muted members apply at render, so muting someone hides their cards at once.
  const railReviews = trending.reviews.filter((post) => !isBlocked(post.userId)).slice(0, POSTS_PER_KIND);
  const starting = signedIn === true && !libraryLoading && !libraryFailed && savedLibrary.every((anime) =>
    anime.score == null && !anime.watched && (anime.status == null || anime.status === "planned"));
  // What one tracker entry needs, for the lead card and the rows alike.
  const trackingProps = (anime: Anime) => {
    const info = airedInfo.get(anime.id);
    const pending = pendingProgress.get(anime.id);
    return { anime: pending === undefined ? anime : { ...anime, watched: pending }, busy: pending !== undefined, early: pending === undefined && notYetAired(anime.watched, info),
      nextIn: info?.nextAt ? countdownFromNow(info.nextAt) : undefined, waiting: Math.max(0, (info?.aired ?? 0) - anime.watched),
      onOpen: () => { if (openPosterQuickAction) openPosterQuickAction(anime); else router.push({ pathname: "/anime/[id]", params: { id: String(anime.id) } }); },
      onLongPress: () => router.push({ pathname: "/quick-log", params: { id: String(anime.id) } }), onLog: () => addTrackerEpisode(anime) };
  };
  const sections: Record<HomeSection, ReactNode> = {
      schedule: (!starting || stories.length > 0) && <View style={{ gap: 12 }}>
        {airingLoading && !visibleStories.length && <ScheduleSkeleton />}
        {!airingLoading && visibleStories.length > 0 && <GestureDetector gesture={storiesGesture}><ScrollView showsVerticalScrollIndicator={false} horizontal {...dragLockHandlers} showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Follow shows" accessibilityHint="Opens the shows airing now and the ones coming up" onPress={() => setFollowOpen(true)} style={({ pressed }) => ({ width: 82, alignItems: "center", gap: 6, opacity: pressed ? 0.7 : 1 })}>
            <View style={{ width: 74, height: 74, borderRadius: 37, borderWidth: 2, borderStyle: "dashed", borderColor: c.accent, alignItems: "center", justifyContent: "center", backgroundColor: c.accentSoft }}>
              <Icon name="add" size={30} color={c.accent} />
            </View>
            <Text numberOfLines={1} style={[s.cardTitle, { fontSize: 11, width: 82, textAlign: "center" }]}>Follow Shows</Text>
          </Pressable>
          {visibleStories.map((story) => {
            // Opened episodes sit at the end of the row, grayed out.
            // An aired, unopened episode gets the full ring. One still counting down gets a clock:
            // from 12 hours out the ring fills clockwise from 12 o'clock, closing at airtime.
            const upcoming = story.kind !== "aired";
            const progress = upcoming ? countdownProgress(story.nextAt, now) : 0;
            const highlighted = !upcoming && !story.seen;
            const label = upcoming ? airingCountdown(story.nextAt, now) : `EP ${story.episode}`;
            return <Pressable key={story.key} accessibilityRole="link" accessibilityHint="Opens the show" accessibilityLabel={`${story.title}, ${upcoming ? `airs in ${label}` : label}${highlighted ? ", new" : story.seen ? ", opened" : ""}`} onPress={() => void openScheduleStory(story)} style={({ pressed }) => ({ width: 82, alignItems: "center", gap: 4, opacity: pressed ? 0.65 : story.seen ? 0.45 : 1 })}>
              <View style={{ width: 74, height: 74, borderRadius: 37, borderWidth: upcoming ? 0 : 2, borderColor: highlighted ? c.accent : c.border, alignItems: "center", justifyContent: "center" }}>
                {upcoming && <Image source={{ uri: countdownArcSource(progress, c.accent, c.border) }} accessible={false} transition={0} contentFit="contain" style={{ position: "absolute", left: 0, top: 0, width: 74, height: 74 }} />}
                <FadeImage source={story.cover ? { uri: story.cover } : undefined} contentFit="cover" accessibilityLabel={`${story.title} poster`} style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: c.surface }} />
              </View>
              <Text numberOfLines={1} style={[s.cardTitle, { fontSize: 11, width: 82, textAlign: "center" }]}>{story.title}</Text>
              <Text style={{ color: highlighted || progress > 0 ? c.accent : c.muted, fontSize: 11, fontWeight: highlighted || progress > 0 ? "800" : "600", fontVariant: ["tabular-nums"] }}>{label}</Text>
            </Pressable>;
          })}
        </ScrollView></GestureDetector>}
        {!airingLoading && !stories.length && <FollowShowsCard surface={surface} onPress={() => setFollowOpen(true)} title={airingFailed ? "Schedule unavailable" : signedIn ? "Nothing followed yet" : "Follow your shows"} subtitle={airingFailed ? "Check your connection and try again." : "Follow a series airing now or coming up to see its next episode here."} />}
      </View>,

      // Pulled up into the gap under the schedule, with a shorter heading row, so more of the page below is on screen.
      tracking: !starting && <View style={{ gap: 8, marginTop: -8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Text style={s.sectionTitle}>Continue Tracking</Text><Pressable accessibilityRole="button" hitSlop={6} onPress={() => router.push("/library")} style={{ minHeight: 36, flexDirection: "row", alignItems: "center", gap: 5 }}><Text style={s.link}>Library</Text><Icon name="arrow-forward" size={16} color={c.link ?? c.accent} /></Pressable></View>
        {watching.length ? <>
          <ContinueTrackingHero {...trackingProps(watching[0])} />
          {watching.length > 1 && <ContinueTrackingList surface={surface}>
            {watching.slice(1).map((anime, index, rest) => <ContinueTrackingCard key={anime.id} {...trackingProps(anime)} last={index === rest.length - 1} />)}
          </ContinueTrackingList>}
        </> : libraryLoading ? <TrackerSkeleton /> : <Text style={s.small}>{libraryFailed ? "Could not load your tracker. Try again when connected." : "Start a show and it will appear here for quick updates."}</Text>}
        {!!trackerError && <Text accessibilityRole="alert" style={s.small}>{trackerError}</Text>}
      </View>,

      persona: signedIn === true && !starting && <BestoTypeHomeCard />,

      friends: <FriendsActivity active={activePane} refreshToken={refreshToken} now={now} hideEmpty={signedIn === null || starting} />,

      recommendations: signedIn !== null && !starting && <View style={{ gap: 12 }}>
        <Section title={signedIn ? "For Your Taste" : "Explore next"} action="Search" href="/search" />
        <RecommendationRail refreshToken={refreshToken} />
      </View>,

      seasonal: <View style={{ gap: 12 }}>
        <Section title="Schedule Calendar" action="See All" href="/?section=Seasonal&view=calendar" />
        {calendar && <>
          {(calendar.followed.size > 0 || calendarFollowing) && <Pressable accessibilityRole="button" accessibilityLabel="Following" accessibilityState={{ selected: calendarFollowing }} onPress={() => setCalendarFollowing((value) => !value)} style={({ pressed }) => ({ alignSelf: "flex-start", minHeight: 36, paddingHorizontal: 12, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: calendarFollowing ? c.accentSoft : c.surface, opacity: pressed ? 0.7 : 1 })}><Text style={[s.small, { color: calendarFollowing ? c.accent : c.text, fontWeight: "700" }]}>Following</Text></Pressable>}
          {calendarFailed && <Text accessibilityRole="alert" style={s.small}>Could not refresh. Showing the last loaded schedule.</Text>}
          {!calendarEntries.length && <Text style={s.small}>{calendarFollowing ? "None of the shows you follow air in the next 7 days." : "No episodes are scheduled in the next 7 days."}</Text>}
          <ScheduleCalendarPreview days={calendarDays} followed={calendar.followed} pageSwipeGesture={pageSwipeGesture} />
        </>}
        {!calendar && <Text accessibilityRole={calendarFailed ? "alert" : undefined} style={s.small}>{calendarLoading ? "Loading schedule…" : "The schedule could not be loaded. Pull down to try again."}</Text>}
      </View>,

      around: <View style={{ gap: 12 }}>
        <Text accessibilityRole="header" style={s.sectionTitle}>Trending on AniList</Text>
        {!!trending.anime.length && <View style={{ gap: 10 }}><RailHeading icon="tv-outline" title="Anime" /><PosterRail items={trending.anime} /></View>}
        {!!trending.manga.length && <View style={{ gap: 10 }}><RailHeading icon="document-text-outline" title="Manga" /><PosterRail items={trending.manga} /></View>}
        {!!railReviews.length && <View style={{ gap: 10 }}>
          <RailHeading icon="chatbox-ellipses-outline" title="New Reviews" />
          <TrendingRail items={railReviews} width={railCardWidth} pageSwipeGesture={pageSwipeGesture} render={(item) => <TrendingReviewCard item={item} width={railCardWidth} />} />
        </View>}
        {!trending.anime.length && !trending.manga.length && !railReviews.length && (aroundLoading ? <AroundSkeleton /> : <Text style={s.small}>Trending anime, manga and reviews from AniList appear here.</Text>)}
      </View>,
  };
  return <View style={{ gap: 27, maxWidth: 620, width: "100%", alignSelf: "center" }}>
      <AiringFollowSheet visible={followOpen} onClose={() => setFollowOpen(false)} onChanged={reloadAiring} />
      {starting && <TodayStarter showPicks={preferences.enabled.recommendations} />}
      {preferences.order.filter((section) => preferences.enabled[section]).map((section) => <Fragment key={section}>{sections[section]}</Fragment>)}
  </View>;
}


// Home shows the first few; "See All" opens the whole tracker in the Library.
const TRACKER_SHOWN = 5;
const HOME_FRESH_MS = 60_000;
