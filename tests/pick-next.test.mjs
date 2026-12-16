import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const taxonomy = loadModule("src/data/besto-type/taxonomy.ts");
const engine = loadModule("src/data/besto-type/engine.ts", { "./taxonomy": taxonomy });
const mediaWords = loadModule("src/data/media-words.ts");
const { pickPool, poolGenres, surprisePick, smartPicks } = loadModule("src/data/pick-next.ts", { "./besto-type/engine": engine, "./media-words": mediaWords });

let nextId = 0;
const title = (name, extra = {}) => ({
  id: ++nextId, title: name, subtitle: "", episodes: 12, watched: 0, score: null, community: 7, color: "#000", motif: "", description: "",
  season: "Spring", genres: [], tags: [], status: "planned", ...extra,
});
const ids = (list) => [...list].map((anime) => anime.id);

test("pickPool takes the watchlist only by default, and On hold when chosen", () => {
  const planned = title("Planned");
  const onHold = title("On hold", { status: "on_hold" });
  const watching = title("Watching", { status: "watching" });
  const completed = title("Completed", { status: "completed" });
  const noStatus = title("No status", { status: null });
  const library = [planned, onHold, watching, completed, noStatus];
  assert.deepEqual(ids(pickPool(library, "anime", [])), [planned.id]);
  assert.deepEqual(ids(pickPool(library, "anime", [], ["planned", "on_hold"])), [planned.id, onHold.id]);
  assert.deepEqual(ids(pickPool(library, "anime", [], ["on_hold"])), [onHold.id]);
  assert.deepEqual(ids(pickPool(library, "anime", [], [])), []);
});

test("pickPool leaves out unreleased titles and the other kind", () => {
  const out = title("Out");
  const unreleased = title("Soon", { unreleased: true });
  const manga = title("Manga", { kind: "manga" });
  const anime = title("Anime", { kind: "anime" });
  const library = [out, unreleased, manga, anime];
  assert.deepEqual(ids(pickPool(library, "anime", [])), [out.id, anime.id]);
  assert.deepEqual(ids(pickPool(library, "manga", [])), [manga.id]);
});

test("pickPool keeps titles carrying any of the chosen genres", () => {
  const action = title("Action", { genres: ["Action"] });
  const romance = title("Romance", { genres: ["Romance", "Drama"] });
  const comedy = title("Comedy", { genres: ["Comedy"] });
  const none = title("None", { genres: [] });
  const library = [action, romance, comedy, none];
  assert.deepEqual(ids(pickPool(library, "anime", ["Action", "Drama"])), [action.id, romance.id]);
  assert.deepEqual(ids(pickPool(library, "anime", ["Sports"])), []);
  assert.deepEqual(ids(pickPool(library, "anime", [])), [action.id, romance.id, comedy.id, none.id]);
});

test("poolGenres counts genres, most common first, then alphabetically", () => {
  const pool = [
    title("A", { genres: ["Drama", "Action"] }),
    title("B", { genres: ["Comedy", "Drama"] }),
    title("C", { genres: ["Action", "Drama", "Romance"] }),
    title("D", { genres: [] }),
  ];
  assert.deepEqual(JSON.parse(JSON.stringify(poolGenres(pool))), [
    { genre: "Drama", count: 3 },
    { genre: "Action", count: 2 },
    { genre: "Comedy", count: 1 },
    { genre: "Romance", count: 1 },
  ]);
  assert.deepEqual([...poolGenres([])], []);
});

test("surprisePick is deterministic with an injected random and empty for an empty pool", () => {
  const pool = [title("A"), title("B"), title("C")];
  assert.equal(surprisePick([], [], () => 0), null);
  assert.equal(surprisePick(pool, [], () => 0), pool[0]);
  assert.equal(surprisePick(pool, [], () => 0.5), pool[1]);
  assert.equal(surprisePick(pool, [], () => 0.99), pool[2]);
  // A random source that reaches 1 still picks from the pool.
  assert.equal(surprisePick(pool, [], () => 1), pool[2]);
});

test("surprisePick avoids recent picks until every title has had a turn", () => {
  const pool = [title("A"), title("B"), title("C")];
  const [a, b, c] = pool;
  assert.equal(surprisePick(pool, [a.id], () => 0), b);
  assert.equal(surprisePick(pool, [a.id, b.id], () => 0), c);
  assert.equal(surprisePick(pool, [a.id, b.id], () => 0.99), c);
  // Recent ids no longer in the pool do not matter.
  assert.equal(surprisePick(pool, [999], () => 0), a);
  // Everything had a turn: start over, but not with the one just shown (newest last).
  for (const random of [0, 0.4, 0.6, 0.99]) {
    const pick = surprisePick(pool, [a.id, b.id, c.id], () => random);
    assert.notEqual(pick, c, `random ${random}`);
  }
  assert.equal(surprisePick(pool, [b.id, c.id, a.id], () => 0), b);
  // Picking in a loop goes round the whole pool first, and never repeats the previous pick.
  const recent = [];
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let round = 0; round < 30; round++) {
    const pick = surprisePick(pool, recent, random);
    if (round < pool.length) assert.ok(!recent.includes(pick.id), `round ${round} repeats before every title had a turn`);
    if (recent.length) assert.notEqual(pick.id, recent[recent.length - 1], `round ${round}`);
    recent.push(pick.id);
  }
});

test("surprisePick with a single title gives it every time", () => {
  const only = title("Only");
  assert.equal(surprisePick([only], [only.id], () => 0.5), only);
  assert.equal(surprisePick([only], [], () => 0.5), only);
});

test("smartPicks puts titles the member's taste vouches for ahead of community-only ones", () => {
  // Twenty rated action shows, each scored a point above AniList: enough for a prediction.
  const library = Array.from({ length: 20 }, (_, index) => title(`Rated ${index}`, { status: "completed", score: 8, community: 7, genres: ["Action"] }));
  const predicted = title("Action pick", { genres: ["Action"], community: 7 });
  const communityHigh = title("Romance pick", { genres: ["Romance"], community: 8.4 });
  const communityLow = title("Slice pick", { genres: ["Slice of Life"], community: 6 });
  const unknown = title("No score", { genres: ["Mystery"], community: 0 });
  const pool = [unknown, communityLow, communityHigh, predicted];
  const picks = smartPicks(pool, [...library, ...pool]);
  assert.deepEqual([...picks].map((pick) => pick.anime.id), [predicted.id, communityHigh.id, communityLow.id, unknown.id]);
  const [first, second, third, fourth] = picks;
  assert.equal(first.predicted, 8);
  assert.equal(first.fit, 8);
  assert.equal(second.predicted, null);
  assert.ok(Math.abs(second.fit - 7.9) < 1e-9, `fallback ${second.fit}`);
  assert.ok(Math.abs(third.fit - 5.5) < 1e-9, `fallback ${third.fit}`);
  // No community score either: a neutral 5.
  assert.equal(fourth.predicted, null);
  assert.equal(fourth.fit, 5);
});

test("smartPicks without enough ratings falls back to community - 0.5, ties by popularity then id", () => {
  const a = title("A", { community: 8, popularity: 100 });
  const b = title("B", { community: 8, popularity: 5000 });
  const c = title("C", { community: 8 });
  const d = title("D", { community: 8 });
  const e = title("E", { community: 9 });
  const picks = smartPicks([a, b, c, d, e], []);
  assert.deepEqual([...picks].map((pick) => pick.anime.id), [e.id, b.id, a.id, c.id, d.id]);
  assert.ok(picks.every((pick) => pick.predicted === null));
  assert.equal(picks[0].fit, 8.5);
  assert.equal(picks[1].fit, 7.5);
  assert.deepEqual([...smartPicks([], [])], []);
});
