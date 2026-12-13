import {
  createContext,
  useContext,
  useCallback,
  useRef,
  useMemo,
  useEffect,
  useState,
  type PropsWithChildren,
} from "react";
import { type Anime } from "./anime";
import { keepIfSameJson } from "./same-content";
import { fetchPublicCatalog } from "./catalog-api";
import { forgetQuickLogLibraries, getCachedQuickLogEntry, getCachedQuickLogLibrary, isEmptyQuickLogEntry, loadQuickLogLibrary, readCachedQuickLogLibrary, subscribeQuickLogChanges } from "./quick-log";

import { forgetUnreadNotificationCount } from "./notification-badge";
import { clearDeviceCache } from "./device-cache";
import { forgetUserProfiles } from "./anilist/users";
import { forgetFeeds } from "./feed-cache";
import { forgetProfileCaches, warmOwnProfile } from "./profile-cache";
import { forgetTitleDetails } from "./title-page-cache";
import { forgetTrending } from "./trending";
import { forgetTitleSearches } from "./search";
import { forgetAlertSchedules, rescheduleAiringAlerts } from "./airing-alerts";
import { forgetWeeklySchedules } from "./airing-schedule";
import { auth } from "./auth";
import { forgetMediaCache } from "./anilist/media-cache";
import { forgetAniListResponses } from "./anilist/client";
import { AccessibilityInfo, Platform } from "react-native";
import { NoticeTimer } from "../design/notice-timer";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { defaultOnboardingPreferences, ONBOARDING_PREFERENCES_KEY, type OnboardingPreferences } from "./onboarding";

type AppDataState = {
  library: Anime[];
  libraryUserId: string | null | undefined;
  libraryLoading: boolean;
  libraryFailed: boolean;
  refreshLibrary: (force?: boolean) => Promise<void>;
  catalog: Anime[];
  catalogLoading: boolean;
  catalogError: string | null;
  notice: string | null;
  noticeId: number;
  noticeUndo: (() => void | Promise<void>) | null;
  showNotice: (message: string, undo?: () => void | Promise<void>) => void;
  dismissNotice: (expectedId?: number) => void;
  pauseNotice: () => () => boolean;
  updateQuickLog: (id: number, changes: Pick<Anime, "status" | "watched" | "favorite" | "following" | "score">) => void;
  onboardingPreferences: OnboardingPreferences;
  saveOnboardingPreferences: (preferences: OnboardingPreferences) => Promise<void>;
};
type LibraryData = Pick<AppDataState, "library" | "libraryUserId" | "libraryLoading" | "libraryFailed" | "refreshLibrary" | "updateQuickLog">;
type CatalogData = Pick<AppDataState, "catalog" | "catalogLoading" | "catalogError">;
type Notices = Pick<AppDataState, "notice" | "noticeId" | "noticeUndo">;
type NoticeActions = Pick<AppDataState, "showNotice" | "dismissNotice" | "pauseNotice">;
type Preferences = Pick<AppDataState, "onboardingPreferences" | "saveOnboardingPreferences">;
const LibraryContext = createContext<LibraryData | null>(null);
const CatalogContext = createContext<CatalogData | null>(null);
const NoticesContext = createContext<Notices | null>(null);
const NoticeActionsContext = createContext<NoticeActions | null>(null);
const PreferencesContext = createContext<Preferences | null>(null);

// Only compare complete snapshots on refresh. A local edit already preserves untouched row references.
const keepIfSameLibrary = (rows: Anime[]) => (current: Anime[]) =>
  current.length === rows.length ? keepIfSameJson(rows)(current) : rows;

export function AppDataProvider({ children }: PropsWithChildren) {
  const [library, setLibrary] = useState<Anime[]>([]);
  const [libraryUserId, setLibraryUserId] = useState<string | null>();
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [libraryFailed, setLibraryFailed] = useState(false);
  // Each sign-in gets its own object, even when the member signs back into the same account.
  const libraryAccount = useRef<{ id: string; pending?: Promise<void> } | null>(null);
  const refreshLibrary = useCallback((force = false): Promise<void> => {
    const account = libraryAccount.current;
    if (!account) return Promise.resolve();
    if (account.pending && !force) return account.pending;
    const isCurrent = (): boolean => libraryAccount.current === account && account.pending === pending;
    const pending = readCachedQuickLogLibrary(account.id).catch(() => null).then(async (cached) => {
      if (!isCurrent()) return;
      if (cached) {
        setLibrary(keepIfSameLibrary(cached));
        setLibraryLoading(false);
      }
      const rows = await loadQuickLogLibrary(account.id, { priority: cached ? "background" : "foreground", force });
      if (!isCurrent()) return;
      setLibrary(keepIfSameLibrary(rows));
      setLibraryFailed(false);
    }).catch(() => {
      if (isCurrent()) setLibraryFailed(true);
    }).finally(() => {
      if (isCurrent()) {
        account.pending = undefined;
        setLibraryLoading(false);
      }
    });
    account.pending = pending;
    return pending;
  }, []);
  useEffect(() => {
    if (libraryUserId === undefined || libraryLoading) return;
    let active = true;
    const rows = libraryFailed && !library.length ? null : library;
    void import("../widget/update").then(({ refreshUpNextWidget }) =>
      active ? refreshUpNextWidget(rows, Boolean(libraryUserId)) : undefined
    ).catch(() => undefined);
    return () => { active = false; };
  }, [library, libraryUserId, libraryLoading, libraryFailed]);
  const [catalog, setCatalog] = useState<Anime[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeId, setNoticeId] = useState(0);
  const currentNoticeId = useRef(0);
  const [noticeUndo, setNoticeUndo] = useState<(() => void | Promise<void>) | null>(null);
  const [noticeTimer] = useState(() => new NoticeTimer({
    expire: () => { setNotice(null); setNoticeUndo(null); },
    recommend: milliseconds => Platform.OS === "android"
      ? AccessibilityInfo.getRecommendedTimeoutMillis(milliseconds)
      : Promise.resolve(milliseconds),
  }));
  const dismissNotice = useCallback((expectedId?: number) => {
    if (expectedId !== undefined && expectedId !== currentNoticeId.current) return;
    noticeTimer.clear();
    setNotice(null);
    setNoticeUndo(null);
  }, [noticeTimer]);
  const pauseNotice = useCallback(() => noticeTimer.pause(), [noticeTimer]);
  const showNotice = useCallback((message: string, undo?: () => void | Promise<void>) => {
    setNoticeId(++currentNoticeId.current);
    setNotice(message);
    setNoticeUndo(() => undo ?? null);
    noticeTimer.start(Boolean(undo));
  }, [noticeTimer]);
  const [onboardingPreferences, setOnboardingPreferences] = useState(defaultOnboardingPreferences);
  useEffect(() => () => noticeTimer.clear(), [noticeTimer]);
  useEffect(() => {
    let active = true;
    let memberId: string | null | undefined;
    const stopChanges = subscribeQuickLogChanges((userId, mediaId) => {
      if (!active || userId !== memberId) return;
      const saved = getCachedQuickLogLibrary(userId);
      if (saved) setLibrary(saved);
      const entry = getCachedQuickLogEntry(userId, mediaId);
      if (!saved || (entry && !isEmptyQuickLogEntry(entry) && !saved.some((anime) => anime.id === mediaId))) {
        void refreshLibrary();
      }
    });
    const { data: { subscription } } = auth.onAuthStateChange((event, session) => {
      // The initial session can finish after a sign-in or sign-out. Same-member refreshes keep the library intact.
      if (!active || (event === "INITIAL_SESSION" && memberId !== undefined)) return;
      const next = session?.user.id ?? null;
      if (next === memberId) return;
      const previous = memberId;
      memberId = next;
      libraryAccount.current = next ? { id: next } : null;
      setLibraryUserId(next);
      setLibraryLoading(Boolean(next));
      setLibraryFailed(false);
      setLibrary([]);
      forgetTitleDetails();
      if (previous || event === "SIGNED_OUT") {
        dismissNotice();
        forgetQuickLogLibraries(); forgetUnreadNotificationCount();
        forgetFeeds(); forgetProfileCaches(); forgetUserProfiles(); forgetMediaCache(); forgetTrending();
        forgetTitleSearches(); forgetAlertSchedules(); forgetWeeklySchedules(); forgetAniListResponses(); void clearDeviceCache();
        void rescheduleAiringAlerts([], { enabled: false, minutesAfter: 0 }).catch(() => undefined);
        // Clear the previous member immediately during a direct account switch.
        if (next) void import("../widget/update").then(({ refreshUpNextWidget }) => refreshUpNextWidget(null, true)).catch(() => undefined);
      }
      if (next) {
        warmOwnProfile(next);
        void refreshLibrary();
      }
    });
    return () => { active = false; libraryAccount.current = null; stopChanges(); subscription.unsubscribe(); };
  }, [dismissNotice, refreshLibrary]);
  useEffect(() => {
    AsyncStorage.getItem(ONBOARDING_PREFERENCES_KEY).then((value) => {
      if (value) setOnboardingPreferences(JSON.parse(value) as OnboardingPreferences);
    }).catch(() => undefined);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    fetchPublicCatalog(controller.signal).then((items) => {
      setCatalog(items);
      setCatalogError(null);
    }).catch(() => setCatalogError("The catalog is unavailable. Check your connection and retry."))
      .finally(() => setCatalogLoading(false));
    return () => controller.abort();
  }, []);
  const updateQuickLog = useCallback((id: number, changes: Pick<Anime, "status" | "watched" | "favorite" | "following" | "score">) => {
    setLibrary((current) => current.map((item) => item.id === id ? { ...item, ...changes } : item));
  }, []);
  const saveOnboardingPreferences = useCallback(async (preferences: OnboardingPreferences) => {
    setOnboardingPreferences(preferences);
    await AsyncStorage.setItem(ONBOARDING_PREFERENCES_KEY, JSON.stringify(preferences));
  }, []);
  const libraryValue = useMemo(
    () => ({ library, libraryUserId, libraryLoading, libraryFailed, refreshLibrary, updateQuickLog }),
    [library, libraryUserId, libraryLoading, libraryFailed, refreshLibrary, updateQuickLog],
  );
  const catalogValue = useMemo(() => ({ catalog, catalogLoading, catalogError }), [catalog, catalogLoading, catalogError]);
  const noticesValue = useMemo(() => ({ notice, noticeId, noticeUndo }), [notice, noticeId, noticeUndo]);
  const actionsValue = useMemo(() => ({ showNotice, dismissNotice, pauseNotice }), [showNotice, dismissNotice, pauseNotice]);
  const preferencesValue = useMemo(() => ({ onboardingPreferences, saveOnboardingPreferences }), [onboardingPreferences, saveOnboardingPreferences]);
  return <LibraryContext.Provider value={libraryValue}>
    <CatalogContext.Provider value={catalogValue}>
      <PreferencesContext.Provider value={preferencesValue}>
        <NoticeActionsContext.Provider value={actionsValue}>
          <NoticesContext.Provider value={noticesValue}>{children}</NoticesContext.Provider>
        </NoticeActionsContext.Provider>
      </PreferencesContext.Provider>
    </CatalogContext.Provider>
  </LibraryContext.Provider>;
}
function required<T>(value: T | null): T {
  if (!value) throw new Error("AppDataProvider is required");
  return value;
}
export const useLibraryData = () => required(useContext(LibraryContext));
export const useCatalogData = () => required(useContext(CatalogContext));
export const useNotices = () => required(useContext(NoticesContext));
export const useNoticeActions = () => required(useContext(NoticeActionsContext));
export const useOnboardingPreferences = () => required(useContext(PreferencesContext));
/** Compatibility for callers migrating to the narrow contexts above. */
export function useAppData(): AppDataState {
  return { ...useLibraryData(), ...useCatalogData(), ...useNotices(), ...useNoticeActions(), ...useOnboardingPreferences() };
}
