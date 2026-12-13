import test from "node:test";
import assert from "node:assert/strict";
import { jsxRuntime, loadModule, reactMock, reactNativeMock, textsOf } from "./helpers/chart-mocks.mjs";

const nodes = (tree) => !tree || typeof tree !== "object" ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : [tree, ...nodes(tree.props?.children)];
const colors = { background: "#111113", surface: "#1B1B20", text: "#F4F2EE", muted: "#B5B7BE", border: "#41434C", accent: "#FFC943" };
const posterLayout = { width: 116, height: 166 };
const ui = { useUI: () => ({ c: colors, s: { poster: { borderRadius: 10 } } }), Icon: "Icon", Poster: "Poster", LARGE_POSTER_LAYOUT: posterLayout };
const native = { ...reactNativeMock, ScrollView: "ScrollView", StyleSheet: { create: (styles) => styles } };
const skeletons = loadModule("src/components/anime-detail-skeleton.tsx", {
  "react/jsx-runtime": jsxRuntime, "react-native": native, "../design/ui": ui,
  "../data/chart-colors": loadModule("src/data/chart-colors.ts"),
  "./home-skeletons": { LoadingGroup: "LoadingGroup", SkeletonBlock: "SkeletonBlock" },
  "./rating-distribution": { RATING_DISTRIBUTION_PLOT_HEIGHT: 86 },
});

function detail({ preview, banner = null, focused = true } = {}) {
  let backCount = 0;
  const screen = loadModule("src/app/anime/[id].tsx", {
    react: reactMock, "react/jsx-runtime": jsxRuntime, "react-native": native,
    "expo-router": { router: { back: () => { backCount++; } }, Stack: { Screen: "StackScreen" }, useLocalSearchParams: () => ({ id: "42" }), useFocusEffect() {}, useIsFocused: () => focused },
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView", useSafeAreaInsets: () => ({ top: 28, bottom: 18 }) },
    "../../components/app-ui": { FullBleedBanner: "FullBleedBanner" },
    "../../components/anime-detail-skeleton": skeletons,
    "../../components/title-persona-toggle": { usePersonaTitleStats: () => null },
    "../../components/service-mark": { ServiceMark: "ServiceMark" },
    "../../data/languages": { useStrings: () => key => key },
    "../../design/ui": ui,
    "../../data/app-data": { useLibraryData: () => ({ library: [] }), useCatalogData: () => ({ catalog: preview ? [preview] : [] }), useNoticeActions: () => ({}) },
    "../../data/anime-detail": { getCachedAnimePreview: () => null },
    "../../data/discussion": loadModule("src/data/discussion.ts"),
    "../../data/media-words": loadModule("src/data/media-words.ts"),
    "../../data/title-page-cache": { peekAnimeDetail: () => null, peekDistillation: () => null, peekRatingHistogram: () => null },
    "../../data/use-anime-banner": { useAnimeBanner: () => ({ image: banner, loading: !banner }) },
    "../../data/blocks": { useBlockedUsers() {} },
  });
  return { tree: screen.default(), backCount: () => backCount };
}

const preview = { id: 42, title: "Test anime", year: 2026, episodes: 12, genres: ["Drama"], description: "A short synopsis.", cover: "poster.jpg", community: 8.4 };

test("the cold anime loading route keeps the real back control and reserves the detail layout", () => {
  const s = detail();
  const back = nodes(s.tree).find((node) => node.props?.accessibilityLabel === "Go back");
  back.props.onPress();
  assert.equal(s.backCount(), 1);
  assert.equal(nodes(s.tree).find((node) => node.type === "SafeAreaView").props.style.position, "absolute");
  const cold = nodes(s.tree).find((node) => node.type === skeletons.AnimeDetailSkeleton);
  const layout = cold.type(cold.props);
  assert.equal(layout.props.label, "Loading anime");
  assert.equal(layout.props.children[0].props.style.height, skeletons.ANIME_DETAIL_BANNER_HEIGHT);
  assert.ok(nodes(layout).some((node) => node.props?.style?.includes?.(posterLayout)));
  assert.ok(nodes(layout).some((node) => node.props?.style === skeletons.animeDetailLayout.hero));
  assert.ok(nodes(layout).some((node) => node.props?.style?.includes?.(skeletons.animeDetailLayout.actions)));

  const withBanner = nodes(detail({ banner: "first-banner.jpg" }).tree).find((node) => node.type === skeletons.AnimeDetailSkeleton);
  assert.equal(withBanner.props.banner.props.uri, "first-banner.jpg");
});

test("an ongoing manga offers chapter discussion even without a chapter count", () => {
  const { tree } = detail({ preview: { ...preview, kind: "manga", episodes: 0 } });
  assert.ok(nodes(tree).some(node => node.props?.accessibilityLabel === "Chapter 1 discussion"));
});

test("cached title content appears with matching placeholders for the remaining sections", () => {
  const { tree } = detail({ preview, focused: false });
  const rendered = nodes(tree);
  assert.ok(textsOf(tree).includes("Test anime"));
  assert.ok(rendered.some((node) => node.props?.style === skeletons.animeDetailLayout.hero));
  assert.equal(rendered.find((node) => node.type === "FullBleedBanner").props.height, skeletons.ANIME_DETAIL_BANNER_HEIGHT);
  assert.equal(rendered.find((node) => node.type === skeletons.AnimeRatingSkeleton).props.active, false);
  assert.ok(rendered.some((node) => node.type === skeletons.AnimeReviewsSkeleton));
  const streaming = rendered.find((node) => node.type?.name === "WhereToWatch");
  assert.ok(nodes(streaming.type(streaming.props)).some((node) => node.type === skeletons.AnimeStreamingSkeleton));
});
