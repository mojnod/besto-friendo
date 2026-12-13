import { useStrings } from "../../../data/languages";
import { isBlocked, useBlockedUsers } from "../../../data/blocks";
import { useEffect, useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLibraryData, useCatalogData } from "../../../data/app-data";
import { loadAnimeDetail } from "../../../data/title-page-cache";
import { fetchAnimeReviews, type AnimeReview, type AnimeReviewFilter } from "../../../data/anime-community";
import { Icon, useUI } from "../../../design/ui";
import { UserAvatar } from "../../../components/user-avatar";
import { PostSkeleton } from "../../../components/home-skeletons";
import { rememberReviewPreview } from "../../../data/feed-preview";
import { SwipeTabs } from "../../../components/swipe-tabs";
import { CHROME_TAB_BAR_HEIGHT } from "../../../design/scroll-chrome";
import { ReviewPreview } from "../../../components/review-preview";
import { ScreenHeader } from "../../../components/screen-header";

const filters: AnimeReviewFilter[] = ["Popular", "Newest", "Friends", "You"];

function ReviewItem({ review, onOpen }: { review: AnimeReview; onOpen: () => void }) {
  const t = useStrings();
  const { c, s } = useUI();
  return <View style={{ padding: 15, borderRadius: 16, backgroundColor: c.surface, gap: 12 }}>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Pressable accessibilityRole="link" accessibilityLabel={`Open ${review.username}'s profile`} onPress={() => router.push({ pathname: "/profile/[id]", params: { id: review.userId } } as never) } style={{ minHeight: 44, flex: 1, flexDirection: "row", alignItems: "center", gap: 9 }}>
        <UserAvatar userId={review.userId} url={review.avatarUrl} size={38} name={review.username} />
        <View style={{ flex: 1 }}><Text numberOfLines={1} style={s.cardTitle}>{review.username}</Text><Text style={s.small}>{new Date(review.createdAt).toLocaleDateString()}</Text></View>
      </Pressable>
      {review.score != null && <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><Icon name="star" size={16} color={c.accent} /><Text style={{ color: c.accent, fontWeight: "800" }}>{review.score.toFixed(1)}</Text></View>}
    </View>
    <Pressable accessibilityRole="link" accessibilityLabel={`Read ${review.username}'s full review`} onPress={onOpen} style={({ pressed }) => ({ opacity: pressed ? 0.68 : 1 })}>
      <ReviewPreview content={review.summary || review.content} style={[s.body, { fontSize: 16, lineHeight: 24 }]} />
    </Pressable>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 7, borderTopWidth: 1, borderColor: c.border, paddingTop: 10 }}>
      <Icon name="arrow-up" size={15} color={review.likedByMe ? c.accent : c.muted} />
      <Text style={s.small}>{review.likeCount.toLocaleString()}/{review.ratingAmount.toLocaleString()}</Text>
      <Text style={s.small}>· {new Date(review.createdAt).toLocaleDateString()}</Text>
      <View style={{ flex: 1 }} />
      <Pressable accessibilityRole="button" accessibilityLabel={t("Open full review")} onPress={onOpen} style={{ width: 44, height: 40, alignItems: "flex-end", justifyContent: "center" }}><Icon name="chevron-forward" size={18} color={c.muted} /></Pressable>
    </View>
  </View>;
}

function ReviewsList({ animeId, filter, onOpen }: { animeId: number; filter: AnimeReviewFilter; onOpen: (review: AnimeReview) => void }) {
  const t = useStrings();
  const { c, s } = useUI();
  const [result, setResult] = useState<{ id: number; filter: AnimeReviewFilter; reviews: AnimeReview[]; error: boolean } | null>(null);

  useEffect(() => {
    if (!Number.isInteger(animeId) || animeId <= 0) return;
    let active = true;
    void fetchAnimeReviews(animeId, filter)
      .then((reviews) => { if (active) setResult({ id: animeId, filter, reviews, error: false }); })
      .catch(() => { if (active) setResult({ id: animeId, filter, reviews: [], error: true }); });
    return () => { active = false; };
  }, [animeId, filter]);

  const reviews = result?.id === animeId && result.filter === filter ? result.reviews : [];
  useBlockedUsers();
  const visibleReviews = reviews.filter((review) => !isBlocked(review.userId));
  const loading = result?.id !== animeId || result.filter !== filter;
  const error = !loading && Boolean(result?.error);
  return <FlatList
    data={loading || error ? [] : visibleReviews}
    keyExtractor={(item) => String(item.id)}
    initialNumToRender={8}
    windowSize={5}
    style={{ flex: 1, backgroundColor: c.background }}
    showsHorizontalScrollIndicator={false}
    showsVerticalScrollIndicator={false}
    contentContainerStyle={{ paddingHorizontal: 18, paddingTop: CHROME_TAB_BAR_HEIGHT + 18, paddingBottom: 30, gap: 12 }}
    renderItem={({ item }) => <ReviewItem review={item} onOpen={() => onOpen(item)} />}
    ListEmptyComponent={loading ? <PostSkeleton label={`Loading ${filter.toLowerCase()} reviews`} />
      : error ? <Text style={s.small}>{t("Reviews are unavailable right now.")}</Text>
      : <View style={{ paddingVertical: 40, alignItems: "center", gap: 8 }}>
        <Text style={s.cardTitle}>{t(filter === "Friends" ? "No reviews from people you follow yet" : filter === "You" ? "You haven’t reviewed this title yet" : "No reviews yet")}</Text>
        <Text style={[s.small, { textAlign: "center" }]}>{t(filter === "Friends" ? "Reviews from people you follow will show here." : "AniList reviews are long-form: a summary, a score and at least 2,200 characters.")}</Text>
        {filter === "You" && <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/anime/[id]/write-review" as never, params: { id: String(animeId) } } as never)} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.link}>{t("Write a Review")}</Text></Pressable>}
      </View>}
  />;
}

export default function AnimeReviewsPage() {
  const t = useStrings();
  const { c } = useUI();
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const animeId = Number(rawId);
  const { library } = useLibraryData();
  const { catalog } = useCatalogData();
  const preview = library.find((anime) => anime.id === animeId) ?? catalog.find((anime) => anime.id === animeId);
  const [title, setTitle] = useState(preview?.title ?? "");
  const [filter, setFilter] = useState<AnimeReviewFilter>("Popular");

  useEffect(() => {
    let active = true;
    void loadAnimeDetail(animeId).then((detail) => { if (active && detail) setTitle(detail.anime.title); }).catch(() => undefined);
    return () => { active = false; };
  }, [animeId]);

  function openReview(review: AnimeReview) {
    rememberReviewPreview(review, title, preview?.cover);
    router.push({ pathname: "/anime/[id]/review/[reviewId]" as never, params: { id: String(animeId), reviewId: review.id } } as never);
  }

  return <>
    <Stack.Screen options={{ headerShown: false }} />
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
      <ScreenHeader title={t("Reviews of {title}").replace("{title}", () => title || t("Anime reviews"))} backLabel="Back to anime" />
      <SwipeTabs tabs={filters} labels={Object.fromEntries(filters.map(key => [key, t(key)]))} value={filter} onChange={setFilter} renderPage={(page) => <ReviewsList animeId={animeId} filter={page} onOpen={openReview} />} />
    </SafeAreaView>
  </>;
}
