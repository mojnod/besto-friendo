import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";
import { askForNotifications, readAiringAlertPreferences, rescheduleAiringAlerts } from "../data/airing-alerts";
import { followedAiringTitles } from "../data/home-feed";
import { quickLogSession, subscribeFollowChanges } from "../data/quick-log";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/**
 * Keeps the phone's scheduled new-episode alerts in step with the shows the member follows (data/airing-alerts),
 * and opens the show when an alert is tapped. Renders nothing.
 */
export function AiringAlerts() {
  useEffect(() => {
    let active = true;
    let asked = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) clearTimeout(timer);
      // Several quick library changes become one reschedule.
      timer = setTimeout(() => {
        void (async () => {
          const userId = await quickLogSession();
          if (!active || !userId) return;
          const prefs = await readAiringAlertPreferences(userId);
          const ids = prefs.enabled ? (await followedAiringTitles(userId)).map((title) => title.id) : [];
          if (active && ids.length && !asked) {
            asked = true;
            await askForNotifications();
          }
          if (active) await rescheduleAiringAlerts(ids, prefs);
        })().catch(() => undefined);
      }, 1500);
    };
    refresh();
    const stopChanges = subscribeFollowChanges(refresh);
    const appState = AppState.addEventListener("change", (state) => { if (state === "active") refresh(); });
    const tapped = Notifications.addNotificationResponseReceivedListener((response) => {
      const mediaId = Number(response.notification.request.content.data?.mediaId);
      if (Number.isInteger(mediaId) && mediaId > 0) router.push(`/anime/${mediaId}`);
    });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      stopChanges(); appState.remove(); tapped.remove();
    };
  }, []);
  return null;
}
