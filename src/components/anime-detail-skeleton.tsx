import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { LARGE_POSTER_LAYOUT, useUI } from "../design/ui";
import { withAlpha } from "../data/chart-colors";
import { LoadingGroup, SkeletonBlock } from "./home-skeletons";
import { RATING_DISTRIBUTION_PLOT_HEIGHT } from "./rating-distribution";

export const ANIME_DETAIL_BANNER_HEIGHT = 190;
export const ANIME_DETAIL_SUGGESTION_HEIGHT = 44;
export const animeDetailLayout = StyleSheet.create({
  body: { paddingHorizontal: 20, gap: 18, maxWidth: 620, width: "100%", alignSelf: "center" },
  hero: { flexDirection: "row", alignItems: "flex-start", gap: 18 },
  titleMetadata: { flex: 1, gap: 12, paddingTop: 5 },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  score: { width: 94, gap: 1 },
  actions: { minHeight: 56, paddingHorizontal: 16, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  provider: { minHeight: 42, borderRadius: 20 },
  section: { gap: 12 },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  suggestion: { minHeight: ANIME_DETAIL_SUGGESTION_HEIGHT, justifyContent: "center", flexShrink: 0, paddingHorizontal: 2 },
  reviewCard: { padding: 13, borderRadius: 14, gap: 9 },
  reviewHeader: { flexDirection: "row", alignItems: "center", gap: 9 },
  reviewAuthor: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 8, flex: 1 },
  reviewFooter: { flexDirection: "row", alignItems: "center", gap: 6 },
});

function RatingBarsSkeleton() {
  const { c } = useUI();
  return <View style={{ gap: 5 }}>
    <View style={{ flexDirection: "row", alignItems: "flex-end", height: RATING_DISTRIBUTION_PLOT_HEIGHT, gap: 3, borderBottomWidth: 1, borderBottomColor: c.border }}>
      {[3, 6, 4, 12, 8, 15, 24, 32, 46, 64, 78, 57, 25, 42].map((height, index) =>
        <SkeletonBlock key={index} sweepOffset={index * 14} style={{ flex: 1, height, borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />)}
    </View>
    <View style={{ height: 19, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      {[7, 15, 11].map((width) => <SkeletonBlock key={width} style={{ width, height: 6, borderRadius: 3 }} />)}
    </View>
  </View>;
}

export function AnimeRatingSkeleton({ active }: { active: boolean }) {
  return <LoadingGroup label="Loading rating distribution" active={active}><RatingBarsSkeleton /></LoadingGroup>;
}

function StreamingChipSkeleton() {
  return <SkeletonBlock style={[animeDetailLayout.provider, { width: 94, height: 42 }]} />;
}

export function AnimeStreamingSkeleton({ active }: { active: boolean }) {
  return <LoadingGroup label="Checking streaming services" active={active}><StreamingChipSkeleton /></LoadingGroup>;
}

function AnimeReviewCardSkeleton({ short = false }: { short?: boolean }) {
  const { c } = useUI();
  const fill = { backgroundColor: withAlpha(c.text, 0.065) };
  return <View style={[animeDetailLayout.reviewCard, { backgroundColor: c.surface }]}>
    <View style={animeDetailLayout.reviewHeader}>
      <View style={animeDetailLayout.reviewAuthor}>
        <SkeletonBlock style={[fill, { width: 34, height: 34, borderRadius: 17 }]} />
        <SkeletonBlock sweepOffset={42} style={[fill, { width: short ? 62 : 81, height: 11, borderRadius: 5 }]} />
      </View>
      <SkeletonBlock sweepOffset={260} style={[fill, { width: 38, height: 12, borderRadius: 5 }]} />
    </View>
    <View style={{ gap: 8, paddingVertical: 4 }}>
      <SkeletonBlock style={[fill, { width: short ? "65%" : "94%", height: 12, borderRadius: 5 }]} />
      {!short && <SkeletonBlock style={[fill, { width: "72%", height: 12, borderRadius: 5 }]} />}
    </View>
    <View style={[animeDetailLayout.reviewFooter, { minHeight: 40 }]}>
      <SkeletonBlock style={[fill, { width: 13, height: 13, borderRadius: 6 }]} />
      <SkeletonBlock sweepOffset={19} style={[fill, { width: 36, height: 8, borderRadius: 4 }]} />
      <SkeletonBlock sweepOffset={61} style={[fill, { width: 45, height: 8, borderRadius: 4 }]} />
    </View>
  </View>;
}

export function AnimeReviewsSkeleton({ active }: { active: boolean }) {
  return <LoadingGroup label="Loading popular reviews" active={active} style={animeDetailLayout.section}>
    <AnimeReviewCardSkeleton short /><AnimeReviewCardSkeleton />
  </LoadingGroup>;
}

export function AnimeDetailSkeleton({ banner, active, canSuggest }: { banner?: ReactNode; active: boolean; canSuggest: boolean }) {
  const { c, s } = useUI();
  const fill = { backgroundColor: withAlpha(c.text, 0.065) };
  return <LoadingGroup label="Loading anime" active={active}>
    {banner ?? <SkeletonBlock style={{ width: "100%", height: ANIME_DETAIL_BANNER_HEIGHT }} />}
    <View style={animeDetailLayout.body}>
      <View style={animeDetailLayout.hero}>
        <View style={animeDetailLayout.titleMetadata}>
          <View style={{ gap: 9, paddingVertical: 5 }}>
            <SkeletonBlock style={{ width: "95%", height: 23, borderRadius: 7 }} />
            <SkeletonBlock style={{ width: "68%", height: 23, borderRadius: 7 }} />
          </View>
          <SkeletonBlock style={{ width: "66%", height: 13, borderRadius: 5 }} />
          <SkeletonBlock style={{ width: "78%", height: 12, borderRadius: 5 }} />
          <View style={{ flexDirection: "row", gap: 6 }}>
            <SkeletonBlock style={{ width: "22%", height: 11, borderRadius: 5 }} />
            <SkeletonBlock style={{ width: "29%", height: 11, borderRadius: 5 }} />
          </View>
        </View>
        <SkeletonBlock sweepOffset={240} style={[s.poster, LARGE_POSTER_LAYOUT]} />
      </View>
      <View style={{ gap: 5 }}>
        <View>{(["100%", "89%"] as const).map((width) => <View key={width} style={{ height: 23, justifyContent: "center" }}><SkeletonBlock style={{ width, height: 12, borderRadius: 5 }} /></View>)}</View>
        <View style={{ height: 24, alignItems: "center", justifyContent: "center" }}><SkeletonBlock style={{ width: 19, height: 5, borderRadius: 3 }} /></View>
      </View>
      <View style={{ borderBottomWidth: 1, borderColor: c.border, paddingBottom: 13 }}>
        <View style={animeDetailLayout.ratingRow}>
          <View style={[animeDetailLayout.score, { gap: 8 }]}>
            <SkeletonBlock style={{ width: 65, height: 26, borderRadius: 6 }} />
            <SkeletonBlock style={{ width: 52, height: 9, borderRadius: 4 }} />
          </View>
          <View style={{ flex: 1 }}><RatingBarsSkeleton /></View>
        </View>
      </View>
      <View style={[animeDetailLayout.actions, { backgroundColor: c.surface }]}>
        <SkeletonBlock style={[fill, { width: 22, height: 22, borderRadius: 11 }]} />
        <View style={{ flex: 1 }}><SkeletonBlock sweepOffset={50} style={[fill, { width: "78%", height: 12, borderRadius: 5 }]} /></View>
        <SkeletonBlock sweepOffset={270} style={[fill, { width: 21, height: 5, borderRadius: 3 }]} />
      </View>
      <View style={animeDetailLayout.section}>
        <View style={[animeDetailLayout.sectionHeading, { minHeight: canSuggest ? ANIME_DETAIL_SUGGESTION_HEIGHT : 23 }]}>
          <SkeletonBlock style={{ width: 126, height: 17, borderRadius: 5 }} />
          {canSuggest && <SkeletonBlock sweepOffset={240} style={{ width: 68, height: 9, borderRadius: 4 }} />}
        </View>
        <StreamingChipSkeleton />
      </View>
      <View style={animeDetailLayout.section}>
        <View style={animeDetailLayout.sectionHeading}>
          <SkeletonBlock style={{ width: 137, height: 17, borderRadius: 5 }} />
          <SkeletonBlock sweepOffset={260} style={{ width: 41, height: 9, borderRadius: 4 }} />
        </View>
        <AnimeReviewCardSkeleton short />
      </View>
    </View>
  </LoadingGroup>;
}
