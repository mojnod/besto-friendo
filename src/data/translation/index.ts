import { localized, type Locale } from "../strings";
import { convertChinese } from "./chinese";
import * as Crypto from "expo-crypto";
import nativeModule from "../../../modules/besto-translation";
import { knownTitlesIn } from "../anilist/media-cache";
import { onSessionChange } from "../session";
import { createTranslationService } from "./service";

const native = nativeModule;
// In-memory only, including for public content. No translated text in AsyncStorage.
export const translator = native && createTranslationService({
  convertChinese, languages: native.languages, deviceLanguage: native.deviceLanguage,
  identify: text => native.identify(text), installed: () => native.installed(),
  remove: code => native.remove(code), translate: (text, from, to) => native.translate(text, from, to),
  // Android may defer downloads indefinitely after a connection change.
  download: async (code, wifi) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("DOWNLOAD")), 120_000);
    });
    try { return await Promise.race([native.download(code, wifi), timeout]); }
    finally { clearTimeout(timer); }
  },
}, text =>
  Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text), knownTitlesIn);
onSessionChange(() => translator?.clear());

export function languageName(code: string, locale: Locale) {
  const t = localized[locale];
  if (code === "zh-Hans") return t("Chinese (Simplified)");
  if (code === "zh-Hant") return t("Chinese (Traditional)");
  if (code === "zh") return t("Chinese");
  const name = t("lang." + code);
  if (name !== "lang." + code) return name;
  try { return new Intl.DisplayNames([locale], { type: "language" }).of(code) || code; }
  catch { return native?.names?.[code] ?? code; }
}

const requests = new Map<string, Set<() => void>>();
export function requestTranslation(id: string) {
  requests.get(id)?.forEach(show => show());
}
export function listenTranslation(id: string, show: () => void) {
  const listeners = requests.get(id) ?? new Set();
  listeners.add(show);
  requests.set(id, listeners);
  return () => {
    listeners.delete(show);
    if (!listeners.size) requests.delete(id);
  };
}
