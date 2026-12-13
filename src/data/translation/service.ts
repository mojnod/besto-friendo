import { enoughText, safeProse, segments } from "./segments";

export interface TranslationProvider {
  languages: string[];
  deviceLanguage: string;
  names?: Record<string, string>;
  convertChinese?: (text: string, target: string) => Promise<string>;
  identify(text: string): Promise<string>;
  installed(): Promise<string[]>;
  download(code: string, wifi: boolean): Promise<boolean>;
  remove(code: string): Promise<boolean>;
  translate(text: string, source: string, target: string): Promise<string>;
}

export const baseLanguage = (tag: string) => {
  const code = tag.toLowerCase().split(/[-_]/)[0];
  return ({ iw: "he", in: "id", ji: "yi", fil: "tl", nb: "no" } as Record<string, string>)[code] ?? code;
};

export function chineseTarget(tag: string) {
  return /(?:^|[-_])Hant(?:[-_]|$)/i.test(tag) || (!/Hans/i.test(tag) && /[-_](TW|HK|MO)(?:[-_]|$)/i.test(tag)) ? "zh-Hant" : "zh-Hans";
}

export function createTranslationService(provider: TranslationProvider, hash: (value: string) => Promise<string>, knownNames: (value: string) => string[] = () => []) {
  const languages = provider.languages.flatMap(code => code === "zh" && provider.convertChinese ? ["zh-Hans", "zh-Hant"] : [code]);
  const cache = new Map<string, string>();
  const pending = new Map<string, Promise<string>>();
  const downloads = new Map<string, Promise<boolean>>();
  let epoch = 0;
  function clear() { epoch++; cache.clear(); pending.clear(); }

  async function cached(key: string, text: string, run: () => Promise<string>) {
    const generation = epoch;
    const id = key + ":" + await hash(text);
    const value = cache.get(id);
    if (value !== undefined) { cache.delete(id); cache.set(id, value); return value; }
    const existing = pending.get(id);
    if (existing) return existing;
    const job = run().then(result => {
      if (generation === epoch) {
        if (cache.size >= 256) cache.delete(cache.keys().next().value!);
        cache.set(id, result);
      }
      return result;
    }).finally(() => { if (pending.get(id) === job) pending.delete(id); });
    pending.set(id, job);
    return job;
  }

  async function detect(text: string) {
    if (!enoughText(text)) return "und";
    const sample = text.slice(0, 900);
    return cached("id", sample, async () => {
      const code = baseLanguage(await provider.identify(sample));
      if (code !== "zh" || !provider.convertChinese) return code;
      return await provider.convertChinese(sample, "zh-Hans") === sample ? "zh-Hans" : "zh-Hant";
    });
  }

  async function inspect(text: string, target: string, names?: readonly string[]) {
    const prose = segments(text, [...(names ?? []), ...knownNames(text)]).filter(p => p.prose).map(p => p.text);
    if (!prose.length) return "";
    const primary = await detect(prose.join(" "));
    if (primary !== target && primary !== "und") {
      if (provider.convertChinese && primary.startsWith("zh-") && target.startsWith("zh-")) {
        const sample = prose.join(" ").slice(0, 900);
        if (await provider.convertChinese(sample, target) === sample) return target;
      }
      return primary;
    }
    // Check individual paragraphs when a mixed post looks mostly local.
    for (const part of prose.filter(enoughText).slice(0, 5)) {
      const code = await detect(part);
      if (code !== target && code !== "und") return code;
    }
    return primary;
  }

  async function ensure(code: string, wifi: boolean) {
    if (code === "en") return;
    const existing = downloads.get(code);
    if (existing) return existing;
    const task = provider.download(code, wifi).finally(() => downloads.delete(code));
    downloads.set(code, task);
    return task;
  }

  async function translate(text: string, source: string, target: string, options: {
    wifi: boolean; names?: readonly string[]; manual?: boolean; active?: () => boolean; onDownload?: () => void;
  }) {
    const generation = epoch;
    const check = () => {
      if (generation !== epoch || options.active?.() === false) throw new Error("CANCELLED");
    };
    if (!languages.includes(source) || !languages.includes(target)) throw new Error("UNSUPPORTED");
    check();
    const parts = segments(text, [...(options.names ?? []), ...knownNames(text)]);
    const scriptOnly = source.startsWith("zh-") && target.startsWith("zh-");
    const installed = new Set(["en", ...(scriptOnly ? [] : await provider.installed())]);
    let output = "";
    for (const part of parts) {
      check();
      if (!part.prose) { output += part.text; continue; }
      const detected = scriptOnly || options.manual || parts.length === 1 ? source : await detect(part.text);
      check();
      const from = detected === "und" ? source : detected;
      if (from === target || !languages.includes(from)) { output += part.text; continue; }
      const translated = await cached(from + ":" + target, part.text, async () => {
        const input = baseLanguage(from), output = baseLanguage(target);
        if (input === output && provider.convertChinese) return provider.convertChinese(part.text, target);
        for (const code of [input, output]) {
          if (installed.has(code)) continue;
          options.onDownload?.();
          await ensure(code, options.wifi);
          installed.add(code);
        }
        const prose = input === "zh" && provider.convertChinese ? await provider.convertChinese(part.text, "zh-Hans") : part.text;
        const result = await provider.translate(prose, input, output);
        return output === "zh" && provider.convertChinese ? provider.convertChinese(result, target) : result;
      });
      output += safeProse(translated, part.text);
    }
    check();
    return output;
  }
  async function remove(code: string) {
    clear();
    code = baseLanguage(code);
    await downloads.get(code);
    await provider.remove(code);
    clear();
  }
  return { inspect, translate, clear, remove, languages, installed: () => provider.installed() };
}
