import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { loadCovers, loadRelease } from "./helpers/release.mjs";
import { loadKeyedCache } from "./helpers/keyed-cache.mjs";
import { memoryDeviceCache } from "./helpers/recommendation-cache.mjs";

// Same rule as src/data/profile-tier-shape.ts; columns pass through as an older backend would get them.
const PROFILE_TIER = { profileColumns: async (columns) => columns, profileTier: (row) => (row?.membership_tier === "plus" || row?.membership_tier === "founding") ? row.membership_tier : row?.is_premium ? "founding" : "free" };

function boards(db = null) {
  const source = ts.transpileModule(fs.readFileSync("src/data/explore-boards.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require: (name) => name === "./profile-tier" ? PROFILE_TIER : name === "./release" ? loadRelease() : name === "./covers" ? loadCovers() : name === "./auth" ? { db } : name === "./home-feed" ? {
      currentAnimeSeason: (date = new Date()) => ({ season: ["Winter", "Spring", "Summer", "Fall"][Math.floor(date.getMonth() / 3)], year: date.getFullYear() }),
    } : name === "./catalog-api" ? {} : {},
  });
  return exports;
}

test("season picker includes upcoming quarters across the year boundary", () => {
  const { currentUpcomingSeasons } = boards();
  const options = currentUpcomingSeasons(new Date("2026-09-27T12:00:00Z"), 3);

  assert.deepEqual(Array.from(options, (item) => `${item.season} ${item.year}`), [
    "Summer 2026", "Fall 2026", "Winter 2027", "Spring 2027",
  ]);
});

test("season dropdown options sort newest to oldest across years", () => {
  const { sortSeasonsNewestFirst } = boards();
  const seasons = [
    { season: "Summer", year: 2026 }, { season: "Spring", year: 2026 },
    { season: "Winter", year: 2027 }, { season: "Fall", year: 2025 },
    { season: "Fall", year: 2026 }, { season: "Winter", year: 2026 },
  ];

  assert.deepEqual(Array.from(sortSeasonsNewestFirst(seasons), (item) => `${item.season} ${item.year}`), [
    "Winter 2027", "Fall 2026", "Summer 2026", "Spring 2026", "Winter 2026", "Fall 2025",
  ]);
});

test("fetchChartAnime aliases both pages into one public request and persists across restarts", async () => {
  const disk = memoryDeviceCache();
  const requests = [];
  const make = () => {
    const source = ts.transpileModule(fs.readFileSync("src/data/explore-boards.ts", "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const exports = {};
    const keyed = loadKeyedCache(disk);
    vm.runInNewContext(source, {
      exports,
      Date,
      Promise,
      JSON,
      require: (name) => name === "./keyed-cache" ? keyed
        : name === "./anilist/client" ? {
          gql: async (query, variables, options) => {
            requests.push({ query, variables, options });
            return {
              p1: { media: [{ id: 1, title: "Show 1", cover: "c1" }] },
              p2: { media: [{ id: 2, title: "Show 2", cover: "c2" }] },
            };
          },
        }
        : name === "./anilist/media" ? { MEDIA_TASTE: "id", fuzzyToIso: () => null }
        : name === "./anilist/media-cache" ? { rememberMedia: (rows) => rows.map((row) => ({ id: row.id, title: row.title, cover: row.cover })) }
        : name === "./home-feed" ? { currentAnimeSeason: () => ({ season: "Fall", year: 2026 }) }
        : {},
    });
    return exports;
  };
  const first = await make().fetchChartAnime({ kind: "anime", sort: "Popular" });
  assert.deepEqual([...first.map((item) => item.id)], [1, 2]);
  assert.equal(requests.length, 1);
  assert.match(requests[0].query, /\bp1: Page\(page: 1/);
  assert.match(requests[0].query, /\bp2: Page\(page: 2/);
  assert.equal(requests[0].options.auth, false);
  assert.deepEqual([...requests[0].options.cacheTags], []);
  const second = await make().fetchChartAnime({ kind: "anime", sort: "Popular" });
  assert.deepEqual([...second.map((item) => item.id)], [1, 2]);
  assert.equal(requests.length, 1, "restarted app serves persisted chart with 0 extra requests");
});
