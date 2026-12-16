import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "./helpers/chart-mocks.mjs";

const mapUser = (row) => ({ id: String(row?.id ?? ""), name: row?.name ?? "", avatar: row?.avatar?.medium ?? null });

function load(response) {
  const calls = [];
  const forum = loadModule("src/data/anilist/forum.ts", {
    "./client": { gql: async (query, variables, options) => { calls.push({ query, variables, options }); return response; } },
    "./activity": { mapUser },
  });
  return { forum, calls };
}

const thread = (id, extra = {}) => ({ id, title: `Thread ${id}`, body: "", replyCount: 2, viewCount: 10, createdAt: 1_700_000_000, repliedAt: 1_700_000_500, user: { id: 9, name: "Op" }, replyUser: { id: 8, name: "Replier" }, categories: [{ name: "Anime" }], ...extra });

test("signed in, one request brings the title's threads and the people you follow", async () => {
  const { forum, calls } = load({
    threads: { pageInfo: { hasNextPage: true }, threads: [thread(1), null, thread(2)] },
    following: { mediaList: [
      { status: "CURRENT", progress: 5, score: 87, user: { id: 3, name: "woto" } },
      { status: "PLANNING", progress: 0, score: 0, user: { id: 4, name: "Rooble" } },
      { status: "COMPLETED", progress: 12, score: 90, user: null },
      null,
    ] },
  });
  const result = await forum.fetchTitleCommunity(42, true);
  assert.equal(calls.length, 1);
  assert.deepEqual({ ...calls[0].variables }, { id: 42 });
  assert.match(calls[0].query, /threads\(mediaCategoryId: \$id, sort: \[IS_STICKY, REPLIED_AT_DESC\]\)/);
  assert.match(calls[0].query, /mediaList\(mediaId: \$id, isFollowing: true/);
  assert.equal(calls[0].options.auth, true);
  assert.equal(calls[0].options.cacheMs, 5 * 60_000);
  assert.deepEqual(result.threads.map((post) => post.id), ["1", "2"]);
  assert.equal(result.moreThreads, true);
  // Scores come back out of 100 and land on the app's 1-10 scale; an unrated entry has no score; rows without a user drop.
  assert.deepEqual(result.following.map(({ user, status, progress, score }) => [user.name, status, progress, score]), [["woto", "CURRENT", 5, 8.7], ["Rooble", "PLANNING", 0, null]]);
});

test("signed out, the request asks only for threads and goes without a token", async () => {
  const { forum, calls } = load({ threads: { pageInfo: { hasNextPage: false }, threads: [thread(7)] } });
  const result = await forum.fetchTitleCommunity(42, false, { force: true });
  assert.doesNotMatch(calls[0].query, /mediaList/);
  assert.equal(calls[0].options.auth, false);
  assert.equal(calls[0].options.cacheMs, 0);
  assert.equal(result.following.length, 0);
  assert.equal(result.threads[0].title, "Thread 7");
});
