import { LoadingSpinner } from "../components/loading-spinner";
import { noteTouch } from "../design/idle";
import { noteAppOpened } from "../data/review-prompt";
import {
  Stack,
  ThemeProvider as NavigationThemeProvider,
  DarkTheme,
  DefaultTheme,
  useGlobalSearchParams,
} from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Button, useUI } from "../design/ui";
import { AppDataProvider, useOnboardingPreferences } from "../data/app-data";
import { ThemeProvider, useTheme } from "../design/theme";
import { MotionProvider, useReducedMotion } from "../design/motion";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import { useFonts } from "expo-font";
import { DISPLAY_FONTS } from "../design/fonts";
import * as SystemUI from "expo-system-ui";
import { OnboardingFlow } from "../components/onboarding-flow";
import { Notice } from "../components/app-ui";
import { DialogHost } from "../design/dialog";
import { ImageViewerHost } from "../components/image-viewer";
import { PosterQuickActionsProvider } from "../components/poster-quick-actions";
import { loadProgressJumps } from "../data/activity-progress";
import { ONBOARDING_KEY } from "../data/onboarding";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { auth } from "../data/auth";
import { AiringAlerts } from "../components/airing-alerts";
import { applyUpdateOnLaunch, applyUpdateOnReturn } from "../data/launch-update";
import { keepPhonesUpright } from "../design/orientation";
import { UpdateSplash } from "../components/update-splash";

// Phones stay upright and tablets turn freely; see design/orientation (the manifest no longer fixes it).
keepPhonesUpright();

// The launch screen (the Besto Friendo mark on ink black) stays up until the app knows who is signed in.
const LAUNCH_BACKGROUND = "#0B0B0D";
void SplashScreen.preventAutoHideAsync().catch(() => undefined);
// The window behind the app in the page colour, before anything draws. The theme otherwise follows the phone's
// light/dark setting, and the frosted bars (design/chrome-blur) fill their blur with this window colour wherever the
// page is see-through: in light mode that was white, and the bars came out grey over a black page.
void SystemUI.setBackgroundColorAsync(LAUNCH_BACKGROUND).catch(() => undefined);

export function ErrorBoundary({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  useEffect(() => { void SplashScreen.hideAsync().catch(() => undefined); }, []);
  const message = error?.message?.trim() || "Besto Friendo ran into an unexpected error. Please try again.";
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 28, gap: 16, backgroundColor: LAUNCH_BACKGROUND }}>
      <Text accessibilityRole="header" style={{ color: "#F5F5F7", fontSize: 20, fontWeight: "700", textAlign: "center" }}>
        Something went wrong
      </Text>
      <Text accessibilityRole="alert" numberOfLines={6} style={{ color: "#B4B4BE", fontSize: 15, lineHeight: 22, textAlign: "center", maxWidth: 360 }}>
        {message}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Try Again"
        onPress={() => void retry()}
        style={({ pressed }) => ({
          minHeight: 48,
          minWidth: 148,
          paddingHorizontal: 24,
          paddingVertical: 12,
          borderRadius: 24,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#FFFFFF",
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <Text style={{ color: LAUNCH_BACKGROUND, fontSize: 16, fontWeight: "700" }}>Try Again</Text>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  return (
    // Every touch is noted, so background work (the tab prefetch) waits for a pause in use (design/idle).
    <GestureHandlerRootView onTouchStart={noteTouch} style={{ flex: 1, backgroundColor: LAUNCH_BACKGROUND }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AppDataProvider>
            <MotionProvider>
              <AppGate />
            </MotionProvider>
          </AppDataProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
function AppGate() {
  const { c } = useUI();
  const { ready: themeReady } = useTheme();
  // The display face is bundled, so it loads in a moment; a failure falls back to the system font rather than waiting.
  const [fontsLoaded, fontError] = useFonts(DISPLAY_FONTS);
  const fontsReady = fontsLoaded || !!fontError;
  // Follow the chosen palette, so a light palette's bars blur against a light window.
  useEffect(() => { void SystemUI.setBackgroundColorAsync(c.background).catch(() => undefined); }, [c.background]);
  const { saveOnboardingPreferences } = useOnboardingPreferences();
  const [previewRequested, setPreviewRequested] = useState(false);
  const [storedOnboarded, setStoredOnboarded] = useState(false);
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [authAttempt, setAuthAttempt] = useState(0);
  const [authError, setAuthError] = useState("");
  const [previewDismissed, setPreviewDismissed] = useState(false);
  // A new update found just after launch downloads under an Updating screen and the app reloads into it,
  // so one open is enough to see it (launch-update). The splash never waits for the check.
  const [updateDownloading, setUpdateDownloading] = useState(false);
  useEffect(() => {
    void applyUpdateOnLaunch(undefined, { onDownloading: () => setUpdateDownloading(true) }).then(() => setUpdateDownloading(false));
    return applyUpdateOnReturn();
  }, []);
  const previewOnboarding = previewRequested && !previewDismissed;
  // One app open, for when to ask for a Play review (review-prompt).
  useEffect(() => { void noteAppOpened(); }, []);
  useEffect(() => {
    let active = true, sessionChanged = false, viewerChanged = false;
    const timer = setTimeout(() => { if (active) setAuthError("Your session is taking longer than expected. Check your connection and try again."); }, 8000);
    void Promise.all([
      AsyncStorage.getItem(ONBOARDING_KEY).catch(() => null),
      auth.getSession(),
    ]).then(([value, sessionResult]) => {
      if (!active || sessionChanged) return;
      if (sessionResult.error) throw sessionResult.error;
      clearTimeout(timer);
      setStoredOnboarded(value === "complete");
      if (!viewerChanged) setViewerId(sessionResult.data.session?.user.id ?? null);
      setAuthenticated((current) => current ?? Boolean(sessionResult.data.session?.user));
    }).catch(() => { if (active && !sessionChanged) { clearTimeout(timer); setAuthError("Your session could not be checked. Check your connection and try again."); } });
    const listener = auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "SIGNED_OUT") { sessionChanged = true; clearTimeout(timer); setViewerId(null); setAuthenticated(false); }
      if (event !== "INITIAL_SESSION" && session?.user.id) {
        viewerChanged = true;
        setViewerId(session.user.id);
      }
    });
    return () => { active = false; clearTimeout(timer); listener?.data.subscription.unsubscribe(); };
  }, [authAttempt]);
  // The launch screen stays until we know who is signed in, so a returning member never sees the welcome flash by; a slow network cannot keep it up for long.
  useEffect(() => {
    if (authenticated === null || !themeReady || !fontsReady) { const timer = setTimeout(() => void SplashScreen.hideAsync().catch(() => undefined), 4000); return () => clearTimeout(timer); }
    void SplashScreen.hideAsync().catch(() => undefined);
  }, [authenticated, themeReady, fontsReady]);
  useEffect(() => { if (viewerId) void loadProgressJumps(viewerId); }, [viewerId]);
  const content = authenticated === null && !previewOnboarding ? <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 28, gap: 18, backgroundColor: c.background }}>
    {authError ? <><Text accessibilityRole="alert" style={{ color: c.text, textAlign: "center" }}>{authError}</Text><Button title="Try Again" onPress={() => { setAuthError(""); setAuthAttempt((attempt) => attempt + 1); }} /></> : <LoadingSpinner label="Opening Besto Friendo" />}
  </View> : authenticated === false || previewOnboarding ? <OnboardingFlow startAtLogin={storedOnboarded && !previewOnboarding} onComplete={(preferences) => {
    void Promise.all([
      AsyncStorage.setItem(ONBOARDING_KEY, "complete"),
      saveOnboardingPreferences(preferences),
    ]);
    setStoredOnboarded(true);
    setAuthenticated(true);
    setPreviewDismissed(true);
  }} /> : <View style={{ flex: 1, backgroundColor: c.background }}><Navigation key={viewerId ?? undefined} /></View>;
  return <View style={{ flex: 1, backgroundColor: LAUNCH_BACKGROUND }}><OnboardingPreviewParam onChange={setPreviewRequested} />{content}{updateDownloading && <UpdateSplash background={LAUNCH_BACKGROUND} />}</View>;
}
function Navigation() {
  const { c } = useUI();
  const { dark } = useTheme();
  const reduced = useReducedMotion();
  const navigationTheme = useMemo(() => {
    const base = dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        background: c.background,
        card: c.background,
        border: c.border,
        text: c.text,
        primary: c.accent,
      },
    };
  }, [dark, c.background, c.border, c.text, c.accent]);
  return (
    <NavigationThemeProvider value={navigationTheme}>
      <PosterQuickActionsProvider>
        <View style={{ flex: 1 }}>
          <StatusBar style={dark ? "light" : "dark"} />
          <Stack
            screenOptions={{
              // ios_from_right runs in Android's short animation time (200 ms); slide_from_right took 400 ms.
              animation: reduced ? "none" : "ios_from_right",
              headerStyle: { backgroundColor: c.background },
              headerTintColor: c.text,
              contentStyle: { backgroundColor: c.background },
              headerShadowVisible: false,
            }}
          >
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="search" options={{ headerShown: false }} />
            <Stack.Screen name="browse" options={{ headerShown: false }} />
            {/* Where a Google or Discord sign-in comes back to: it only redirects, so it draws no header (its route name, "auth/callback", flashed up as one). */}
            <Stack.Screen name="auth/callback" options={{ headerShown: false, animation: "none" }} />
            <Stack.Screen name="messages" options={{ headerShown: false }} />
            <Stack.Screen name="notifications" options={{ headerShown: false, animation: reduced ? "none" : "ios_from_left" }} />
            <Stack.Screen name="home-settings" options={{ headerShown: false }} />
            <Stack.Screen name="library-settings" options={{ headerShown: false }} />
            <Stack.Screen name="rating-board" options={{ headerShown: false }} />
            <Stack.Screen name="pick-next" options={{ headerShown: false }} />
            <Stack.Screen name="anime/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="character/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="staff/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="studio/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="anime/[id]/reviews" options={{ headerShown: false }} />
            {/* Draws its own header; unregistered, the raw route name showed as the title while it loaded. */}
            <Stack.Screen name="anime/[id]/review/[reviewId]" options={{ headerShown: false }} />
            <Stack.Screen name="post/[key]" options={{ headerShown: false }} />
            <Stack.Screen name="episode-chat" options={{ headerShown: false }} />
            <Stack.Screen name="forum/[id]" options={{ headerShown: false }} />
            <Stack.Screen
              name="feature/[slug]"
              options={({ route }) => {
                const slug = (route.params as { slug?: string } | undefined)?.slug;
                // These routes draw a search bar. Set the native header options before the screen mounts.
                if (slug === "people") return { title: "Find People", headerShown: false };
                if (slug === "compatibility") return { title: "Compatible Viewers", headerShown: false };
                return { title: "Explore" };
              }}
            />
            <Stack.Screen name="settings" options={{ headerShown: false }} />
            <Stack.Screen name="appearance" options={{ title: "Appearance" }} />
            <Stack.Screen name="theme-studio" options={{ title: "Theme Studio" }} />
            <Stack.Screen name="title-history" options={{ title: "History" }} />
            {/* Draws its own header; without this it also got the default one. */}
            <Stack.Screen name="blocked-users" options={{ headerShown: false }} />
            <Stack.Screen name="translation" options={{ headerShown: false }} />
            <Stack.Screen name="notification-settings" options={{ headerShown: false }} />
            <Stack.Screen name="copyright" options={{ headerShown: false }} />
            <Stack.Screen name="help" options={{ headerShown: false }} />
            <Stack.Screen name="profile/[id]" options={{ headerShown: false }} />
            <Stack.Screen name="insights" options={{ title: "Recap" }} />
            <Stack.Screen name="quick-rate" options={{ headerShown: false }} />
            <Stack.Screen name="besto-type-reveal" options={{ headerShown: false, presentation: "fullScreenModal", animation: reduced ? "none" : "fade" }} />
            <Stack.Screen name="besto-type" options={{ headerShown: false }} />
            <Stack.Screen name="archetypes" options={{ headerShown: false }} />
            <Stack.Screen name="anime/[id]/write-review" options={{ headerShown: false }} />
          <Stack.Screen name="quick-log" options={{ headerShown: false, presentation: "transparentModal", gestureEnabled: false, animation: "none", contentStyle: { backgroundColor: "transparent" } }} />
          </Stack>
          <Notice />
          <DialogHost />
          <ImageViewerHost />
          <AiringAlerts />
        </View>
      </PosterQuickActionsProvider>
    </NavigationThemeProvider>
  );
}

/**
 * Reads ?onboarding=1 (a link that previews the welcome flow) on its own. useGlobalSearchParams re-renders on every
 * navigation; read in AppGate, it rebuilt the whole app shell (navigator, notices, dialogs, popups) on each tap.
 */
function OnboardingPreviewParam({ onChange }: { onChange: (requested: boolean) => void }) {
  const { onboarding } = useGlobalSearchParams<{ onboarding?: string }>();
  const requested = onboarding === "1";
  useEffect(() => { onChange(requested); }, [onChange, requested]);
  return null;
}
