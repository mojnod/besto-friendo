import { useStrings } from "../../data/languages";
import { displayScore } from "../../data/score-format";
import { Translatable } from "../../components/translation";
import { discussionRoute, discussionStart } from "../../data/discussion";
import { wordsFor } from "../../data/media-words";
import { noteRatingSaved } from "../../data/review-prompt";
import { isBlocked, useBlockedUsers } from "../../data/blocks";
import { useCallback, useEffect, useState } from "react";
import { createEntryActionQueue, type EntryChange } from "../../data/entry-action-queue";
import { Linking, Pressable, ScrollView, Text, View } from "react-native";
import { router, Stack, useFocusEffect, useIsFocused, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { PosterRail, FullBleedBanner } from "../../components/app-ui";
import { raised, Button, Icon, Poster, useUI } from "../../design/ui";
import { useLibraryData, useCatalogData, useNoticeActions } from "../../data/app-data";
import { getCachedAnimePreview, type AnimeDetailData } from "../../data/anime-detail";
import { refreshAnimeDetail, peekAnimeDetail, subscribeTitle } from "../../data/title-page-cache";
import { useAnimeBanner } from "../../data/use-anime-banner";
import { emptyQuickLogEntry, REMOVE_FROM_LIBRARY, getActiveQuickLogUserId, getCachedQuickLogEntry, getFreshQuickLogEntry, loadQuickLogEntry, quickLogSession, type QuickLogEntry } from "../../data/quick-log";
import { signInWithAniList } from "../../data/auth";
import { RateLogSheet } from "../../components/rate-log-sheet";
import { myLogSummary } from "../../data/my-title";
import { fetchAnimeReviews, type AnimeReview, type AnimeReviewFilter, type StreamingProvider } from "../../data/anime-community";
import { UserAvatar } from "../../components/user-avatar";
import { ReviewPreview } from "../../components/review-preview";
import { RatingDistribution } from "../../components/rating-distribution";
import { FranchiseRail } from "../../components/franchise-rail";
import { TitleStats, TitleStatsSkeleton, TrailerCard } from "../../components/title-stats";
import { PeopleRail, openCharacter, openStaff, openStudio } from "../../components/person-screen";
import { ServiceMark } from "../../components/service-mark";
import {
  ANIME_DETAIL_BANNER_HEIGHT, AnimeDetailSkeleton,
  AnimeRatingSkeleton, AnimeReviewsSkeleton, AnimeStreamingSkeleton, animeDetailLayout,
} from "../../components/anime-detail-skeleton";
import { rememberReviewPreview } from "../../data/feed-preview";
import { anilistUrl } from "../../data/anilist/media";
import { fetchTitleCommunity, type TitleCommunity } from "../../data/anilist/forum";
import { TitleFollowing, TitleThreads } from "../../components/title-community";

function Fact({ label, value }: { label: string; value: string }) {
  const { c, s } = useUI();
  return <View style={{ flexDirection: "row", paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: c.border, gap: 12 }}><Text style={[s.small, { width: 88 }]}>{label}</Text><Text style={[s.small, { flex: 1, color: c.text, fontWeight: "600" }]}>{value}</Text></View>;
}

function ReviewCard({ review, onOpen, compact = false }: { review: AnimeReview; onOpen: () => void; compact?: boolean }) {
  const { c, s } = useUI();
  return <View style={[animeDetailLayout.reviewCard, { ...raised(c) }]}>
    <View style={animeDetailLayout.reviewHeader}>
      <Pressable accessibilityRole="link" accessibilityLabel={`Open ${review.username}'s profile`} onPress={() => router.push({ pathname: "/profile/[id]", params: { id: review.userId } } as never)} style={animeDetailLayout.reviewAuthor}><UserAvatar userId={review.userId} url={review.avatarUrl} size={34} name={review.username} /><Text numberOfLines={1} style={[s.cardTitle, { flex: 1, fontSize: 13 }]}>{review.username}</Text></Pressable>
      {review.score != null && <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}><Icon name="star" size={14} color={c.accent} /><Text style={{ color: c.accent, fontWeight: "800", fontSize: 13 }}>{review.score.toFixed(1)}</Text></View>}
    </View>
    <Pressable accessibilityRole="link" accessibilityLabel={`Read ${review.username}'s review`} onPress={onOpen} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}><ReviewPreview content={review.summary || review.content} lines={compact ? 3 : 4} style={[s.body, { fontSize: 14, lineHeight: 20 }]} /></Pressable>
    <View style={animeDetailLayout.reviewFooter}><Icon name="arrow-up" size={14} color={review.likedByMe ? c.accent : c.muted} /><Text style={[s.small, { fontSize: 11 }]}>{review.likeCount.toLocaleString()}/{review.ratingAmount.toLocaleString()}</Text><Text style={[s.small, { fontSize: 11 }]}>· {new Date(review.createdAt).toLocaleDateString()}</Text><View style={{ flex: 1 }} /><Pressable accessibilityRole="button" accessibilityLabel="Open full review" onPress={onOpen} style={{ minWidth: 44, minHeight: 40, alignItems: "flex-end", justifyContent: "center" }}><Icon name="chevron-forward" size={17} color={c.muted} /></Pressable></View>
  </View>;
}

function WhereToWatch({ providers, loading, error, active }: { providers: StreamingProvider[]; loading: boolean; error: boolean; active: boolean }) {
  const t = useStrings();
  const { c, s } = useUI();
  return <View style={animeDetailLayout.section}>
    <View style={animeDetailLayout.sectionHeading}><Text style={s.sectionTitle}>{t("Where to Watch")}</Text></View>
    {loading ? <AnimeStreamingSkeleton active={active} />
      : error ? <Text style={s.small}>{t("Streaming links are unavailable right now.")}</Text>
        : providers.length ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {providers.map((provider) => <Pressable key={`${provider.name}-${provider.url}`} accessibilityRole="link" accessibilityLabel={`Watch on ${provider.name}`}
            onPress={() => { void Linking.openURL(provider.url).catch(() => undefined); }}
            style={({ pressed }) => [animeDetailLayout.provider, { flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 12, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, opacity: pressed ? 0.7 : 1 }]}>
            <ServiceMark url={provider.url} />
            <Text style={[s.small, { color: c.text, fontWeight: "700" }]}>{provider.name}</Text>
          </Pressable>)}
        </View> : <Text style={s.small}>{t("No streaming services are listed for this title.")}</Text>}
  </View>;
}

export default function AnimeDetail() {
  const t = useStrings();
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const { id } = useLocalSearchParams<{ id: string }>();
  const animeId = Number(id);
  const { library } = useLibraryData();
  const { catalog } = useCatalogData();
  const { showNotice } = useNoticeActions();
  // Hooks stay above the early returns below, or opening a title that is not cached yet changes the hook count.
  useBlockedUsers();
  const preview = library.find((anime) => anime.id === animeId) ?? catalog.find((anime) => anime.id === animeId) ?? getCachedAnimePreview(animeId);
  // A title opened before in this session paints from what is held, with no spinner; the effects below refresh it if it is old.
  const [detailResult, setDetailResult] = useState<{ id: number; value: AnimeDetailData | null; error: string | null } | null>(() => { const held = peekAnimeDetail(animeId); return held ? { id: animeId, value: held, error: null } : null; });
    const { image: resolvedBanner, loading: bannerLoading } = useAnimeBanner(animeId, preview?.banner);
  const [entry, setEntry] = useState<QuickLogEntry | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [entryLoading, setEntryLoading] = useState(true);
  const [score, setScore] = useState(preview?.score ?? 7);
  // The sheet's toggles change on screen at once and save behind that (data/entry-action-queue.ts).
  const [applyEntryChange] = useState(createEntryActionQueue);
  const [error, setError] = useState<string | null>(null);
  const [synopsisOpen, setSynopsisOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [communityResult, setCommunityResult] = useState<{ key: string; value: TitleCommunity | null; error: boolean } | null>(null);
  const [reviewsResult, setReviewsResult] = useState<{ id: number; filter: AnimeReviewFilter; reviews: AnimeReview[]; error: boolean } | null>(null);
  const detail = detailResult?.id === animeId ? detailResult.value : null;
  const detailError = detailResult?.id === animeId ? detailResult.error : null;
  const loading = Number.isInteger(animeId) && animeId > 0 && detailResult?.id !== animeId;
  const item = detail?.anime ?? preview;
  const myLog = entryLoading ? null : myLogSummary(entry, item?.episodes ?? 0, item?.kind ?? "anime", t, displayScore);
  const related = detail?.recommendations.filter((anime) => anime.cover).slice(0, 12) ?? [];

  useFocusEffect(useCallback(() => {
    if (!Number.isInteger(animeId) || animeId <= 0) return;
    let active = true;
    void refreshAnimeDetail(animeId, (value) => {
      if (active) setDetailResult((current) => current?.id === animeId && current.value ? current : { id: animeId, value, error: null });
    })
      .then((value) => { if (active) setDetailResult({ id: animeId, value, error: value ? null : "Anime details are unavailable right now." }); })
      .catch(() => { if (active) setDetailResult((current) => ({ id: animeId, value: current?.id === animeId ? current.value : null, error: "More details are unavailable right now." })); });
    return () => { active = false; };
  }, [animeId]));
  // A refresh behind a held copy, or a rating of this title, changes what is held: show it without leaving the page.
  useEffect(() => {
    if (!Number.isInteger(animeId) || animeId <= 0) return;
    let active = true;
    const stop = subscribeTitle(animeId, () => {
      const detailNow = peekAnimeDetail(animeId);
      if (active && detailNow) setDetailResult({ id: animeId, value: detailNow, error: null });
    });
    return () => { active = false; stop(); };
  }, [animeId]);
  const requestedReviewFilter: AnimeReviewFilter = "Popular";
  const seededReviews = requestedReviewFilter === "Popular" && detail?.initialReviews
    ? { id: animeId, filter: requestedReviewFilter, reviews: detail.initialReviews, error: false }
    : null;
  useEffect(() => {
    if (!Number.isInteger(animeId) || animeId <= 0) return;
    if (detail?.initialReviews && requestedReviewFilter === "Popular") return;
    if (requestedReviewFilter === "Popular" && !detail && !detailError) return;
    let active = true;
    void fetchAnimeReviews(animeId, requestedReviewFilter)
      .then((reviews) => { if (active) setReviewsResult({ id: animeId, filter: requestedReviewFilter, reviews, error: false }); })
      .catch(() => { if (active) setReviewsResult({ id: animeId, filter: requestedReviewFilter, reviews: [], error: true }); });
    return () => { active = false; };
  }, [animeId, detail, detailError]);
  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const member = getActiveQuickLogUserId();
    const knownEntry = member ? getCachedQuickLogEntry(member, animeId) : null;
    setUserId(member);
    setEntry(knownEntry);
    setScore(knownEntry?.score ?? 7);
    setEntryLoading(!member || !getFreshQuickLogEntry(member, animeId));
    void (async () => {
      try {
        const sessionId = await quickLogSession();
        if (signal.aborted) return;
        setUserId(sessionId);
        if (!sessionId) { setEntry(null); setEntryLoading(false); return; }
        const saved = getFreshQuickLogEntry(sessionId, animeId) ?? await loadQuickLogEntry(sessionId, animeId, { signal });
        if (!signal.aborted) { setEntry(saved); setScore(saved.score ?? 7); setEntryLoading(false); }
      } catch {
        if (!signal.aborted) { setError("Could not load your watch activity."); setEntryLoading(false); }
      }
    })();
    return () => controller.abort();
  }, [animeId]));

  // Following (signed in) and Threads: one request, reused for five minutes, made once the page is in view.
  const communityKey = `${animeId}:${userId ?? ""}`;
  const community = communityResult?.key === communityKey ? communityResult.value : null;
  const communityLoading = communityResult?.key !== communityKey;
  const communityError = communityResult?.key === communityKey && communityResult.error;
  useEffect(() => {
    if (!focused || !Number.isInteger(animeId) || animeId <= 0) return;
    const controller = new AbortController();
    void fetchTitleCommunity(animeId, Boolean(userId), { signal: controller.signal })
      .then((value) => { if (!controller.signal.aborted) setCommunityResult({ key: communityKey, value, error: false }); })
      .catch(() => { if (!controller.signal.aborted) setCommunityResult((current) => current?.key === communityKey && current.value ? current : { key: communityKey, value: null, error: true }); });
    return () => controller.abort();
  }, [animeId, communityKey, focused, userId]);

  async function saveRating(override?: { score: number; ratingSource?: "predicted" }) {
    if (!item || entryLoading) return;
    if (!userId) {
      setEntryLoading(true);
      try {
        if (await signInWithAniList()) {
          const sessionId = await quickLogSession();
          if (sessionId) { setUserId(sessionId); const saved = await loadQuickLogEntry(sessionId, item.id); setEntry(saved); setScore(saved.score ?? 7); }
        }
      }
      catch (cause) { setError(cause instanceof Error ? cause.message : "Sign-in could not start."); }
      finally { setEntryLoading(false); }
      return;
    }
    const previous = entry ?? emptyQuickLogEntry;
    const rating = override?.score ?? score;
    if (previous.score === rating) return;
    setError(null);
    try {
      const stored = await applyEntryChange({ userId, anime: item, shown: previous, change: { score: rating }, ratingSource: override?.ratingSource, show: setEntry });
      noteRatingSaved(previous.score, stored.score);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save this rating."); }
  }

  async function applyAction(changes: EntryChange) {
    if (!item || entryLoading) return false;
    if (!userId) { setActionsOpen(false); router.push({ pathname: "/quick-log", params: { id: String(item.id) } }); return false; }
    setError(null);
    try { await applyEntryChange({ userId, anime: item, shown: entry ?? emptyQuickLogEntry, change: changes, show: setEntry }); return true; }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save this change."); return false; }
  }

  const banner = resolvedBanner;
  const headerImage = banner ?? item?.cover ?? null;
  const backButton = <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} style={{ width: 48, height: 48, marginLeft: 8, borderRadius: 24, backgroundColor: headerImage ? "#101112A8" : c.surface, alignItems: "center", justifyContent: "center" }}><Icon name="arrow-back" color={headerImage ? "#FFFFFF" : c.text} /></Pressable>;
  const backOverlay = <SafeAreaView edges={["top"]} style={{ pointerEvents: "box-none", position: "absolute", left: 0, right: 0, top: 0, zIndex: 10 }}>{backButton}</SafeAreaView>;
  const scrollStyle = { flex: 1, backgroundColor: c.background };
  const scrollContentStyle = { paddingBottom: 24 + insets.bottom };

  if (!item && loading) return <>
    <Stack.Screen options={{ headerShown: false }} />
    {backOverlay}
    <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} style={scrollStyle} contentInsetAdjustmentBehavior="never" contentContainerStyle={scrollContentStyle}>
      <AnimeDetailSkeleton active={focused} canSuggest={Boolean(userId)} banner={banner ? <FullBleedBanner key={`${animeId}:${banner}`} uri={banner} label="Anime banner" height={ANIME_DETAIL_BANNER_HEIGHT} /> : undefined} />
    </ScrollView>
  </>;
  if (!item) return <SafeAreaView style={{ flex: 1, backgroundColor: c.background, padding: 20 }}><Button title="Back to Explore" secondary onPress={() => router.back()} /><Text style={[s.title, { marginTop: 30 }]}>{t("Anime unavailable")}</Text><Text style={s.body}>{detailError ?? "This title could not be loaded. Try again when connected."}</Text></SafeAreaView>;
  const hasHeaderSpace = bannerLoading || Boolean(headerImage);
  const synopsis = detail?.synopsis || item.description;
  const displayedScore = detail?.communityScore ?? item.community;
  const ratingBuckets = detail?.histogram.some((bucket) => bucket.count > 0) ? detail.histogram : null;
  const ratingsUnavailable = Boolean(detail) && !ratingBuckets;
  const providers = detail?.providers ?? [];
  const streamingLoading = !detail && !detailError;
  const streamingError = !detail && Boolean(detailError);
  const words = wordsFor(item.kind ?? "anime");
  const unit = words.units;
  const duration = detail?.duration?.replace(/min per ep|hr|min/g, value => t(value));
  const chatEpisode = discussionStart(item, entry?.episodes ?? 0);
  const activeReviews = seededReviews ?? reviewsResult;
  const currentReviews = (activeReviews?.id === animeId && activeReviews.filter === requestedReviewFilter ? activeReviews.reviews : []).filter((review) => !isBlocked(review.userId));
  const reviewsLoading = activeReviews?.id !== animeId || activeReviews.filter !== requestedReviewFilter;
  const reviewsError = activeReviews?.id === animeId && activeReviews.filter === requestedReviewFilter && activeReviews.error;

  function openReview(review: AnimeReview) {
    rememberReviewPreview(review, item?.title, item?.cover);
    router.push({ pathname: "/anime/[id]/review/[reviewId]" as never, params: { id: String(animeId), reviewId: review.id } } as never);
  }

  return <>
    <Stack.Screen options={{ headerShown: false }} />
    {backOverlay}
    <ScrollView showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} style={scrollStyle} contentInsetAdjustmentBehavior="never" contentContainerStyle={scrollContentStyle}>
      {headerImage ? <FullBleedBanner key={`${animeId}:${headerImage}`} uri={headerImage} label={`${item.title} banner artwork`} height={ANIME_DETAIL_BANNER_HEIGHT} backdrop={!banner} /> : <View style={{ height: hasHeaderSpace ? ANIME_DETAIL_BANNER_HEIGHT : 92, backgroundColor: c.surface }} />}
      <View style={[animeDetailLayout.body, { paddingTop: hasHeaderSpace ? 0 : 18 }]}>
        <View style={animeDetailLayout.hero}>
          <View style={animeDetailLayout.titleMetadata}>
            <Text accessibilityRole="header" style={[s.title, { fontSize: 29, lineHeight: 35 }]}>{item.title}</Text>
            <Text style={[s.small, { fontSize: 14, lineHeight: 21 }]}>{[item.year, detail?.studio].filter(Boolean).join(" · ") || item.subtitle}</Text>
            <Text style={[s.small, { color: c.text }]}>{item.episodes ? t("{n} " + unit).replace("{n}", String(item.episodes)) : t(words.Units + " TBA")}{duration ? " · " + duration : ""}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{item.genres.slice(0, 3).map((genre) => <Pressable key={genre} accessibilityRole="link" accessibilityLabel={`Browse ${genre} ${item.kind === "manga" ? "manga" : "anime"}`} onPress={() => router.push({ pathname: "/search", params: { kind: item.kind ?? "anime", genre } })} hitSlop={4} style={({ pressed }) => ({ paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: c.secondarySurface, opacity: pressed ? 0.7 : 1 })}><Text style={[s.small, { color: c.text, fontSize: 12, lineHeight: 17 }]}>{t(genre)}</Text></Pressable>)}</View>
          </View>
          <Poster anime={item} large />
        </View>
        <View style={{ gap: 5 }}>
          <Translatable source={synopsis} mode="description" names={[item.title, ...(detail?.credits?.cast.map(member => member.character.name) ?? [])]}>
            {text => <Text numberOfLines={synopsisOpen ? undefined : 2} style={s.body}>{text || t("A synopsis is not available for this title yet.")}</Text>}
          </Translatable>
          {synopsis.length > 100 && <Pressable accessibilityRole="button" accessibilityLabel={synopsisOpen ? "Show less synopsis" : "Read full synopsis"} accessibilityHint={synopsisOpen ? "Collapses the synopsis" : "Expands the synopsis"} accessibilityState={{ expanded: synopsisOpen }} onPress={() => setSynopsisOpen(!synopsisOpen)} style={({ pressed }) => ({ height: 24, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.65 : 1 })}><Icon name="ellipsis-horizontal" color={c.accent} size={19} /></Pressable>}
        </View>
        <View style={{ borderBottomWidth: 1, borderColor: c.border, paddingBottom: 13 }}>
          <View style={animeDetailLayout.ratingRow}>
            <View style={animeDetailLayout.score}>
              <View style={{ flexDirection: "row", alignItems: "baseline", gap: 4 }}><Icon name="star" color={c.accent} size={17} /><Text style={{ color: c.accent, fontSize: 31, fontWeight: "800" }}>{displayedScore > 0 ? displayedScore.toFixed(1) : "—"}</Text></View>
              {detail?.ratings != null && <Text numberOfLines={1} style={[s.small, { fontSize: 11 }]}>{t("{n} on AniList").replace("{n}", detail.ratings.toLocaleString())}</Text>}
            </View>
            {ratingBuckets ? <View style={{ flex: 1 }}><RatingDistribution buckets={ratingBuckets} lowBound={null} highBound={null} tensDownweighted={false} myScore={entry?.score ?? null} /></View>
                : ratingsUnavailable ? <View style={{ flex: 1, minHeight: 90, justifyContent: "center", alignItems: "flex-end" }}><Text style={s.small}>{t("Distribution unavailable")}</Text></View>
                  : <View style={{ flex: 1 }}><AnimeRatingSkeleton active={focused} /></View>}
          </View>
        </View>
        {/* Once logged, the button says what you did with it ("Completed · You rated 8.75"), as Letterboxd's does. */}
        <Pressable accessibilityRole="button" accessibilityLabel={myLog ? `${myLog}. Rate, log, add to list, and more` : "Rate, log, add to list, and more"} onPress={() => setActionsOpen(true)} style={({ pressed }) => [animeDetailLayout.actions, { ...raised(c), opacity: pressed ? 0.7 : 1 }]}><Icon name={myLog ? "checkmark-circle" : "person-circle-outline"} color={myLog ? c.accent : c.muted} /><Text numberOfLines={2} style={[s.small, { flex: 1, color: c.text, fontSize: 14, fontWeight: myLog ? "700" : undefined }]}>{myLog ?? t("Rate, Log, Add to List + More")}</Text><Icon name="ellipsis-horizontal" color={c.muted} /></Pressable>
        {chatEpisode > 0 && <Pressable accessibilityRole="link" accessibilityLabel={`${words.Unit} ${chatEpisode} discussion`} onPress={() => router.push(discussionRoute(item.id, chatEpisode, item.kind))} style={({ pressed }) => [animeDetailLayout.actions, { ...raised(c), opacity: pressed ? 0.7 : 1 }]}>
          <Icon name="chatbubble-outline" color={c.muted} /><Text numberOfLines={1} style={[s.small, { flex: 1, color: c.text, fontSize: 14 }]}>{t("Discussion")} · {t(words.Unit + " {n}").replace("{n}", String(chatEpisode))}</Text><Icon name="chevron-forward" color={c.muted} />
        </Pressable>}
        {item.kind !== "manga" && <WhereToWatch providers={providers} loading={streamingLoading} error={streamingError} active={focused} />}
        {community && <TitleFollowing entries={community.following} kind={item.kind ?? "anime"} />}
          <View style={animeDetailLayout.section}>
            <View style={animeDetailLayout.sectionHeading}><Text style={s.sectionTitle}>{t("Popular Reviews")}</Text><Pressable accessibilityRole="link" accessibilityLabel={`More reviews for ${item.title}`} onPress={() => router.push({ pathname: "/anime/[id]/reviews" as never, params: { id: String(animeId) } })} style={{ flexDirection: "row", alignItems: "center", gap: 2 }}><Text style={s.link}>{t("More")}</Text><Icon name="chevron-forward" size={16} color={c.link ?? c.accent} /></Pressable></View>
            {reviewsLoading ? <AnimeReviewsSkeleton active={focused} /> : reviewsError ? <Text style={s.small}>{t("Reviews are unavailable right now.")}</Text> : currentReviews.length ? currentReviews.slice(0, 3).map((review) => <ReviewCard key={review.id} review={review} compact onOpen={() => openReview(review)} />) : <Text style={s.small}>{t("No reviews on AniList yet.")}</Text>}
          </View>
          <TitleThreads community={community} loading={communityLoading} error={communityError} mediaId={animeId} title={item.title} active={focused} />
          {detail?.credits && <PeopleRail title={t("Characters")} people={detail.credits.cast.map((member) => ({ key: `c${member.character.id}`, person: member.character, role: member.role, onPress: () => openCharacter(member.character.id),
            second: member.voiceActor ? { person: member.voiceActor, onPress: () => openStaff(member.voiceActor!.id) } : undefined }))} />}
          {detail?.credits && <PeopleRail title={t("Staff")} people={detail.credits.crew.map((member, index) => ({ key: `s${member.staff.id}:${index}`, person: member.staff, role: member.role, onPress: () => openStaff(member.staff.id) }))} />}
          {detail?.trailer?.url && <TrailerCard trailer={detail.trailer} title={item.title} />}
          {detail ? <TitleStats kind={item.kind ?? "anime"} rankings={detail.rankings ?? []} statusCounts={detail.statusCounts ?? []} activity={detail.activity ?? []} favourites={detail.favourites ?? null} />
            : !detailError && <TitleStatsSkeleton active={focused} />}
          <FranchiseRail malId={item.id} />
          <View style={{ gap: 2 }}>
            <Text style={s.sectionTitle}>{t("Details")}</Text>
            {!!detail?.type && <Fact label={t("Type")} value={t(detail.type)} />}{detail?.credits?.studios.length ? <View style={{ flexDirection: "row", paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: c.border, gap: 12 }}>
              <Text style={[s.small, { width: 88 }]}>{t(detail.credits.studios.length > 1 ? "Studios" : "Studio")}</Text>
              <Text style={[s.small, { flex: 1, color: c.text }]}>{detail.credits.studios.map((studio, index) => <Text key={studio.id}>{index > 0 ? ", " : ""}<Text accessibilityRole="link" onPress={() => openStudio(studio.id)} style={{ color: c.link ?? c.accent, fontWeight: studio.main ? "700" : "400" }}>{studio.name}</Text></Text>)}</Text>
            </View> : !!detail?.studio && <Fact label={t("Studio")} value={detail.studio} />}{!!detail?.source && <Fact label={t("Source")} value={t(detail.source)} />}{!!duration && <Fact label={t("Duration")} value={duration} />}{!!detail?.startDate && <Fact label={t("Started")} value={new Date(detail.startDate).toLocaleDateString()} />}
            {item.kind !== "manga" && <Fact label={t("Season")} value={`${t(item.season)}${item.year ? ` ${item.year}` : ""}`} />}<Fact label={t(item.kind === "manga" ? "Chapters" : "Episodes")} value={item.episodes ? String(item.episodes) : t("TBA")} />
            {!!detail?.siteUrl && <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(detail.siteUrl ?? anilistUrl(item.kind ?? "anime", item.id)).catch(() => undefined); }} style={({ pressed }) => ({ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, opacity: pressed ? 0.6 : 1 })}><Text style={s.link}>{t("Open on AniList")}</Text><Icon name="open-outline" size={15} color={c.link ?? c.accent} /></Pressable>}
            {!!item.genres.length && <Fact label={t("Genres")} value={item.genres.map(t).join(", ")} />}
          </View>
          {related.length > 0 && <View style={{ gap: 12 }}><Text style={s.sectionTitle}>{t("Recommended by AniList Fans")}</Text><PosterRail items={related} /></View>}
        {!!(detailError || error) && <Text accessibilityRole="alert" style={[s.small, { color: c.accent }]}>{detailError || error}</Text>}
      </View>
    </ScrollView>
    <RateLogSheet visible={actionsOpen} anime={item} entry={entry} score={score} signedIn={Boolean(userId)} loading={entryLoading} error={error} onClose={() => setActionsOpen(false)} onOpenDetails={() => setActionsOpen(false)} onScoreChange={setScore} onSaveRating={(override) => { void saveRating(override); }} onToggleWatched={() => { void applyAction("cycle"); }} onToggleLike={() => { void applyAction({ favorite: !entry?.favorite }); }} onToggleWatchlist={() => { void applyAction({ status: entry?.status === "plan" ? null : "plan" }); }} onLogOrReview={() => { setActionsOpen(false); router.push({ pathname: "/quick-log", params: { id: String(item.id) } }); }} onAddToList={() => { setActionsOpen(false); router.push({ pathname: "/add-to-list" as never, params: { id: String(item.id) } }); }} onRemove={() => { setActionsOpen(false); void applyAction(REMOVE_FROM_LIBRARY).then((removed) => { if (removed) showNotice("Removed from your library"); }); }} />
  </>;
}
