import { memo } from "react";
import { Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useLibraryData } from "../data/app-data";
import { useUI } from "../design/ui";
import { displayScore } from "../data/score-format";
import { myTitles, statusTag, statusTagColor, type MyTitle } from "../data/my-title";
import { usePagePreference } from "../data/use-page-preference";

function usePosterTitle(mine: MyTitle | undefined): MyTitle | undefined {
  const [scores] = usePagePreference("showPosterScores");
  const [statuses] = usePagePreference("showPosterStatuses");
  return mine ? { score: scores ? mine.score : null, status: statuses ? mine.status : null, kind: mine.kind } : undefined;
}

/** The signed-in member's status and rating for a title, or undefined when they have neither. */
export function useMyTitle(animeId: number): MyTitle | undefined {
  const { library } = useLibraryData();
  return myTitles(library).get(animeId);
}

const shadow = { textShadowColor: "#000000", textShadowRadius: 3 } as const;

/**
 * The right-hand column of a poster's bottom gradient: your rating, in white so it never reads as the community score
 * (accent, on the left), with your watch status under it, the way the member count sits under the community score.
 * The status is in the website's colour for it. Nothing when you have neither.
 */
export function MyTitleColumn({ mine, scoreSize = 19 }: { mine: MyTitle | undefined; scoreSize?: number }) {
  return <PosterTitleColumn mine={usePosterTitle(mine)} scoreSize={scoreSize} />;
}

function PosterTitleColumn({ mine, scoreSize = 19 }: { mine: MyTitle | undefined; scoreSize?: number }) {
  const status = statusTag(mine?.status ?? null, mine?.kind);
  if (!mine || (mine.score == null && !status)) return null;
  const label = [status, mine.score != null ? `you rated ${displayScore(mine.score)}` : null].filter(Boolean).join(", ");
  return <View accessible accessibilityLabel={label.charAt(0).toUpperCase() + label.slice(1)} style={{ alignItems: "flex-end" }}>
    {mine.score != null && <Text style={{ color: "#FFFFFF", fontSize: scoreSize, lineHeight: scoreSize + 3, fontWeight: "900", fontVariant: ["tabular-nums"], ...shadow }}>{displayScore(mine.score)}</Text>}
    {!!status && <Text numberOfLines={1} style={{ color: statusTagColor(mine.status) ?? "#FFFFFF", fontSize: 11, fontWeight: "800", ...shadow }}>{status}</Text>}
  </View>;
}

/** A list row's line, on the theme's own background: "Completed · You rated 8.75". Nothing when you have neither. */
export function MyTitleLine({ mine }: { mine: MyTitle | undefined }) {
  const { c, s } = useUI();
  const status = statusTag(mine?.status ?? null, mine?.kind);
  if (!mine || (mine.score == null && !status)) return null;
  return <Text numberOfLines={1} style={[s.small, { fontSize: 11, color: c.text, fontWeight: "700" }]}>
    {[status, mine.score != null ? `You rated ${displayScore(mine.score)}` : null].filter(Boolean).join(" · ")}
  </Text>;
}

/** For a poster with no gradient of its own: your column at the bottom right, on a gradient just for it. */
export const MyTitleOverlay = memo(function MyTitleOverlay({ animeId, scoreSize = 15 }: { animeId: number; scoreSize?: number }) {
  const mine = usePosterTitle(useMyTitle(animeId));
  if (!mine || (mine.score == null && !mine.status)) return null;
  return <LinearGradient pointerEvents="none" colors={["#07090B00", "#07090BC0", "#07090BF0"]} locations={[0, 0.5, 1]}
    style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 7, paddingTop: 22, paddingBottom: 6, alignItems: "flex-end" }}>
    <PosterTitleColumn mine={mine} scoreSize={scoreSize} />
  </LinearGradient>;
});
