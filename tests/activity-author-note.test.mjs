import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "./helpers/chart-mocks.mjs";

const { mapActivity } = loadModule("src/data/anilist/activity.ts", {
  "./client": { gql: async () => ({}), mutate: async () => ({}) },
  "./media": { MEDIA_CARD: "id" },
  "./media-cache": { rememberMedia: (rows) => rows.map((row) => ({ id: row.id, title: row.title })) },
});

const listRow = (replies, replyCount = replies.length) => ({
  id: 10, type: "ANIME_LIST", status: "rewatched episode", progress: "1 - 3", createdAt: 1_700_000_000, likeCount: 114, replyCount,
  user: { id: 7, name: "OblivionTBH" }, media: { id: 113415, title: "JUJUTSU KAISEN" }, replies,
});

test("the author's own first reply becomes part of the post and leaves the reply count", () => {
  const post = mapActivity(listRow([{ id: 1, text: "Rewatching before season 3!", createdAt: 1_700_000_100, user: { id: 7 } }, { id: 2, text: "same", createdAt: 1_700_000_200, user: { id: 9 } }]));
  assert.equal(post.authorNote.id, "1");
  assert.equal(post.authorNote.text, "Rewatching before season 3!");
  assert.equal(post.replyCount, 1);
});

test("a first reply from someone else, or an empty one, stays a reply", () => {
  const other = mapActivity(listRow([{ id: 1, text: "nice", createdAt: 1_700_000_100, user: { id: 9 } }, { id: 2, text: "thanks", createdAt: 1_700_000_200, user: { id: 7 } }]));
  assert.equal(other.authorNote ?? null, null);
  assert.equal(other.replyCount, 2);
  const blank = mapActivity(listRow([{ id: 1, text: "   ", createdAt: 1_700_000_100, user: { id: 7 } }]));
  assert.equal(blank.authorNote ?? null, null);
  assert.equal(blank.replyCount, 1);
});

test("a post without replies has no note", () => {
  const post = mapActivity(listRow([], 0));
  assert.equal(post.authorNote ?? null, null);
  assert.equal(post.replyCount, 0);
  const text = mapActivity({ id: 11, type: "TEXT", text: "hello", createdAt: 1_700_000_000, likeCount: 0, replyCount: 0, user: { id: 7, name: "a" } });
  assert.equal(text.authorNote ?? null, null);
});
