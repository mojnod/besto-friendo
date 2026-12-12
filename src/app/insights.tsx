import { AniListSignInButton } from "../components/anilist-sign-in-button";
import { useCallback, useEffect, useRef, useState } from "react";
import { router, Stack, useLocalSearchParams, useFocusEffect } from "expo-router";
import { Pressable, ScrollView, Share, Text, View } from "react-native";
import { captureRef } from "react-native-view-shot";
import * as Sharing from "expo-sharing";
import { Button, Icon, Section, useUI } from "../design/ui";
import { getTasteInsights, getTopTitlesAired, type Season, type TasteInsights } from "../data/taste-insights";
import { auth, signInWithAniList } from "../data/auth";
import { fetchUserProfile } from "../data/anilist/users";
import { loadBestoProfile } from "../data/besto-type";
import { familyColor } from "../components/besto-type-card";
import { ProfilePosterRow, type ProfilePoster } from "../components/profile-poster-row";
import { CoverImage } from "../components/cover-image";
import { MomentRow, MonthlyBars, RecapSectionCard, RecapControls, SplitBar, StatGrid, StatsChapter, WeekdayChart } from "../components/recap-sections";
import { LoadingSpinner } from "../components/loading-spinner";
import { RecapActivityTimeline } from "../components/recap-activity-timeline";
import { RecapStoryCard } from "../components/recap-story-card";
import { BestoWash } from "../design/besto-wash";
import { heavy } from "../design/fonts";
import { recapStory, type RecapShareFormat, type RecapShareKind } from "../data/recap-story";
import { RecapUndatedPrompt, RecapUndatedSheet } from "../components/recap-undated-sheet";
import { subscribeQuickLogChanges } from "../data/quick-log";
import { loadRecapInsights, milestones, type RecapInsights } from "../data/recap-insights";
import { FriendsCard, PersonaShift, RatingTakes, ScorecardCard } from "../components/recap-insight-sections";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const seasons: Season[] = ["winter", "spring", "summer", "fall"];

type RecapIdentity = { username: string | null; avatarUrl: string | null; persona: { name: string; color: string; second: string } | null };

/** Name and picture from AniList, and the Besto Type for the share card, worked out on the phone. */
async function loadRecapIdentity(userId: string | null, own: boolean): Promise<RecapIdentity> {
  if (!userId) return { username: null, avatarUrl: null, persona: null };
  const [profile, besto] = await Promise.all([fetchUserProfile(userId).catch(() => null), loadBestoProfile(userId, { own }).catch(() => null)]);
  const persona = besto && besto.overall.confidence !== "none" ? { name: besto.name, color: familyColor(besto.overall.primary), second: familyColor(besto.overall.secondary) } : null;
  return { username: profile?.name ?? null, avatarUrl: profile?.avatar ?? null, persona };
}

function RecapBreakdown({ title, rows }: { title: string; rows: TasteInsights["genres"] }) {
  const { c, s } = useUI();
  const max = Math.max(1, ...rows.map((row) => row.count));
  return <RecapSectionCard style={{ borderRadius: 18, padding: 20, gap: 14 }}>
    <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={s.sectionTitle}>{title}</Text>
    {rows.length ? rows.map((row, index) => <View key={row.name} style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
        <Text numberOfLines={1} style={[s.body, { flex: 1 }]}>{String(index + 1).padStart(2, "0")} · {row.name}</Text>
        <Text style={s.small}>{row.count}</Text>
      </View>
      <View style={{ height: 5, borderRadius: 3, overflow: "hidden", backgroundColor: c.border }}><View style={{ width: `${row.count / max * 100}%`, height: 5, borderRadius: 3, backgroundColor: (c.accentFill ?? c.accent) }} /></View>
    </View>) : <Text style={s.small}>No {title.toLowerCase()} recorded for this period.</Text>}
  </RecapSectionCard>;
}


/** The period's manga, under the anime figures: chapters, titles, finished and the average, then the most-read covers. */
function RecapMangaPanel({ manga }: { manga: NonNullable<TasteInsights["manga"]> }) {
  const { c, s } = useUI();
  const figures = [
    { label: manga.chapters === 1 ? "Chapter" : "Chapters", value: manga.chapters.toLocaleString(), accent: false },
    { label: "Manga", value: manga.titles.toLocaleString(), accent: false },
    { label: "Finished", value: manga.finished.toLocaleString(), accent: false },
    { label: "Average score", value: manga.average_score == null ? "—" : manga.average_score.toFixed(1), accent: true },
  ];
  const covers = manga.read.filter((row) => row.cover_image).slice(0, 4);
  return <View style={{ backgroundColor: c.surface, borderRadius: 20, padding: 18, gap: 16 }}>
    <Text accessibilityRole="header" style={{ color: c.accent, fontSize: 12, fontWeight: "800", letterSpacing: 1.6 }}>MANGA</Text>
    <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
      {figures.map((figure, index) => <View key={figure.label} style={{ flex: 1, flexDirection: "row" }}>
        {index > 0 && <View style={{ width: 1, height: 36, marginRight: 10, backgroundColor: c.border }} />}
        <View accessible accessibilityLabel={`${figure.label}: ${figure.value}`} style={{ flex: 1, gap: 3 }}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: figure.accent ? c.accent : c.text, fontSize: 24, ...heavy(), fontVariant: ["tabular-nums"] }}>{figure.value}</Text>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[s.small, { fontSize: 11 }]}>{figure.label}</Text>
        </View>
      </View>)}
    </View>
    {covers.length > 0 && <View style={{ flexDirection: "row", gap: 10 }}>
      {covers.map((row) => <Pressable key={row.mal_id} accessibilityRole="link" accessibilityLabel={`${row.title}, ${row.chapters} ${row.chapters === 1 ? "chapter" : "chapters"}`} onPress={() => router.push(`/anime/${row.mal_id}`)} style={{ flex: 1, maxWidth: "25%", gap: 6 }}>
        <View style={{ aspectRatio: 0.7, borderRadius: 8, overflow: "hidden", backgroundColor: c.secondarySurface }}>
          <CoverImage uri={row.cover_image} width={80} style={{ width: "100%", height: "100%" }} />
        </View>
        <Text numberOfLines={1} style={[s.small, { fontSize: 11, color: c.text, fontWeight: "700" }]}>{row.title}</Text>
        {row.chapters > 0 && <Text style={[s.small, { fontSize: 11, marginTop: -4 }]}>{row.chapters} {row.chapters === 1 ? "chapter" : "chapters"}</Text>}
      </Pressable>)}
    </View>}
  </View>;
}

/** Where the At a Glance posters sit for one, two or three of them; the best-rated in front. */
const FAN_PLACES = [
  [{ x: 0, y: 6, w: 96, rotate: 0, opacity: 1, z: 3 }],
  [{ x: -34, y: 10, w: 92, rotate: -7, opacity: 0.9, z: 3 }, { x: 34, y: 10, w: 92, rotate: 7, opacity: 0.85, z: 2 }],
  [{ x: 0, y: 4, w: 96, rotate: 0, opacity: 1, z: 3 }, { x: -70, y: 18, w: 84, rotate: -11, opacity: 0.7, z: 2 }, { x: 70, y: 18, w: 84, rotate: 11, opacity: 0.7, z: 1 }],
] as const;

export default function Insights() {
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  // The profile's Analytics tab opens Season Recap or Your Anime Year directly.
  const params = useLocalSearchParams<{ mode?: string; userId?: string }>();
  const targetUserId = params.userId || undefined;
  const visiting = Boolean(targetUserId);
  const [accessError, setAccessError] = useState("");
  const [mode, setMode] = useState<"season" | "year">(params.mode === "year" ? "year" : "season");
  const [year, setYear] = useState(new Date().getFullYear());
  const [season, setSeason] = useState<Season>(seasons[Math.floor(new Date().getMonth() / 3)]);
  const [recap, setRecap] = useState<TasteInsights | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [persona, setPersona] = useState<RecapIdentity["persona"]>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [shareError, setShareError] = useState("");
  const [shareBusy, setShareBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const shareRef = useRef<View>(null);
  const scrollRef = useRef<ScrollView>(null);
  const [shareY, setShareY] = useState(0);
  const [visibleTimeline, setVisibleTimeline] = useState("");
  const timelineLayout = useRef({ key: "", top: 0, height: 0 });
  const viewport = useRef({ top: 0, height: 0 });
  const playedTimeline = useRef("");
  const revealTimeline = useCallback(() => {
    const box = timelineLayout.current, view = viewport.current;
    if (box.key && box.height > 0 && view.height > 0 && box.top < view.top + view.height - 24 && box.top + box.height > view.top && playedTimeline.current !== box.key) {
      playedTimeline.current = box.key;
      setVisibleTimeline(box.key);
    }
  }, []);
  const [shareKind, setShareKind] = useState<RecapShareKind>("summary");
  const [shareFormat, setShareFormat] = useState<RecapShareFormat>("story");
  const [shareReady, setShareReady] = useState(false);
  // Highest rated by when it was watched (the recap's own list) or by when it aired. A season recap opens on that
  // season's shows: a long-running show watched across many seasons would otherwise top every one of them.
  const [titlesBy, setTitlesBy] = useState<"watched" | "aired">(mode === "year" ? "watched" : "aired");
  const [aired, setAired] = useState<{ key: string; rows: TasteInsights["top_rated"]; error?: boolean } | null>(null);
  const [undatedOpen, setUndatedOpen] = useState(false);
  // Watch dates edited in Quick Log (from the undated sheet, or anywhere) reload the recap on return.
  const libraryChanged = useRef(false);
  useEffect(() => subscribeQuickLogChanges(() => { libraryChanged.current = true; }), []);
  // Read after the recap so a slow lookup never holds it back; keyed so a period change never shows stale insights.
  const [insights, setInsights] = useState<{ key: string; value: RecapInsights | null } | null>(null);
  const periodKey = `${year}:${mode === "year" ? "" : season}`;
  const airedKey = `${userId}:${periodKey}:${revision}`;
  const title = mode === "year" ? `${visiting ? `${username || "Member"}’s` : "Your"} Anime Year ${year}` : `${season[0].toUpperCase()}${season.slice(1)} ${year}`;

  useFocusEffect(useCallback(() => {
    if (libraryChanged.current) { libraryChanged.current = false; setRevision((value) => value + 1); }
    let active = true;
    void (async () => {
      const session = await auth.getSession();
      const id = targetUserId ?? session.data.session?.user.id ?? null;
      if (active) { setSignedIn(Boolean(session.data.session)); setUserId(id); setAccessError(""); }
      const identity = await loadRecapIdentity(id, !targetUserId);
      if (active) { setUsername(identity.username); setAvatarUrl(identity.avatarUrl); setPersona(identity.persona); }
    })().catch(() => { if (active) { setSignedIn(false); if (targetUserId) setAccessError("This member’s recaps are unavailable right now."); } });
    return () => { active = false; };
  }, [targetUserId]));

  const canViewRecap = !accessError && Boolean(visiting || signedIn);
  const recapKey = `${targetUserId}:${userId}:${signedIn}:${accessError}:${periodKey}:${revision}`;
  const [renderedRecapKey, setRenderedRecapKey] = useState(recapKey);
  if (renderedRecapKey !== recapKey) {
    setRenderedRecapKey(recapKey);
    setRecap(null);
    setLoading(canViewRecap);
    setError("");
    setShareReady(false);
    setShareError("");
    setShareKind("summary");
    setTitlesBy(mode === "year" ? "watched" : "aired");
  }
  useEffect(() => {
    if (!canViewRecap) return;
    let active = true;
    void getTasteInsights(year, mode === "year" ? null : season, targetUserId).then((result) => {
      if (active) setRecap(result);
    }).catch((cause: Error) => {
      if (active) { setRecap(null); setError(cause.message); }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, canViewRecap, targetUserId, year, season, mode, revision]);

  useEffect(() => {
    if (titlesBy !== "aired" || !canViewRecap || aired?.key === airedKey) return;
    let active = true;
    void getTopTitlesAired(year, mode === "year" ? null : season, targetUserId).then((rows) => { if (active) setAired({ key: airedKey, rows }); }, () => { if (active) setAired({ key: airedKey, rows: [], error: true }); });
    return () => { active = false; };
  }, [titlesBy, canViewRecap, targetUserId, year, season, mode, airedKey, aired?.key]);

  useEffect(() => {
    const subject = targetUserId ?? userId;
    if (!recap || !subject || insights?.key === recapKey) return;
    let active = true;
    void loadRecapInsights(recap, subject, !visiting).then(
      (value) => { if (active) setInsights({ key: recapKey, value }); },
      () => { if (active) setInsights({ key: recapKey, value: null }); });
    return () => { active = false; };
  }, [recap, recapKey, targetUserId, userId, visiting, insights?.key]);

  const signIn = useCallback(() => {
    setError("");
    void signInWithAniList().then(async (success) => {
      if (!success) return;
      const session = await auth.getSession();
      const id = session.data.session?.user.id ?? null;
      setSignedIn(Boolean(id));
      setUserId(id);
      const identity = await loadRecapIdentity(id, true);
      setUsername(identity.username); setAvatarUrl(identity.avatarUrl); setPersona(identity.persona);
      setRevision((value) => value + 1);
    }).catch((cause: Error) => setError(cause.message));
  }, []);

  const story = recap ? recapStory(recap) : null;
  const found = insights?.key === recapKey ? insights.value : null;
  const marks = recap ? milestones(recap.finishes ?? []) : [];
  const daysLogged = Boolean(recap?.extras.activityByDay?.length);
  const monthsWatched = Boolean(recap?.activity_by_month.some((month) => month.episodes > 0));
  const daysDated = Boolean(recap?.estimated_by_day?.length);
  const firstFinish = recap?.extras.firstFinished;
  const lastFinish = recap?.extras.lastFinished;
  const sameFinish = Boolean(firstFinish && lastFinish && firstFinish.id === lastFinish.id && firstFinish.at === lastFinish.at && firstFinish.watchSequence === lastFinish.watchSequence);
  const ratingSteps = Array.from({ length: 19 }, (_, index) => Number((1 + index * 0.5).toFixed(1)));
  const ratingValues = ratingSteps.map((score) => Number(recap?.rating_distribution[String(score)] ?? 0));
  const maxRating = Math.max(1, ...ratingValues);
  // The share cards show the list the Highest Rated tab shows, so a season's cards lead with that season's shows, not
  // a long-running one watched across many seasons. With nothing on it, Favorites falls back to Overview and the
  // other cards to the watched titles.
  const favorites = titlesBy === "aired" ? aired?.key === airedKey ? aired.rows : [] : recap?.top_rated ?? [];
  // Each card is offered only with something to show; a card that loses its data falls back to Overview.
  const offered: Record<RecapShareKind, boolean> = {
    summary: true, favorites: favorites.length > 0, taste: Boolean(story?.genres.length),
    takes: Boolean(found && found.gems.length + found.takes.length > 0), scorecard: Boolean(found?.scorecard), milestones: marks.length > 0,
  };
  const cardOffered = (kind: RecapShareKind) => offered[kind];
  const cardKind: RecapShareKind = cardOffered(shareKind) ? shareKind : "summary";
  const posterItems: ProfilePoster[] = (recap?.top_rated ?? []).map((anime) => ({ id: anime.mal_id, title: anime.title, cover: anime.cover_image, score: Number(anime.score) }));
  const jumpToShare = () => scrollRef.current?.scrollTo({ y: shareY, animated: false });

  async function shareCard() {
    if (!recap || !story || !shareRef.current || shareBusy || !shareReady) return;
    setShareBusy(true);
    setShareError("");
    try {
      if (await Sharing.isAvailableAsync()) {
        const uri = await captureRef(shareRef, { format: "png", result: "tmpfile", width: 1080, height: shareFormat === "story" ? 1920 : 1080 });
        await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: title });
      } else {
        await Share.share({ message: visiting ? story.shareText.replace(/^My /, `${username || "Member"}’s `) : story.shareText });
      }
    } catch {
      setShareError("Could not create the share card. Please try again.");
    } finally { setShareBusy(false); }
  }

  // At a Glance: the hours as the headline, then episodes, finished and the average, then everything else in a line.
  const glanceHours = recap ? Math.round(recap.extras.minutes / 60) : 0;
  const glanceDays = Math.round(glanceHours / 24);
  // The best-rated posters first; with fewer than three rated, the most-watched fill the fan, so unrated shows still appear.
  const glanceFan = [...(recap?.top_rated ?? []), ...(recap?.watched ?? [])].filter((anime) => anime.cover_image)
    .filter((anime, index, all) => all.findIndex((other) => other.mal_id === anime.mal_id) === index).slice(0, 3);
  const glanceFigures = recap ? [
    { label: recap.extras.episodes === 1 ? "Episode" : "Episodes", value: recap.extras.episodes.toLocaleString(), accent: false },
    { label: "Finished", value: recap.completed.toLocaleString(), accent: false },
    { label: "Average score", value: recap.average_logged_score == null ? "—" : Number(recap.average_logged_score).toFixed(1), accent: true },
  ] : [];
  const glanceMore = recap ? [
    recap.extras.titlesWatched > 0 && `${recap.extras.titlesWatched} watched`, recap.ratings_logged > 0 && `${recap.ratings_logged} rated`,
    recap.started > 0 && `${recap.started} started`, recap.dropped > 0 && `${recap.dropped} dropped`,
    recap.extras.reviews > 0 && `${recap.extras.reviews} ${recap.extras.reviews === 1 ? "review" : "reviews"}`,
    recap.extras.rewatches > 0 && `${recap.extras.rewatches} ${recap.extras.rewatches === 1 ? "rewatch" : "rewatches"}`,
  ].filter(Boolean).join(" · ") : "";
  // The same chapters, in the same order, as the profile's Analytics; numbered as they appear.
  const habitsShown = Boolean(daysLogged || daysDated || monthsWatched || marks.length || userId);
  const friendsShown = Boolean(found && (found.closest || found.sharedFavorites.length > 0));
  const chapterOrder = ["rate", "taste", ...(habitsShown ? ["habits"] : []), ...(friendsShown ? ["friends"] : []), "share"];
  const chapterNumber = (chapter: string) => chapterOrder.indexOf(chapter) + 1;
  return <View style={{ flex: 1, backgroundColor: c.background }}>
    <ScrollView ref={scrollRef} showsVerticalScrollIndicator={false} onLayout={(event) => { viewport.current.height = event.nativeEvent.layout.height; revealTimeline(); }} onScroll={(event) => { viewport.current = { top: event.nativeEvent.contentOffset.y, height: event.nativeEvent.layoutMeasurement.height }; revealTimeline(); }} scrollEventThrottle={32} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 32 + insets.bottom, gap: 20, maxWidth: 620, width: "100%", alignSelf: "center" }}>
      {/* The period's name is the screen's title, beside the back arrow. */}
      <Stack.Screen options={{ title }} />
      <RecapControls mode={mode} season={season} year={year} onMode={setMode} onSeason={setSeason} onYear={setYear} disabled={shareBusy} />
      {signedIn === null && <LoadingSpinner label="Checking your account" />}
      {!visiting && signedIn === false && <View style={{ backgroundColor: c.surface, padding: 20, borderRadius: 18, gap: 12 }}><Text style={s.cardTitle}>Sign in for recaps.</Text><Text style={s.body}>Sign in to see your season and year recaps.</Text><AniListSignInButton onPress={signIn} /></View>}
      {canViewRecap && loading && <LoadingSpinner label="Gathering your anime history" minHeight={170} />}
      {!!accessError && <Text accessibilityRole="alert" style={s.body}>{accessError}</Text>}
      {!!error && <View accessibilityRole="alert" style={{ backgroundColor: c.surface, padding: 18, borderRadius: 14, gap: 12 }}><Text style={s.body}>{error}</Text>{canViewRecap && <Button title="Try Again" secondary onPress={() => setRevision((value) => value + 1)} />}</View>}
      {canViewRecap && !loading && !error && recap && !visiting && !!recap.undated?.length && <RecapUndatedPrompt count={recap.undated.length} onOpen={() => setUndatedOpen(true)} />}
      {canViewRecap && !loading && !error && recap && story && !story.hasActivity && <View style={{ backgroundColor: c.surface, borderRadius: 18, padding: 22, gap: 10 }}><Text style={s.cardTitle}>No activity this period.</Text><Text style={s.body}>No dated activity for this period. Log an episode or add start and finish dates to a title to include them in your recap.</Text></View>}
      {canViewRecap && !loading && !error && recap && story?.hasActivity && <>
        <StatsChapter kicker={story.inProgress ? "Overview · so far" : "Overview"} title="At a Glance" />
        {/* As on the iPhone app: your best posters fanned out, the hours in one big number, three figures beside each
            other, and the rest as one quiet line. */}
        <View style={{ alignItems: "center", gap: 14, paddingVertical: 22, marginHorizontal: -4, borderRadius: 24, overflow: "hidden", backgroundColor: "#0B0B0D" }}>
          <BestoWash shape="square" first={persona?.color ?? c.accent} second={persona?.second} />
          {glanceFan.length > 0 && <View accessible={false} style={{ width: 300, height: 150 }}>
            {glanceFan.map((anime, index) => {
              const place = FAN_PLACES[glanceFan.length - 1][index];
              return <View key={anime.mal_id} style={{ position: "absolute", left: 150 - place.w / 2 + place.x, top: place.y, width: place.w, height: place.w * 1.42, borderRadius: 9, overflow: "hidden", opacity: place.opacity, transform: [{ rotate: `${place.rotate}deg` }], zIndex: place.z, backgroundColor: c.surface, elevation: place.z * 4, shadowColor: "#000", shadowOpacity: 0.45, shadowRadius: 10, shadowOffset: { width: 0, height: 6 } }}>
                <CoverImage uri={anime.cover_image} width={place.w} accessibilityLabel={`${anime.title} poster`} style={{ width: "100%", height: "100%" }} />
              </View>;
            })}
          </View>}
          <View style={{ alignItems: "center", gap: 4 }}>
            {glanceHours >= 1
              ? <Text accessibilityLabel={`${glanceHours} hours of anime`} style={{ color: c.accent, ...heavy(), fontVariant: ["tabular-nums"] }}><Text style={{ fontSize: 72, lineHeight: 82 }}>{glanceHours.toLocaleString()}</Text><Text style={{ fontSize: 38 }}>h</Text></Text>
              : <Text style={{ color: c.accent, fontSize: 64, lineHeight: 74, ...heavy(), fontVariant: ["tabular-nums"] }}>{story.lead.value}</Text>}
            <Text style={{ color: c.text, fontSize: 15, lineHeight: 21, textAlign: "center" }}>{glanceHours >= 24 ? `of anime. That's ${glanceDays} ${glanceDays === 1 ? "day" : "days"} straight.` : glanceHours >= 1 ? "of anime." : story.lead.label}</Text>
            <Pressable accessibilityRole="button" onPress={jumpToShare} hitSlop={6} style={({ pressed }) => ({ minHeight: 40, marginTop: 6, paddingHorizontal: 14, borderRadius: 20, flexDirection: "row", alignItems: "center", gap: 6, opacity: pressed ? 0.6 : 1 })}>
              <Icon name="share-outline" size={16} color={c.accent} /><Text style={{ color: c.accent, fontWeight: "800", fontSize: 13 }}>Share Recap</Text>
            </Pressable>
          </View>
        </View>
        <View style={{ flexDirection: "row", alignItems: "flex-start", marginTop: 6 }}>
          {glanceFigures.map((figure, index) => <View key={figure.label} style={{ flex: 1, flexDirection: "row" }}>
            {index > 0 && <View style={{ width: 1, height: 40, marginRight: 14, backgroundColor: c.border }} />}
            <View accessible accessibilityLabel={`${figure.label}: ${figure.value}`} style={{ flex: 1, gap: 3 }}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: figure.accent ? c.accent : c.text, fontSize: 28, ...heavy(), fontVariant: ["tabular-nums"] }}>{figure.value}</Text>
              <Text style={[s.small, { fontSize: 12 }]}>{figure.label}</Text>
            </View>
          </View>)}
        </View>
        {!!glanceMore && <Text style={[s.small, { textAlign: "center" }]}>{glanceMore}</Text>}
        {!!recap.manga && <RecapMangaPanel manga={recap.manga} />}

        <StatsChapter number={chapterNumber("rate")} kicker="Ratings" title="How You Rated" caption={`Your best of the ${mode}, and where you and AniList disagreed.`} />
        <Section singleLine title="Highest Rated" />
        <View accessibilityRole="tablist" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {(mode === "year" ? ["watched", "aired"] as const : ["aired", "watched"] as const).map((option) => <Pressable key={option} accessibilityRole="tab" accessibilityState={{ selected: titlesBy === option }} onPress={() => setTitlesBy(option)}
            style={({ pressed }) => ({ minHeight: 38, paddingHorizontal: 12, justifyContent: "center", borderRadius: 20, backgroundColor: titlesBy === option ? c.accentSoft : c.surface, opacity: pressed ? 0.65 : 1 })}>
            <Text style={{ color: titlesBy === option ? c.accent : c.text, fontSize: 13, fontWeight: "700" }}>{option === "watched" ? `Watched this ${mode}` : `Aired this ${mode}`}</Text>
          </Pressable>)}
        </View>

        {titlesBy === "watched"
          ? posterItems.length ? <ProfilePosterRow items={posterItems} showScore showRank /> : <Text style={s.small}>No rated titles watched this {mode}.</Text>
          : aired?.key !== airedKey ? <LoadingSpinner label="Loading titles" minHeight={80} />
            : aired.error ? <View style={{ gap: 8 }}><Text style={s.small}>These titles couldn’t be loaded.</Text><Button title="Try Again" secondary onPress={() => setAired(null)} /></View>
            : aired.rows.length ? <ProfilePosterRow items={aired.rows.map((anime) => ({ id: anime.mal_id, title: anime.title, cover: anime.cover_image, score: Number(anime.score) }))} showScore showRank />
              : <Text style={s.small}>No ratings for titles that aired this {mode}.</Text>}
        <MomentRow items={[
          ...(firstFinish ? [{ label: sameFinish ? "First & last finish" : "First finish", moment: firstFinish }] : []),
          ...(lastFinish && !sameFinish ? [{ label: "Last finish", moment: lastFinish }] : []),
        ]} />

        {found && (found.gems.length > 0 || found.takes.length > 0 || found.scorecard) && <>
          <Section singleLine title="You vs AniList" />
          <RatingTakes gems={found.gems} takes={found.takes} />
          {found.scorecard && <ScorecardCard scorecard={found.scorecard} period={story.period} />}
        </>}

          {recap.ratings_logged > 0 && <RecapSectionCard style={{ borderRadius: 18, padding: 18, gap: 12 }}>
            <Text accessibilityRole="header" style={{ color: c.text, fontSize: 14, fontWeight: "800" }}>How You Scored</Text>
            <View style={{ flexDirection: "row", height: 130, gap: 3, alignItems: "flex-end" }}>
              {ratingSteps.map((score, index) => <View key={score} accessible accessibilityLabel={`${score.toFixed(1)}: ${ratingValues[index]} titles`} style={{ flex: 1, height: "100%", justifyContent: "flex-end", alignItems: "center", gap: 6 }}>
                <View style={{ width: "100%", maxWidth: 12, height: Math.max(2, ratingValues[index] / maxRating * 100), borderRadius: 4, backgroundColor: ratingValues[index] ? (c.accentFill ?? c.accent) : c.border }} />
                <Text style={{ color: c.muted, fontSize: 8 }}>{Number.isInteger(score) ? score : ""}</Text>
              </View>)}
            </View>
            <Text style={s.small}>Current ratings for titles watched this period · half-point steps</Text>
          </RecapSectionCard>}

        <StatsChapter number={chapterNumber("taste")} kicker="Taste" title="What You Watched" caption="Genres, studios, formats and eras." />
        {!!story.genres.length && <RecapBreakdown title="Genres" rows={story.genres.slice(0, 5)} />}
        {!!story.studios.length && <RecapBreakdown title="Studios" rows={story.studios.slice(0, 5)} />}
          <SplitBar title="Formats" aside="Of the titles you finished" rows={recap.extras.formats} />
          {recap.extras.finishedWithYear > 0 && <SplitBar title={`New in ${recap.year}`} aside={`${Math.round(recap.extras.newThisYear / recap.extras.finishedWithYear * 100)}% aired this year`} rows={[{ name: `Aired in ${recap.year}`, count: recap.extras.newThisYear }, { name: "Older", count: recap.extras.finishedWithYear - recap.extras.newThisYear }].filter((row) => row.count > 0)} />}
          {recap.extras.decades.length > 1 && <SplitBar title="Decades" rows={recap.extras.decades} />}
        {recap.persona_first && recap.persona_last && recap.persona_first !== recap.persona_last && <PersonaShift from={recap.persona_first} to={recap.persona_last} />}

        {habitsShown && <StatsChapter number={chapterNumber("habits")} kicker="Habits" title="How You Watched" caption="When and how often you watched, and how fast you finished." />}
        {/* The timeline shows logged episodes and, lighter, shows known only from their watch dates. Streaks, the
            busiest day and the week need episodes logged as they were watched, so they appear only with those. */}
        {(daysLogged || daysDated) && <View onLayout={(event) => { timelineLayout.current = { key: `${periodKey}:${revision}`, top: event.nativeEvent.layout.y, height: event.nativeEvent.layout.height }; revealTimeline(); }}>
          <RecapActivityTimeline key={`${periodKey}:${revision}`} active={visibleTimeline === `${periodKey}:${revision}`} days={recap.extras.activityByDay ?? []} estimated={recap.estimated_by_day ?? []} start={recap.period_start} end={recap.period_end} timeZone={recap.timezone || "UTC"} weekly={mode === "year"} />
        </View>}
        {daysLogged && <>
          <StatGrid items={[
            { value: `${recap.extras.longestStreak}d`, label: "Longest watching streak", detail: "Days in a row you logged episodes" },
            ...recap.extras.busiestDay ? [{ value: recap.extras.busiestDay.episodes, label: "Episodes on your biggest day", detail: new Date(`${recap.extras.busiestDay.date}T12:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" }) }] : [],
          ]} />
        </>}
        {monthsWatched && <MonthlyBars rows={recap.activity_by_month} />}
        {daysLogged && <WeekdayChart weekdays={recap.extras.weekdays} favorite={recap.extras.favoriteWeekday} />}
        {monthsWatched && !daysLogged && <Text style={s.small}>Log episodes as you watch to see your streaks, busiest days and week here.</Text>}
        {!!marks.length && <>
          <Section singleLine title="Milestones" />
          <StatGrid items={marks.map((mark) => ({ value: mark.value, label: mark.title, detail: mark.key === "fastest" ? `Fastest finish · ${mark.detail}` : mark.detail }))} />
        </>}

        {friendsShown && found && <>
          <StatsChapter number={chapterNumber("friends")} kicker="Community" title="You and Your Friends" caption="Who shares your taste this period." />
          <FriendsCard closest={found.closest} sharedFavorites={found.sharedFavorites} />
        </>}

        <View onLayout={(event) => setShareY(event.nativeEvent.layout.y)} style={{ gap: 20 }}>
          <StatsChapter number={chapterNumber("share")} kicker="Share" title="Share Your Recap" caption="Pick a card and post it." />
          <View accessibilityRole="tablist" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {([['summary', 'Overview'], ['favorites', 'Favorites'], ['taste', 'Taste'], ['takes', 'Hot Takes'], ['scorecard', 'Scorecard'], ['milestones', 'Milestones']] as const).filter(([kind]) => cardOffered(kind)).map(([kind, label]) => <Pressable key={kind} accessibilityRole="tab" accessibilityState={{ selected: cardKind === kind, disabled: shareBusy }} disabled={shareBusy} onPress={() => { if (cardKind !== kind) { setShareReady(false); setShareKind(kind); } }}
              style={({ pressed }) => ({ minHeight: 38, paddingHorizontal: 12, justifyContent: "center", borderRadius: 20, backgroundColor: cardKind === kind ? (c.accentFill ?? c.accent) : c.surface, opacity: shareBusy ? 0.6 : pressed ? 0.65 : 1 })}><Text style={{ color: cardKind === kind ? c.accentText : c.text, fontWeight: "800" }}>{label}</Text></Pressable>)}
          </View>
          <View accessibilityRole="tablist" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {([['story', 'Story · 9:16'], ['square', 'Post · 1:1']] as const).map(([format, label]) => <Pressable key={format} accessibilityRole="tab" accessibilityState={{ selected: shareFormat === format, disabled: shareBusy }} disabled={shareBusy} onPress={() => { if (shareFormat !== format) { setShareReady(false); setShareFormat(format); } }} style={({ pressed }) => ({ minHeight: 38, paddingHorizontal: 10, justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: shareFormat === format ? c.accent : c.border, opacity: shareBusy ? 0.6 : pressed ? 0.65 : 1 })}><Text style={{ color: shareFormat === format ? c.accent : c.text, fontWeight: "700" }}>{label}</Text></Pressable>)}
          </View>
          <View style={{ width: "100%", maxWidth: 380, alignSelf: "center" }}>
            <RecapStoryCard key={`${periodKey}:${revision}:${cardKind}:${shareFormat}:${titlesBy}`} recap={recap} kind={cardKind}
              titles={favorites} insights={found} milestones={marks} favoritesLabel={titlesBy === "aired" ? "HIGHEST RATED · AIRED" : "HIGHEST RATED · WATCHED"} username={username} avatarUrl={avatarUrl} personaColor={persona?.color} personaSecond={persona?.second} personaName={persona?.name} format={shareFormat} captureRef={shareRef} onReady={setShareReady} />
          </View>
          {!!shareError && <Text accessibilityRole="alert" style={s.small}>{shareError}</Text>}
          <Pressable accessibilityRole="button" accessibilityLabel="Share your recap card" accessibilityState={{ disabled: shareBusy || !shareReady, busy: shareBusy }} disabled={shareBusy || !shareReady} onPress={() => void shareCard()} style={({ pressed }) => ({ minHeight: 46, borderRadius: 23, paddingHorizontal: 16, alignItems: "center", justifyContent: "center", backgroundColor: (c.accentFill ?? c.accent), flexDirection: "row", gap: 8, opacity: shareBusy || !shareReady ? 0.55 : pressed ? 0.82 : 1 })}><Icon name="share-outline" size={18} color={c.accentText} /><Text style={{ color: c.accentText, fontWeight: "800" }}>{shareBusy ? "Preparing…" : !shareReady ? "Preparing artwork…" : "Share this card"}</Text></Pressable>
        </View>

        <Text style={s.small}>{visiting ? "This recap counts shows by when they were watched" : "Your recap counts shows by when you watched them"}, not when they were added or rated. Watch time is estimated from episode lengths.</Text>
      </>}
    </ScrollView>
    {!!recap?.undated?.length && !visiting && !!userId && <RecapUndatedSheet rows={recap.undated} userId={userId} timeZone={recap.timezone || "UTC"} visible={undatedOpen}
      onClose={() => setUndatedOpen(false)} onDated={() => { libraryChanged.current = false; setRevision((value) => value + 1); }} />}
  </View>;
}
