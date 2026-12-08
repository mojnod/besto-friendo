import "react-native-url-polyfill/auto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";
import { configureAniListAuth, gql } from "./anilist/client";
import { openValue, sealValue } from "./secure-storage";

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

export type ScoreFormat = "POINT_100" | "POINT_10_DECIMAL" | "POINT_10" | "POINT_5" | "POINT_3";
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
};

export type AuthEvent = "INITIAL_SESSION" | "SIGNED_IN" | "SIGNED_OUT" | "USER_UPDATED";
type Listener = (event: AuthEvent, session: Session | null) => void;

let current: Session | null = null;
let loaded: Promise<Session | null> | null = null;
const listeners = new Set<Listener>();

configureAniListAuth(() => current && current.expires_at > Date.now() ? current.access_token : null, () => { void signOut(); });

function emit(event: AuthEvent) {
  for (const listener of [...listeners]) {
    try { listener(event, current); } catch { /* one screen's listener must not stop the others */ }
  }
}

const VIEWER_QUERY = `query {
  Viewer {
    id name siteUrl bannerImage about(asHtml: false)
    avatar { large medium }
    options { titleLanguage displayAdultContent profileColor }
    mediaListOptions { scoreFormat animeList { customLists } mangaList { customLists } }
  }
}`;

type ViewerRow = {
  id: number; name: string; siteUrl: string; bannerImage: string | null; about: string | null;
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
  };
}

async function persist(session: Session | null) {
  if (!canUseClientStorage) return;
  if (!session) { await AsyncStorage.removeItem(SESSION_KEY); return; }
  await AsyncStorage.setItem(SESSION_KEY, await sealValue(SESSION_KEY, JSON.stringify(session)));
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
    return session;
  } catch {
    return null;
  }
}

/** The signed-in member, read from the phone once per launch. */
export function loadSession(): Promise<Session | null> {
  loaded ??= restore().then((session) => {
    current = session;
    // Pick up name, avatar or score-format changes made on anilist.co, without holding up the launch.
    if (session) void refreshViewer().catch(() => undefined);
    return session;
  }).catch((cause: unknown) => { loaded = null; throw cause; });
  return loaded;
}

/** The session already in memory, without waiting. Null before loadSession() finishes or when signed out. */
export function currentSession(): Session | null { return current; }
export function currentViewer(): Viewer | null { return current?.viewer ?? null; }
export function currentUserId(): string | null { return current?.user.id ?? null; }

export async function refreshViewer(): Promise<Viewer | null> {
  if (!current) return null;
  const token = current.access_token;
  const data = await gql<{ Viewer: ViewerRow | null }>(VIEWER_QUERY);
  // Signed out (or into another account) while the request was out.
  if (!data.Viewer || !current || current.access_token !== token) return current?.viewer ?? null;
  current = sessionFor(token, current.expires_at, viewerFromRow(data.Viewer));
  await persist(current);
  emit("USER_UPDATED");
  return current.viewer;
}

/** Reads the access token out of the URL AniList sends the member back to (in the fragment, never the query). */
export function readTokenFromRedirect(url: string): { token: string; expiresIn: number } | { error: string } | null {
  const hash = url.includes("#") ? url.slice(url.indexOf("#") + 1) : "";
  const query = url.includes("?") ? url.slice(url.indexOf("?") + 1).split("#")[0] : "";
  const params = new URLSearchParams(hash || query);
  const error = params.get("error_description") ?? params.get("error");
  if (error) return { error: error.replace(/\+/g, " ") };
  const token = params.get("access_token");
  if (!token) return null;
  const expiresIn = Number(params.get("expires_in"));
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
  const result = await WebBrowser.openAuthSessionAsync(authorizeUrl(), authRedirectUrl(), authBrowserOptions);
  if (result.type !== "success") return false;
  return completeSignIn(result.url);
}

/** Finishes a sign-in from the redirect URL. Also used by app/auth/callback when Android hands the link to the router. */
export async function completeSignIn(url: string): Promise<boolean> {
  const parsed = readTokenFromRedirect(url);
  if (!parsed) return false;
  if ("error" in parsed) throw new Error(parsed.error === "access_denied" ? "AniList sign-in was cancelled." : parsed.error);
  if (current?.access_token === parsed.token) return true;
  const expiresAt = Date.now() + parsed.expiresIn * 1000;
  const previous = current;
  // The viewer query needs the token, so it is held provisionally while AniList confirms who it belongs to.
  current = { access_token: parsed.token, expires_at: expiresAt } as Session;
  try {
    const data = await gql<{ Viewer: ViewerRow | null }>(VIEWER_QUERY);
    if (!data.Viewer) throw new Error("AniList did not say which account signed in.");
    current = sessionFor(parsed.token, expiresAt, viewerFromRow(data.Viewer));
  } catch (cause) {
    current = previous;
    throw cause;
  }
  loaded = Promise.resolve(current);
  await persist(current);
  emit("SIGNED_IN");
  return true;
}

/**
 * Forgets the token on this phone. AniList has no endpoint to revoke an implicit-grant token; the member can
 * revoke Besto Friendo's access at https://anilist.co/settings/apps.
 */
export async function signOut(): Promise<void> {
  if (!current) return;
  current = null;
  loaded = Promise.resolve(null);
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
