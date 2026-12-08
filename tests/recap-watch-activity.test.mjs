import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const extras = loadModule("src/data/recap-extras.ts");
const { watchActivityInPeriod } = loadModule("src/data/recap-watch-activity.ts", { "./recap-extras": extras });
const plain = (value) => JSON.parse(JSON.stringify(value));
const row = (mal_id, changes = {}) => ({ mal_id, status: "completed", score: 8, watched_episodes: 12,
  started_at: "2026-03-01T00:00:00Z", completed_at: "2026-03-20T00:00:00Z", ...changes });
const log = (mal_id, changes = {}) => ({ mal_id, watched_at: "2026-09-10T12:00:00Z", episode_from: 1,
  episode_number: 12, activity_type: "episode", watch_session_seq: 1, ...changes });
const session = (entry, seq = 1) => ({ ...entry, seq, dropped_at: null });
const run = (changes = {}) => watchActivityInPeriod({ library: [], sessions: [], logs: [],
  periodStart: "2026-01-01T00:00:00Z", periodEnd: "2027-01-01T00:00:00Z", timeZone: "UTC",
  now: Date.parse("2028-01-01T12:00:00Z"), ...changes });
const count = (activity) => activity.episodes.reduce((sum, entry) => sum + extras.episodesInRow(entry), 0);

test("adding old anime now does not count its generated episode logs or rating as current watching", () => {
  const old = row(1, { started_at: "2021-03-01T00:00:00Z", completed_at: "2021-03-20T00:00:00Z" });
  const found = run({ library: [old], sessions: [session(row(1))], logs: [log(1)] });
  assert.equal(count(found), 0);
  assert.deepEqual(plain(found.events), []);
  assert.deepEqual(plain(found.rated), []);
  assert.deepEqual(plain(found.titleIds), []);
  assert.equal(found.episodeLogs, 0);
  const historical = run({ library: [old], logs: [], periodStart: "2021-01-01T00:00:00Z", periodEnd: "2022-01-01T00:00:00Z" });
  assert.equal(count(historical), 12);
  assert.equal(historical.rated[0].score, 8);
  assert.deepEqual(Array.from(historical.events, (event) => event.event_type), ["started_watching", "completed"]);
});

test("a score without any watch dates or episode history does not establish a watch", () => {
  const found = run({ library: [row(1, { started_at: null, completed_at: null })] });
  assert.equal(count(found), 0);
  assert.equal(found.rated.length, 0);
  assert.equal(found.titleIds.length, 0);
});

test("valid ranged logs retain daily detail and do not also generate estimated episodes", () => {
  const entry = row(1);
  const input = { library: [entry], sessions: [session(entry)], logs: [log(1, { watched_at: "2026-03-20T23:00:00Z", episode_number: 3 })] };
  const before = JSON.stringify(input);
  const found = run(input);
  assert.equal(count(found), 3);
  assert.equal(found.episodeLogs, 1);
  assert.equal(found.events.filter((event) => event.event_type === "completed").length, 1);
  assert.equal(found.episodes[0].estimated, undefined);
  assert.equal(JSON.stringify(input), before, "normalization must not mutate library/session input");
});

test("historical first watches do not hide a genuine current rewatch or duplicate its score", () => {
  const old = row(1, { started_at: "2021-03-01T00:00:00Z", completed_at: "2021-03-20T00:00:00Z" });
  const current = row(1, { started_at: "2026-09-01T00:00:00Z", completed_at: "2026-09-10T00:00:00Z" });
  const found = run({ library: [current], sessions: [session(old), session(current, 2)],
    logs: [log(1), log(1, { watch_session_seq: 2, episode_number: 4 })] });
  assert.equal(count(found), 4);
  assert.equal(found.rewatches, 1);
  assert.equal(found.episodeLogs, 1);
  assert.equal(found.rated.length, 1);
  assert.equal(found.events.filter((event) => event.event_type === "completed").length, 1);
});

test("a legacy rewatch log can match the dated rewatch when its stamp predates session support", () => {
  const old = row(1, { started_at: "2021-03-01T00:00:00Z", completed_at: "2021-03-20T00:00:00Z" });
  const current = row(1, { started_at: "2026-09-01T00:00:00Z", completed_at: "2026-09-10T00:00:00Z" });
  for (const stamp of [null, 1]) {
    const found = run({ library: [current], sessions: [session(old), session(current, 2)],
      logs: [log(1, { activity_type: "rewatch", watch_session_seq: stamp, episode_number: 4 })] });
    assert.equal(count(found), 4);
    assert.equal(found.rewatches, 1);
  }
});

test("explicit legacy rewatch activity still counts when no second session was recorded", () => {
  const found = run({ library: [row(1)], logs: [log(1, { watched_at: "2026-03-20T12:00:00Z", activity_type: "rewatch" })] });
  assert.equal(found.rewatches, 1);
  assert.equal(found.episodeLogs, 1);
});

test("ambiguous unstamped logs do not get assigned to one of several overlapping sessions", () => {
  const entry = row(1);
  const found = run({ library: [entry], sessions: [session(entry), session(entry, 2)],
    logs: [log(1, { watched_at: "2026-03-20T12:00:00Z", watch_session_seq: null })] });
  assert.equal(found.episodeLogs, 0);
});

test("an edited earlier season excludes log timestamps from a later season of the same year", () => {
  const found = run({ library: [row(1)], logs: [log(1)],
    periodStart: "2026-07-01T00:00:00Z", periodEnd: "2026-10-01T00:00:00Z" });
  assert.equal(count(found), 0);
  assert.equal(found.rated.length, 0);
});

test("dates spanning years allocate episodes to both years, including the year before the finish", () => {
  const entry = row(1, { watched_episodes: 24, started_at: "2025-12-27T00:00:00Z", completed_at: "2026-01-06T00:00:00Z" });
  const previous = run({ library: [entry], periodStart: "2025-01-01T00:00:00Z", periodEnd: "2026-01-01T00:00:00Z" });
  const current = run({ library: [entry] });
  assert.equal(count(previous), 11);
  assert.equal(count(current), 13);
  assert.equal(previous.events.filter((event) => event.event_type === "completed").length, 0);
  assert.equal(current.events.filter((event) => event.event_type === "completed").length, 1);
});

test("a long watch spanning an entire period contributes despite neither endpoint being inside it", () => {
  const entry = row(1, { watched_episodes: 100, started_at: "2024-01-01T00:00:00Z", completed_at: "2027-01-01T00:00:00Z" });
  const found = run({ library: [entry] });
  assert.ok(count(found) > 0 && count(found) < 100);
  assert.equal(found.titleIds.length, 1);
  assert.equal(found.events.length, 0);
});

test("rounding never invents an episode for every year of a long one-episode watch", () => {
  const entry = row(1, { watched_episodes: 1, started_at: "2023-01-01T00:00:00Z", completed_at: "2026-12-31T00:00:00Z" });
  const total = [2023, 2024, 2025, 2026].reduce((sum, year) => sum + count(run({ library: [entry],
    periodStart: `${year}-01-01T00:00:00Z`, periodEnd: `${year + 1}-01-01T00:00:00Z` })), 0);
  assert.equal(total, 1);
});

test("monthly estimates conserve episodes and do not invent diary days or streaks", () => {
  const entry = row(1, { watched_episodes: 59, started_at: "2026-01-01T00:00:00Z", completed_at: "2026-02-28T00:00:00Z" });
  const found = run({ library: [entry] });
  assert.deepEqual(Array.from(found.episodes, (episode) => [episode.watched_at.slice(0, 7), extras.episodesInRow(episode)]), [["2026-01", 31], ["2026-02", 28]]);
  const computed = extras.computeRecapExtras({ year: 2026, timeZone: "UTC", episodes: found.episodes, events: found.events,
    titles: new Map([[1, { mal_id: 1, title: "Show", cover: null, minutes: 24, type: "TV", year: 2026 }]]), reviews: 0, rewatches: 0 });
  assert.equal(computed.episodes, 59);
  assert.equal(computed.minutes, 59 * 24);
  assert.equal(computed.longestStreak, 0);
  assert.equal(computed.busiestDay, null);
  assert.equal(computed.activityByDay.length, 0);
});

test("a watch still in progress adds no estimated episodes, so a years-long show is not in every season", () => {
  const ongoing = row(1, { status: "watching", started_at: "2015-01-01T00:00:00Z", completed_at: null, watched_episodes: 1100 });
  const found = run({ library: [ongoing], now: Date.parse("2026-03-10T12:00:00Z") });
  assert.equal(count(found), 0);
  assert.equal(found.titleIds.length, 0);
  // Its logged episodes and its start date still count.
  const logged = run({ library: [ongoing], logs: [log(1, { watched_at: "2026-02-10T12:00:00Z", episode_from: 1099, episode_number: 1100 })], now: Date.parse("2026-03-10T12:00:00Z") });
  assert.equal(count(logged), 2);
  const started = run({ library: [row(1, { status: "watching", completed_at: null, watched_episodes: 5 })], now: Date.parse("2026-03-10T12:00:00Z") });
  assert.equal(count(started), 0);
  assert.deepEqual(Array.from(started.events, (event) => event.event_type), ["started_watching"]);
});

test("a completed title with only an old start does not get stretched through today", () => {
  const found = run({ library: [row(1, { started_at: "2021-03-01T00:00:00Z", completed_at: null })] });
  assert.equal(count(found), 0);
  assert.equal(found.rated.length, 0);
});

test("paused and dropped watches stop at their recorded endpoint", () => {
  for (const [status, endpoint] of [["paused", "paused_at"], ["dropped", "dropped_at"]]) {
    const entry = row(1, { status, completed_at: null, started_at: "2021-03-01T00:00:00Z" });
    const found = run({ library: [entry], sessions: [{ ...session(entry), [endpoint]: "2021-03-20T00:00:00Z" }] });
    assert.equal(count(found), 0);
  }
});

test("finish-only dates, zero progress, planned titles, and invalid date pairs are handled conservatively", () => {
  assert.equal(count(run({ library: [row(1, { started_at: null })] })), 12);
  assert.equal(count(run({ library: [row(1, { watched_episodes: 0, score: 0 })] })), 1);
  assert.equal(run({ library: [row(1, { score: 0 })] }).rated.length, 0);
  assert.equal(count(run({ library: [row(1, { status: "watching", completed_at: null, watched_episodes: 0 })] })), 0);
  assert.equal(count(run({ library: [row(1, { status: "plan" })], logs: [log(1)] })), 0);
  assert.equal(count(run({ library: [row(1, { started_at: "2027-01-01T00:00:00Z" })] })), 0);
});

test("edited calendar dates stay on January 1 in a western timezone, with an exclusive period end", () => {
  const found = run({ timeZone: "America/Los_Angeles", periodStart: "2026-01-01T08:00:00Z", periodEnd: "2027-01-01T08:00:00Z",
    library: [row(1, { started_at: "2026-01-01T00:00:00Z", completed_at: "2026-01-01T00:00:00Z" }),
      row(2, { started_at: "2027-01-01T00:00:00Z", completed_at: "2027-01-01T00:00:00Z" })] });
  assert.deepEqual(plain(found.titleIds), [1]);
  assert.equal(count(found), 12);
  assert.equal(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(found.events[0].created_at)), "2026-01-01");
});

test("live timestamps respect local year boundaries even in UTC+14", () => {
  const found = run({ timeZone: "Pacific/Kiritimati", periodStart: "2025-12-31T10:00:00Z", periodEnd: "2026-12-31T10:00:00Z",
    library: [row(1, { started_at: "2025-12-31T10:30:00Z", completed_at: "2025-12-31T11:00:00Z" })] });
  assert.equal(count(found), 12);
  for (const event of found.events) assert.equal(new Intl.DateTimeFormat("en-CA", { timeZone: "Pacific/Kiritimati" }).format(new Date(event.created_at)), "2026-01-01");
});

test("a cancelled rewatch's logs do not count when its sequence is reused by a backdated new watch", () => {
  const entry = row(1, { status: "watching", started_at: "2026-09-01T00:00:00Z", completed_at: null, watched_episodes: 0 });
  const found = run({ library: [entry], sessions: [session(row(1)), { ...session(entry, 2), created_at: "2026-10-19T12:00:00Z" }],
    logs: [log(1, { watch_session_seq: 2, created_at: "2026-10-18T12:00:00Z" })] });
  assert.equal(found.episodeLogs, 0);
  assert.equal(count(found), 12, "only the original watch's estimate remains");
});

test("progress caught up on when a title was added is spread from its earlier start date, not put on that day", () => {
  // Added to the list in September as "on episode 112", with a start date in March, then watched one episode a day.
  const entry = row(20, { status: "watching", started_at: "2026-03-25T00:00:00Z", completed_at: null, watched_episodes: 114 });
  const sessions = [{ ...session(entry), created_at: "2026-09-18T23:30:00Z" }];
  const logs = [log(20, { watched_at: "2026-09-18T23:30:00Z", episode_from: 1, episode_number: 112 }),
    log(20, { watched_at: "2026-09-20T12:00:00Z", episode_from: null, episode_number: 113 }),
    log(20, { watched_at: "2026-09-21T12:00:00Z", episode_from: null, episode_number: 114 })];
  const found = run({ library: [entry], sessions, logs });
  assert.equal(count(found), 114);
  const estimated = found.episodes.filter((episode) => episode.estimated);
  assert.equal(estimated.reduce((sum, episode) => sum + extras.episodesInRow(episode), 0), 112);
  assert.equal(estimated[0].watched_at.slice(0, 7), "2026-03");
  assert.equal(found.episodeLogs, 2);
  // A spring recap gets its share of the catch-up.
  const spring = run({ library: [entry], sessions, logs, periodStart: "2026-04-01T00:00:00Z", periodEnd: "2026-07-01T00:00:00Z" });
  assert.ok(count(spring) > 40 && count(spring) < 70);
  // Without an earlier start date, the same row stays a real day of watching.
  const sameDay = { ...entry, started_at: "2026-09-18T00:00:00Z" };
  const binge = run({ library: [sameDay], sessions: [{ ...sessions[0], ...sameDay }], logs, now: Date.parse("2026-10-01T12:00:00Z") });
  assert.equal(binge.episodes.filter((episode) => episode.estimated).length, 0);
});

test("a finished show with no start date was marked Completed after the fact: left out and listed for dates", () => {
  const finished = (mal_id, completed_at, created_at, changes = {}) => {
    const entry = row(mal_id, { started_at: null, completed_at, ...changes });
    return { entry, session: { ...session(entry), created_at } };
  };
  const titles = [
    finished(1, "2026-10-07T12:55:00Z", "2026-10-07T12:54:30Z"), // added already finished
    finished(2, "2026-09-12T21:47:00Z", "2026-06-11T00:19:00Z"), // an old show ticked off months after adding it
    finished(3, "2026-07-06T16:11:00Z", "2026-06-10T17:35:00Z", { watched_episodes: 64 }),
    finished(4, "2026-09-29T21:14:00Z", "2026-08-18T02:53:00Z", { watched_episodes: 1 }), // a film marked on its own
    finished(5, "2026-06-08T00:00:00Z", "2026-09-15T23:23:00Z"), // a typed finish date
  ];
  const found = run({ library: titles.map((title) => title.entry), sessions: titles.map((title) => title.session), now: Date.parse("2026-10-28T12:00:00Z") });
  assert.deepEqual(Array.from(found.undated, (entry) => entry.mal_id).sort(), [1, 2, 3]);
  assert.equal(found.undated.find((entry) => entry.mal_id === 2).added_at, "2026-09-12T21:47:00Z");
  assert.deepEqual(Array.from(found.titleIds).sort(), [4, 5]);
  assert.equal(count(found), 13);
  assert.equal(found.rated.length, 2);
  // A period the finish is not in does not list it; a start date makes it count again.
  assert.equal(run({ library: [titles[1].entry], sessions: [titles[1].session], periodStart: "2025-01-01T00:00:00Z", periodEnd: "2026-01-01T00:00:00Z" }).undated.length, 0);
  const dated = { ...titles[1].entry, started_at: "2026-09-01T00:00:00Z", completed_at: "2026-09-12T00:00:00Z" };
  const counted = run({ library: [dated], sessions: [{ ...titles[1].session, ...dated }], now: Date.parse("2026-10-28T12:00:00Z") });
  assert.equal(counted.undated.length, 0);
  assert.equal(counted.titleIds.length, 1);
});

test("films marked within minutes of another title, and finishes with no date, are filled in too", () => {
  const film = row(1, { started_at: null, completed_at: null, watched_episodes: 1 });
  const show = row(2, { started_at: null, completed_at: null, watched_episodes: 11 });
  const sessions = [{ ...session(film), created_at: "2026-08-13T22:10:00Z" }, { ...session(show), created_at: "2026-06-11T03:26:00Z" }];
  const logs = [log(1, { watched_at: "2026-10-11T10:30:00Z", episode_from: null, episode_number: 1 }), log(2, { watched_at: "2026-10-11T10:31:00Z", episode_from: 1, episode_number: 11 })];
  const found = run({ library: [film, show], sessions, logs, now: Date.parse("2026-10-28T12:00:00Z") });
  assert.deepEqual(Array.from(found.undated, (entry) => [entry.mal_id, entry.added_at]).sort(), [[1, "2026-10-11T10:30:00Z"], [2, "2026-10-11T10:31:00Z"]]);
  assert.equal(count(found), 0);
  // On its own, the film's logged episode is a film watched that day.
  const alone = run({ library: [film], sessions: [sessions[0]], logs: [logs[0]], now: Date.parse("2026-10-28T12:00:00Z") });
  assert.equal(alone.undated.length, 0);
  assert.equal(count(alone), 1);
});

test("earlier watches marked Completed in passing are left out without being listed; only the current watch is listed", () => {
  const current = row(1, { started_at: "2026-10-11T05:54:00Z", completed_at: "2026-10-11T05:54:28Z", watched_episodes: 1 });
  const sessions = [
    { ...session(row(1, { started_at: null, completed_at: "2026-10-04T07:36:56Z", watched_episodes: 1 })), created_at: "2026-10-04T07:36:55Z" },
    { ...session(row(1, { started_at: "2026-10-11T05:49:32Z", completed_at: "2026-10-11T05:49:43Z", watched_episodes: 1 }), 2), created_at: "2026-10-11T05:49:32Z" },
    { ...session(current, 3), created_at: "2026-10-11T05:54:00Z" },
  ];
  const found = run({ library: [current], sessions, now: Date.parse("2026-10-28T12:00:00Z") });
  assert.deepEqual(Array.from(found.undated, (entry) => entry.mal_id), [1]);
  assert.equal(found.titleIds.length, 0);
  assert.equal(found.rewatches, 0);
});

test("a start stamped minutes before the finish is the same status change, so the show still asks for dates", () => {
  const entry = row(1, { started_at: "2026-09-16T01:07:39Z", completed_at: "2026-09-16T01:07:41Z" });
  const found = run({ library: [entry], sessions: [{ ...session(entry), created_at: "2026-09-10T10:00:00Z" }], now: Date.parse("2026-10-28T12:00:00Z") });
  assert.deepEqual(Array.from(found.undated, (watch) => watch.mal_id), [1]);
  assert.equal(found.finishes.length, 0);
  // A typed start, or a live one days earlier, is a real start.
  for (const started_at of ["2026-09-16T00:00:00Z", "2026-09-12T20:00:00Z"]) {
    const dated = { ...entry, started_at };
    assert.equal(run({ library: [dated], sessions: [{ ...session(dated), created_at: "2026-09-10T10:00:00Z" }], now: Date.parse("2026-10-28T12:00:00Z") }).undated.length, 0);
  }
});

test("a dated watch's episodes are also spread by day for the timeline, adding up to the monthly estimates", () => {
  const entry = row(1, { watched_episodes: 59, started_at: "2026-01-20T00:00:00Z", completed_at: "2026-02-08T00:00:00Z" });
  const found = run({ library: [entry] });
  assert.equal(found.estimatedDays[0].date, "2026-01-20");
  assert.equal(found.estimatedDays.at(-1).date, "2026-02-08");
  assert.equal(found.estimatedDays.reduce((sum, day) => sum + day.episodes, 0), 59);
  const january = found.estimatedDays.filter((day) => day.date < "2026-02").reduce((sum, day) => sum + day.episodes, 0);
  assert.equal(january, extras.episodesInRow(found.episodes.find((episode) => episode.watched_at.startsWith("2026-01"))));
  // Logged episodes stay out of it.
  assert.equal(run({ library: [row(1)], sessions: [session(row(1))], logs: [log(1, { watched_at: "2026-03-20T12:00:00Z", episode_number: 3 })] }).estimatedDays.length, 0);
});
