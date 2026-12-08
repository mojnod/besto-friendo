import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers/chart-mocks.mjs";

const sheet = loadModule("src/components/diary-entry-sheet.tsx", { "../data/rating-buckets": loadModule("src/data/rating-buckets.ts") });
const card = (activities) => ({ id: "2026-10-28:1", animeId: 1, title: "Show", cover: null, day: "2026-10-28", at: "2026-10-28T10:00:00Z", activities });

test("diary options delete episodes per watch and ratings together, and send watch dates to Quick Log", () => {
  const options = sheet.diaryOptions(card([
    { id: "1:event-1", kind: "rated", label: "Rated", to: 8, at: "" },
    { id: "1:event-2", kind: "rating", label: "Changed rating", from: 8, to: 8.25, at: "" },
    { id: "1:watch-3", kind: "episode", label: "Rewatched episodes 1–3", to: 3, sessionSequence: 2, rewatch: true, at: "" },
    { id: "1:session-a-completed", kind: "completed", label: "Completed", at: "" },
  ]));
  const plain = JSON.parse(JSON.stringify(options));
  assert.deepEqual(plain.map((option) => option.label), ["Ratings", "Rewatched episodes 1–3", "Completed"]);
  assert.deepEqual(plain[0].deletion, { ratings: true, episodes: false });
  assert.equal(plain[0].detail, "8.25");
  assert.equal(plain[0].noun, "these ratings");
  assert.deepEqual(plain[1].deletion, { ratings: false, episodes: true, sessionSequence: 2 });
  assert.equal(plain[2].deletion, undefined);
  assert.equal(plain[2].editDates, true);
});

test("a single rating is named as one", () => {
  const [only] = sheet.diaryOptions(card([{ id: "1:event-1", kind: "rated", label: "Rated", to: 7.5, at: "" }]));
  assert.equal(only.label, "Rated");
  assert.equal(only.noun, "this rating");
});
