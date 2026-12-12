import { router } from "expo-router";
import { Linking } from "react-native";
import type { AppNotification, NotificationRoute } from "../data/anilist/notifications";
import { openProfile } from "../components/post-card";

/** The inbox and Android notification taps share the same destinations. */
export function openNotification(route: NotificationRoute | null, user?: AppNotification["user"]) {
  if (!route) return router.push("/notifications");
  if (route.kind === "post") return router.push({ pathname: "/post/[key]", params: { key: route.id } } as never);
  if (route.kind === "profile") {
    if (user) return openProfile(user);
    return router.push({ pathname: "/profile/[id]", params: { id: route.id } });
  }
  if (route.kind === "title") return router.push({ pathname: "/anime/[id]", params: { id: String(route.id) } });
  if (route.kind === "web" && /^https:\/\/anilist\.co\//i.test(route.url)) {
    void Linking.openURL(route.url).catch(() => router.push("/notifications"));
  } else router.push("/notifications");
}
