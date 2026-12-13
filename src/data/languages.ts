import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import native from "../../modules/besto-translation";
import { baseLanguage, chineseTarget } from "./translation/service";
import { localized, type Locale } from "./strings";

const tag = native?.deviceLanguage ?? Intl.DateTimeFormat().resolvedOptions().locale;
const device = baseLanguage(tag);
export const uiLanguages = ["en", "es", "pt-BR", "ja", "zh-Hans"] as const;
export const defaultUI = uiLanguages.find(code => baseLanguage(code) === device) ?? "en";
export const defaultTarget = native?.languages.includes(device) ? (device === "zh" ? chineseTarget(tag) : device) : "en";
type Preferences = { locale: Locale; target: string; show: boolean; posts: boolean; descriptions: boolean; wifi: boolean };
const key = "besto:languages:v1";
const defaults: Preferences = { locale: defaultUI, target: defaultTarget, show: true, posts: false, descriptions: false, wifi: true };
let current = defaults;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const snapshot = () => current;
let writes = Promise.resolve();
const restored = AsyncStorage.getItem(key).then(raw => {
  if (!raw || current !== defaults) return;
  const saved = JSON.parse(raw);
  current = { ...defaults, ...saved };
  if (!uiLanguages.includes(current.locale)) current.locale = defaultUI;
  if (current.target === "zh") current.target = device === "zh" ? chineseTarget(tag) : "zh-Hans";
  if (typeof current.target !== "string" || !(native?.languages.includes(current.target) ||
    (native?.languages.includes("zh") && ["zh-Hans", "zh-Hant"].includes(current.target)))) current.target = defaultTarget;
  listeners.forEach(fn => fn());
}).catch(() => undefined);

/** Background notification tasks may run before React mounts. */
export async function notificationStrings() {
  await restored;
  return localized[current.locale];
}

export function setLanguages(change: Partial<Preferences>) {
  current = { ...current, ...change };
  listeners.forEach(fn => fn());
  writes = writes.then(() => AsyncStorage.setItem(key, JSON.stringify(current))).catch(() => undefined);
}
export const useLanguages = () => useSyncExternalStore(subscribe, snapshot, snapshot);
export function useStrings() {
  const { locale } = useLanguages();
  return localized[locale];
}
