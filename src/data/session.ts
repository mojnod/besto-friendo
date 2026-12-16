import type { ScoreFormat } from "./score-format";
import "react-native-url-polyfill/auto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";
import { configureAniListAuth, forgetAniListResponses, gql, mutate, type GqlOptions } from "./anilist/client";
import { setTitlePreference, titlePreferenceFromAniList } from "./anilist/media";
import * as notificationBadge from "./notification-badge";
import * as scoreFormats from "./score-format";
import { isSealed, openValue, sealValue } from "./secure-storage";

/**
 * Signing in is signing in with AniList. Besto Friendo is registered as an AniList API client
 * (https://anilist.co/settings/developer) and uses its implicit grant: AniList's own page asks the member to
 * approve the app, then sends them back to besto://auth/callback with an access token in the URL fragment.
 * The token lasts a year and there is no refresh token; when it expires or is revoked AniList answers
 * "Invalid token" and the member signs in again.
 *
 * Nothing is sent anywhere but AniList. The token is kept on the phone, sealed with a key in the Android
 * keystore (secure-storage.ts).
 */

const canUseClientStorage = Platform.OS !== "web" || typeof window !== "undefined";
if (canUseClientStorage) WebBrowser.maybeCompleteAuthSession();

/**
 * Besto Friendo's own AniList API client (redirect besto://auth/callback). Not a secret: AniList's implicit grant has no
 * client secret, and the ID ships inside every APK anyway. Builds from source work without setup; set
 * EXPO_PUBLIC_ANILIST_CLIENT_ID to sign in through a client of your own instead.
 */
const BESTO_ANILIST_CLIENT_ID = "59203";
export const ANILIST_CLIENT_ID = process.env.EXPO_PUBLIC_ANILIST_CLIENT_ID?.trim() || BESTO_ANILIST_CLIENT_ID;
export const isAuthConfigured = ANILIST_CLIENT_ID.length > 0;
const SESSION_KEY = "besto.session.v1";
const TITLE_PREFERENCE_KEY = "besto.title-preference.v1";

async function syncTitlePreference(language: TitleLanguage | null | undefined, invalidateOnChange = true) {
  const next = titlePreferenceFromAniList(language);
  setTitlePreference(next);
  if (!canUseClientStorage) return;
  try {
    const stored = await AsyncStorage.getItem(TITLE_PREFERENCE_KEY);
    const previous = stored === "native" || stored === "romaji" || stored === "english" ? stored : "english";
    if (previous !== next) {
      if (invalidateOnChange) forgetAniListResponses();
      await AsyncStorage.setItem(TITLE_PREFERENCE_KEY, next);
    }
  } catch {
    // Keep the in-memory preference even if storage is unavailable.
  }
}

export type { ScoreFormat } from "./score-format";
export type TitleLanguage = "ROMAJI" | "ENGLISH" | "NATIVE" | "ROMAJI_STYLISED" | "ENGLISH_STYLISED" | "NATIVE_STYLISED";

export type Viewer = {
  id: number;
  name: string;
  avatar: string | null;
  banner: string | null;
  about: string | null;
  scoreFormat: ScoreFormat;
  titleLanguage: TitleLanguage;
  displayAdultContent: boolean;
  profileColor: string | null;
  animeCustomLists: string[];
  mangaCustomLists: string[];
  siteUrl: string;
};

/** Kept in the shape the app's screens were written against (session.user.id), with the AniList viewer alongside. */
export type Session = {
  access_token: string;
  expires_at: number;
  user: { id: string; email?: string | null; user_metadata: { name: string; avatar_url: string | null } };
  viewer: Viewer;
  viewerSyncedAt?: number;
};
const VIEWER_FRESH_MS = 60 * 60_000;

export type AuthEvent = "INITIAL_SESSION" | "SIGNED_IN" | "SIGNED_OUT" | "USER_UPDATED";
type Listener = (event: AuthEvent, session: Session | null) => void;

const PENDING_SIGN_IN_MS = 10 * 60_000;

let current: Session | null = null;
let loaded: Promise<Session | null> | null = null;
let provisionalToken: string | null = null;
let pendingSignInUntil = 0;
let activeSignIn: { token: string; promise: Promise<boolean> } | null = null;
let persistSerial = 0;
const listeners = new Set<Listener>();

configureAniListAuth(() => provisionalToken ?? (current && current.expires_at > Date.now() ? current.access_token : null), () => { void signOut(); });

export function hasPendingSignIn(): boolean {
  return pendingSignInUntil > Date.now();
}

/** Ratings are entered and shown in the member's AniList scoring system (score-format.ts). */
function syncScoreFormat() {
  scoreFormats?.setActiveScoreFormat?.(current?.viewer.scoreFormat);
}

function emit(event: AuthEvent) {
  syncScoreFormat();
  for (const listener of [...listeners]) {
    try { listener(event, current); } catch { /* one screen's listener must not stop the others */ }
  }
}

const VIEWER_QUERY = `query {
  Viewer {
    id name siteUrl bannerImage about(asHtml: false) unreadNotificationCount
    avatar { large medium }
    options { titleLanguage displayAdultContent profileColor }
    mediaListOptions { scoreFormat animeList { customLists } mangaList { customLists } }
  }
}`;

type ViewerRow = {
  id: number; name: string; siteUrl: string; bannerImage: string | null; about: string | null;
  unreadNotificationCount?: number | null;
  avatar: { large: string | null; medium: string | null } | null;
  options: { titleLanguage: TitleLanguage | null; displayAdultContent: boolean | null; profileColor: string | null } | null;
  mediaListOptions: { scoreFormat: ScoreFormat | null; animeList: { customLists: string[] | null } | null; mangaList: { customLists: string[] | null } | null } | null;
};

export function viewerFromRow(row: ViewerRow): Viewer {
  return {
    id: row.id,
    name: row.name,
    avatar: row.avatar?.large ?? row.avatar?.medium ?? null,
    banner: row.bannerImage ?? null,
    about: row.about ?? null,
    scoreFormat: row.mediaListOptions?.scoreFormat ?? "POINT_10_DECIMAL",
    titleLanguage: row.options?.titleLanguage ?? "ENGLISH",
    displayAdultContent: Boolean(row.options?.displayAdultContent),
    profileColor: row.options?.profileColor ?? null,
    animeCustomLists: row.mediaListOptions?.animeList?.customLists ?? [],
    mangaCustomLists: row.mediaListOptions?.mangaList?.customLists ?? [],
    siteUrl: row.siteUrl || `https://anilist.co/user/${row.name}`,
  };
}

function sessionFor(token: string, expiresAt: number, viewer: Viewer): Session {
  return {
    access_token: token,
    expires_at: expiresAt,
    user: { id: String(viewer.id), email: null, user_metadata: { name: viewer.name, avatar_url: viewer.avatar } },
    viewer,
    viewerSyncedAt: Date.now(),
  };
}

async function persist(session: Session | null) {
  const serial = ++persistSerial;
  if (!canUseClientStorage) return;
  if (!session) { await AsyncStorage.removeItem(SESSION_KEY); return; }
  const sealed = await sealValue(SESSION_KEY, JSON.stringify(session));
  if (serial !== persistSerial) return;
  await AsyncStorage.setItem(SESSION_KEY, sealed);
}

async function restore(): Promise<Session | null> {
  if (!canUseClientStorage) return null;
  const raw = await AsyncStorage.getItem(SESSION_KEY);
  if (!raw) return null;
  // A keystore failure throws (the launch gate offers Retry); a value that does not open is treated as signed out.
  const text = await openValue(SESSION_KEY, raw);
  if (!text) return null;
  try {
    const session = JSON.parse(text) as Session;
    if (!session?.access_token || !session.viewer?.id || session.expires_at <= Date.now()) return null;
    if (!isSealed(raw)) void persist(session).catch(() => undefined);
    return session;
  } catch {
    return null;
  }
}

/** The signed-in member, read from the phone once per launch. */
export function loadSession(): Promise<Session | null> {
  loaded ??= restore().then(async (session) => {
    current = session;
    syncScoreFormat();
    await syncTitlePreference(session?.viewer.titleLanguage, Boolean(session));
    // Pick up name, avatar or score-format changes made on anilist.co, without holding up the launch.
    const age = Date.now() - (session?.viewerSyncedAt ?? 0);
    if (session && (age < 0 || age >= VIEWER_FRESH_MS)) void refreshViewer("background").catch(() => undefined);
    return session;
  }).catch((cause: unknown) => { loaded = null; throw cause; });
  return loaded;
}

/**
 * Changes the member's scoring system on AniList itself (Settings > Lists on anilist.co), so the website and every
 * other AniList app follow it too. AniList converts existing scores; the app re-reads the library afterwards.
 */
export async function saveScoreFormat(format: ScoreFormat): Promise<void> {
  const before = current;
  if (!before) throw new Error("Sign in with AniList first.");
  await mutate(`mutation ($format: ScoreFormat) { UpdateUser(scoreFormat: $format) { id mediaListOptions { scoreFormat } } }`, { format }, { invalidate: ["profile", "library"] });
  // Signed out or switched accounts while AniList answered: the change belongs to that earlier account only.
  if (!current || current.user.id !== before.user.id) return;
  current = { ...current, viewer: { ...current.viewer, scoreFormat: format } };
  await persist(current);
  emit("USER_UPDATED");
}

/** The session already in memory, without waiting. Null before loadSession() finishes or when signed out. */
export function currentSession(): Session | null { return current; }
export function currentViewer(): Viewer | null { return current?.viewer ?? null; }
export function currentUserId(): string | null { return current?.user?.id ?? null; }

export async function refreshViewer(priority?: GqlOptions["priority"]): Promise<Viewer | null> {
  if (!current) return null;
  const token = current.access_token;
  const data = await gql<{ Viewer: ViewerRow | null }>(VIEWER_QUERY, {}, { priority, cacheTags: ["profile"] });
  // Signed out (or into another account) while the request was out.
  if (!data.Viewer || !current || current.access_token !== token) return current?.viewer ?? null;
  const unread = data.Viewer.unreadNotificationCount ?? 0;
  current = sessionFor(token, current.expires_at, viewerFromRow(data.Viewer));
  await syncTitlePreference(current.viewer.titleLanguage, true);
  await persist(current);
  if (!current || current.access_token !== token) return current?.viewer ?? null;
  notificationBadge?.setUnreadNotificationCount?.(unread);
  emit("USER_UPDATED");
  return current.viewer;
}

/** Reads the access token out of the URL AniList sends the member back to (in the fragment, never the query). */
export function readTokenFromRedirect(url: string): { token: string; expiresIn: number } | { error: string } | null {
  const hash = url.includes("#") ? url.slice(url.indexOf("#") + 1) : "";
  const query = url.includes("?") ? url.slice(url.indexOf("?") + 1).split("#")[0] : "";
  const hashParams = new URLSearchParams(hash);
  const queryParams = new URLSearchParams(query);
  const error = hashParams.get("error_description") || hashParams.get("error") || queryParams.get("error_description") || queryParams.get("error");
  if (error) return { error: error.replace(/\+/g, " ") };
  const token = hashParams.get("access_token");
  if (!token) return null;
  const expiresIn = Number(hashParams.get("expires_in"));
  return { token, expiresIn: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 365 * 24 * 3600 };
}

export function authorizeUrl(clientId = ANILIST_CLIENT_ID) {
  return `https://anilist.co/api/v2/oauth/authorize?client_id=${encodeURIComponent(clientId)}&response_type=token`;
}

/** Where AniList sends the member back to. Register exactly this as the client's redirect URL on anilist.co. */
export function authRedirectUrl() {
  return Linking.createURL("auth/callback");
}

const authBrowserOptions = Platform.OS === "android" ? { useProxyActivity: false, showInRecents: true } : undefined;

/** Opens AniList's approval page. Resolves true once signed in, false when the member backed out. */
export async function signInWithAniList(): Promise<boolean> {
  if (!isAuthConfigured) throw new Error("This build has no AniList client ID. Set EXPO_PUBLIC_ANILIST_CLIENT_ID (see README).");
  pendingSignInUntil = Date.now() + PENDING_SIGN_IN_MS;
  const result = await WebBrowser.openAuthSessionAsync(authorizeUrl(), authRedirectUrl(), authBrowserOptions);
  if (result.type !== "success") return false;
  return completeSignIn(result.url);
}

/** Finishes a sign-in from the redirect URL. Also used by app/auth/callback when Android hands the link to the router. */
export async function completeSignIn(url: string, options?: { fromCallback?: boolean }): Promise<boolean> {
  if (pendingSignInUntil <= Date.now() && (current !== null || options?.fromCallback)) return false;
  const parsed = readTokenFromRedirect(url);
  if (!parsed) return false;
  if ("error" in parsed) throw new Error(parsed.error === "access_denied" ? "AniList sign-in was cancelled." : parsed.error);
  if (current?.access_token === parsed.token) {
    pendingSignInUntil = 0;
    return true;
  }
  if (activeSignIn?.token === parsed.token) return activeSignIn.promise;
  const run = (async () => {
    const expiresAt = Date.now() + parsed.expiresIn * 1000;
    let viewer: ViewerRow | null;
    provisionalToken = parsed.token;
    try {
      // The viewer query needs the token, so it is held provisionally while AniList confirms who it belongs to.
      const data = await gql<{ Viewer: ViewerRow | null }>(VIEWER_QUERY);
      if (provisionalToken !== parsed.token) return false;
      viewer = data.Viewer;
    } finally {
      if (provisionalToken === parsed.token) provisionalToken = null;
    }
    if (!viewer) throw new Error("AniList did not say which account signed in.");
    const unread = viewer.unreadNotificationCount ?? 0;
    const nextSession = sessionFor(parsed.token, expiresAt, viewerFromRow(viewer));
    current = nextSession;
    loaded = Promise.resolve(nextSession);
    await syncTitlePreference(nextSession.viewer.titleLanguage, true);
    await persist(nextSession);
    if (current !== nextSession) return false;
    notificationBadge?.setUnreadNotificationCount?.(unread);
    pendingSignInUntil = 0;
    emit("SIGNED_IN");
    return true;
  })();
  const entry = { token: parsed.token, promise: run };
  activeSignIn = entry;
  try {
    return await run;
  } finally {
    if (activeSignIn === entry) activeSignIn = null;
  }
}

/**
 * Forgets the token on this phone. AniList has no endpoint to revoke an implicit-grant token; the member can
 * revoke Besto Friendo's access at https://anilist.co/settings/apps.
 */
export async function signOut(): Promise<void> {
  pendingSignInUntil = 0;
  provisionalToken = null;
  if (!current) return;
  current = null;
  loaded = Promise.resolve(null);
  setTitlePreference("english");
  await persist(null).catch(() => undefined);
  emit("SIGNED_OUT");
}

export function onSessionChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * The session behind a small auth interface the screens share: `auth.getSession()` and `auth.onAuthStateChange()`,
 * with AniList's sign-in underneath.
 */
export const auth = {
  async getSession(): Promise<{ data: { session: Session | null }; error: Error | null }> {
    try { return { data: { session: await loadSession() }, error: null }; }
    catch (cause) { return { data: { session: null }, error: cause instanceof Error ? cause : new Error(String(cause)) }; }
  },
  onAuthStateChange(callback: (event: AuthEvent, session: Session | null) => void) {
    let active = true;
    const stop = onSessionChange((event, session) => { if (active) callback(event, session); });
    // The current state arrives first, as INITIAL_SESSION.
    void loadSession().then((session) => { if (active) callback("INITIAL_SESSION", session); }).catch(() => { if (active) callback("INITIAL_SESSION", null); });
    return { data: { subscription: { unsubscribe: () => { active = false; stop(); } } } };
  },
  signOut,
};
