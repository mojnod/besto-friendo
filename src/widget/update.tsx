import { Platform } from "react-native";
import type { ScheduleEntry } from "../data/airing-schedule";
import { readWidgetBackground, upNextItems, writeUpNext, type UpNextSnapshot } from "./up-next-data";
import { UpNextWidget } from "./up-next-widget";

/** Saves the next episodes from the schedule the app just loaded and redraws any Up Next widgets on the home screen. */
export async function refreshUpNextWidget(entries: readonly ScheduleEntry[], followed: ReadonlyMap<number, "plan" | "watching">, signedIn: boolean) {
  if (Platform.OS !== "android") return;
  const snapshot: UpNextSnapshot = { savedAt: Date.now(), signedIn, items: upNextItems(entries, followed) };
  await writeUpNext(snapshot);
  await redraw(snapshot);
}

async function redraw(snapshot: UpNextSnapshot | null) {
  try {
    const { requestWidgetUpdate } = await import("react-native-android-widget");
    await requestWidgetUpdate({ widgetName: "UpNext", renderWidget: async (info) => <UpNextWidget snapshot={snapshot} background={await readWidgetBackground(info.widgetId)} width={info.width} height={info.height} /> });
  } catch { /* No widget on the home screen, or a build without the widget module. */ }
}
