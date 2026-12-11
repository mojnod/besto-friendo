import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const plain = (value) => (value == null ? value : JSON.parse(JSON.stringify(value)));

function transpile(path) {
  return ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
}

function loadSession({ initialStorage = {}, onViewerQuery, openAuthSessionAsync, sealed = true } = {}) {
  const storage = new Map(Object.entries(initialStorage));
  let now = 1_700_000_000_000;
  let readAuthToken = () => null;
  let onUnauthorized = () => undefined;
  const gqlCalls = [];

  const modules = {
    "react-native-url-polyfill/auto": {},
    "@react-native-async-storage/async-storage": {
      __esModule: true,
      default: {
        getItem: async (key) => storage.get(key) ?? null,
        setItem: async (key, value) => { storage.set(key, value); },
        removeItem: async (key) => { storage.delete(key); },
      },
    },
    "expo-linking": {
      createURL: (path) => `besto://${path}`,
    },
    "expo-web-browser": {
      maybeCompleteAuthSession: () => undefined,
      openAuthSessionAsync: openAuthSessionAsync ?? (async () => ({ type: "cancel" })),
    },
    "react-native": { Platform: { OS: "android" } },
    "./anilist/client": {
      configureAniListAuth: (tokenSource, unauthorized) => {
        readAuthToken = tokenSource;
        onUnauthorized = unauthorized;
      },
      forgetAniListResponses: () => undefined,
      gql: async (query) => {
        const tokenSeen = readAuthToken();
        gqlCalls.push({ query, tokenSeen });
        if (onViewerQuery) return onViewerQuery(tokenSeen, { readAuthToken, onUnauthorized });
        return {
          Viewer: {
            id: 42,
            name: "Frieren",
            siteUrl: "https://anilist.co/user/Frieren",
            bannerImage: null,
            about: null,
            avatar: { large: null, medium: null },
            options: { titleLanguage: "ENGLISH", displayAdultContent: false, profileColor: null },
            mediaListOptions: { scoreFormat: "POINT_10_DECIMAL", animeList: { customLists: [] }, mangaList: { customLists: [] } },
          },
        };
      },
    },
    "./anilist/media": {
      setTitlePreference: () => undefined,
      titlePreferenceFromAniList: (language) => language?.startsWith("NATIVE") ? "native" : language?.startsWith("ROMAJI") ? "romaji" : "english",
    },
    "./secure-storage": {
      isSealed: (raw) => raw.startsWith("za1:"),
      sealValue: async (_name, text) => (sealed ? `za1:${text}` : text),
      openValue: async (_name, raw) => (raw.startsWith("za1:") ? raw.slice(4) : raw),
    },
  };

  const exports = {};
  vm.runInNewContext(transpile("src/data/session.ts"), {
    exports,
    process: { env: {} },
    Date: { now: () => now },
    URLSearchParams,
    Promise,
    Set,
    JSON,
    encodeURIComponent,
    require: (name) => modules[name],
  });

  return {
    session: exports,
    storage,
    gqlCalls,
    readAuthToken: () => readAuthToken(),
    advanceTime: (ms) => { now += ms; },
    getNow: () => now,
  };
}

test("readTokenFromRedirect extracts tokens only from fragments and falls back to query only for errors", () => {
  const { session } = loadSession();

  assert.equal(session.readTokenFromRedirect("besto://auth/callback?access_token=query_token&expires_in=3600"), null);
  assert.equal(session.readTokenFromRedirect("besto://auth/callback?access_token=query_token#state=ok"), null);

  assert.deepEqual(
    plain(session.readTokenFromRedirect("besto://auth/callback?access_token=ignored#access_token=frag_token&expires_in=7200")),
    { token: "frag_token", expiresIn: 7200 },
  );

  assert.deepEqual(
    plain(session.readTokenFromRedirect("besto://auth/callback?error=query_err#error=hash_err&error_description=From+fragment")),
    { error: "From fragment" },
  );

  assert.deepEqual(
    plain(session.readTokenFromRedirect("besto://auth/callback?error=access_denied")),
    { error: "access_denied" },
  );
});

test("unsolicited completeSignIn cannot overwrite an active session and unsolicited fromCallback is rejected when signed out", async () => {
  let viewerId = 100;
  const ctx = loadSession({
    onViewerQuery: () => ({
      Viewer: {
        id: viewerId,
        name: `User${viewerId}`,
        siteUrl: `https://anilist.co/user/User${viewerId}`,
        bannerImage: null,
        about: null,
        avatar: { large: null, medium: null },
        options: { titleLanguage: "ENGLISH", displayAdultContent: false, profileColor: null },
        mediaListOptions: { scoreFormat: "POINT_10_DECIMAL", animeList: { customLists: [] }, mangaList: { customLists: [] } },
      },
    }),
  });

  assert.equal(
    await ctx.session.completeSignIn("besto://auth/callback#access_token=unsolicited_cb", { fromCallback: true }),
    false,
  );
  assert.equal(ctx.gqlCalls.length, 0);
  assert.equal(ctx.session.currentUserId(), null);

  assert.equal(await ctx.session.completeSignIn("besto://auth/callback#access_token=initial_user"), true);
  assert.equal(ctx.session.currentUserId(), "100");
  assert.equal(ctx.gqlCalls.length, 1);

  viewerId = 999;
  assert.equal(await ctx.session.completeSignIn("besto://auth/callback#access_token=attacker_token"), false);
  assert.equal(
    await ctx.session.completeSignIn("besto://auth/callback#access_token=attacker_token", { fromCallback: true }),
    false,
  );
  assert.equal(ctx.session.currentUserId(), "100");
  assert.equal(ctx.gqlCalls.length, 1);
});

test("signInWithAniList authorizes callback completion across Android app switches and expires after 10 minutes", async () => {
  const ctx = loadSession({
    openAuthSessionAsync: async () => ({ type: "cancel" }),
  });

  assert.equal(await ctx.session.signInWithAniList(), false);
  assert.equal(ctx.session.hasPendingSignIn(), true);

  assert.equal(
    await ctx.session.completeSignIn("besto://auth/callback#access_token=android_cb_token", { fromCallback: true }),
    true,
  );
  assert.equal(ctx.session.hasPendingSignIn(), false);
  assert.equal(ctx.session.currentUserId(), "42");

  // Replaying another callback after completion is rejected without a new signInWithAniList().
  assert.equal(
    await ctx.session.completeSignIn("besto://auth/callback#access_token=replay_token", { fromCallback: true }),
    false,
  );

  // Expiry check: start a new sign-in, advance past the 10-minute window, and ensure callback is rejected.
  await ctx.session.signInWithAniList();
  assert.equal(ctx.session.hasPendingSignIn(), true);
  ctx.advanceTime(10 * 60_000 + 1);
  assert.equal(ctx.session.hasPendingSignIn(), false);
  assert.equal(
    await ctx.session.completeSignIn("besto://auth/callback#access_token=late_token", { fromCallback: true }),
    false,
  );
  assert.equal(ctx.session.currentUserId(), "42");
});

test("currentUserId returns null safely during in-flight VIEWER_QUERY and provisional token clears on failure", async () => {
  let resolveViewer;
  let observedUserIdDuringFetch = "unset";
  let observedSessionDuringFetch = "unset";
  let rejectNext = false;

  const ctx = loadSession({
    onViewerQuery: () => new Promise((resolve, reject) => {
      observedUserIdDuringFetch = ctx.session.currentUserId();
      observedSessionDuringFetch = ctx.session.currentSession();
      resolveViewer = () => {
        if (rejectNext) reject(new Error("Viewer lookup failed"));
        else resolve({
          Viewer: {
            id: 77,
            name: "Himmel",
            siteUrl: "https://anilist.co/user/Himmel",
            bannerImage: null,
            about: null,
            avatar: { large: null, medium: null },
            options: { titleLanguage: "ENGLISH", displayAdultContent: false, profileColor: null },
            mediaListOptions: { scoreFormat: "POINT_10_DECIMAL", animeList: { customLists: [] }, mangaList: { customLists: [] } },
          },
        });
      };
    }),
  });

  const signInPromise = ctx.session.completeSignIn("besto://auth/callback#access_token=inflight_token");
  await settle();

  assert.equal(observedUserIdDuringFetch, null);
  assert.equal(observedSessionDuringFetch, null);
  assert.equal(ctx.session.currentUserId(), null);
  assert.equal(ctx.readAuthToken(), "inflight_token");

  resolveViewer();
  assert.equal(await signInPromise, true);
  assert.equal(ctx.session.currentUserId(), "77");
  assert.equal(ctx.readAuthToken(), "inflight_token");

  // Switching accounts via signInWithAniList: if VIEWER_QUERY fails, the existing session remains intact and provisionalToken clears.
  rejectNext = true;
  await ctx.session.signInWithAniList();
  const failedSwitch = ctx.session.completeSignIn("besto://auth/callback#access_token=broken_token", { fromCallback: true });
  await settle();
  assert.equal(ctx.readAuthToken(), "broken_token");
  resolveViewer();
  await assert.rejects(failedSwitch, { message: "Viewer lookup failed" });
  assert.equal(ctx.session.currentUserId(), "77");
  assert.equal(ctx.readAuthToken(), "inflight_token");
});

test("restore immediately re-seals legacy plaintext sessions", async () => {
  const legacySession = {
    access_token: "legacy_token",
    expires_at: 1_700_000_000_000 + 60_000,
    user: { id: "55", email: null, user_metadata: { name: "Fern", avatar_url: null } },
    viewer: {
      id: 55,
      name: "Fern",
      avatar: null,
      banner: null,
      about: null,
      scoreFormat: "POINT_10_DECIMAL",
      titleLanguage: "ENGLISH",
      displayAdultContent: false,
      profileColor: null,
      animeCustomLists: [],
      mangaCustomLists: [],
      siteUrl: "https://anilist.co/user/Fern",
    },
    viewerSyncedAt: 1_700_000_000_000,
  };

  const ctx = loadSession({
    initialStorage: { "besto.session.v1": JSON.stringify(legacySession) },
  });

  const restored = await ctx.session.loadSession();
  assert.equal(restored?.user.id, "55");
  await settle();
  const stored = ctx.storage.get("besto.session.v1");
  assert.ok(stored?.startsWith("za1:"), "legacy plaintext session should be re-sealed immediately");
});

test("AuthCallback awaits completeSignIn with fromCallback before redirecting", async () => {
  let resolveComplete;
  const completeCalls = [];
  const backCalls = [];
  const states = [];
  let stateCursor = 0;
  let effectFn = null;
  const renders = [];

  const react = {
    useState: (init) => {
      const idx = stateCursor++;
      if (!(idx in states)) states[idx] = typeof init === "function" ? init() : init;
      return [states[idx], (next) => { states[idx] = typeof next === "function" ? next(states[idx]) : next; }];
    },
    useEffect: (fn) => { effectFn = fn; },
  };
  const Redirect = ({ href }) => ({ type: "Redirect", href });
  const modules = {
    react,
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    "expo-linking": { useLinkingURL: () => "besto://auth/callback#access_token=cb_tok" },
    "expo-router": {
      Redirect,
      router: { canGoBack: () => false, back: () => backCalls.push("back") },
    },
    "../../data/session": {
      completeSignIn: (url, options) => {
        completeCalls.push({ url, options });
        return new Promise((resolve) => { resolveComplete = resolve; });
      },
    },
  };
  const exports = {};
  vm.runInNewContext(transpile("src/app/auth/callback.tsx"), {
    exports,
    Promise,
    require: (name) => modules[name],
  });

  const render = () => {
    stateCursor = 0;
    const out = exports.default();
    renders.push(out);
    return out;
  };

  // First render starts effect and holds redirect until settled.
  assert.equal(render(), null);
  const cleanup = effectFn();
  assert.equal(completeCalls.length, 1);
  assert.deepEqual(plain(completeCalls[0]), { url: "besto://auth/callback#access_token=cb_tok", options: { fromCallback: true } });
  assert.equal(render(), null);

  resolveComplete(true);
  await settle();
  const afterSettle = render();
  assert.equal(afterSettle?.type, Redirect);
  assert.equal(afterSettle?.props?.href, "/");
  assert.equal(backCalls.length, 0);
  cleanup();
});

test("AuthCallback awaits completeSignIn before calling router.back() when it can go back", async () => {
  let resolveComplete;
  const completeCalls = [];
  const backCalls = [];
  const states = [];
  let stateCursor = 0;
  let effectFn = null;

  const react = {
    useState: (init) => {
      const idx = stateCursor++;
      if (!(idx in states)) states[idx] = typeof init === "function" ? init() : init;
      return [states[idx], (next) => { states[idx] = typeof next === "function" ? next(states[idx]) : next; }];
    },
    useEffect: (fn) => { effectFn = fn; },
  };
  const modules = {
    react,
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    "expo-linking": { useLinkingURL: () => "besto://auth/callback#access_token=cb_back" },
    "expo-router": {
      Redirect: () => null,
      router: { canGoBack: () => true, back: () => backCalls.push("back") },
    },
    "../../data/session": {
      completeSignIn: (url, options) => {
        completeCalls.push({ url, options });
        return new Promise((resolve) => { resolveComplete = resolve; });
      },
    },
  };
  const exports = {};
  vm.runInNewContext(transpile("src/app/auth/callback.tsx"), {
    exports,
    Promise,
    require: (name) => modules[name],
  });

  stateCursor = 0;
  assert.equal(exports.default(), null);
  const cleanup = effectFn();
  assert.equal(completeCalls.length, 1);
  assert.deepEqual(plain(completeCalls[0]), { url: "besto://auth/callback#access_token=cb_back", options: { fromCallback: true } });
  assert.equal(backCalls.length, 0);

  resolveComplete(true);
  await settle();
  assert.deepEqual(backCalls, ["back"]);
  cleanup();
});
