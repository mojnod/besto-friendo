import test from "node:test";
import assert from "node:assert/strict";
import { loadModule, jsxRuntime } from "./helpers/chart-mocks.mjs";

const user = id => ({ id, name: "User" + id });
const message = (id, sender, recipient, fields = {}) => ({
  id, type: "MESSAGE", createdAt: id, message: "Private", messenger: user(sender), recipient: user(recipient),
  isPrivate: true, replies: [], ...fields,
});
const reply = (id, activityId, author, createdAt = id) => ({ id, activityId, text: "Reply", createdAt, user: user(author) });
const page = (activities, hasNextPage = false) => ({ activities, pageInfo: { hasNextPage } });

function setup({ data, parent, response = true, viewer = "1" } = {}) {
  const writes = [], reads = [];
  const client = {
    gql: async (query, variables, options) => {
      reads.push({ query, variables, options });
      if (typeof data === "function") return data(query);
      return parent && query.includes("PrivateParent") ? { Activity: parent } : data ?? { Viewer: user(1), sent: page([]), received: page([]), anchor: parent };
    },
    mutate: async (query, variables) => {
      writes.push({ query, variables });
      if (response instanceof Error) throw response;
      if (query.includes("DeleteActivityReply")) return { DeleteActivityReply: { deleted: response } };
      if (query.includes("DeleteActivity")) return { DeleteActivity: { deleted: response } };
      return query.includes("SaveActivityReply")
        ? { SaveActivityReply: reply(99, variables.activityId, 1) }
        : { SaveMessageActivity: message(123, 1, variables.recipientId, { isPrivate: response, message: variables.message }) };
    },
  };
  const activity = loadModule("src/data/anilist/activity.ts", { "./client": client });
  const mail = loadModule("src/data/anilist/private-messages.ts", {
    "./client": client, "./activity": activity, "../blocks": { isBlocked: id => id === "9" },
    "../session": { currentUserId: () => viewer, onSessionChange: () => {} },
  });
  return { ...mail, writes, reads };
}

test("the profile envelope opens a conversation by id without including private text in a URL", () => {
  let destination;
  const { PrivateMessageButton } = loadModule("src/components/private-message.tsx", {
    "react/jsx-runtime": jsxRuntime, "expo-router": { router: { push: value => { destination = value; } } },
    "../design/ui": { useUI: () => ({ c: {} }) }, "../data/languages": { useStrings: () => x => x },
  });
  PrivateMessageButton({ recipientId: "42", name: "Sam" }).props.onPress();
  assert.equal(destination.pathname, "/messages");
  assert.deepEqual({ ...destination.params }, { peer: "42" });
});

test("private inbox merges incoming and outgoing messages, including replies on older activities", async () => {
  const older = message(5, 1, 42, { replies: [reply(8, 5, 42, 90), reply(12, 5, 7, 91), reply(13, 6, 1, 92)] });
  const { fetchMail, mailItems, reads } = setup({ data: {
    Viewer: user(1), received: page([message(30, 42, 1), message(33, 9, 1), message(50, 6, 1, { isPrivate: false }), null]),
    sent: page([message(40, 1, 7), message(42, 2, 7), message(55, 1, 1)], true),
    recent: { notifications: [{ activity: older }, { activity: older }, { activity: null }] },
  } });
  const mail = await fetchMail("1");
  assert.equal(mail.more, true);
  assert.equal(mail.threads.length, 3);
  assert.deepEqual(Array.from(mailItems(mail.threads, true), row => [row.thread.peer.id, row.entry.id]), [["42", "8"], ["7", "40"]]);
  assert.deepEqual(Array.from(mailItems(mail.threads, false), row => row.key), ["reply:8", "message:40", "message:30", "message:5"]);
  assert.match(reads[0].query, /messengerId: \$me/);
  assert.match(reads[0].query, /resetNotificationCount: false/);
  assert.equal(reads[0].options.keep, false);
});

test("opening a conversation limits both directions and any pinned activity to that member", async () => {
  const data = { Viewer: user(1), peer: user(42), received: page([message(18, 42, 1)]),
    sent: page([message(19, 1, 42), message(22, 1, 2)]), anchor: message(4, 7, 1) };
  const { fetchMail, reads } = setup({ data });
  assert.equal((await fetchMail("1", "42", 1, undefined, "4")).threads.length, 2);
  assert.deepEqual({ ...reads[0].variables }, { me: 1, peer: 42, page: 1, anchor: 4 });
  assert.match(reads[0].query, /userId: \$me, sort:/);
  assert.match(reads[0].query, /messengerId: \$me, sort:/);
  assert.doesNotMatch(reads[0].query, /activities\([^)]*\$peer/);
  assert.match(reads[0].query, /User\(id: \$peer\)/);
  await fetchMail("1", "42", 2, undefined, "4");
  assert.equal(reads[1].variables.anchor, undefined);
  await assert.rejects(setup({ data: { ...data, Viewer: user(2) } }).fetchMail("1"));
});

test("new private messages always use the chosen recipient and private flag", async () => {
  const { writes, sendPrivate } = setup();
  assert.equal((await sendPrivate("1", "42", "Hello")).root.private, true);
  assert.equal(writes.length, 1);
  assert.match(writes[0].query, /private: \$private/);
  assert.deepEqual({ ...writes[0].variables }, { recipientId: 42, message: "Hello", private: true, id: undefined });
});

test("a failed send rejects for the composer to keep its draft and never retries publicly", async () => {
  const { writes, sendPrivate } = setup({ response: new Error("Unavailable") });
  await assert.rejects(sendPrivate("1", "42", "Hello"), /Unavailable/);
  assert.deepEqual(writes.map(call => call.variables.private), [true]);
  assert.equal(await setup({ response: false }).sendPrivate("1", "42", "Hello"), null);
});

test("replies go to the original private activity and retain earlier replies", async () => {
  const { writes, sendPrivate, fetchMail, reads } = setup({ parent: message(10, 42, 1, { replies: [reply(25, 10, 42)] }) });
  const result = await sendPrivate("1", "42", "Reply", "10");
  assert.deepEqual(Array.from(result.replies, r => r.id), ["25", "99"]);
  assert.equal(writes.length, 1);
  assert.match(writes[0].query, /SaveActivityReply/);
  assert.equal(writes[0].variables.activityId, 10);
  const inbox = await fetchMail("1");
  assert.equal(reads.at(-1).variables.anchor, 10);
  assert.equal(inbox.threads[0].root.id, "10");
});

test("public, locked, mismatched and hidden conversations never receive private replies", async () => {
  for (const parent of [message(10, 42, 1, { isPrivate: false }), message(10, 42, 1, { isLocked: true }),
    message(10, 5, 1), message(14, 1, 42)]) {
    const { writes, sendPrivate } = setup({ parent });
    await assert.rejects(sendPrivate("1", "42", "Secret", "10"));
    assert.equal(writes.length, 0);
  }
  const { writes, sendPrivate } = setup();
  for (const id of ["9", "1", "bad", ""]) await assert.rejects(sendPrivate("1", id, "Secret"));
  await assert.rejects(sendPrivate("2", "42", "Secret"));
  assert.equal(writes.length, 0);
});

test("a rejected combined mail query falls back to separate authenticated reads", async () => {
  const { fetchMail, reads } = setup({ data: query => {
    if (query.includes("notifications(")) throw Object.assign(new Error("query unavailable"), { status: 400 });
    return { Viewer: user(1), ...(query.includes("received:") ? { received: page([message(4, 42, 1)]) } : { sent: page([message(5, 1, 7)]) }) };
  } });
  const result = await fetchMail("1");
  assert.equal(result.threads.length, 2);
  assert.equal(reads.length, 3);
  assert.ok(reads.every(read => read.options.auth && !read.options.keep));
});

test("partial inbox retains the valid direction and skips malformed replies", async () => {
  const { fetchMail, reads } = setup({ data: { Viewer: user(1), received: page([message(4, 42, 1, { replies: [{ id: 1 }, reply(7, 4, 42)] })]), sent: null } });
  const result = await fetchMail("1");
  assert.equal(result.partial, true);
  assert.equal(result.threads[0].replies.length, 1);
  assert.equal(reads.length, 2);
});

test("mail never retries authentication or throttling failures", async () => {
  for (const status of [401, 429]) {
    const { fetchMail, reads } = setup({ data: () => { throw Object.assign(new Error("stopped"), { status }); } });
    await assert.rejects(fetchMail("1"), /stopped/);
    assert.equal(reads.length, 1);
  }
});

test("new private messages remain available with verified identity when history fails", async () => {
  const { fetchMail } = setup({ data: query => {
    if (query.includes("PrivateRecipient")) return { Viewer: user(1), peer: user(42) };
    throw Object.assign(new Error("unavailable"), { status: 500 });
  } });
  const mail = await fetchMail("1", "42");
  assert.equal(mail.partial, true);
  assert.equal(mail.peer.id, "42");
  await assert.rejects(fetchMail("1", "43"), /unavailable/);
});

test("private deletion targets only my own root or reply and checks server confirmation", async () => {
  const data = { Viewer: user(1), peer: user(42), sent: page([message(3, 1, 42)]),
    received: page([message(4, 42, 1, { replies: [reply(5, 4, 1), reply(6, 4, 42)] })]) };
  const { fetchMail, mailItems, deletePrivate, writes } = setup({ data });
  const items = mailItems((await fetchMail("1", "42")).threads, false);
  const get = id => items.find(item => item.entry.id === String(id));
  await assert.rejects(deletePrivate("1", "42", get(4)));
  await assert.rejects(deletePrivate("1", "42", get(6)));
  await assert.rejects(deletePrivate("1", "43", get(3)));
  assert.equal(writes.length, 0);
  await deletePrivate("1", "42", get(3));
  await deletePrivate("1", "42", get(5));
  assert.match(writes[0].query, /DeleteActivity\(/);
  assert.match(writes[1].query, /DeleteActivityReply\(/);
  assert.deepEqual(writes.map(write => write.variables.id), [3, 5]);
  await assert.rejects(setup({ response: false }).deletePrivate("1", "42", get(3)), /confirm deletion/);
});
