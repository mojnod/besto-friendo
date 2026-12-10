import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const compile = (file) => ts.transpileModule(fs.readFileSync(file, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const zenbu = {};
vm.runInNewContext(compile("src/data/zenbu-import.ts"), {
  exports: zenbu,
  Math, Map, Set, Number, Object, Array, JSON, String, Promise, Error, setTimeout, clearTimeout,
  require: () => ({ LIST_WRITE: ["library"] }),
});

const SAMPLE_CSV = `\uFEFFmal_id,title,title_english,type,total_episodes,status,score,watched_episodes,favorite,started_at,completed_at,completed_rewatches,updated_at
1,Cowboy Bebop,Cowboy Bebop,Show,26,completed,9,26,false,,2026-10-13T23:56:03.776015+00:00,0,2026-10-13T23:56:03.776015+00:00
20,Naruto,Naruto,Show,220,completed,8.5,220,false,,2026-07-06T07:34:29.151+00:00,0,2026-07-06T07:34:54.11+00:00
30,Shinseiki Evangelion,Neon Genesis Evangelion,Show,26,completed,8.75,26,false,,2026-10-13T23:56:02.333531+00:00,0,2026-10-13T23:56:02.333531+00:00
164,Mononoke Hime,Princess Mononoke,Movie,1,completed,10,1,true,2026-10-11T05:54:00.854709+00:00,2026-10-11T05:54:28.647902+00:00,2,2026-11-07T13:24:03.57562+00:00
19815,No Game No Life,"No Game, No Life",Show,12,planned,,0,false,,,0,2026-10-14T19:21:23.037902+00:00
51553,Tongari Boushi no Atelier,Witch Hat Atelier,Show,13,on_hold,7.5,7,false,2026-07-07T16:13:49.393+00:00,,0,2026-10-21T04:44:36.544232+00:00
52807,One Punch Man 3,One-Punch Man Season 3,Show,12,dropped,6.75,5,false,,,0,2026-10-11T20:40:36.912+00:00
`;

test("parseZenbuCsv preserves decimal ratings, quoted titles, dates, rewatches, and favourites", () => {
  const result = zenbu.parseZenbuCsv(SAMPLE_CSV);
  assert.equal(result.entries.length, 7);
  assert.equal(result.stats.rated, 6);
  assert.equal(result.stats.decimalRated, 4);
  assert.equal(result.stats.favorites, 1);

  const byId = new Map(result.entries.map((entry) => [entry.malId, entry]));
  assert.equal(byId.get(20).scoreRaw, 85);
  assert.equal(byId.get(30).scoreRaw, 88);
  assert.equal(byId.get(52807).scoreRaw, 68);
  assert.equal(byId.get(52807).status, "DROPPED");
  assert.equal(byId.get(51553).status, "PAUSED");
  assert.equal(byId.get(19815).title, "No Game, No Life");
  assert.equal(byId.get(19815).scoreRaw, null);
  assert.equal(byId.get(164).favorite, true);
  assert.equal(byId.get(164).repeat, 2);
  assert.deepEqual({ ...byId.get(164).startedAt }, { year: 2026, month: 10, day: 11 });
  assert.deepEqual({ ...byId.get(164).completedAt }, { year: 2026, month: 10, day: 11 });
});

test("parseZenbuCsv rejects CSVs missing mal_id", () => {
  assert.throws(() => zenbu.parseZenbuCsv("title,score\nCowboy Bebop,9\n"), /mal_id/);
});

test("importZenbuEntries resolves MAL IDs, respects overwrite/favourites, and falls back on batch failure", async () => {
  const { entries } = zenbu.parseZenbuCsv(SAMPLE_CSV);
  const savedBatches = [];
  const favCalls = [];
  let failOnce = true;

  const result = await zenbu.importZenbuEntries({
    entries,
    overwriteExisting: false,
    importFavorites: true,
    existingMediaIds: new Set([1001]),
    existingFavouriteIds: new Set(),
    deps: {
      resolveMalIds: async (ids) => {
        const map = new Map();
        for (const id of ids) if (id !== 52807) map.set(id, 1000 + id);
        return map;
      },
      saveBatch: async (items) => {
        if (failOnce && items.length > 1) {
          failOnce = false;
          throw new Error("Simulated batch failure");
        }
        savedBatches.push(items.map((item) => item.mediaId));
      },
      toggleFavourites: async (items) => {
        favCalls.push(items.map((item) => item.mediaId));
      },
      wait: async () => undefined,
    },
  });

  assert.equal(result.skipped, 1, "Cowboy Bebop (1001) skipped because overwriteExisting=false");
  assert.equal(result.unmatched.length, 1, "52807 was not matched on AniList");
  assert.equal(result.imported, 5);
  assert.equal(result.favouritesAdded, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(favCalls)), [[1164]]);
  assert.equal(savedBatches.length, 5, "fallback saved each entry individually");
});
