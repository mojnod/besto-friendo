import { useStrings } from "../data/languages";
import { useCallback, useEffect, useState } from "react";
import { AppState, Linking, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Notifications from "expo-notifications";
import { Button, useUI } from "../design/ui";
import { currentUserId } from "../data/auth";
import { DEFAULT_AIRING_ALERTS, askForNotifications, notificationsAllowed, readAiringAlertPreferences, rescheduleAiringAlerts, saveAiringAlertPreferences, type AiringAlertPreferences } from "../data/airing-alerts";
import { followedAiringTitles } from "../data/home-feed";
import { changeSocialCategory, readSocialPrefs, saveSocialPrefs, SOCIAL_CHANNEL, SOCIAL_LABELS, type Category, type SocialPrefs } from "../data/social-alerts";
import { ScreenHeader } from "../components/screen-header";

const DELAYS = [0, 15, 30, 60] as const;
type Permission = "granted" | "undetermined" | "denied";

export default function NotificationSettings() {
  const t = useStrings();
  const { c, s } = useUI();
  const userId = currentUserId();
  const [prefs, setPrefs] = useState<AiringAlertPreferences>(DEFAULT_AIRING_ALERTS);
  const [ready, setReady] = useState(false);
  const [permission, setPermission] = useState<Permission | null>(null);

  const [episodeAllowed, setEpisodeAllowed] = useState(false);
  const [socialAllowed, setSocialAllowed] = useState(true);
  const [schedule, setSchedule] = useState("");
  const checkPermission = useCallback(() => Notifications.getPermissionsAsync()
    .then(async (result) => {
      setPermission(result.granted ? "granted" : result.canAskAgain ? "undetermined" : "denied");
      setEpisodeAllowed(await notificationsAllowed());
      if (Platform.OS === "android") {
        const channel = await Notifications.getNotificationChannelAsync(SOCIAL_CHANNEL);
        setSocialAllowed(channel?.importance !== Notifications.AndroidImportance.NONE);
      }
    })
    .catch(() => setPermission("denied")), []);

  useEffect(() => {
    let active = true;
    void readAiringAlertPreferences(userId).then((next) => { if (active) { setPrefs(next); setReady(true); } });
    void checkPermission();
    // Coming back from the phone's settings screen.
    const subscription = AppState.addEventListener("change", (state) => { if (state === "active") void checkPermission(); });
    return () => { active = false; subscription.remove(); };
  }, [userId, checkPermission]);

  useEffect(() => {
    if (!ready || !episodeAllowed || !userId || !prefs.enabled || permission !== "granted") return;
    let active = true;
    void followedAiringTitles(userId).then(async (shows) => {
      if (!active) return;
      const count = await rescheduleAiringAlerts(shows.map((show) => show.id), prefs);
      if (active) setSchedule(count ? t(count === 1 ? "{n} episode alert scheduled." : "{n} episode alerts scheduled.").replace("{n}", String(count)) : t("No upcoming episodes scheduled in the next 14 days."));
    }).catch(() => { if (active) setSchedule(t("Could not schedule all alerts. Check your connection and phone settings.")); });
    return () => { active = false; };
  }, [ready, episodeAllowed, prefs, permission, userId, t]);

  function change(next: AiringAlertPreferences) {
    setSchedule("");
    setPrefs(next);
    void saveAiringAlertPreferences(userId, next).then(async () => {
      if (!userId) return;
      if (!next.enabled) await rescheduleAiringAlerts([], next);
    }).catch(() => undefined);
  }

  async function turnOn() {
    if (permission === "denied") { void Linking.openSettings().catch(() => undefined); return; }
    await askForNotifications();
    await checkPermission();
  }

  const allowed = permission === "granted";
  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <ScreenHeader title={t("Notifications")} />
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <Text style={s.body}>{t("This phone checks AniList for new episodes and social activity. You can choose which alerts to receive.")}</Text>
      {permission !== null && !allowed && <View style={{ gap: 12, backgroundColor: c.surface, borderColor: c.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, padding: 16 }}>
        <Text style={s.cardTitle}>{t("Notifications are off for Besto Friendo")}</Text>
        <Text style={s.small}>{t(permission === "denied" ? "Turn them on in your phone's settings." : "Allow notifications so episode alerts can reach you.")}</Text>
        <Button title={t(permission === "denied" ? "Open phone settings" : "Turn on notifications")} icon="notifications-outline" onPress={() => void turnOn()} />
      </View>}
      {allowed && (!episodeAllowed || !socialAllowed) && <Button title={t("Check blocked notification channels")} onPress={() => void Linking.openSettings()} />}
      {allowed && episodeAllowed && prefs.enabled && <Text style={s.small}>{schedule || t("Checking episode alerts…")}</Text>}
      <View style={[styles.group, { backgroundColor: c.surface, borderColor: c.border }]}>
        <View style={styles.row}>
          <View style={{ flex: 1, gap: 3 }}><Text style={s.cardTitle}>{t("New episodes")}</Text><Text style={s.small}>{t("Airing anime on your Watching and Planning lists")}</Text></View>
          <Switch accessibilityLabel="New episode alerts" disabled={!ready} value={prefs.enabled} onValueChange={(enabled) => change({ ...prefs, enabled })} trackColor={{ false: c.border, true: c.accent }} thumbColor={c.background} />
        </View>
        <View style={[styles.row, { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, opacity: prefs.enabled ? 1 : 0.5, flexDirection: "column", alignItems: "stretch", gap: 10 }]}>
          <Text style={s.cardTitle}>{t("When to alert")}</Text>
          <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {DELAYS.map((minutes) => {
              const selected = prefs.minutesAfter === minutes;
              return <Pressable key={minutes} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: !prefs.enabled }} disabled={!prefs.enabled} onPress={() => change({ ...prefs, minutesAfter: minutes })}
                style={({ pressed }) => ({ minHeight: 36, paddingHorizontal: 12, borderRadius: 18, justifyContent: "center", backgroundColor: selected ? c.accentSoft : "transparent", borderWidth: 1, borderColor: selected ? c.accent : c.border, opacity: pressed ? 0.75 : 1 })}>
                <Text style={{ color: selected ? c.accent : c.text, fontWeight: "700", fontSize: 13 }}>{minutes === 0 ? t("When it airs") : t("{n} min after").replace("{n}", String(minutes))}</Text>
              </Pressable>;
            })}
          </View>
          <Text style={s.small}>{t("Streaming sites often post an episode a little after broadcast.")}</Text>
        </View>
      </View>
      {userId && Platform.OS === "android" && <SocialSettings key={userId} id={userId} allowed={allowed && socialAllowed} />}
    </ScrollView>
  </SafeAreaView>;
}

function SocialSettings({ id, allowed }: { id: string; allowed: boolean }) {
  const t = useStrings();
  const { c, s } = useUI();
  const [prefs, setPrefs] = useState<SocialPrefs | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => { void readSocialPrefs(id).then(setPrefs); }, [id]);

  async function toggle(key: Category, enabled: boolean) {
    if (!prefs || busy) return;
    const next = changeSocialCategory(prefs, key, enabled);
    setBusy(true);
    setError(false);
    try {
      await saveSocialPrefs(id, next);
      setPrefs(next);
    } catch {
      setError(true);
      await saveSocialPrefs(id, prefs).catch(() => undefined);
    } finally { setBusy(false); }
  }

  return <>
    <Text style={s.sectionTitle}>{t("Social alerts")}</Text>
    <Text style={s.small}>{t("Android checks for unread activity about every 15 minutes or later. Battery settings can delay alerts. Message contents stay private.")}</Text>
    <View style={[styles.group, { backgroundColor: c.surface, borderColor: c.border }]}>
      {(Object.keys(SOCIAL_LABELS) as Category[]).map((key, index) => (
        <View key={key} style={[styles.row, { minHeight: 54, borderTopWidth: index ? StyleSheet.hairlineWidth : 0, borderTopColor: c.border }]}>
          <Text style={[s.cardTitle, { flex: 1 }]}>{t(SOCIAL_LABELS[key])}</Text>
          <Switch accessibilityLabel={t(SOCIAL_LABELS[key])} disabled={!prefs || busy || (!allowed && !prefs[key])}
            value={Boolean(prefs?.[key])} onValueChange={(enabled) => void toggle(key, enabled)}
            trackColor={{ false: c.border, true: c.accent }} thumbColor={c.background} />
        </View>
      ))}
    </View>
    {error && <Text accessibilityRole="alert" style={s.body}>{t("Could not change background alerts. Check Android background restrictions and try again.")}</Text>}
  </>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 40, gap: 16 },
  group: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, overflow: "hidden" },
  row: { minHeight: 72, flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingVertical: 12 },
});
