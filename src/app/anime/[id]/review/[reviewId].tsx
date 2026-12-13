import { useStrings } from "../../../../data/languages";
import { Translatable } from "../../../../components/translation";
import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, ScrollView, Share, Text, View } from "react-native";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { getReviewPreview } from "../../../../data/feed-preview";
import { Icon, Poster, useUI } from "../../../../design/ui";
import { currentUserId } from "../../../../data/auth";
import { useLibraryData, useCatalogData, useNoticeActions } from "../../../../data/app-data";
import { type AnimeDetailData } from "../../../../data/anime-detail";
import { loadAnimeDetail, peekAnimeDetail } from "../../../../data/title-page-cache";
import { fetchAnimeReview, rateReview, type AnimeReview } from "../../../../data/anime-community";
import { deleteMyReview } from "../../../../data/reviews";
import { messageOf } from "../../../../data/error-message";
import { UserAvatar } from "../../../../components/user-avatar";
import { PostSkeleton } from "../../../../components/home-skeletons";
import { CoverImage } from "../../../../components/cover-image";
import { AniListText } from "../../../../components/anilist-text";
import { showDialog } from "../../../../design/dialog";
import { ScreenHeader } from "../../../../components/screen-header";

/** One AniList review: summary, score, body, and the viewer's up- or down-vote. */
export default function AnimeReviewPage() {
  const t = useStrings();
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { id: rawAnimeId, reviewId } = useLocalSearchParams<{ id: string; reviewId: string }>();
  const animeId = Number(rawAnimeId);
  const { library } = useLibraryData();
  const { catalog } = useCatalogData();
  const { showNotice } = useNoticeActions();
  const preview = library.find((anime) => anime.id === animeId) ?? catalog.find((anime) => anime.id === animeId);
  const [seeded] = useState(() => getReviewPreview(reviewId));
  const [review, setReview] = useState<AnimeReview | null>(() => seeded?.review ?? null);
  const [detail, setDetail] = useState<AnimeDetailData | null>(() => peekAnimeDetail(animeId));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [voting, setVoting] = useState(false);
  const pending = useRef(false);
  const viewerId = currentUserId();
  const anime = detail?.anime ?? preview;
  const animeTitle = anime?.title ?? seeded?.title ?? "Title";
  const openAnime = () => router.push({ pathname: "/anime/[id]", params: { id: String(animeId) } });

  useEffect(() => {
    let active = true;
    void fetchAnimeReview(String(reviewId))
      .then((next) => { if (active) setReview(next); })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reviewId]);

  useEffect(() => {
    let active = true;
    void loadAnimeDetail(animeId).then((next) => { if (active) setDetail(next); }).catch(() => undefined);
    return () => { active = false; };
  }, [animeId]);

  const isMine = Boolean(review && viewerId && review.userId === viewerId);

  async function vote(direction: "UP_VOTE" | "DOWN_VOTE") {
    if (!review || pending.current) return;
    if (!viewerId) { showNotice("Sign in with AniList to vote on reviews."); return; }
    const current = review.likedByMe ? "UP_VOTE" : review.dislikedByMe ? "DOWN_VOTE" : "NO_VOTE";
    const next = current === direction ? "NO_VOTE" : direction;
    pending.current = true; setVoting(true);
    try { setReview(await rateReview(review.id, next)); }
    catch (cause) { showNotice(messageOf(cause, "Your vote could not be saved.")); }
    finally { pending.current = false; setVoting(false); }
  }

  function confirmDelete() {
    if (!review) return;
    showDialog(t("Delete this review?"), t("It will be removed from AniList. This cannot be undone."), [
      { text: t("Cancel"), style: "cancel" },
      { text: t("Delete"), style: "destructive", onPress: () => {
        void deleteMyReview(review.id)
          .then(() => { showNotice(t("Review deleted")); router.back(); })
          .catch((cause: unknown) => showNotice(messageOf(cause, t("Your review could not be deleted."))));
      } },
    ]);
  }

  if (!review && loading) return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}><Stack.Screen options={{ headerShown: false }} /><ScreenHeader title="Review" /><PostSkeleton label="Loading review" artwork="poster" style={{ padding: 20 }} /></SafeAreaView>;
  if (!review) return <SafeAreaView style={{ flex: 1, backgroundColor: c.background, padding: 20, gap: 16 }}><Stack.Screen options={{ headerShown: false }} /><Text style={s.sectionTitle}>{t(error ? "Review unavailable" : "Review not found")}</Text><Text style={s.body}>{t("This review may have been removed or is unavailable right now.")}</Text><Pressable accessibilityRole="button" onPress={() => router.back()} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.link}>{t("Go Back")}</Text></Pressable></SafeAreaView>;

  const voteButton = (direction: "UP_VOTE" | "DOWN_VOTE") => {
    const selected = direction === "UP_VOTE" ? review.likedByMe : review.dislikedByMe;
    return <Pressable accessibilityRole="button" accessibilityLabel={t(direction === "UP_VOTE" ? "Helpful" : "Not helpful")} accessibilityState={{ selected, disabled: voting }} disabled={voting || isMine} onPress={() => void vote(direction)}
      style={({ pressed }) => ({ minHeight: 44, minWidth: 44, paddingHorizontal: 12, borderRadius: 22, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: selected ? c.accentSoft : c.surface, borderWidth: 1, borderColor: selected ? c.accent : c.border, opacity: pressed || voting ? 0.7 : isMine ? 0.5 : 1 })}>
      <Icon name={direction === "UP_VOTE" ? "arrow-up" : "arrow-down"} size={18} color={selected ? c.accent : c.muted} />
    </Pressable>;
  };

  return <>
    <Stack.Screen options={{ headerShown: false }} />
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
      <ScreenHeader title={t("{name}’s Review").replace("{name}", () => review.username)} backLabel="Go back" right={<>
        {isMine && <Pressable accessibilityRole="button" accessibilityLabel={t("Edit your review")} onPress={() => router.push({ pathname: "/anime/[id]/write-review" as never, params: { id: String(animeId) } } as never)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Icon name="create-outline" /></Pressable>}
        {isMine && <Pressable accessibilityRole="button" accessibilityLabel={t("Delete your review")} onPress={confirmDelete} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Icon name="trash-outline" /></Pressable>}
        {!!review.siteUrl && <Pressable accessibilityRole="button" accessibilityLabel={t("Share review")} onPress={() => { void Share.share({ title: `${review.username}’s review of ${animeTitle}`, message: `${review.summary}\n${review.siteUrl}` }); }} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Icon name="share-social-outline" /></Pressable>}
      </>} />
      <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1, backgroundColor: c.background }} contentContainerStyle={{ paddingBottom: 30 + insets.bottom }}>
        <View style={{ paddingHorizontal: 20, gap: 20, maxWidth: 620, width: "100%", alignSelf: "center", paddingTop: 22 }}>
          <View style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
            <Pressable accessibilityRole="link" accessibilityLabel={`Open ${review.username}'s profile`} onPress={() => router.push({ pathname: "/profile/[id]", params: { id: review.userId } } as never)} style={{ minHeight: 48, flexDirection: "row", flex: 1, alignItems: "center", gap: 10 }}>
              <UserAvatar userId={review.userId} url={review.avatarUrl} size={42} name={review.username} />
              <View style={{ flex: 1 }}><Text numberOfLines={1} style={s.cardTitle}>{review.username}</Text><Text style={s.small}>{new Date(review.createdAt).toLocaleDateString()}</Text></View>
            </Pressable>
            {review.score != null && <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}><Icon name="star" size={17} color={c.accent} /><Text style={{ color: c.accent, fontSize: 19, fontWeight: "800" }}>{review.score.toFixed(1)}</Text></View>}
          </View>
          <View style={{ flexDirection: "row", gap: 16, alignItems: "flex-start" }}>
            <View style={{ flex: 1, gap: 8 }}>
              <Pressable accessibilityRole="link" onPress={openAnime}><Text style={s.sectionTitle}>{animeTitle}</Text></Pressable>
              {!!review.summary && <Translatable source={review.summary} names={[review.username, animeTitle]}>{text => <Text style={[s.body, { fontStyle: "italic", color: c.text }]}>“{text}”</Text>}</Translatable>}
            </View>
            {(anime || seeded?.cover) && <Pressable accessibilityRole="link" accessibilityLabel={`Open ${animeTitle} details`} onPress={openAnime} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
              {anime ? <Poster anime={anime} large /> : seeded?.cover && <CoverImage uri={seeded.cover} width={110} style={{ width: 96, height: 138, borderRadius: 10 }} />}
            </Pressable>}
          </View>
          {loading && !review.content ? <PostSkeleton label="Loading review" /> : <AniListText source={review.content} names={[review.username, animeTitle]} style={[s.body, { color: c.text, fontSize: 15, lineHeight: 23 }]} />}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 14 }}>
            <Text style={[s.small, { flex: 1 }]}>{review.ratingAmount ? t("{n} of {total} found this helpful").replace("{n}", review.likeCount.toLocaleString()).replace("{total}", review.ratingAmount.toLocaleString()) : t("No votes yet")}</Text>
            {voteButton("UP_VOTE")}
            {voteButton("DOWN_VOTE")}
          </View>
          {!!review.siteUrl && <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(review.siteUrl!).catch(() => undefined); }} style={({ pressed }) => ({ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, opacity: pressed ? 0.6 : 1 })}><Text style={s.link}>{t("Open on AniList")}</Text><Icon name="open-outline" size={15} color={c.link ?? c.accent} /></Pressable>}
        </View>
      </ScrollView>
    </SafeAreaView>
  </>;
}
