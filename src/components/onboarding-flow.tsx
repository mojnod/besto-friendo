import { useStrings } from "../data/languages";
import { AniListSignInButton } from "./anilist-sign-in-button";
import { useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { scheduleOnRN } from "react-native-worklets";
import * as Linking from "expo-linking";
import { useCatalogData } from "../data/app-data";
import { type OnboardingPreferences } from "../data/onboarding";
import { useEventCallback } from "../design/use-event-callback";
import { motion, ProgressBar, Reveal, StepTransition } from "../design/motion";
import { Button, Icon, useUI } from "../design/ui";
import { completeSignIn, hasPendingSignIn, isAuthConfigured, signInWithAniList } from "../data/session";
import { messageOf } from "../data/error-message";
import { OnboardingStory, STORY_SCENE_COUNT } from "./onboarding-story";
import { OnboardingWelcome } from "./onboarding-welcome";
import { pickOnboardingShows } from "../data/onboarding-demo";

const STORY_LAST_SCENE = STORY_SCENE_COUNT - 1;
const CONNECT_STEP = 3;
const ANILIST_SIGNUP = "https://anilist.co/signup";

const goals = [
  ["Track anime & manga", "checkmark-circle-outline"],
  ["Find my next anime", "compass-outline"],
  ["Discover my Besto Type", "sparkles-outline"],
  ["Find friends", "people-outline"],
  ["Share with the community", "chatbubbles-outline"],
] as const;

/** What signing in with AniList means here, said once before the browser opens. */
const CONNECT_POINTS = [
  ["cloud-outline", "Your list stays on AniList", "Anime and manga you add or rate here are saved to your AniList account, and everything already there shows up."],
  ["phone-portrait-outline", "Your Besto Type is worked out on this phone", "Besto Friendo has no servers and no accounts of its own. Google ML Kit processes text on your device and sends diagnostics and usage metrics to Google."],
  ["heart-outline", "Free and open source", "No ads, no subscriptions."],
] as const;

/**
 * First run: the welcome, the story, goals, then signing in with AniList. There are no Besto Friendo accounts,
 * so the last step is the only sign-in; someone without an AniList account makes one on AniList and comes back.
 */
export function OnboardingFlow({ onComplete, startAtLogin = false }: { onComplete: (preferences: OnboardingPreferences) => void; startAtLogin?: boolean }) {
  const t = useStrings();
  const { catalog } = useCatalogData();
  const { c, s } = useUI();
  const [step, setStep] = useState(startAtLogin ? CONNECT_STEP : 0);
  const [direction, setDirection] = useState<-1 | 1>(1);
  const [selectedGoals, setSelectedGoals] = useState<string[]>(["Track anime & manga", "Find my next anime"]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Someone who came straight to sign-in from the welcome goes back there, not through the goals.
  const [cameFromWelcome, setCameFromWelcome] = useState(startAtLogin);
  const candidates = useMemo(() => pickOnboardingShows(catalog.filter((anime) => anime.cover), 66), [catalog]);
  const progress = step <= 1 ? 0 : (step - 1) / 2;

  function move(next: number) {
    if (next > step && step === 2 && !selectedGoals.length) return;
    setDirection(next > step ? 1 : -1);
    setStep(Math.max(0, Math.min(CONNECT_STEP, next)));
  }
  function goBack() {
    if (step === CONNECT_STEP && cameFromWelcome) { setCameFromWelcome(false); setDirection(-1); setStep(0); return; }
    move(step - 1);
  }

  const completedRef = useRef(false);
  const finishOnboarding = useEventCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onComplete({ goals: selectedGoals, favoriteIds: [] });
  });
  const handleHardwareBack = useEventCallback(() => {
    if (step <= 1) return false;
    goBack();
    return true;
  });

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", handleHardwareBack);
    return () => subscription.remove();
  }, [handleHardwareBack]);

  useEffect(() => {
    if (step !== CONNECT_STEP) return;
    let active = true;
    const subscription = Linking.addEventListener("url", ({ url }) => {
      if (!url.includes("auth/callback") || !hasPendingSignIn()) return;
      setBusy(true);
      setError("");
      void completeSignIn(url, { fromCallback: true }).then((ok) => {
        if (active && ok) finishOnboarding();
      }).catch((cause) => {
        if (active) setError(messageOf(cause, "AniList sign-in did not finish. Please try again."));
      }).finally(() => {
        if (active) setBusy(false);
      });
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [step, finishOnboarding]);

  const swipe = Gesture.Pan()
    .enabled(!busy)
    .activeOffsetX([-18, 18])
    .failOffsetY([-14, 14])
    .onEnd((event) => {
      if (event.translationX < -motion.swipeDistance) scheduleOnRN(move, step + 1);
      if (event.translationX > motion.swipeDistance) scheduleOnRN(goBack);
    });

  async function connect() {
    setBusy(true);
    setError("");
    try {
      if (await signInWithAniList()) finishOnboarding();
    } catch (cause) {
      setError(messageOf(cause, "AniList sign-in did not finish. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  function toggleGoal(goal: string) {
    setSelectedGoals((items) => items.includes(goal) ? items.filter((item) => item !== goal) : [...items, goal]);
  }

  if (step === 0) return <OnboardingWelcome shows={candidates} onStart={() => move(1)} onLogin={() => { setCameFromWelcome(true); setDirection(1); setStep(CONNECT_STEP); }} />;
  if (step === 1) return <OnboardingStory anime={candidates} startAt={direction === -1 ? STORY_LAST_SCENE : 0} onDone={() => move(2)} onBack={() => move(0)} />;

  return <GestureDetector gesture={swipe} touchAction="pan-y"><SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
    <ProgressBar value={progress} color={c.accent} track={c.border} />
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 56, paddingHorizontal: 12 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Previous onboarding step" onPress={goBack} disabled={busy} style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}><Icon name="arrow-back" /></Pressable>
    </View>

    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 22, paddingTop: 12, paddingBottom: 12, maxWidth: 620, width: "100%", alignSelf: "center" }}>
      <StepTransition changeKey={step} direction={direction} style={{ flex: 1, gap: 24 }}>
      {step === 2 && <>
        <Reveal><View style={{ gap: 8 }}><Text accessibilityRole="header" style={s.title}>{t("What Brings You Here?")}</Text><Text style={s.body}>{t("Choose any that fit. This sets the order of your Home essentials.")}</Text></View></Reveal>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
          {goals.map(([goal, icon], index) => {
            const selected = selectedGoals.includes(goal);
            return <Reveal key={goal} index={index + 1} style={{ width: index === goals.length - 1 ? "100%" : "48%" }}><Reveal changeKey={selected} distance={0} scaleFrom={0.95} fade={false}><Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selected }} onPress={() => toggleGoal(goal)} style={({ pressed }) => ({ width: "100%", minHeight: index === goals.length - 1 ? 92 : 118, borderRadius: 20, padding: 16, justifyContent: "space-between", backgroundColor: selected ? c.accentSoft : c.surface, borderWidth: 1, borderColor: selected ? c.accent : c.border, opacity: pressed ? 0.68 : 1 })}><Icon name={icon} color={selected ? c.accent : c.muted} size={26} /><View style={{ gap: 5 }}><Text style={s.cardTitle}>{t(goal)}</Text>{selected && <Text style={s.meta}>{t("Selected")}</Text>}</View></Pressable></Reveal></Reveal>;
          })}
        </View>
        <View style={{ flex: 1 }} />
      </>}

      {step === CONNECT_STEP && <View style={{ gap: 20 }}>
        <Reveal><View style={{ gap: 8 }}>
          <Text accessibilityRole="header" style={s.title}>{t("Sign in with AniList")}</Text>
          <Text style={s.body}>{t("Besto Friendo runs on your AniList account. AniList opens in a browser to ask for your permission, then sends you back here.")}</Text>
        </View></Reveal>
        <View style={{ gap: 14 }}>
          {CONNECT_POINTS.map(([icon, title, body], index) => <Reveal key={title} index={index + 1}><View style={{ flexDirection: "row", gap: 14, alignItems: "flex-start" }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.accentSoft, alignItems: "center", justifyContent: "center" }}><Icon name={icon} size={20} color={c.accent} /></View>
            <View style={{ flex: 1, gap: 3 }}><Text style={s.cardTitle}>{t(title)}</Text><Text style={s.small}>{t(body)}</Text></View>
          </View></Reveal>)}
        </View>
        {!isAuthConfigured && <Text accessibilityRole="alert" style={[s.small, { color: c.error }]}>This build has no AniList client ID, so sign-in cannot open. Set EXPO_PUBLIC_ANILIST_CLIENT_ID (see the README).</Text>}
        {!!error && <Text accessibilityRole="alert" style={[s.small, { color: c.error }]}>{error}</Text>}
      </View>}
      </StepTransition>
    </ScrollView>
    <View style={{ width: "100%", maxWidth: 620, alignSelf: "center", paddingHorizontal: 22, paddingTop: 10, paddingBottom: 30, gap: 6 }}>
      {step === 2 && <Button title="Continue" onPress={() => move(CONNECT_STEP)} disabled={!selectedGoals.length} />}
      {step === CONNECT_STEP && <>
        <AniListSignInButton onPress={() => void connect()} busy={busy} disabled={!isAuthConfigured} />
        <View style={{ alignItems: "center" }}><Pressable accessibilityRole="link" onPress={() => void Linking.openURL(ANILIST_SIGNUP)} hitSlop={8} style={{ minHeight: 40, justifyContent: "center", paddingHorizontal: 12 }}><Text style={s.link}>{t("New to AniList? Create a Free Account")}</Text></Pressable></View>
      </>}
    </View>
  </SafeAreaView></GestureDetector>;
}
