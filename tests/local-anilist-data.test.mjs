import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { loadKeyedCache } from "./helpers/keyed-cache.mjs";
import { memoryDeviceCache } from "./helpers/recommendation-cache.mjs";

function load(file, modules) {
  const source = ts.transpileModule(fs.readFileSync(`src/data/${file}.ts`, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, { exports, setTimeout, clearTimeout, process: { env: {} }, require: (name) => {
    if (!(name in modules)) throw new Error(`Unexpected dependency: ${name}`);
    return modules[name];
  } });
  return exports;
}

const title = { id: 42, title: "A show", community: 8, genres: ["Drama"], watched: 0, score: null, status: null };
const plain = (value) => JSON.parse(JSON.stringify(value));

test("the rating sheet can predict from the saved library, target metadata, and previously fetched votes", async () => {
  const library = [{ id: 1, score: 9 }];
  const predictions = [];
  const predictor = load("score-prediction", {
    "./session": { currentUserId: () => "member" },
    "./quick-log": { readCachedQuickLogLibrary: async (id) => id === "member" ? library : null },
    "./anilist/media-cache": {
      cachedMedia: () => title,
      readSavedMedia: async () => ({ anime: { ...title, tags: [{ name: "Found Family" }] }, recommendations: [[1, 8]] }),
    },
    "./besto-type": { predictScore: (media, rated, votes) => {
      predictions.push({ tag: media.tags[0].name, score: rated[0].score, votes: votes.get(1) });
      return { score: 8.5 };
    } },
  });
  assert.equal((await predictor.loadScorePrediction(title)).score, 8.5);
  assert.deepEqual(predictions, [{ tag: "Found Family", score: 9, votes: 8 }]);
});

test("the rating sheet skips a prediction when the library is missing, and uses card metadata when it has no saved votes", async () => {
  let library = null;
  const predictor = load("score-prediction", {
    "./session": { currentUserId: () => "member" },
    "./quick-log": { readCachedQuickLogLibrary: async () => library },
    "./anilist/media-cache": { cachedMedia: () => null, readSavedMedia: async () => null },
    "./besto-type": { predictScore: (media, _rated, votes) => {
      assert.equal(media.community, 8);
      assert.equal(votes.size, 0);
      return { score: 8 };
    } },
  });
  assert.equal(await predictor.loadScorePrediction(title), null);
  library = [];
  assert.equal((await predictor.loadScorePrediction(title)).score, 8);
});

test("recent public title metadata is reused across restarts and strips personal library fields", async () => {
  const disk = memoryDeviceCache();
  const make = () => load("anilist/media-cache", {
    "../keyed-cache": loadKeyedCache(disk),
    "./client": { gql: async () => { throw new Error("cached title should be enough"); } },
    "./media": {},
  });
  const first = make();
  first.rememberMedia([{ ...title, score: 9, watched: 3, status: "watching", favorite: true, volumesRead: 1 }]);
  first.rememberDetailedMedia(title.id, [[1, 8]]);
  const restarted = make();
  const restored = await restarted.getOneMedia(title.id);
  assert.deepEqual(plain(restored), title);
  assert.deepEqual(plain((await restarted.readSavedMedia(title.id)).recommendations), [[1, 8]]);
});

test("repeated title searches use a saved page after restart and an explicit refresh still fetches", async () => {
  const disk = memoryDeviceCache();
  const requests = [];
  const make = () => load("search", {
    "./keyed-cache": loadKeyedCache(disk),
    "./session": { currentUserId: () => "member" },
    "./anilist/client": { gql: async (_query, variables, options) => {
      requests.push({ variables, options });
      return { Page: { media: [title], pageInfo: { hasNextPage: true } } };
    } },
    "./anilist/media": {},
    "./anilist/media-cache": { rememberMedia: (items) => items },
    "./anilist/activity": {},
  });
  await make().searchTitles("A show", "ANIME");
  const restarted = make();
  assert.equal((await restarted.searchTitles("a SHOW", "ANIME")).items[0].id, title.id);
  assert.equal(requests.length, 1);
  await restarted.searchTitles("A show", "ANIME", 1, undefined, true);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].options.cacheMs, 0);
});

test("the weekly schedule batches p1..p4 into one request, fetches p5..p8 on overflow, and reuses the saved schedule across accounts", async () => {
  const disk = memoryDeviceCache();
  const requests = [];
  let library = [];
  let user = "member";
  let hasOverflow = false;
  const show = (id) => ({ id, title: `Show ${id}`, episodes: 12 });
  const soon = Math.floor(Date.now() / 1000) + 60;
  const make = () => load("airing-schedule", {
    "./keyed-cache": loadKeyedCache(disk),
    "./session": { currentUserId: () => user },
    "./quick-log": { getCachedQuickLogLibrary: () => library },
    "./anilist/media": { mediaToAnime: (media) => media },
    "./anilist/media-cache": { rememberMedia() {} },
    "./anilist/client": { gql: async (query, variables, options) => {
      requests.push({ query, variables, options });
      if (query.includes("p5:")) {
        return {
          p5: { pageInfo: { hasNextPage: false }, airingSchedules: [{ episode: 5, airingAt: soon + 60, media: show(55) }] },
          p6: { pageInfo: { hasNextPage: false }, airingSchedules: [] },
          p7: { pageInfo: { hasNextPage: false }, airingSchedules: [] },
          p8: { pageInfo: { hasNextPage: false }, airingSchedules: [] },
        };
      }
      return {
        p1: { pageInfo: { hasNextPage: true }, airingSchedules: [{ episode: 4, airingAt: soon, media: show(42) }] },
        p2: { pageInfo: { hasNextPage: false }, airingSchedules: [] },
        p3: { pageInfo: { hasNextPage: false }, airingSchedules: [] },
        p4: { pageInfo: { hasNextPage: hasOverflow }, airingSchedules: [] },
      };
    } },
  });
  const first = await make().fetchWeeklySchedule();
  assert.equal(first.entries[0].id, 42);
  assert.equal(requests.length, 1);
  assert.match(requests[0].query, /\bp1: Page\(page: 1/);
  assert.match(requests[0].query, /\bp4: Page\(page: 4/);
  assert.equal(requests[0].options.auth, false);
  assert.deepEqual(plain(requests[0].options.cacheTags), []);
  user = "other-member";
  library = [{ id: 42, status: "watching" }];
  const restarted = make();
  assert.equal(restarted.WEEKLY_FRESH_MS, 60 * 60_000);
  const result = await restarted.fetchWeeklySchedule();
  assert.equal(result.entries[0].id, 42);
  assert.equal(result.followed.get(42), "watching");
  assert.equal(requests.length, 1, "reuses public schedule across restarts and user changes");
  hasOverflow = true;
  const forced = await restarted.fetchWeeklySchedule(undefined, true);
  assert.equal(requests.length, 3, "fetches p1..p4 and then p5..p8 in a second single request when p4 hasNextPage");
  assert.match(requests[2].query, /\bp5: Page\(page: 5/);
  assert.match(requests[2].query, /\bp8: Page\(page: 8/);
  assert.deepEqual(plain(forced.entries.map((entry) => entry.id)), [42, 55]);
});

test("restoring a session with a fresh saved viewer needs no startup request, and viewer refreshes update unread badge", async () => {
  const session = { access_token: "local-test-token", expires_at: Date.now() + 120_000, user: { id: "42" }, viewer: { id: 42 }, viewerSyncedAt: Date.now() };
  let requests = 0;
  const badgeUpdates = [];
  const restored = load("session", {
    "react-native-url-polyfill/auto": {},
    "@react-native-async-storage/async-storage": { getItem: async () => JSON.stringify(session), setItem: async () => undefined },
    "expo-linking": {},
    "expo-web-browser": { maybeCompleteAuthSession() {} },
    "./score-format": {},
    "react-native": { Platform: { OS: "android" } },
    "./anilist/client": { configureAniListAuth() {}, forgetAniListResponses() {}, gql: async (query) => {
      requests++;
      assert.match(query, /\bunreadNotificationCount\b/);
      return {
        Viewer: {
          id: 42, name: "Frieren", siteUrl: "https://anilist.co/user/Frieren", bannerImage: null, about: null,
          unreadNotificationCount: 7,
          avatar: { large: null, medium: null },
          options: { titleLanguage: "ENGLISH", displayAdultContent: false, profileColor: null },
          mediaListOptions: { scoreFormat: "POINT_10_DECIMAL", animeList: { customLists: [] }, mangaList: { customLists: [] } },
        },
      };
    } },
    "./anilist/media": {
      setTitlePreference() {},
      titlePreferenceFromAniList: (language) => language?.startsWith("NATIVE") ? "native" : language?.startsWith("ROMAJI") ? "romaji" : "english",
    },
    "./notification-badge": { setUnreadNotificationCount: (count) => { badgeUpdates.push(count); } },
    "./secure-storage": { openValue: async (_key, value) => value, sealValue: async (_key, value) => value, isSealed: () => true },
  });
  assert.equal((await restored.loadSession()).user.id, "42");
  assert.equal(requests, 0);
  await restored.refreshViewer();
  assert.equal(requests, 1);
  assert.deepEqual(badgeUpdates, [7]);
});

test("refreshing after broadcast preserves a delayed alert until its delivery time", async () => {
  const aired = Math.floor(Date.now() / 1000) - 300;
  const scheduled = [];
  const alerts = load("airing-alerts", {
    "./languages": { notificationStrings: async () => key => key },
    "expo-notifications": {
      getPermissionsAsync: async () => ({ granted: true }),
      getNotificationChannelAsync: async () => null,
      setNotificationChannelAsync: async () => null,
      AndroidImportance: { NONE: 0, DEFAULT: 3 },
      SchedulableTriggerInputTypes: { DATE: "date" },
      getAllScheduledNotificationsAsync: async () => [],
      scheduleNotificationAsync: async (item) => scheduled.push(item),
    },
    "react-native": { Platform: { OS: "android" } },
    "./anilist/client": { gql: async (_query, { from }) => {
      assert.ok(from < aired);
      return { Page: { pageInfo: { hasNextPage: false }, airingSchedules: [
        { episode: 2, airingAt: aired, media: { id: 42 } },
      ] } };
    } },
    "./anilist/media": { preferredTitle: () => "Show" },
    "./local-store": {},
    "./keyed-cache": loadKeyedCache(memoryDeviceCache()),
  });
  assert.equal(await alerts.rescheduleAiringAlerts([42], { enabled: true, minutesAfter: 15 }), 1);
  assert.equal(scheduled[0].trigger.date.getTime(), (aired + 900) * 1000);
  assert.equal(scheduled[0].trigger.channelId, "airing");
});

test("airing-alerts caches upcoming episodes per mediaId so adding a show requests only the new ID", async () => {
  const disk = memoryDeviceCache();
  const requests = [];
  const soon = Math.floor(Date.now() / 1000) + 3600;
  const make = () => load("airing-alerts", {
    "./languages": { notificationStrings: async () => key => key },
    "expo-notifications": {},
    "react-native": { Platform: { OS: "android" } },
    "./anilist/client": { gql: async (_query, variables) => {
      requests.push(variables.ids);
      return {
        Page: {
          pageInfo: { hasNextPage: false },
          airingSchedules: variables.ids.map((id) => ({ id: id * 10, episode: 2, airingAt: soon + id, media: { id, title: { userPreferred: `Show ${id}` } } })),
        },
      };
    } },
    "./anilist/media": { preferredTitle: (t) => t?.userPreferred ?? "Title" },
    "./local-store": { readLocal: async () => ({}), writeLocal: async () => undefined },
    "./keyed-cache": loadKeyedCache(disk),
  });
  const alertClient = make();
  const first = await alertClient.upcomingEpisodes([10, 20], soon - 100);
  assert.deepEqual(plain(first.map((row) => row.media.id)), [10, 20]);
  assert.deepEqual(plain(requests), [[10, 20]]);
  const second = await make().upcomingEpisodes([10, 20, 30], soon - 100);
  assert.deepEqual(plain(second.map((row) => row.media.id)), [10, 20, 30]);
  assert.deepEqual(plain(requests), [[10, 20], [30]]);
  const unfollowed = await make().upcomingEpisodes([10, 30], soon - 100);
  assert.deepEqual(plain(unfollowed.map((row) => row.media.id)), [10, 30]);
  assert.deepEqual(plain(requests), [[10, 20], [30]]);
  const reloaded = make();
  reloaded.forgetAlertSchedules();
  disk.store.clear();
  await reloaded.upcomingEpisodes([10], soon - 100);
  assert.deepEqual(plain(requests), [[10, 20], [30], [10]]);
});

test("anime-detail maps initialReviews from DETAIL_QUERY without a separate reviews query", () => {
  const detail = load("anime-detail", {
    "./youtube": load("youtube", {}),
    "./anime": {},
    "./anilist/client": { gql: async () => ({ Media: null }) },
    "./anilist/media": {
      MEDIA_CARD: "id", MEDIA_TASTE: "id", formatLabel: (f) => f, fuzzyToIso: () => null,
      mediaToAnime: (row) => ({ id: row.id, title: "Frieren", genres: [], episodes: 28, watched: 0, score: null, status: null, community: 9.1 }),
    },
    "./anilist/media-cache": { rememberDetailedMedia() {}, rememberMedia: (rows) => rows },
    "./anilist/people": { CREDITS_FIELDS: "", mapCredits: () => ({ cast: [], crew: [], studios: [] }) },
  });
  const mapped = detail.mapAnimeDetail({
    id: 5114,
    reviews: {
      nodes: [{
        id: 99, summary: "Great", body: "Full review", rating: 40, ratingAmount: 50,
        userRating: "UP_VOTE", score: 90, createdAt: 1700000000,
        user: { id: 7, name: "Stark", avatar: { medium: "avatar.png" } },
      }],
    },
  });
  assert.equal(mapped.initialReviews.length, 1);
  assert.deepEqual(plain(mapped.initialReviews[0]), {
    id: "99", animeId: 5114, userId: "7", username: "Stark", avatarUrl: "avatar.png",
    summary: "Great", content: "Full review", createdAt: new Date(1700000000 * 1000).toISOString(),
    score: 9, likeCount: 40, ratingAmount: 50, likedByMe: true, dislikedByMe: false,
    private: false, siteUrl: null, spoilerFree: false,
  });
});

test("user-stats fetches anime and manga in one BOTH_STATS query and tab switching costs 0 extra requests", async () => {
  const disk = memoryDeviceCache();
  const requests = [];
  const make = () => load("anilist/user-stats", {
    "../keyed-cache": loadKeyedCache(disk),
    "../profile-stats": { dayKey: () => "2026-10-01" },
    "./client": { gql: async (query, variables, options) => {
      requests.push({ query, variables, options });
      return {
        User: {
          stats: { activityHistory: [] },
          statistics: {
            anime: { count: 12, meanScore: 84, standardDeviation: 10, minutesWatched: 1200, episodesWatched: 50 },
            manga: { count: 5, meanScore: 80, standardDeviation: 8, chaptersRead: 90, volumesRead: 10 },
          },
        },
      };
    } },
  });
  const first = make();
  const animeStats = await first.fetchUserStats("42", "anime", true);
  assert.equal(animeStats.count, 12);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.auth, false);
  assert.deepEqual(plain(requests[0].options.cacheTags), ["profile"]);
  assert.match(requests[0].query, /\banime\s*\{/);
  assert.match(requests[0].query, /\bmanga\s*\{/);
  const mangaStats = await first.fetchUserStats("42", "manga", true);
  assert.equal(mangaStats.count, 5);
  assert.equal(requests.length, 1, "switching to Manga tab uses combined BOTH_STATS without another request");
  const restarted = make();
  assert.equal((await restarted.fetchUserStats("42", "anime", false)).count, 12);
  assert.equal(requests.length, 1, "persisted user-stats reuses saved stats across restart");
});

test("browse vocabulary and top characters persist across restarts with auth: false and empty cacheTags", async () => {
  const disk = memoryDeviceCache();
  const requests = [];
  const makeBrowse = () => load("browse", {
    "./anilist/client": { gql: async (query, variables, options) => {
      requests.push({ query, variables, options });
      if (query.includes("GenreCollection")) {
        return { GenreCollection: ["Action", "Hentai"], MediaTagCollection: [{ name: "Time Loop", isAdult: false }, { name: "Adult", isAdult: true }] };
      }
      return { Page: { pageInfo: { hasNextPage: false }, media: [{ id: 1, title: "Show 1" }] } };
    } },
    "./anilist/media": { MEDIA_CARD: "id" },
    "./anilist/media-cache": { rememberMedia: (rows) => rows },
    "./device-cache": disk,
    "./keyed-cache": loadKeyedCache(disk),
  });
  const vocab = await makeBrowse().loadBrowseVocabulary();
  assert.deepEqual(plain(vocab), { genres: ["Action"], tags: ["Time Loop"] });
  assert.equal(requests[0].options.auth, false);
  assert.deepEqual(plain(requests[0].options.cacheTags), []);
  assert.deepEqual(plain(await makeBrowse().loadBrowseVocabulary()), { genres: ["Action"], tags: ["Time Loop"] });
  assert.equal(requests.length, 1);

  const b = makeBrowse();
  const page = await b.browseTitles(b.defaultBrowseFilters("anime"), 1);
  assert.equal(page.items.length, 1);
  assert.equal(requests[1].options.auth, false);
  assert.deepEqual(plain(requests[1].options.cacheTags), []);
  const b2 = makeBrowse();
  await b2.browseTitles(b2.defaultBrowseFilters("anime"), 1);
  assert.equal(requests.length, 2, "persisted browse page skips duplicate network request");

  const charReqs = [];
  const makeChars = () => load("anilist/characters", {
    "../keyed-cache": loadKeyedCache(disk),
    "./client": { gql: async (_q, _v, options) => {
      charReqs.push(options);
      return { Page: { pageInfo: { hasNextPage: false }, characters: [{ id: 1, name: { full: "Frieren" }, image: { large: "f.png" }, favourites: 10, isFavourite: false, siteUrl: "https://anilist.co" }] } };
    } },
    "./media": { preferredTitle: () => "Frieren" },
  });
  assert.equal((await makeChars().fetchTopCharacters(1)).characters[0].name, "Frieren");
  assert.equal(charReqs.length, 1);
  assert.equal(charReqs[0].auth, false);
  assert.deepEqual(plain(charReqs[0].cacheTags), []);
  assert.equal((await makeChars().fetchTopCharacters(1)).characters[0].name, "Frieren");
  assert.equal(charReqs.length, 1);
});

test("people pages persist page 1 across restarts with empty cacheTags", async () => {
  const disk = memoryDeviceCache();
  const requests = [];
  const make = () => load("anilist/people", {
    "../keyed-cache": loadKeyedCache(disk),
    "./client": { gql: async (_q, _v, options) => {
      requests.push(options);
      return { Character: { id: 7, name: { full: "Fern" }, image: { large: "fern.png" }, favourites: 5, isFavourite: false, siteUrl: "https://anilist.co", media: { pageInfo: { hasNextPage: false }, edges: [] } } };
    } },
    "./media": { MEDIA_CARD: "id", mediaToAnime: (row) => row },
    "./media-cache": { rememberMedia: (rows) => rows },
  });
  assert.equal((await make().fetchCharacter(7)).name, "Fern");
  assert.equal(requests.length, 1);
  assert.deepEqual(plain(requests[0].cacheTags), []);
  assert.equal((await make().fetchCharacter(7)).name, "Fern");
  assert.equal(requests.length, 1);
});

test("media-cache debounce-persists titles seen via rememberMedia without leaking personal fields", async () => {
  const disk = memoryDeviceCache();
  const make = () => load("anilist/media-cache", {
    "../keyed-cache": loadKeyedCache(disk),
    "./client": { gql: async () => { throw new Error("persisted title should be enough"); } },
    "./media": {},
  });
  make().rememberMedia([{ ...title, score: 9, watched: 3, status: "watching", favorite: true }]);
  await new Promise((resolve) => setTimeout(resolve, 600));
  const restored = await make().getOneMedia(title.id);
  assert.deepEqual(plain(restored), title);
});

test("home-feed caches seed recommendations, batches seasonal pages, and aliases airing options", async () => {
  const disk = memoryDeviceCache();
  const requests = [];
  let library = [{ id: 1, title: "Liked 1", score: 9, genres: ["Drama"], watched: 1, status: "completed", cover: "c1" }];
  let recRevision = 1;
  const make = () => load("home-feed", {
    "@react-native-async-storage/async-storage": { getItem: async () => "[]", setItem: async () => undefined },
    "./auth": { auth: { getSession: async () => ({ data: { session: { user: { id: "u1" } } } }) } },
    "./anime": { matchesAnimeFormat: () => true },
    "./quick-log": { getCachedQuickLogLibrary: () => library, loadQuickLogLibrary: async () => library },
    "./catalog-api": { fetchCatalogRows: async () => [] },
    "./catalog-cache": { readSavedCatalog: async () => null, CATALOG_MAX_AGE_MS: 1000 },
    "./device-cache": disk,
    "./keyed-cache": loadKeyedCache(disk),
    "./recommendation-cache": {
      markRecommendationsStale: async () => { recRevision++; },
      readRecommendationsEntry: async () => null,
      recommendationsFresh: () => false,
      recommendationsRevision: () => recRevision,
      writeRecommendationsEntry() {},
    },
    "./airing-options": { sortAiringOptions: (rows) => rows, upcomingLabel: () => "Fall 2027" },
    "./anilist/media": {
      MEDIA_CARD: "id", MEDIA_TASTE: "id", fuzzyToIso: () => null,
      mediaToAnime: (row) => ({ id: row.id, title: row.title ?? `Show ${row.id}`, cover: "cover.jpg", episodes: 12, genres: ["Drama"], popularity: 100, watched: 0, score: null, status: null }),
    },
    "./anilist/media-cache": { rememberMedia: (rows) => rows.map((row) => ({ id: row.id, title: row.title ?? `Show ${row.id}`, cover: "cover.jpg", episodes: 12, genres: ["Drama"], popularity: 100, watched: 0, score: null, status: null })) },
    "./besto-type": {
      ARCHETYPE_BY_AXIS: {}, loadBestoProfile: async () => null,
      rankRecommendations: (candidates) => candidates.map((c) => ({ id: c.title.id, reason: { kind: "popular" }, predicted: 8 })),
    },
    "./anilist/client": { gql: async (query, variables, options) => {
      requests.push({ query, variables, options });
      if (query.includes("media(id_in:")) {
        return { c0: { media: [{ id: 1, recommendations: { nodes: [{ rating: 10, mediaRecommendation: { id: 201, title: "Rec 201" } }] } }] } };
      }
      if (query.includes("type: MANGA")) {
        return { p1: { media: [{ id: 301, title: "Manga 301" }] }, p2: { media: [] } };
      }
      if (query.includes("seasonYear:")) {
        return { p1: { media: [{ id: 401, title: "Season 401" }] }, p2: { media: [] }, p3: { media: [] } };
      }
      if (query.includes("releasing1:")) {
        return {
          releasing1: { media: [{ id: 501, title: "Airing 501", nextAiringEpisode: { episode: 2, airingAt: Math.floor(Date.now() / 1000) + 3600 } }] },
          releasing2: { media: [] },
          upcoming: { media: [{ id: 502, title: "Upcoming 502" }] },
        };
      }
      throw new Error(`Unexpected query: ${query}`);
    } },
  });

  const first = await make().fetchHomeRecommendations({ force: true });
  assert.ok(first.some((item) => item.anime.id === 201));
  const seedCalls = requests.filter((r) => r.query.includes("media(id_in:"));
  assert.equal(seedCalls.length, 1);
  assert.equal(seedCalls[0].options.auth, false);
  assert.deepEqual(plain(seedCalls[0].options.cacheTags), []);

  // Re-ranking after dismissal/rating with cached seeds fires 0 HTTP requests for seeds.
  recRevision++;
  await make().fetchHomeRecommendations({ force: true });
  assert.equal(requests.filter((r) => r.query.includes("media(id_in:")).length, 1);
  assert.equal(requests.filter((r) => r.query.includes("type: MANGA")).length, 1, "manga pool reused across runs");

  // Seasonal anime aliases p1..p3 in 1 request and persists across restarts.
  const seasonal = await make().fetchSeasonalAnimeFor("Winter", 2020);
  assert.equal(seasonal[0].id, 401);
  assert.equal(requests.filter((r) => r.query.includes("seasonYear:")).length, 1);
  await make().fetchSeasonalAnimeFor("Winter", 2020);
  assert.equal(requests.filter((r) => r.query.includes("seasonYear:")).length, 1);

  // Airing options aliases releasing1, releasing2, upcoming into 1 request.
  const airing = await make().fetchAiringOptions();
  assert.equal(airing.shows[0].id, 501);
  assert.equal(airing.upcoming[0].id, 502);
  const airingCalls = requests.filter((r) => r.query.includes("releasing1:"));
  assert.equal(airingCalls.length, 1);
  assert.equal(airingCalls[0].options.auth, false);
  assert.deepEqual(plain(airingCalls[0].options.cacheTags), []);
});
