import { useEffect, useState, type Ref } from "react";
import { Text, View, type ViewStyle } from "react-native";
import { Image } from "expo-image";
import type { TasteInsights } from "../data/taste-insights";
import { recapStory, type RecapShareFormat, type RecapShareKind } from "../data/recap-story";
import { withAlpha } from "../data/chart-colors";
import { formatScore } from "../data/rating-buckets";
import type { Milestone, RecapInsights, RatingTake } from "../data/recap-insights";
import { Wordmark } from "./wordmark";
import { DISPLAY_FONT } from "../design/fonts";

type RatedTitle = TasteInsights["top_rated"][number];

// The card is a print canvas, the same on every theme: ink black, lit by the member's own Besto Type. The light is the
// Besto Type card's sweep of grainy light, redrawn at the card's shape (scripts/recap-wash.py), in the strongest
// family's colour shading into the second's. Without a Besto Type yet, it falls back to Besto red and slate.
const INK = "#0B0B0D";
const WHITE = "#FFFFFF";
const MUTED = "#B4B7BF";
const FALLBACK = ["#E5343F", "#4B5D73"] as const;
const WASH = {
  story: [require("../../assets/recap-wash/band-2-story.png"), require("../../assets/recap-wash/band-story.png"), require("../../assets/recap-wash/core-story.png")],
  square: [require("../../assets/recap-wash/band-2-square.png"), require("../../assets/recap-wash/band-square.png"), require("../../assets/recap-wash/core-square.png")],
};
// Headlines and figures in the display face (design/fonts), tight, so the numbers read as the poster. The face carries
// its own weight; a fontWeight on top would make Android fake a bolder one.
const DISPLAY = { fontFamily: DISPLAY_FONT, letterSpacing: -0.6 };

/** `hex` moved `amount` of the way to white. */
function lift(hex: string, amount: number) {
  const n = parseInt(hex.slice(1, 7), 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 255) + (255 - ((n >> shift) & 255)) * amount).toString(16).padStart(2, "0");
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

/** The light behind a card's content: the second colour's stretch of the arc, the first's, then the bright ridge. */
function RecapWash({ first, second, format }: { first: string; second: string; format: RecapShareFormat }) {
  const tints = [second, first, lift(first, 0.75)];
  const opacity = [0.62, 0.66, 0.3];
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: "absolute", inset: 0 }}>
    {WASH[format].map((source, index) => <Image key={index} source={source} contentFit="fill" tintColor={tints[index]} transition={0} style={{ position: "absolute", inset: 0, opacity: opacity[index] }} />)}
  </View>;
}

/** A fixed print canvas: the preview and the captured image use the same artwork and dimensions. */
export function RecapStoryCard({ recap, titles, favoritesLabel = "HIGHEST RATED", insights, milestones = [], username, avatarUrl, personaColor, personaSecond, personaName, kind = "summary", format = "story", captureRef, onReady }: {
  recap: TasteInsights;
  /** Every card's posters, as the recap's Highest Rated tab shows them; the watched titles when that list is empty. */
  titles?: RatedTitle[];
  favoritesLabel?: string;
  /** Hidden gems, hot takes and the scorecard, for their cards. */
  insights?: RecapInsights | null;
  /** Fastest and longest finishes, for the milestones card. */
  milestones?: Milestone[];
  username?: string | null;
  avatarUrl?: string | null;
  /** The Besto Type's strongest and second family colours: the card's light, and its accent. */
  personaColor?: string;
  personaSecond?: string;
  personaName?: string;
  kind?: RecapShareKind;
  format?: RecapShareFormat;
  captureRef?: Ref<View>;
  onReady?: (ready: boolean) => void;
}) {
  // The card keeps its own colours on every theme; `c` stands in for them so the layout below reads as before.
  const c = { hero: INK, heroText: WHITE, heroMuted: MUTED };
  const first = personaColor ?? FALLBACK[0];
  const second = personaSecond ?? (personaColor ? lift(personaColor, 0.4) : FALLBACK[1]);
  // Figures take the first colour lifted a little, so they stay bright on black.
  const storyAccent = lift(first, 0.25);
  const identity = first;
  const story = recapStory(recap);
  const [width, setWidth] = useState(0);
  const [settled, setSettled] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const square = format === "square";
  const scale = (width || 335) / 335;
  const height = square ? 335 : 335 * 16 / 9;
  const avatarSize = square ? 28 : 40;
  // Posters carry the card: up to ten on the overview story, five elsewhere; the square taste card has no room.
  const posterCount = kind === "summary" ? square ? 5 : 10 : kind === "taste" ? square ? 0 : 5 : kind === "milestones" ? square ? 0 : 5 : 5;
  const ranked = titles?.length ? titles : recap.top_rated;
  // The overview, taste and milestones walls show what was watched, not only what was rated: the ranked titles first,
  // then the rest of the rated ones, then anything else watched in the period, each title once.
  const wall = [...ranked, ...(recap.rated ?? []), ...(recap.finishes ?? []).map((row) => ({ ...row, score: 0 }))]
    .filter((row, index, rows) => rows.findIndex((other) => other.mal_id === row.mal_id) === index);
  const picks = (kind === "favorites" ? ranked : wall).slice(0, posterCount);
  // Hidden gems and hot takes, two of each on a story and one of each on a square post.
  const takes = [...(insights?.gems ?? []).slice(0, square ? 1 : 2).map((row) => ({ ...row, gem: true })), ...(insights?.takes ?? []).slice(0, square ? 1 : 2).map((row) => ({ ...row, gem: false }))];
  const scorecard = insights?.scorecard ?? null;
  const shown = kind === "takes" ? takes : kind === "scorecard" ? scorecard?.top ?? [] : picks;
  const imageKeys = shown.map((item) => item.cover_image).filter((uri): uri is string => Boolean(uri));
  const ready = width > 0 && imageKeys.every((uri) => settled[uri]) && (!avatarUrl || settled[avatarUrl]);
  useEffect(() => { onReady?.(ready); }, [onReady, ready]);
  const area = (x: number, y: number, w: number, h?: number): ViewStyle => ({ position: "absolute", left: x * scale, top: y * scale, width: w * scale, ...(h == null ? {} : { height: h * scale }) });
  const text = (size: number, color = c.heroText) => ({ color, fontSize: size * scale, lineHeight: (size + 4) * scale });
  const poster = (anime: Pick<RatedTitle, "mal_id" | "title" | "cover_image">, style: ViewStyle) => <View key={anime.mal_id} style={[{ borderRadius: 7 * scale, borderWidth: 1 * scale, borderColor: withAlpha(WHITE, 0.12), backgroundColor: "#16161A", overflow: "hidden" }, style]}>
    <View style={{ position: "absolute", inset: 0, justifyContent: "center", alignItems: "center", padding: 4, backgroundColor: withAlpha(storyAccent, 0.12) }}>
      <Text allowFontScaling={false} numberOfLines={3} style={[text(10), { textAlign: "center", fontWeight: "700" }]}>{anime.title}</Text>
    </View>
    {!!anime.cover_image && !failed[anime.cover_image] && <Image source={{ uri: anime.cover_image }} accessibilityLabel={anime.title} contentFit="cover" transition={0} style={{ width: "100%", height: "100%" }}
      onLoad={() => setSettled((previous) => ({ ...previous, [anime.cover_image!]: true }))}
      onError={() => { setFailed((previous) => ({ ...previous, [anime.cover_image!]: true })); setSettled((previous) => ({ ...previous, [anime.cover_image!]: true })); }} />}
  </View>;
  const label = { summary: "WATCHING RECAP", favorites: favoritesLabel, taste: "TASTE RECAP", takes: "HOT TAKES", scorecard: "SCORECARD", milestones: "MILESTONES" }[kind];
  const takeRow = (row: RatingTake & { gem: boolean }) => <View key={`${row.gem}:${row.mal_id}`} style={{ flexDirection: "row", alignItems: "center", gap: 10 * scale, minHeight: (square ? 46 : 62) * scale }}>
    {poster(row, { width: (square ? 30 : 40) * scale, height: (square ? 43 : 57) * scale })}
    <View style={{ flex: 1, gap: 3 * scale }}>
      <Text allowFontScaling={false} numberOfLines={square ? 1 : 2} style={[text(square ? 11 : 13), { fontWeight: "800" }]}>{row.title}</Text>
      <Text allowFontScaling={false} style={text(square ? 9 : 10, c.heroMuted)}>Me <Text style={{ color: storyAccent, fontWeight: "900" }}>{formatScore(row.score)}</Text> · AniList {row.community.toFixed(1)}</Text>
    </View>
    <Text allowFontScaling={false} style={[text(square ? 15 : 20), DISPLAY]}>{row.difference > 0 ? "+" : "−"}{Math.abs(row.difference).toFixed(1)}</Text>
  </View>;
  // The milestones card: the finishes worth remembering, then the period's totals to fill four tiles.
  const tiles = [
    ...milestones.map((mark) => ({ caption: mark.key === "fastest" ? "FASTEST FINISH" : "LONGEST SHOW", value: mark.value, detail: mark.key === "fastest" ? `${mark.title} · ${mark.detail}` : mark.title })),
    { caption: "EPISODES", value: recap.extras.episodes.toLocaleString(), detail: "watched" },
    { caption: "WATCH TIME", value: story.time, detail: "estimated" },
    ...recap.extras.longestStreak ? [{ caption: "LONGEST STREAK", value: `${recap.extras.longestStreak} days`, detail: "in a row" }] : [],
    { caption: "FINISHED", value: String(recap.completed), detail: recap.completed === 1 ? "title" : "titles" },
  ].slice(0, 4);
  return <View ref={captureRef} collapsable={false} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} accessibilityLabel={`${story.period} recap card: ${kind}`}
    style={{ width: "100%", aspectRatio: square ? 1 : 9 / 16, borderRadius: 20, overflow: "hidden", backgroundColor: INK }}>
    <RecapWash first={first} second={second} format={format} />
    <View style={[area(20, 20, 295, 24), { flexDirection: "row", justifyContent: "space-between", alignItems: "center" }]}>
      <Wordmark color={c.heroText} size={13 * scale} />
      <Text allowFontScaling={false} style={[text(9, storyAccent), { fontWeight: "800", letterSpacing: 1 }]}>{label}</Text>
    </View>
    <View style={[area(20, 58, 295), { flexDirection: "row", alignItems: "center", gap: 10 * scale }]}>
      <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={[text(square ? 24 : 32), DISPLAY, { letterSpacing: -1.2 * scale, flexShrink: 1 }]}>{story.period}</Text>
      {story.inProgress && <View style={{ borderRadius: 6 * scale, paddingHorizontal: 6 * scale, paddingVertical: 3 * scale, backgroundColor: withAlpha(storyAccent, 0.14) }}><Text allowFontScaling={false} style={[text(8, storyAccent), { fontWeight: "800" }]}>SO FAR</Text></View>}
    </View>

    {kind === "summary" && <>
      {/* A wall of the period's posters: one row on the post, up to two on the story, centred when there are few. */}
      <View style={[area(20, square ? 96 : 110, 295), { flexDirection: "row", flexWrap: "wrap", justifyContent: picks.length < 5 ? "center" : "flex-start", gap: 6 * scale }]}>
        {picks.length ? picks.map((anime, index) => poster(anime, { width: 54.2 * scale, height: (square ? 74 : 78) * scale, transform: [{ rotate: `${index % 2 ? 2 : -2}deg` }] }))
          : <View style={{ height: (square ? 74 : 78) * scale, justifyContent: "center" }}><Text allowFontScaling={false} style={[text(square ? 18 : 24), DISPLAY]}>{recap.extras.titlesWatched} {recap.extras.titlesWatched === 1 ? "title" : "titles"} watched</Text></View>}
      </View>
      <View style={[area(20, square ? 182 : picks.length > 5 ? 290 : 210, 295), { flexDirection: "row", alignItems: "baseline", gap: 10 * scale }]}>
        <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={[text(square ? 34 : 60, storyAccent), DISPLAY, { letterSpacing: -2 * scale, maxWidth: 190 * scale }]}>{story.lead.value}</Text>
        <Text allowFontScaling={false} style={[text(square ? 12 : 15, c.heroMuted), { flex: 1 }]}>{story.lead.label}</Text>
      </View>
      <View style={[area(20, square ? 226 : picks.length > 5 ? 372 : 292, 295), { flexDirection: "row", borderTopWidth: 1, borderTopColor: withAlpha(c.heroMuted, 0.3), paddingTop: (square ? 6 : 12) * scale }]}>
        {[recap.completed ? [recap.completed, "finished"] : [recap.extras.titlesWatched, recap.extras.titlesWatched === 1 ? "title watched" : "titles watched"], [story.time, "est. watch time"], [recap.extras.longestStreak ? `${recap.extras.longestStreak}d` : "—", "longest streak"]].map(([value, name]) => <View key={name} style={{ flex: 1, gap: 3 * scale }}>
          <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={[text(square ? 15 : 24), DISPLAY]}>{value}</Text>
          <Text allowFontScaling={false} style={text(square ? 8 : 9, c.heroMuted)}>{name}</Text>
        </View>)}
      </View>
      {!square && !!story.genres.length && <View style={[area(20, picks.length > 5 ? 450 : 372, 295), { flexDirection: "row", flexWrap: "wrap", gap: 6 * scale }]}>
        <Text allowFontScaling={false} style={[text(9, c.heroMuted), { width: "100%", marginBottom: 2 * scale }]}>TOP GENRES</Text>
        {story.genres.slice(0, 3).map((genre, index) => <View key={genre.name} style={{ paddingHorizontal: 10 * scale, paddingVertical: 5 * scale, borderRadius: 14 * scale, backgroundColor: withAlpha(index ? WHITE : first, index ? 0.08 : 0.2) }}>
          <Text allowFontScaling={false} style={[text(13, index ? WHITE : storyAccent), { fontWeight: "800" }]}>{genre.name}</Text>
        </View>)}
      </View>}
    </>}

    {/* The story: number one as a tall poster beside a two-by-two of the next four, each with its rank. */}
    {kind === "favorites" && !square && !!picks.length && <>
      {(() => {
        const big = { w: 112, h: 244 }, small = { w: (295 - 112 - 12) / 2, h: 119 };
        return picks.map((anime, index) => {
          const cell = index === 0 ? area(20, 112, big.w, big.h) : area(20 + big.w + 6 + ((index - 1) % 2) * (small.w + 6), 112 + Math.floor((index - 1) / 2) * (small.h + 6), small.w, small.h);
          return <View key={anime.mal_id} style={cell}>
            {poster(anime, { width: "100%", height: "100%" })}
            <View style={{ position: "absolute", top: 6 * scale, left: 6 * scale, minWidth: 22 * scale, height: 22 * scale, paddingHorizontal: 5 * scale, borderRadius: 11 * scale, alignItems: "center", justifyContent: "center", backgroundColor: index ? withAlpha(INK, 0.8) : first }}>
              <Text allowFontScaling={false} style={[text(10, index ? WHITE : INK), { fontWeight: "900" }]}>{String(index + 1).padStart(2, "0")}</Text>
            </View>
          </View>;
        });
      })()}
      <View style={[area(20, 372, 295), { gap: 6 * scale }]}>
        <Text allowFontScaling={false} numberOfLines={2} style={[text(24), DISPLAY]}>{picks[0].title}</Text>
        <Text allowFontScaling={false} style={[text(16, storyAccent), { fontWeight: "900" }]}>{formatScore(Number(picks[0].score))} / 10</Text>
      </View>
      {recap.average_logged_score != null && <View style={[area(20, 470, 295, 48), { borderTopWidth: 1, borderTopColor: withAlpha(c.heroMuted, 0.3), paddingTop: 12 * scale, flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }]}><Text allowFontScaling={false} style={text(12, c.heroMuted)}>Watched titles’ average</Text><Text allowFontScaling={false} style={[text(22), DISPLAY]}>{Number(recap.average_logged_score).toFixed(1)}</Text></View>}
    </>}

    {kind === "favorites" && square && !!picks.length && <>
      {poster(picks[0], area(20, square ? 104 : 132, square ? 92 : 142, square ? 132 : 204))}
      <View style={[area(26, square ? 110 : 138, 25, 25), { backgroundColor: storyAccent, borderRadius: 12 * scale, alignItems: "center", justifyContent: "center" }]}><Text allowFontScaling={false} style={[text(11, c.hero), { fontWeight: "900" }]}>01</Text></View>
      <View style={[area(square ? 126 : 178, square ? 104 : 132, square ? 189 : 137), { gap: (square ? 6 : 10) * scale }]}>
        {picks.slice(1).map((anime, index) => <View key={anime.mal_id} style={{ flexDirection: "row", gap: 6 * scale, minHeight: (square ? 28 : 40) * scale, alignItems: "center" }}>
          {poster(anime, { width: (square ? 20 : 26) * scale, height: (square ? 28 : 38) * scale })}
          <View style={{ flex: 1, gap: 2 * scale }}><Text allowFontScaling={false} numberOfLines={square ? 1 : 2} style={[text(square ? 10 : 11), { fontWeight: "700" }]}>{String(index + 2).padStart(2, "0")} {anime.title}</Text>{!square && <Text allowFontScaling={false} style={[text(10, storyAccent), { fontWeight: "800" }]}>{formatScore(Number(anime.score))}</Text>}</View>
          {square && <Text allowFontScaling={false} style={[text(10, storyAccent), { fontWeight: "800" }]}>{formatScore(Number(anime.score))}</Text>}
        </View>)}
      </View>
      <View style={[area(20, square ? 238 : 356, 295), { gap: (square ? 4 : 6) * scale }]}>
        <Text allowFontScaling={false} numberOfLines={square ? 1 : 2} style={[text(square ? 15 : 22), DISPLAY]}>{picks[0].title}</Text>
        <Text allowFontScaling={false} style={[text(square ? 11 : 15, storyAccent), { fontWeight: "800" }]}>{formatScore(Number(picks[0].score))} / 10</Text>
      </View>
      {!square && recap.average_logged_score != null && <View style={[area(20, 464, 295, 54), { borderTopWidth: 1, borderTopColor: withAlpha(c.heroMuted, 0.3), paddingTop: 12 * scale, flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" }]}><Text allowFontScaling={false} style={text(12, c.heroMuted)}>Watched titles’ average</Text><Text allowFontScaling={false} style={[text(22), { fontWeight: "800" }]}>{Number(recap.average_logged_score).toFixed(1)}</Text></View>}
    </>}

    {kind === "taste" && <>
      <View style={area(20, square ? 100 : 130, 295)}><Text allowFontScaling={false} style={text(9, c.heroMuted)}>TOP GENRE</Text><Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={[text(square ? 26 : 38, storyAccent), DISPLAY, { letterSpacing: -1.5 * scale }]}>{story.genres[0]?.name ?? "—"}</Text></View>
      <View style={[area(20, square ? 164 : 214, 295), { gap: (square ? 12 : 18) * scale }]}>
        {story.genres.slice(0, 3).map((genre, index) => <View key={genre.name} style={{ gap: 6 * scale }}>
          <View style={{ flexDirection: "row", gap: 10 * scale }}><Text allowFontScaling={false} style={[text(10, storyAccent), { fontWeight: "800" }]}>0{index + 1}</Text><Text allowFontScaling={false} numberOfLines={1} style={[text(square ? 12 : 16), { flex: 1, fontWeight: "700" }]}>{genre.name}</Text><Text allowFontScaling={false} style={text(11, c.heroMuted)}>{genre.count} {genre.count === 1 ? "title" : "titles"}</Text></View>
          <View style={{ height: 6 * scale, borderRadius: 3 * scale, backgroundColor: withAlpha(c.heroMuted, 0.15) }}><View style={{ width: `${genre.count / Math.max(1, story.genres[0]?.count ?? 0) * 100}%`, height: "100%", borderRadius: 3 * scale, backgroundColor: storyAccent, opacity: 1 - index * 0.2 }} /></View>
        </View>)}
      </View>
      {!square && !!picks.length && <View style={[area(20, 392, 295), { flexDirection: "row", gap: 6 * scale }]}>
        {picks.map((anime, index) => poster(anime, { width: 54.2 * scale, height: 78 * scale, transform: [{ rotate: `${index % 2 ? 2 : -2}deg` }] }))}
      </View>}
      {!square && <View style={[area(20, 482, 295), { gap: 3 * scale }]}>
        <Text allowFontScaling={false} style={text(9, c.heroMuted)}>TOP STUDIO</Text><Text allowFontScaling={false} numberOfLines={1} style={[text(17), DISPLAY]}>{story.studios[0]?.name ?? "—"}</Text>
      </View>}
    </>}

    {kind === "takes" && <View style={[area(20, square ? 98 : 126, 295), { gap: (square ? 4 : 8) * scale }]}>
      {(["gems", "takes"] as const).map((group) => {
        const rows = takes.filter((row) => row.gem === (group === "gems"));
        return rows.length ? <View key={group} style={{ gap: (square ? 2 : 6) * scale }}>
          <Text allowFontScaling={false} style={[text(9, c.heroMuted), { fontWeight: "800", letterSpacing: 1 }]}>{group === "gems" ? "MY HIDDEN GEMS" : "MY HOT TAKES"}</Text>
          {rows.map(takeRow)}
        </View> : null;
      })}
    </View>}

    {kind === "scorecard" && !!scorecard && <>
      <View style={[area(20, square ? 96 : 126, 295), { flexDirection: "row", alignItems: "baseline", gap: 8 * scale }]}>
        <Text allowFontScaling={false} style={[text(square ? 32 : 48), DISPLAY, { letterSpacing: -1.5 * scale }]}>{scorecard.watched}</Text>
        <Text allowFontScaling={false} style={[text(square ? 12 : 15, c.heroMuted), { flex: 1 }]}>of the {scorecard.top.length} highest-rated {recap.season ? "shows this season" : "shows this year"} watched</Text>
      </View>
      <View style={[area(20, square ? 146 : 200, 295), { flexDirection: "row", flexWrap: "wrap", gap: (square ? 6 : 8) * scale }]}>
        {scorecard.top.map((title) => <View key={title.mal_id} style={{ opacity: title.watched ? 1 : 0.28 }}>
          {poster(title, { width: (square ? 40 : 52) * scale, height: (square ? 57 : 74) * scale })}
          <View style={{ position: "absolute", top: 4 * scale, left: 4 * scale, paddingHorizontal: 3 * scale, borderRadius: 4 * scale, backgroundColor: withAlpha(c.hero, 0.85) }}><Text allowFontScaling={false} style={[text(8), { fontWeight: "900" }]}>{title.rank}</Text></View>
        </View>)}
      </View>
      {!square && scorecard.favorite && <View style={[area(20, 386, 295), { gap: 4 * scale, borderTopWidth: 1, borderTopColor: withAlpha(c.heroMuted, 0.3), paddingTop: 12 * scale }]}>
        <Text allowFontScaling={false} style={[text(9, c.heroMuted), { fontWeight: "800", letterSpacing: 1 }]}>MY FAVOURITE</Text>
        <Text allowFontScaling={false} numberOfLines={2} style={[text(18), DISPLAY]}>{scorecard.favorite.title}</Text>
        <Text allowFontScaling={false} style={[text(13, storyAccent), { fontWeight: "800" }]}>{formatScore(scorecard.favorite.score)} · #{scorecard.favorite.rank} on AniList</Text>
      </View>}
    </>}

    {kind === "milestones" && <View style={[area(20, square ? 98 : 126, 295), { flexDirection: "row", flexWrap: "wrap", gap: 10 * scale }]}>
      {tiles.map((tile) => <View key={tile.caption} style={{ width: 142 * scale, minHeight: (square ? 82 : 128) * scale, padding: (square ? 9 : 14) * scale, borderRadius: 12 * scale, backgroundColor: withAlpha(INK, 0.55), borderWidth: 1 * scale, borderColor: withAlpha(WHITE, 0.1), justifyContent: "space-between" }}>
        <Text allowFontScaling={false} style={[text(8, c.heroMuted), { fontWeight: "800", letterSpacing: 0.8 }]}>{tile.caption}</Text>
        <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={[text(square ? 18 : 26, storyAccent), DISPLAY]}>{tile.value}</Text>
        <Text allowFontScaling={false} numberOfLines={square ? 1 : 3} style={text(square ? 8 : 10, c.heroText)}>{tile.detail}</Text>
      </View>)}
    </View>}
    {kind === "milestones" && !square && !!picks.length && <View style={[area(20, 410, 295), { flexDirection: "row", gap: 6 * scale }]}>
      {picks.map((anime, index) => poster(anime, { width: 54.2 * scale, height: 78 * scale, transform: [{ rotate: `${index % 2 ? 2 : -2}deg` }] }))}
    </View>}

    <View style={[area(16, height - (square ? 52 : 66), 303, square ? 36 : 48), { flexDirection: "row", alignItems: "center", gap: 9 * scale, paddingHorizontal: 7 * scale, borderRadius: 12 * scale, borderWidth: 1 * scale, borderColor: withAlpha(WHITE, 0.14), backgroundColor: withAlpha(INK, 0.62) }]}>
      <View style={{ width: avatarSize * scale, height: avatarSize * scale, borderRadius: avatarSize / 2 * scale, padding: 2 * scale, borderWidth: 1.5 * scale, borderColor: identity, backgroundColor: c.hero }}>
        <Image source={avatarUrl && !failed[avatarUrl] ? { uri: avatarUrl } : require("../../assets/brand/icon.png")} accessibilityLabel={username ? `${username}'s avatar` : "Avatar"} accessibilityIgnoresInvertColors contentFit="cover" transition={0} style={{ width: "100%", height: "100%", borderRadius: Math.max(1, avatarSize / 2 - 2) * scale }}
          onLoad={() => { if (avatarUrl) setSettled((previous) => ({ ...previous, [avatarUrl]: true })); }}
          onError={() => { if (avatarUrl) { setFailed((previous) => ({ ...previous, [avatarUrl]: true })); setSettled((previous) => ({ ...previous, [avatarUrl]: true })); } }} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 1 * scale }}>
        <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={[text(square ? 10 : 12, c.heroText), { fontWeight: "900" }]}>{username ? `@${username}` : recap.season ? "MY SEASON IN ANIME" : "MY YEAR IN ANIME"}</Text>
        {!!personaName && <Text allowFontScaling={false} numberOfLines={1} style={[text(8, identity), { fontWeight: "800", letterSpacing: 0.5 }]}>{personaName.toUpperCase()}</Text>}
      </View>
    </View>
  </View>;
}

