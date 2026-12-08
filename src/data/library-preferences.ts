import AsyncStorage from "@react-native-async-storage/async-storage";
import { DEFAULT_LIBRARY_COLUMNS, normalizeLibraryColumns } from "./library-layout";

export type LibraryPreferences = { showRatings: boolean };
export const defaultLibraryPreferences: LibraryPreferences = { showRatings: true };
const KEY = "besto-library-preferences.v1";

export async function loadLibraryPreferences(): Promise<LibraryPreferences> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return defaultLibraryPreferences;
    const parsed = JSON.parse(raw) as Partial<LibraryPreferences>;
    return { showRatings: parsed.showRatings !== false };
  } catch { return defaultLibraryPreferences; }
}

export async function saveLibraryPreferences(value: LibraryPreferences) {
  await AsyncStorage.setItem(KEY, JSON.stringify(value));
}

// Separate from Settings preferences so saving rating visibility cannot reset the layout.
const COLUMNS_KEY = "besto-library-columns.v1";

export async function loadLibraryColumns(): Promise<number> {
  try { return normalizeLibraryColumns(JSON.parse((await AsyncStorage.getItem(COLUMNS_KEY)) ?? "null")); }
  catch { return DEFAULT_LIBRARY_COLUMNS; }
}

export async function saveLibraryColumns(columns: number) {
  try { await AsyncStorage.setItem(COLUMNS_KEY, JSON.stringify(normalizeLibraryColumns(columns))); }
  catch { /* The chosen layout still works for this visit. */ }
}

// Library sections the member folded away, by watch-status title. Kept on the device.
const COLLAPSED_KEY = "besto-library-collapsed.v1";

export async function loadCollapsedSections(): Promise<string[]> {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(COLLAPSED_KEY)) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((title): title is string => typeof title === "string").map((title) => title === "Planned to watch" ? "Plan to Watch" : title) : [];
  } catch { return []; }
}

export async function saveCollapsedSections(titles: readonly string[]) {
  try { await AsyncStorage.setItem(COLLAPSED_KEY, JSON.stringify(titles)); } catch { /* Folding still works for this visit. */ }
}
