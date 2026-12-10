import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(fs.readFileSync("src/data/airing-schedule.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const sandbox = {
  exports: {}, Map, Set, Date, Number, Math, Promise, String, Array, Object, Boolean,
  require: (name) => name === "./covers" ? { pickCover: (row) => row.cover_image_cdn || row.cover_image || null }
    : name === "./keyed-cache" ? { createKeyedCache: () => ({}) }
    : name === "./anilist/media" ? { mediaToAnime: (media) => ({ id: media.id, title: media.title, episodes: media.episodes, popularity: media.popularity }) }
    : { db: null },
};
vm.runInNewContext(source, sandbox);
const { buildSchedule, groupByLocalDay, localDayTime, localTime } = sandbox.exports;
const plain = (value) => JSON.parse(JSON.stringify(value));

// Local noon today, so the days below do not depend on the machine's time zone.
const now = new Date(); now.setHours(12, 0, 0, 0);
const at = (days, hour, minute = 0) => { const d = new Date(now); d.setDate(d.getDate() + days); d.setHours(hour, minute, 0, 0); return d.toISOString(); };
const row = (id, nextAt, extra = {}) => ({ mal_id: id, title: `Show ${id}`, episodes: 12, next_episode_at: nextAt, ...extra });
const catalogFor = (ids, extra = {}) => new Map(ids.map((id) => [id, { mal_id: id, episodes_out: 4, ...extra }]));

test("broadcast times localize once, including each side of daylight-saving changes", () => {
  const previous = process.env.TZ;
  try {
    for (const [zone, before, after] of [
      ["Asia/Shanghai", 22, 22], ["Asia/Tokyo", 23, 23],
      ["America/Los_Angeles", 7, 6], ["America/New_York", 10, 9], ["Europe/London", 15, 14],
    ]) {
      process.env.TZ = zone;
      for (const [at, hour] of [["2026-10-16T14:00:00Z", before], ["2026-11-06T14:00:00Z", after]]) {
        const expected = new Date(2026, 9, 16, hour).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
        assert.equal(localTime(at), expected, `${zone} at ${at}`);
      }
    }
  } finally {
    if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous;
  }
});

test("the day and time wording", () => {
  assert.match(localDayTime(at(0, 21, 30), now.getTime()), /^Today .*\d/);
  assert.match(localDayTime(at(1, 21, 30), now.getTime()), /^Tomorrow .*\d/);
  assert.match(localDayTime(at(3, 21, 30), now.getTime()), /^[A-Z][a-z]{2} .*\d/);
  assert.equal(localDayTime(null), "");
  assert.equal(localDayTime("not a date"), "");
});

test("today keeps the episodes that already aired, marked as aired", () => {
  const media = (id) => ({ id, title: `Show ${id}`, episodes: 12, popularity: 100, isAdult: false });
  // Its own clock: the time-zone test above can leave the process in another zone than the one `now` was made in.
  const noon = new Date(); noon.setHours(12, 0, 0, 0);
  const slot = (id, days, hour) => { const d = new Date(noon); d.setDate(d.getDate() + days); d.setHours(hour); return { airingAt: Math.floor(d.getTime() / 1000), episode: 3, media: media(id) }; };
  const entries = plain(buildSchedule([slot(1, -1, 20), slot(2, 0, 8), slot(3, 0, 20)], noon.getTime()));
  assert.deepEqual(entries.map((entry) => [entry.id, Boolean(entry.aired)]), [[2, true], [3, false]]);
});
