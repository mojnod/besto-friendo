import { Translatable } from "./translation";
import { memo } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { Icon, useUI } from "../design/ui";
import { useTheme } from "../design/theme";
import { withAlpha } from "../data/chart-colors";
import { UserAvatar } from "./user-avatar";
import type { ProfileReview } from "../data/profile-reviews";
import { rememberReviewPreview } from "../data/feed-preview";
import { LoadingGroup, SkeletonBlock } from "./home-skeletons";
import { FadeImage } from "./fade-image";

/** A review in a list: the title's poster, the writer's score, the summary, and who wrote it. */
export const ProfileReviewCard = memo(function ProfileReviewCard({ review, lines = 4, showAuthor = false }: {
  review: ProfileReview; lines?: number;
  /** Who wrote it, for lists of many members' reviews. */
  showAuthor?: boolean;
}) {
  const { c, s } = useUI();
  const openReview = () => {
    rememberReviewPreview(review.review, review.title, review.cover);
    router.push({ pathname: "/anime/[id]/review/[reviewId]", params: { id: String(review.animeId), reviewId: review.id } });
  };
  return <View style={[reviewStyles.card, { backgroundColor: c.surface }]}>
    <Pressable accessibilityRole="link" accessibilityLabel={`Review of ${review.title}${review.score != null ? `, rated ${review.score.toFixed(1)}` : ""}`}
      onPress={openReview}
      style={({ pressed }) => [reviewStyles.content, { opacity: pressed ? 0.7 : 1 }]}>
      <FadeImage source={review.cover ? { uri: review.cover } : undefined} recyclingKey={`review-${review.id}`} contentFit="cover" accessibilityLabel={`${review.title} poster`} style={[reviewStyles.poster, { backgroundColor: c.border }]} />
      <View style={reviewStyles.details}>
        <View style={reviewStyles.titleRow}>
          <Text numberOfLines={1} style={[s.cardTitle, { flex: 1, minWidth: 0, fontSize: 14 }]}>{review.title}</Text>
          {review.score != null && <View style={reviewStyles.score}><Icon name="star" size={12} color={c.accent} /><Text numberOfLines={1} style={{ color: c.accent, fontSize: 13, fontWeight: "800" }}>{review.score.toFixed(1)}</Text></View>}
        </View>
        <Translatable source={review.body} names={[review.title, review.username]}>
          {text => <Text numberOfLines={lines} style={[s.small, { color: c.text, fontSize: 13, lineHeight: REVIEW_LINE_HEIGHT }]}>{text}</Text>}
        </Translatable>
        {showAuthor && <View style={reviewStyles.titleRow}>
          <UserAvatar userId={review.userId} url={review.avatarUrl} name={review.username} size={18} />
          <Text numberOfLines={1} style={[s.small, { flex: 1, fontSize: 12 }]}>{review.username}</Text>
        </View>}
        <View style={reviewStyles.metadata}>
          <Icon name="arrow-up" size={12} color={review.likeCount ? c.accent : c.muted} />
          <Text style={[s.small, { fontSize: 11 }]}>{review.likeCount.toLocaleString()}</Text>
          {!!review.createdAt && <Text style={[s.small, { fontSize: 11 }]}>· {new Date(review.createdAt).toLocaleDateString()}</Text>}
        </View>
      </View>
    </Pressable>
  </View>;
});

const REVIEW_LINE_HEIGHT = 18;
const reviewStyles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "flex-start", borderRadius: 14, overflow: "hidden" },
  content: { flex: 1, flexDirection: "row", gap: 12, padding: 11 },
  poster: { width: 50, height: 72, borderRadius: 6 },
  details: { flex: 1, minWidth: 0, gap: 4 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  score: { flexDirection: "row", alignItems: "center", flexShrink: 0, gap: 4 },
  metadata: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 32 },
});

export function ReviewCardsSkeleton({ label = "Loading reviews", author = true, lines = 4, gap = 12, active }: { label?: string; author?: boolean; lines?: number; gap?: number; active?: boolean }) {
  const { colors, dark } = useTheme();
  const { width } = useWindowDimensions();
  const fill = withAlpha(dark ? "#B0B0B0" : "#555555", 0.075);
  const block = (width: number | `${number}%`, height: number, borderRadius = 5) => ({ width, height, borderRadius, backgroundColor: fill });
  const bodyOffset = 62;
  const scoreOffset = Math.min(width, 620) - 88;
  const lineWidths = ["99%", "93%", "98%", "96%", "81%"] as const;

  return <LoadingGroup label={label} style={{ gap }} active={active}>
    {[Math.min(3, lines), lines].map((rowLines, row) => <View key={row} style={[reviewStyles.card, { backgroundColor: colors.surface }]}>
      <View style={reviewStyles.content}>
        <SkeletonBlock style={[reviewStyles.poster, { backgroundColor: fill }]} />
        <View style={reviewStyles.details}>
          <View style={[reviewStyles.titleRow, { minHeight: 18 }]}>
            <View style={{ flex: 1, minWidth: 0 }}><SkeletonBlock sweepOffset={bodyOffset} style={block(row ? "92%" : "77%", 13)} /></View>
            <View style={reviewStyles.score}><SkeletonBlock sweepOffset={scoreOffset} style={block(12, 12, 6)} /><SkeletonBlock sweepOffset={scoreOffset + 16} style={block(25, 12)} /></View>
          </View>
          <View>
            {lineWidths.slice(0, rowLines).map((lineWidth, index) => <View key={lineWidth} style={{ height: REVIEW_LINE_HEIGHT, justifyContent: "center" }}><SkeletonBlock sweepOffset={bodyOffset} style={block(index === rowLines - 1 && !row ? "64%" : lineWidth, 10)} /></View>)}
          </View>
          {author && <View style={[reviewStyles.titleRow, { minHeight: 19 }]}><SkeletonBlock sweepOffset={bodyOffset} style={block(18, 18, 9)} /><SkeletonBlock sweepOffset={bodyOffset + 24} style={block(62, 10)} /></View>}
          <View style={reviewStyles.metadata}>
            <SkeletonBlock sweepOffset={bodyOffset} style={block(12, 12, 6)} />
            <SkeletonBlock sweepOffset={bodyOffset + 17} style={block(8, 9)} />
            <SkeletonBlock sweepOffset={bodyOffset + 30} style={block(3, 3, 2)} />
            <SkeletonBlock sweepOffset={bodyOffset + 38} style={block(54, 9)} />
          </View>
        </View>
      </View>
    </View>)}
  </LoadingGroup>;
}
