import type { WidgetTaskHandlerProps } from "react-native-android-widget";
import { readUpNext, readWidgetBackground } from "./up-next-data";
import { UpNextWidget } from "./up-next-widget";

/** Android calls this when a widget is added, resized or due for its half-hourly redraw. */
export async function widgetTaskHandler({ widgetInfo, widgetAction, renderWidget }: WidgetTaskHandlerProps) {
  if (widgetInfo.widgetName !== "UpNext" || widgetAction === "WIDGET_DELETED" || widgetAction === "WIDGET_CLICK") return;
  const [snapshot, background] = await Promise.all([readUpNext(), readWidgetBackground(widgetInfo.widgetId)]);
  renderWidget(<UpNextWidget snapshot={snapshot} background={background} width={widgetInfo.width} height={widgetInfo.height} />);
}
