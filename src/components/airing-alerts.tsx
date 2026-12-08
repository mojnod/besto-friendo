import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";
import { askForNotifications, readAiringAlertPreferences, rescheduleAiringAlerts } from "../data/airing-alerts";
import { followedShows, quickLogSession, subscribeQuickLogChanges, subscribeShowFollows } from "../data/quick-log";

/**
 * Keeps the phone's scheduled new-episode alerts in step with the shows the member follows (data/airing-alerts),
 * and opens the show when an alert is tapped. Renders nothing.
 */
export function AiringAlerts() {
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) clearTimeout(timer);
      // Several quick library changes become one reschedule.
      timer = setTimeout(() => {
        void (async () => {
          const userId = await quickLogSession();
          if (!active || !userId) return;
          const [ids, prefs] = await Promise.all([followedShows(userId), readAiringAlertPreferences(userId)]);
          if (active) await rescheduleAiringAlerts(ids, prefs);
        })().catch(() => undefined);
      }, 1500);
    };
    refresh();
    const stopChanges = subscribeQuickLogChanges(refresh);
    // The first show followed is when to ask: that is what the permission is for.
    const stopFollows = subscribeShowFollows(() => { void askForNotifications().then((granted) => { if (granted) refresh(); }); });
    const appState = AppState.addEventListener("change", (state) => { if (state === "active") refresh(); });
    const tapped = Notifications.addNotificationResponseReceivedListener((response) => {
      const mediaId = Number(response.notification.request.content.data?.mediaId);
      if (Number.isInteger(mediaId) && mediaId > 0) router.push(`/anime/${mediaId}`);
    });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      stopChanges(); stopFollows(); appState.remove(); tapped.remove();
    };
  }, []);
  return null;
}
