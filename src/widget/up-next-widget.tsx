import { FlexWidget, ImageWidget, OverlapWidget, TextWidget } from "react-native-android-widget";
import { upcoming, whenLabel, type UpNextSnapshot } from "./up-next-data";

const TEXT = "#F4F4F5";
const MUTED = "#B4B4BD";
const ACCENT = "#FF8FB8";
const ROW = "rgba(10, 10, 12, 0.45)";
const WASH = require("../../assets/widget/up-next-wash.jpg");

const HEADER = 34;
const PAD = 12;
const GAP = 6;
const MIN_ROW = 52;
const MAX_ROW = 84;

/** How many rows fit, and how tall each is so the rows fill the widget instead of leaving a gap under them. */
export function upNextLayout(height: number, available: number): { rows: number; rowHeight: number } {
  const room = Math.max(MIN_ROW, height - HEADER - PAD * 2);
  const rows = Math.max(1, Math.min(5, available, Math.floor((room + GAP) / (MIN_ROW + GAP))));
  const rowHeight = Math.max(MIN_ROW, Math.min(MAX_ROW, Math.floor((room + GAP) / rows) - GAP));
  return { rows, rowHeight };
}

/**
 * The Up Next widget: your next episodes, soonest first, each opening its title, over the grainy light wash the Besto
 * Type card uses. Drawn by Android from this tree; only these widget primitives work here, not normal views.
 */
export function UpNextWidget({ snapshot, background = true, width, height }: { snapshot: UpNextSnapshot | null; background?: boolean; width: number; height: number }) {
  const all = upcoming(snapshot);
  const { rows, rowHeight } = upNextLayout(height, all.length);
  const items = all.slice(0, rows);
  const cover = rowHeight - 12;
  const big = rowHeight >= 70;
  // Without the wash the header sits on the wallpaper, which can be bright; a soft shadow keeps it legible.
  const lift = background ? {} : { textShadowColor: "#000000" as const, textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } };
  return <OverlapWidget clickAction="OPEN_APP" style={{ height: "match_parent", width: "match_parent", borderRadius: 22, overflow: "hidden" } }>
    {background ? <ImageWidget image={WASH} imageWidth={Math.max(1, width)} imageHeight={Math.max(1, height)} resizeMode="cover" radius={22} />
      : <FlexWidget style={{ height: "match_parent", width: "match_parent" }} />}
    <FlexWidget style={{ height: "match_parent", width: "match_parent", padding: PAD, flexDirection: "column" }}>
      <FlexWidget style={{ width: "match_parent", height: HEADER - 6, flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
        <TextWidget text="Up Next" style={{ fontSize: 15, fontWeight: "700", color: TEXT, ...lift }} />
        <TextWidget text={all.length > items.length ? `+${all.length - items.length} more this week` : "Besto Friendo"} style={{ fontSize: 11, color: MUTED, ...lift }} />
      </FlexWidget>
      {items.length ? items.map((item, index) => <FlexWidget key={item.id} clickAction="OPEN_URI" clickActionData={{ uri: `besto://anime/${item.id}` }}
        style={{ width: "match_parent", height: rowHeight, flexDirection: "row", alignItems: "center", backgroundColor: ROW, borderRadius: 14, padding: 6, marginTop: index ? GAP : 0 }}>
        {item.cover?.startsWith("https:") ? <ImageWidget image={item.cover as `https:${string}`} imageWidth={Math.round(cover * 0.72)} imageHeight={cover} radius={7} />
          : <FlexWidget style={{ width: Math.round(cover * 0.72), height: cover, borderRadius: 7, backgroundColor: ROW }} />}
        <FlexWidget style={{ flex: 1, flexDirection: "column", marginLeft: 10 }}>
          <TextWidget text={item.title} maxLines={big ? 2 : 1} truncate="END" style={{ fontSize: big ? 14 : 13, fontWeight: "700", color: TEXT }} />
          <TextWidget text={`${item.episode ? `Episode ${item.episode} · ` : ""}${whenLabel(item.at)}`} maxLines={1} style={{ fontSize: big ? 12 : 11, color: item.watching ? ACCENT : MUTED, marginTop: 3 }} />
        </FlexWidget>
      </FlexWidget>)
        : <FlexWidget style={{ flex: 1, width: "match_parent", alignItems: "center", justifyContent: "center" }}>
          <TextWidget text={!snapshot || snapshot.unavailable ? "Open Besto Friendo to load your schedule." : !snapshot.signedIn ? "Sign in with AniList to see your next episodes." : "No episodes from your list in the next 7 days."}
            style={{ fontSize: 12, color: MUTED, textAlign: "center" }} />
        </FlexWidget>}
    </FlexWidget>
  </OverlapWidget>;
}
