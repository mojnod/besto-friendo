import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import vm from "node:vm";
import * as opencc from "opencc-js";
import { loadModule, transpile } from "./helpers/chart-mocks.mjs";

const segments = loadModule("src/data/translation/segments.ts");
const { createTranslationService, chineseTarget, baseLanguage } = loadModule("src/data/translation/service.ts", { "./segments": segments });
const sample = "Esta historia me gusta mucho";
const english = "The characters are interesting";
function setup(overrides = {}) {
  const calls = [], downloads = [], installed = new Set();
  const provider = {
    languages: ["en", "es", "pt", "ja", "zh"],
    installed: async () => [...installed],
    download: async (code, wifi) => { downloads.push([code, wifi]); installed.add(code); },
    remove: async code => installed.delete(code),
    identify: async text => text.startsWith("Esta") ? "es" : text.startsWith("The") ? "en" : "und",
    translate: async (text, source, target) => { calls.push([text, source, target]); return text.toUpperCase(); },
    ...overrides,
  };
  const service = createTranslationService(provider, async text => createHash("sha256").update(text).digest("hex"));
  return { service, calls, downloads, installed };
}
const options = { wifi: true };

test("language detection skips media, ambiguous text and identifiers, and handles mixed posts", async () => {
  const { service } = setup();
  assert.equal(baseLanguage("pt-BR"), "pt");
  assert.equal(baseLanguage("zh-Hant-TW"), "zh");
  assert.equal(await service.inspect("img(https://cdn.co/1.png) @reader 😀", "en"), "");
  assert.equal(await service.inspect("ok", "en"), "und");
  assert.equal(await service.inspect(english, "en"), "en");
  const mixed = english + "\n\n" + sample;
  assert.equal(await service.inspect(mixed, "en"), "es");
  assert.equal(await service.translate(mixed, "es", "en", options), english + "\n\n" + sample.toUpperCase());
});

test("rich markup round trips with spoilers, code, names, links, emoji and embedded media intact", async () => {
  const { service, calls } = setup();
  const raw = "<details><summary>Este arco</summary>~!**Esta historia** de Kingdom @user 🥰!~</details>\n\n[texto](https://example.org/a_b) img100%(https://example.org/art.png) youtube(abc) " +
    "`example`\n```js\nlet code = 1;\n```";
  assert.equal(segments.segments(raw).map(row => row.text).join(""), raw);
  const result = await service.translate(raw, "es", "en", { ...options, names: ["Kingdom"], manual: true });
  assert.equal(result, raw.replace("Este arco", "ESTE ARCO").replace("Esta historia", "ESTA HISTORIA").replace(" de ", " DE ").replace("texto", "TEXTO"));
  assert.ok(calls.every(([text]) => !/Kingdom|@user|https|example|code|img|youtube|🥰/.test(text)));
  assert.doesNotMatch(segments.safeProse("<img> ~!bad!~", "safe"), /<|~!/);
});

test("concurrent requests download once, changed text and target invalidate results, removal clears memory", async () => {
  const { service, calls, downloads } = setup();
  const run = (text = sample, target = "en") => service.translate(text, "es", target, options);
  await Promise.all([run(), run(), run()]);
  assert.equal(calls.length, 1);
  assert.deepEqual(downloads, [["es", true]]);
  await run(sample + " más");
  await run(sample, "ja");
  await run();
  assert.equal(calls.length, 3);
  assert.deepEqual(downloads[1], ["ja", true]);
  await service.remove("es");
  await run();
  assert.equal(calls.length, 4);
});

test("offline translation needs no network with installed languages and no disk cache", async () => {
  const { service } = setup({ installed: async () => ["es"], download: async () => assert.fail("network") });
  assert.equal(await service.translate(sample, "es", "en", options), sample.toUpperCase());
  await assert.rejects(service.translate(sample, "und", "en", options), /UNSUPPORTED/);
});

test("Wi-Fi restriction, low storage and interruptions release failed work for explicit retry", async () => {
  const errors = ["WIFI", "STORAGE", "DOWNLOAD", "OFFLINE"];
  const { service } = setup({ download: async (_, wifi) => {
    if (errors.length) throw new Error(errors.shift());
    assert.equal(wifi, false);
  } });
  for (const code of [...errors]) await assert.rejects(service.translate(sample, "es", "en", options), new RegExp(code));
  assert.equal(await service.translate(sample, "es", "en", { wifi: false }), sample.toUpperCase());
});

test("offscreen jobs stop before downloading, long reviews use bounded sections and keep line breaks", async () => {
  const { service, calls, downloads } = setup();
  await assert.rejects(service.translate(sample, "es", "en", { ...options, active: () => false }), /CANCELLED/);
  assert.equal(downloads.length, 0);
  const review = (sample + " ").repeat(300) + "\n\n" + sample;
  assert.equal(await service.translate(review, "es", "en", options), review.toUpperCase());
  assert.ok(calls.every(([text]) => text.length <= 700));
});

test("interface strings are independent of content language", () => {
  const { localized } = loadModule("src/data/strings.ts");
  assert.deepEqual(Object.values(localized).map(t => t("Translation")), ["Translation", "Traducción", "Tradução", "翻訳", "翻译"]);
  for (const t of Object.values(localized)) assert.equal(t("Besto Friendo"), "Besto Friendo");
});

test("short names never fragment words or create markup", () => {
  const parts = segments.segments("I met Jo and John in Jordan", ["Jo", "a"]);
  assert.equal(parts.filter(p => p.prose).map(p => p.text).join("|"), "I met|and John in Jordan");
  assert.equal(segments.safeProse("- &lt;hello", "old"), "－ ＆lt;hello");
});

test("Chinese script choices use device region, preserve protected text and work offline", async () => {
  assert.equal(chineseTarget("zh-TW"), "zh-Hant");
  assert.equal(chineseTarget("zh_HK"), "zh-Hant");
  assert.equal(chineseTarget("zh-Hans-TW"), "zh-Hans");
  assert.equal(chineseTarget("zh-CN"), "zh-Hans");
  const converter = {};
  vm.runInNewContext(transpile("src/data/translation/chinese.ts"), { exports: converter, require: () => opencc, setTimeout });
  const { service, calls, downloads } = setup({ ...converter, identify: async () => "zh", installed: async () => assert.fail("offline conversion") });
  const raw = "**这是动画和漫画** ~!头发!~ [作品](https://example.org) 龙珠";
  const expected = "**這是動畫和漫畫** ~!頭髮!~ [作品](https://example.org) 龙珠";
  const config = { ...options, names: ["龙珠"] };
  assert.equal(await service.inspect(raw, "zh-Hant", config.names), "zh-Hans");
  assert.equal(await service.inspect(expected, "zh-Hant", config.names), "zh-Hant");
  assert.equal(await service.translate(raw, "zh-Hans", "zh-Hant", config), expected);
  assert.equal(await service.translate(expected, "zh-Hant", "zh-Hans", config), raw);
  assert.deepEqual([calls, downloads], [[], []]);
});

test("Chinese targets have distinct cache entries but share one translation model", async () => {
  const { service, downloads } = setup({
    translate: async (_, source, target) => { assert.equal(source, "en"); assert.equal(target, "zh"); return "动画"; },
    convertChinese: async (text, target) => target === "zh-Hant" ? "動畫" : text,
  });
  assert.equal(await service.translate(english, "en", "zh-Hans", options), "动画");
  assert.equal(await service.translate(english, "en", "zh-Hant", options), "動畫");
  assert.deepEqual(downloads, [["zh", true]]);
});

test("library controls and activity ranges localize without changing the media title", () => {
  const { localized } = loadModule("src/data/strings.ts");
  const { postSummary } = loadModule("src/data/anilist/activity.ts", { "../activity-progress": { displayProgress: post => post.progress } });
  const post = { kind: "list", status: "read chapter", progress: "1 - 41", media: { title: "Kingdom" } };
  assert.equal(postSummary(post, localized["zh-Hans"]), "已读第 1 - 41 话 · Kingdom");
  assert.equal(postSummary(post), "Read chapter 1 - 41 of Kingdom");
  for (const [locale, t] of Object.entries(localized)) {
    if (locale === "en") continue;
    for (const key of ["Library", "Search your anime", "Search your manga", "Search this library", "Watched · not rated", "Read · not rated", "Plan to Watch", "Plan to Read", "On hold", "No reading status", "Liked", "Sort", "Recent", "Reset"]) {
      assert.notEqual(t(key), key, locale + " " + key);
    }
  }
});

test("profile, analytics and detail labels use translated text and preserve log values", () => {
  const { localized } = loadModule("src/data/strings.ts");
  const { myLogSummary } = loadModule("src/data/my-title.ts");
  const entry = { status: "watching", episodes: 4, score: 8.5, favorite: true };
  for (const [locale, t] of Object.entries(localized)) {
    if (locale === "en") continue;
    for (const key of ["Your Anime So Far", "How You Rate", "Your Rating Distribution", "Current streak", "Status Distribution", "Rate, Log, Add to List + More", "Follow", "Diary Filters", "Some messages are unavailable. Retry"]) {
      assert.notEqual(t(key), key, locale + " " + key);
    }
    const label = myLogSummary(entry, 12, "manga", t);
    assert.ok(label.includes(t("Reading")) && label.includes("8.5") && label.includes("12"));
    assert.doesNotMatch(label, /[{}]/);
  }
});

test("notification text, seasonal metadata and review controls follow the interface locale", () => {
  const { localized } = loadModule("src/data/strings.ts");
  const { notificationText } = loadModule("src/data/anilist/notifications.ts");
  const { cardMetaLine } = loadModule("src/data/chart-meta.ts");
  const zh = localized["zh-Hans"];
  assert.equal(cardMetaLine({ year: 2026, airing: true, genres: ["Action", "Fantasy"] }, true, 2, zh), "2026 · 播出中 · 动作 · 奇幻");
  assert.equal(notificationText({ type: "AIRING", media: { title: "Action" }, episode: 3 }, zh), "《Action》第 3 集已播出");
  for (const [locale, t] of Object.entries(localized)) {
    if (locale === "en") continue;
    for (const key of ["Find People", "Top Reviews on AniList", "Write a Review", "Merge seasons", "Status Distribution", "strong match", "Delete this private message?", "Episode {n} is out now."]) {
      assert.notEqual(t(key), key, locale + " " + key);
    }
    assert.notEqual(notificationText({ type: "ACTIVITY_REPLY", text: "replied to your post" }, t), "replied to your post");
  }
});

test("Besto Type descriptions and measured trait evidence follow the interface language", () => {
  const { localized, localizeEvidence } = loadModule("src/data/strings.ts");
  const { ARCHETYPES, FAMILIES, TRAITS, AXIS_LABELS } = loadModule("src/data/besto-type/taxonomy.ts");
  const descriptions = [
    ...ARCHETYPES.flatMap(a => [a.blurb, a.loves]),
    ...FAMILIES.map(f => f.tagline),
    ...TRAITS.map(trait => trait.meaning),
  ];
  for (const [locale, t] of Object.entries(localized)) {
    if (locale === "en") continue;
    for (const key of descriptions) assert.notEqual(t(key), key, locale + " " + key);
    for (const sample of ["Average score 8.2, only 3% at 5 or below", "25% from before 2006", "4 airing now, 20 from the last two years"]) {
      const result = localizeEvidence(sample, t);
      assert.notEqual(result, sample);
      assert.doesNotMatch(result, /[{}]/);
      for (const number of sample.match(/\d+(?:\.\d+)?%?/g)) assert.ok(result.includes(number), result);
    }
  }
  for (const key of [...Object.values(AXIS_LABELS), ...ARCHETYPES.flatMap(a => [a.name, a.short]), ...FAMILIES.map(f => f.name), ...TRAITS.map(trait => trait.name)]) {
    assert.match(localized["zh-Hans"](key), /\p{Script=Han}/u, key);
  }
});
