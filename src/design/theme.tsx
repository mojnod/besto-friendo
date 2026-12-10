import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import { DEFAULT_PALETTE, palettes, type Palette, type ThemeColors } from "./palettes";
import { activeCustomTheme, contrastIssues, EMPTY_LIBRARY, foreground, resolveCustomTheme, type CustomTheme, type ThemeLibrary } from "./custom-theme";
import { createCustomThemeStore, themeStorageKey } from "../data/custom-theme-store";
import { customThemeRemote } from "../data/custom-themes";
import { auth } from "../data/auth";
import { messageOf } from "../data/error-message";
import { themeRequest } from "../data/theme-request";
export type { ThemeColors } from "./palettes";
export { palettes, type Palette } from "./palettes";
const PALETTE_KEY = "besto:palette:v1";
type ThemeState = { palette: Palette; setPalette: (palette: Palette) => void; colors: ThemeColors; dark: boolean; label: string;
  library: ThemeLibrary; custom: CustomTheme | null; plus: boolean; userId: string | null; ready: boolean; pending: boolean; syncError: string | null;
  saveLibrary: (library: ThemeLibrary) => Promise<void>; refreshThemes: (discardPending?: boolean) => Promise<void> };
const ThemeContext = createContext<ThemeState>({ palette: DEFAULT_PALETTE, setPalette: () => {}, ...palettes.classic,
  library: EMPTY_LIBRARY, custom: null, plus: false, userId: null, ready: false, pending: false, syncError: null,
  saveLibrary: async () => {}, refreshThemes: async () => {} });
type Store = ReturnType<typeof createCustomThemeStore>;

export function ThemeProvider({ children }: PropsWithChildren) {
  const [palette, setPaletteState] = useState<Palette>(DEFAULT_PALETTE);
  const [library, setLibrary] = useState<ThemeLibrary>(EMPTY_LIBRARY);
  const [userId, setUserId] = useState<string | null>(null);
  const [plus, setPlus] = useState(true);
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const store = useRef<Store | null>(null);
  const refreshFlight = useRef<{ target: Store; discard: boolean; promise: Promise<void> } | null>(null);
  const generation = useRef(0);
  const paletteChoice = useRef(0);
  const account = useRef<string | null | undefined>(undefined);
  const invalidate = useCallback(() => { generation.current += 1; }, []);
  const applyStore = useCallback((target: Store) => {
    if (store.current !== target) return;
    const state = target.get();
    setLibrary(state.library); setPending(state.pending);
    if (state.library.selection.kind === "preset") setPaletteState(state.library.selection.id);
  }, []);

  const refreshThemes = useCallback((discardPending = false): Promise<void> => {
    const target = store.current;
    if (!target) return Promise.resolve();
    const existing = refreshFlight.current;
    if (existing?.target === target && existing.discard === discardPending) return existing.promise;
    const epoch = generation.current;
    const promise = (existing?.target === target ? existing.promise.catch(() => undefined) : Promise.resolve()).then(async () => {
      if (epoch !== generation.current) return;
      try {
        setPlus(true);
        await target.refresh(discardPending);
        if (epoch !== generation.current) return;
        applyStore(target); setSyncError(null);
      } catch (error) {
        if (epoch === generation.current) { applyStore(target); setSyncError(messageOf(error, "Could not sync themes. Your changes are kept on this device.")); }
        throw error;
      }
    }).finally(() => { if (refreshFlight.current?.promise === promise) refreshFlight.current = null; });
    refreshFlight.current = { target, discard: discardPending, promise };
    return promise;
  }, [applyStore, userId]);

  useEffect(() => {
    let active = true;
    const openAccount = async () => {
      const epoch = ++generation.current;
      store.current = null;
      setPlus(true); setLibrary(EMPTY_LIBRARY); setPending(false); setSyncError(null); setUserId(null);
      try {
        const palettePromise = AsyncStorage.getItem(PALETTE_KEY);
        const [saved, sessionResult] = await Promise.all([
          palettePromise,
          auth.getSession().then(async (session) => {
            const id = session?.data.session?.user.id;
            if (!id) return null;
            const storageKey = themeStorageKey(id);
            const rawPromise = AsyncStorage.getItem(storageKey);
            const [savedPalette, raw] = await Promise.all([palettePromise, rawPromise]);
            const initialPalette = savedPalette && Object.hasOwn(palettes, savedPalette) ? savedPalette as Palette : DEFAULT_PALETTE;
            let cachedRaw: string | null | undefined = raw;
            const target = createCustomThemeStore(
              id,
              {
                getItem: (key) => {
                  if (cachedRaw !== undefined && key === storageKey) {
                    const hit = cachedRaw;
                    cachedRaw = undefined;
                    return Promise.resolve(hit);
                  }
                  return AsyncStorage.getItem(key);
                },
                setItem: (key, value) => AsyncStorage.setItem(key, value),
              },
              customThemeRemote(id),
              { ...EMPTY_LIBRARY, selection: { kind: "preset", id: initialPalette } },
            );
            let loadError: unknown = null;
            try { await target.load(); } catch (error) { loadError = error; }
            return { id, target, hydrated: raw !== null && !loadError, loadError };
          }),
        ]);
        if (!active || epoch !== generation.current) return;
        setPaletteState(saved && Object.hasOwn(palettes, saved) ? saved as Palette : DEFAULT_PALETTE);
        const id = sessionResult?.id ?? null;
        account.current = id;
        if (!id || !sessionResult) return;
        const { target, hydrated, loadError } = sessionResult;
        store.current = target; setUserId(id);
        if (loadError) throw loadError;
        applyStore(target);
        setPlus(true);
        setReady(true);
        if (!hydrated || target.get().pending) {
          await target.refresh();
          if (active && epoch === generation.current) { applyStore(target); setSyncError(null); }
        }
      } catch (error) {
        if (active && epoch === generation.current) setSyncError(messageOf(error, "Could not sync themes. Your saved themes are kept on this device."));
      } finally { if (active && epoch === generation.current) setReady(true); }
    };
    void openAccount();
    const listener = auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT") return;
      const nextAccount = session?.user.id ?? null;
      if (nextAccount === account.current) return;
      account.current = nextAccount;
      invalidate(); store.current = null;
      setPlus(true); setUserId(null); setLibrary(EMPTY_LIBRARY);
      setTimeout(() => { if (active) void openAccount(); }, 0);
    });
    return () => { active = false; invalidate(); listener.data.subscription.unsubscribe(); };
  }, [applyStore, invalidate]);
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => { if (state === "active") void refreshThemes().catch(() => undefined); });
    return () => listener.remove();
  }, [refreshThemes]);

  const saveLibrary = useCallback(async (next: ThemeLibrary) => {
    const target = store.current;
    if (!target) throw new Error("Sign in to save themes.");
    const epoch = generation.current;
    if (next.selection.kind === "custom") {
      const theme = next.themes.find((item) => item.id === next.selection.id);
      if (!theme || contrastIssues(theme.tokens, theme.dark).length) throw new Error("Improve contrast before applying this theme.");
    }
    const result = await target.commit(next);
    if (epoch !== generation.current) throw new Error("Your account changed. Your themes were kept with the previous account.");
    applyStore(target);
    setSyncError(result.error ? messageOf(result.error, "Saved on this device.") : null);
  }, [applyStore, plus]);
  const setPalette = useCallback((next: Palette) => {
    const choice = ++paletteChoice.current;
    setPaletteState(next);
    setLibrary((old) => ({ ...old, selection: { kind: "preset", id: next } }));
    void AsyncStorage.setItem(PALETTE_KEY, next).catch(() => undefined);
    const target = store.current;
    if (target) void target.commit((previous) => ({ ...previous, selection: { kind: "preset", id: next } })).then((result) => {
      if (choice !== paletteChoice.current) return;
      applyStore(target);
      if (store.current === target) setSyncError(result.error ? messageOf(result.error, "Preset saved here. Sync is pending.") : null);
    }).catch((error) => { if (store.current === target) setSyncError(messageOf(error, "Preset could not be saved.")); });
  }, [applyStore]);
  const custom = activeCustomTheme(library, plus);
  const safeCustom = useMemo(() => custom && !contrastIssues(custom.tokens, custom.dark).length ? custom : null, [custom]);
  const colors = useMemo(() => safeCustom ? resolveCustomTheme(safeCustom) : palettes[palette].colors, [safeCustom, palette]);
  const value = useMemo<ThemeState>(() => ({ palette, setPalette, colors, dark: safeCustom ? foreground(colors.background) === "#FFFFFF" : palettes[palette].dark,
    label: safeCustom?.name ?? palettes[palette].label, library, custom: safeCustom, plus, userId, ready, pending, syncError, saveLibrary, refreshThemes }),
  [palette, setPalette, colors, safeCustom, library, plus, userId, ready, pending, syncError, saveLibrary, refreshThemes]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
export function ThemePreviewProvider({ theme, children }: PropsWithChildren<{ theme: CustomTheme }>) {
  const parent = useContext(ThemeContext);
  const value = useMemo(() => ({ ...parent, colors: resolveCustomTheme(theme), dark: foreground(theme.tokens.background) === "#FFFFFF", label: theme.name }), [parent, theme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
export function useTheme() { return useContext(ThemeContext); }
