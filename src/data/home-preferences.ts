import AsyncStorage from "@react-native-async-storage/async-storage";

export const homeSections = ["schedule", "tracking", "persona", "friends", "recommendations", "seasonal", "around"] as const;
export type HomeSection = typeof homeSections[number];
export const homeSectionLabels: Record<HomeSection, string> = {
  schedule: "Schedule", tracking: "Continue Tracking", persona: "Your Besto Type", recommendations: "For Your Taste",
  friends: "Friends’ Activity", around: "Trending on AniList", seasonal: "Schedule Calendar",
};
export type HomePreferences = { order: HomeSection[]; enabled: Record<HomeSection, boolean> };
const key = "besto:home-sections:v1";
export const defaultHomePreferences: HomePreferences = {
  order: [...homeSections],
  enabled: { schedule: true, tracking: true, persona: true, friends: true, recommendations: true, around: true, seasonal: false },
};

/**
 * A saved order with any section added since it was saved put where it sits by default: right after
 * the section that comes before it there, rather than at the bottom of the page.
 */
export function mergeSectionOrder(saved: unknown): HomeSection[] {
  const order = (Array.isArray(saved) ? saved : []).filter((item): item is HomeSection => homeSections.includes(item as HomeSection))
    .filter((item, index, all) => all.indexOf(item) === index);
  homeSections.forEach((section, index) => {
    if (order.includes(section)) return;
    // The nearest default predecessor that is in the saved order; none means it goes first.
    const before = homeSections.slice(0, index).reverse().find((item) => order.includes(item));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, section);
  });
  return order;
}

export async function loadHomePreferences(): Promise<HomePreferences> {
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return defaultHomePreferences;
    const parsed = JSON.parse(raw) as Partial<HomePreferences>;
    return { order: mergeSectionOrder(parsed.order), enabled: { ...defaultHomePreferences.enabled, ...parsed.enabled } };
  } catch { return defaultHomePreferences; }
}

export async function saveHomePreferences(value: HomePreferences) {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}
