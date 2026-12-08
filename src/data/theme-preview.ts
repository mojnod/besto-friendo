import { Asset } from "expo-asset";
import type { ChartAnime } from "./explore-boards";
import { AXES, type AxisVector } from "./besto-type";

// Bundled sample posters keep the editor's sample content available offline.
const titles = [
  { id: 39587, title: "Re:ZERO -Starting Life in Another World- Season 2", episodes: 13, year: 2020, season: "Summer" as const, cover: Asset.fromModule(require("../../assets/theme-preview/poster-39587.jpg")).uri },
  { id: 392, title: "Yu Yu Hakusho", episodes: 112, year: 1992, season: "Fall" as const, cover: Asset.fromModule(require("../../assets/theme-preview/poster-392.jpg")).uri },
  { id: 121, title: "Fullmetal Alchemist", episodes: 51, year: 2003, season: "Fall" as const, cover: Asset.fromModule(require("../../assets/theme-preview/poster-121.jpg")).uri },
  { id: 323, title: "Paranoia Agent", episodes: 13, year: 2004, season: "Winter" as const, cover: Asset.fromModule(require("../../assets/theme-preview/poster-323.jpg")).uri },
];

/** All numbers are sample ratings and activity, separate from the member's account and catalog. */
export const THEME_PREVIEW_TITLES: ChartAnime[] = titles.map((title, index) => ({
  ...title, subtitle: "", watched: index ? 12 : 8, score: 9 - index * 0.25, community: 9 - index * 0.25,
  color: "#858A94", motif: title.title[0], description: "", genres: [], status: "watching",
  ratingCount: 324 - index * 47, watchers: 480 - index * 52, members: 1000, format: "TV", type: "TV",
  startDate: null, franchiseId: null, isSeries: false, seasonOrder: null,
}));

export const THEME_PREVIEW_LIBRARY = Array.from({ length: 32 }, (_, index) => ({
  ...THEME_PREVIEW_TITLES[index % titles.length], id: -index - 1, score: [6.5, 7, 7.25, 7.5, 8, 8.25, 8.5, 9][index % 8],
}));

/** A sample Besto Type radar: strong on lore and emotion, light on comedy. */
export const THEME_PREVIEW_AXES: AxisVector = Object.fromEntries(AXES.map((axis, index) => [axis, [0.55, 0.9, 0.6, 0.85, 0.35, 0.4, 0.7, 0.65, 0.2, 0.5, 0.45, 0.3][index]])) as AxisVector;
