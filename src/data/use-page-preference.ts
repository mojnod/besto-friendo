import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import { createPagePreferenceStore, PAGE_PREFERENCES, type PagePreferenceKey, type PagePreferenceValue } from "./page-preferences";

const preferences = createPagePreferenceStore(AsyncStorage);

export async function readPagePreference<K extends PagePreferenceKey>(key: K): Promise<PagePreferenceValue<K>> {
  await preferences.load(key);
  return preferences.get(key);
}

/** The same interface as useState, with validated storage and shared updates. */
export function usePagePreference<K extends PagePreferenceKey>(key: K): [PagePreferenceValue<K>, Dispatch<SetStateAction<PagePreferenceValue<K>>>] {
  const subscribe = useCallback((listener: () => void) => preferences.subscribe(key, listener), [key]);
  const snapshot = useCallback(() => preferences.get(key), [key]);
  const serverSnapshot = useCallback(() => PAGE_PREFERENCES[key][0], [key]);
  const value = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const setValue = useCallback((next: SetStateAction<PagePreferenceValue<K>>) => { void preferences.set(key, next); }, [key]);
  return [value, setValue];
}
