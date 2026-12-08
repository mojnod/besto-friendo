import AsyncStorage from "@react-native-async-storage/async-storage";
import { addRecentSearch, parseRecentSearches, removeRecentSearch } from "./recent-searches";

// Search choices kept on this device: recent searches, and whether posters carry their titles.
const RECENT_KEY = "besto-recent-searches.v1";
const PREFERENCES_KEY = "besto-search-preferences.v1";

export type SearchPreferences = { showTitles: boolean };
export const defaultSearchPreferences: SearchPreferences = { showTitles: false };

export async function loadRecentSearches(): Promise<string[]> {
  try { return parseRecentSearches(JSON.parse(await AsyncStorage.getItem(RECENT_KEY) ?? "[]")); }
  catch { return []; }
}

async function store(next: string[]): Promise<string[]> {
  await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(next)).catch(() => undefined);
  return next;
}

export async function rememberSearch(query: string): Promise<string[]> {
  return store(addRecentSearch(await loadRecentSearches(), query));
}

export async function forgetSearch(query: string): Promise<string[]> {
  return store(removeRecentSearch(await loadRecentSearches(), query));
}

export async function clearRecentSearches(): Promise<string[]> {
  await AsyncStorage.removeItem(RECENT_KEY).catch(() => undefined);
  return [];
}

export async function loadSearchPreferences(): Promise<SearchPreferences> {
  try {
    const raw = await AsyncStorage.getItem(PREFERENCES_KEY);
    if (!raw) return defaultSearchPreferences;
    return { showTitles: (JSON.parse(raw) as Partial<SearchPreferences>).showTitles === true };
  } catch { return defaultSearchPreferences; }
}

export async function saveSearchPreferences(value: SearchPreferences) {
  await AsyncStorage.setItem(PREFERENCES_KEY, JSON.stringify(value)).catch(() => undefined);
}
