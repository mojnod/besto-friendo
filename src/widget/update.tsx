import { Platform } from "react-native";
import type { Anime } from "../data/anime";
import { librarySnapshot, readWidgetBackground, writeUpNext, type UpNextSnapshot } from "./up-next-data";
import { UpNextWidget } from "./up-next-widget";

// Keep redraws in order so an earlier account cannot finish after sign-out.
let pending = Promise.resolve();
export function refreshUpNextWidget(library: readonly Anime[] | null, signedIn: boolean) {
  if (Platform.OS !== "android") return;
  const snapshot = librarySnapshot(library, signedIn);
  pending = pending.catch(() => undefined).then(async () => {
    await writeUpNext(snapshot);
    await redraw(snapshot);
  });
  return pending;
}

async function redraw(snapshot: UpNextSnapshot | null) {
  try {
    const { requestWidgetUpdate } = await import("react-native-android-widget");
    await requestWidgetUpdate({ widgetName: "UpNext", renderWidget: async (info) => <UpNextWidget snapshot={snapshot} background={await readWidgetBackground(info.widgetId)} width={info.width} height={info.height} /> });
  } catch { /* No widget on the home screen, or a build without the widget module. */ }
}
