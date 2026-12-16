import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, Text, View, useWindowDimensions } from "react-native";
import { FlatList, Gesture, GestureDetector, ScrollView } from "react-native-gesture-handler";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useStrings } from "../data/languages";
import { useLibraryData, useNoticeActions } from "../data/app-data";
import type { Anime, MediaKind } from "../data/anime";
import { kindOf } from "../data/media-words";
import { getCachedQuickLogEntry, loadQuickLogEntry, saveQuickLogEntry } from "../data/quick-log";
import { groupRatingBoard, neighbourTier, ratingRowAt, UNRATED_TIER, type RatingBoardTier } from "../data/rating-board";
import { displayScore, SCORE_FORMAT_LABELS, spokenScore, useScoreFormat } from "../data/score-format";
import { messageOf } from "../data/error-message";
import { haptic } from "../design/haptics";
import { Icon, useUI } from "../design/ui";
import { ScreenHeader } from "../components/screen-header";
import { KindSwitch } from "../components/kind-switch";
import { CoverImage } from "../components/cover-image";
import { usePosterQuickAction } from "../components/poster-quick-actions";

const SIDE = 12;
const TOP = 8;
const LABEL_WIDTH = 58;
const POSTER_GAP = 6;
const ROW_PAD = 7;
const ROW_GAP = 8;
/** An empty rating's row: a thin strip, so every rating fits on the board without miles of empty rows. */
const EMPTY_HEIGHT = 40;
/** How long a poster is held before it lifts; moving sooner scrolls the row or the board instead. */
const HOLD_MS = 260;
const EDGE = 90;
/** Auto-scroll speed per tick: slow at the edge zone's start, fast right at the edge. */
const SCROLL_MIN = 6;
const SCROLL_MAX = 34;
/** Rows this many screens outside the view keep their label but not their posters. */
const OVERSCAN_SCREENS = 1.5;

type Drag = { ids: number[]; lead: Anime; from: number; x: number; y: number; over: number; viewportTop: number };
type BoardHandlers = {
  start: (anime: Anime, row: number, x: number, y: number, posterPageTop: number) => void;
  move: (x: number, y: number) => void;
  finish: (commit: boolean, id: number) => void;
  tap: (anime: Anime) => void;
};

/**
 * The Rating Board (rating-board.ts): one row per rating in the member's AniList scoring system, each row's posters
 * side by side. Press and hold a poster, then drag it onto another row to give it exactly that rating; the board
 * scrolls by itself near its top and bottom edges. In Select mode taps pick several posters, and dragging any of
 * them moves them all. Outside Select, a tap opens the usual rate/log sheet. Each drop saves to AniList at once (one
 * batched request for a group) and can be undone from the notice.
 */
export default function RatingBoard() {
  const t = useStrings();
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<MediaKind>(params.kind === "manga" ? "manga" : "anime");
  const format = useScoreFormat();
  const { library, libraryUserId: userId, updateQuickLog } = useLibraryData();
  const { showNotice } = useNoticeActions();
  const openQuickAction = usePosterQuickAction();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set());
  const [pending, setPending] = useState<ReadonlyMap<number, number | null>>(() => new Map());
  const rows = useMemo(() => groupRatingBoard(library, kind, format, pending), [library, kind, format, pending]);
  const counts = useMemo(() => ({ anime: library.filter((anime) => kindOf(anime) === "anime").length, manga: library.filter((anime) => kindOf(anime) === "manga").length }), [library]);

  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const posterWidth = windowWidth >= 600 ? 74 : 60;
  const posterHeight = Math.round(posterWidth / 0.7);
  const rowHeight = posterHeight + ROW_PAD * 2;
  // Where each row sits in the list (rows with titles are full height, empty ones thin), and where its drop zone
  // starts: half the gap above it, so a finger in a gap picks the nearer row.
  const layout = useMemo(() => {
    const entries: { top: number; height: number }[] = [];
    for (const row of rows) {
      const previous = entries[entries.length - 1];
      entries.push({ top: previous ? previous.top + previous.height + ROW_GAP : 0, height: row.items.length ? rowHeight : EMPTY_HEIGHT });
    }
    return entries;
  }, [rows, rowHeight]);
  const starts = useMemo(() => layout.map((entry) => entry.top - ROW_GAP / 2), [layout]);
  const listHeight = layout.length ? layout[layout.length - 1].top + layout[layout.length - 1].height : 0;
  const contentHeight = TOP + listHeight + insets.bottom + 48;

  const scroll = useRef<ScrollView>(null);
  // The board's real scroll position, height and content height; `offset` is a coarse copy that decides which rows
  // draw their posters.
  const box = useRef({ height: windowHeight, offset: 0, content: contentHeight });
  useEffect(() => { box.current.content = contentHeight; });
  const [offset, setOffset] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(windowHeight);
  const drag = useRef<Drag | null>(null);
  const [dragView, setDragView] = useState<Drag | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  // Saves of one title run in order, each from the entry the previous one stored.
  const chains = useRef(new Map<number, Promise<void>>());
  const save = useCallback((anime: Anime, score: number | null) => {
    const run = async () => {
      if (!userId) throw new Error("Sign in with AniList to rate titles.");
      const entry = getCachedQuickLogEntry(userId, anime.id) ?? await loadQuickLogEntry(userId, anime.id);
      const saved = await saveQuickLogEntry(userId, anime.id, entry, { ...entry, score }, Boolean(anime.airing), anime.episodes);
      updateQuickLog(anime.id, { status: anime.status, watched: anime.watched, favorite: anime.favorite, following: anime.following, score: saved.score });
    };
    const next = (chains.current.get(anime.id) ?? Promise.resolve()).catch(() => undefined).then(run);
    chains.current.set(anime.id, next);
    const done = () => { if (chains.current.get(anime.id) === next) chains.current.delete(anime.id); };
    next.then(done, done);
    return next;
  }, [userId, updateQuickLog]);

  // Each pending rating belongs to the call that set it; an older call settling leaves a newer one in place.
  const owners = useRef(new Map<number, number>());
  const ownerSeq = useRef(0);
  const hold = useCallback((changes: readonly (readonly [number, number | null])[]) => {
    const tokens = changes.map(([id]) => { const token = ++ownerSeq.current; owners.current.set(id, token); return [id, token] as const; });
    setPending((current) => { const map = new Map(current); for (const [id, score] of changes) map.set(id, score); return map; });
    return tokens;
  }, []);
  const settle = useCallback((tokens: readonly (readonly [number, number])[]) => {
    const done = tokens.filter(([id, token]) => owners.current.get(id) === token).map(([id]) => id);
    for (const id of done) owners.current.delete(id);
    if (done.length) setPending((current) => { const map = new Map(current); for (const id of done) map.delete(id); return map; });
  }, []);

  /** Gives every title the row's exact rating (null clears it), saved together, with one notice and one Undo. */
  const rerate = useCallback(async (titles: readonly Anime[], score: number | null) => {
    const moving = titles.filter((anime) => (anime.score ?? null) !== score);
    if (!moving.length) return;
    const previous = new Map(moving.map((anime) => [anime.id, anime.score ?? null]));
    const tokens = hold(moving.map((anime) => [anime.id, score] as const));
    haptic("confirm");
    const said = score == null ? t("Rating cleared") : `${t("Rated")} ${displayScore(score, format)}`;
    const subject = moving.length === 1 ? moving[0].title : t("{n} titles").replace("{n}", moving.length.toLocaleString());
    AccessibilityInfo.announceForAccessibility(`${subject}: ${score == null ? said : spokenScore(score, format)}`);
    // The library holds each saved rating once its save returns (updateQuickLog), in the same render as this clears.
    const results = await Promise.allSettled(moving.map((anime) => save(anime, score)));
    settle(tokens);
    const failed = results.filter((result): result is PromiseRejectedResult => result.status === "rejected");
    if (failed.length === moving.length) { showNotice(messageOf(failed[0].reason, "That rating could not be saved.")); return; }
    const saved = moving.filter((_anime, index) => results[index].status === "fulfilled");
    const note = failed.length ? ` · ${t("{n} could not be saved").replace("{n}", String(failed.length))}` : "";
    showNotice(`${subject} · ${said}${note}`, async () => {
      const undo = hold(saved.map((anime) => [anime.id, previous.get(anime.id) ?? null] as const));
      try { await Promise.allSettled(saved.map((anime) => save({ ...anime, score }, previous.get(anime.id) ?? null))); } finally { settle(undo); }
    });
  }, [format, hold, save, settle, showNotice, t]);

  const rowUnder = useCallback((pageY: number, viewportTop: number) => ratingRowAt(pageY - viewportTop + box.current.offset - TOP, starts), [starts]);

  function finish(commit: boolean, id: number) {
    const active = drag.current;
    if (!active || active.lead.id !== id) return;
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    drag.current = null;
    setDragView(null);
    if (!commit || active.over === active.from) return;
    const target = rows[active.over];
    const titles = rows.flatMap((row) => row.items).filter((anime) => active.ids.includes(anime.id));
    if (!target || !titles.length) return;
    void rerate(titles, target.score === UNRATED_TIER ? null : target.score);
    setSelected(new Set());
  }
  /** posterPageTop is the held poster's page Y (absoluteY - y); its row's place gives the board's own page Y. */
  function start(anime: Anime, row: number, x: number, y: number, posterPageTop: number) {
    if (drag.current) finish(false, drag.current.lead.id);
    const viewportTop = posterPageTop - (TOP + (layout[row]?.top ?? 0) + ROW_PAD - box.current.offset);
    const ids = selected.has(anime.id) && selected.size > 1 ? [anime.id, ...[...selected].filter((id) => id !== anime.id)] : [anime.id];
    drag.current = { ids, lead: anime, from: row, x, y, over: row, viewportTop };
    setDragView(drag.current);
    haptic("step");
    timer.current = setInterval(() => {
      const active = drag.current;
      if (!active) return;
      const { height, offset: current, content } = box.current;
      const fromTop = active.y - active.viewportTop;
      const depth = fromTop < EDGE ? -(EDGE - fromTop) / EDGE : fromTop > height - EDGE ? (fromTop - (height - EDGE)) / EDGE : 0;
      if (!depth) return;
      const speed = SCROLL_MIN + (SCROLL_MAX - SCROLL_MIN) * Math.min(1, Math.abs(depth));
      const next = Math.max(0, Math.min(Math.max(0, content - height), Math.round(current + Math.sign(depth) * speed)));
      if (next === current) return;
      box.current.offset = next;
      scroll.current?.scrollTo({ y: next, animated: false });
      handlers.current.move(active.x, active.y);
    }, 32);
  }
  function move(x: number, y: number) {
    const active = drag.current;
    if (!active) return;
    const over = rowUnder(y, active.viewportTop);
    if (over !== active.over) haptic("tick");
    drag.current = { ...active, x, y, over };
    setDragView(drag.current);
  }
  function tap(anime: Anime) {
    if (selecting) {
      setSelected((current) => { const next = new Set(current); if (next.has(anime.id)) next.delete(anime.id); else next.add(anime.id); return next; });
      haptic("tick");
    } else if (openQuickAction) openQuickAction(anime);
    else router.push({ pathname: "/anime/[id]", params: { id: String(anime.id) } });
  }
  const handlers = useRef<BoardHandlers>({ start, move, finish, tap });
  useEffect(() => { handlers.current = { start, move, finish, tap }; });
  const moveTitle = useCallback((anime: Anime, target: number) => void rerate([anime], target === UNRATED_TIER ? null : target), [rerate]);

  const cancelDrag = () => { if (drag.current) finish(false, drag.current.lead.id); };
  const toggleSelecting = () => { cancelDrag(); setSelecting((value) => !value); setSelected(new Set()); };
  const totalRated = rows.reduce((sum, row) => sum + (row.score === UNRATED_TIER ? 0 : row.items.length), 0);
  const nearFrom = offset - viewportHeight * OVERSCAN_SCREENS;
  const nearTo = offset + viewportHeight * (1 + OVERSCAN_SCREENS);
  const ghostWidth = posterWidth * 1.08;
  const ghostHeight = ghostWidth / 0.7;

  return <SafeAreaView style={{ flex: 1, backgroundColor: c.background }} edges={["top"]}>
    <Stack.Screen options={{ headerShown: false }} />
    <ScreenHeader title="Rating Board" right={userId ? <Pressable accessibilityRole="button" accessibilityState={{ selected: selecting }} accessibilityLabel={selecting ? "Done selecting" : "Select several titles to move together"} onPress={toggleSelecting} style={({ pressed }) => ({ minHeight: 40, paddingHorizontal: 14, borderRadius: 20, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: selecting ? (c.accentFill ?? c.accent) : c.surface, opacity: pressed ? 0.7 : 1 })}>
      <Icon name={selecting ? "checkmark" : "checkmark-circle-outline"} size={16} color={selecting ? c.accentText : c.text} />
      <Text style={{ color: selecting ? c.accentText : c.text, fontSize: 13, fontWeight: "800" }}>{t(selecting ? "Done" : "Select")}</Text>
    </Pressable> : undefined} />
    <View style={{ paddingHorizontal: SIDE + 8, paddingBottom: 8, gap: 8 }}>
      <KindSwitch value={kind} counts={counts} onChange={(next) => { cancelDrag(); setSelected(new Set()); setKind(next); }} />
      {selecting
        ? <View style={{ minHeight: 32, flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text style={[s.small, { flex: 1 }]}>{selected.size ? t("{n} selected. Hold one and drag to move them all.").replace("{n}", selected.size.toLocaleString()) : t("Tap posters to select them.")}</Text>
          {selected.size > 0 && <Pressable accessibilityRole="button" onPress={() => setSelected(new Set())} hitSlop={8}><Text style={{ color: c.accent, fontSize: 13, fontWeight: "800" }}>{t("Clear")}</Text></Pressable>}
        </View>
        : <Text style={s.small}>{`${SCORE_FORMAT_LABELS[format]} · ${totalRated.toLocaleString()} ${t(totalRated === 1 ? "rated title" : "rated titles")} · ${t("Hold a poster and drag it to another row.")}`}</Text>}
    </View>
    <View collapsable={false} style={{ flex: 1 }} onLayout={(event) => { box.current.height = event.nativeEvent.layout.height; setViewportHeight(event.nativeEvent.layout.height); }}>
      {!userId ? <Text style={[s.body, { padding: SIDE + 8 }]}>{t("Sign in with AniList to see and change your ratings.")}</Text> :
      <ScrollView ref={scroll} scrollEnabled={!dragView} showsVerticalScrollIndicator={false} scrollEventThrottle={16}
        onScroll={(event) => {
          const y = event.nativeEvent.contentOffset.y;
          if (!drag.current) box.current.offset = y;
          const coarse = Math.floor(y / 200) * 200;
          if (coarse !== offset) setOffset(coarse);
        }}
        contentContainerStyle={{ paddingTop: TOP, paddingHorizontal: SIDE, paddingBottom: insets.bottom + 48 }}>
        {rows.map((row, index) => {
          const top = TOP + layout[index].top;
          const draws = (top + layout[index].height >= nearFrom && top <= nearTo) || dragView?.from === index;
          return <BoardRow key={row.score} row={row} index={index} rows={rows} height={layout[index].height} posterWidth={posterWidth} posterHeight={posterHeight}
            draws={draws} over={dragView != null && dragView.over === index && dragView.from !== index} dragging={dragView != null}
            draggedIds={dragView?.ids} selected={selected} selecting={selecting} handlers={handlers} onMoveTitle={moveTitle} />;
        })}
      </ScrollView>}
      {dragView && <View pointerEvents="none" style={{ position: "absolute", left: dragView.x - ghostWidth / 2, top: dragView.y - dragView.viewportTop - ghostHeight - 12, width: ghostWidth, height: ghostHeight }}>
        {dragView.ids.length > 1 && <View style={{ position: "absolute", left: 6, top: -6, width: ghostWidth, height: ghostHeight, borderRadius: 8, backgroundColor: c.surface, borderWidth: 2, borderColor: c.accent, transform: [{ rotate: "4deg" }] }} />}
        <View style={{ width: "100%", height: "100%", borderRadius: 8, overflow: "hidden", backgroundColor: c.surface, elevation: 12, borderWidth: 2, borderColor: c.accent, transform: [{ rotate: "-4deg" }] }}>
          {dragView.lead.cover ? <CoverImage uri={dragView.lead.cover} width={posterWidth} style={{ width: "100%", height: "100%" }} /> : null}
        </View>
        {dragView.ids.length > 1 && <View style={{ position: "absolute", right: -8, top: -10, minWidth: 26, height: 26, paddingHorizontal: 7, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: c.accentFill ?? c.accent }}>
          <Text style={{ color: c.accentText, fontSize: 12, fontWeight: "900" }}>{dragView.ids.length}</Text>
        </View>}
        {rows[dragView.over] && <View style={{ position: "absolute", left: -24, right: -24, bottom: -26, alignItems: "center" }}>
          <Text style={{ color: c.text, backgroundColor: c.surface, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, overflow: "hidden", fontSize: 12, fontWeight: "900" }}>{rows[dragView.over].score === UNRATED_TIER ? t("Not rated") : rows[dragView.over].label}</Text>
        </View>}
      </View>}
    </View>
  </SafeAreaView>;
}

/** One rating's row: its label and count, then its posters side by side (scrolls sideways when they do not fit). */
const BoardRow = memo(function BoardRow({ row, index, rows, height, posterWidth, posterHeight, draws, over, dragging, draggedIds, selected, selecting, handlers, onMoveTitle }: {
  row: RatingBoardTier; index: number; rows: readonly RatingBoardTier[]; height: number; posterWidth: number; posterHeight: number; draws: boolean; over: boolean; dragging: boolean;
  draggedIds: readonly number[] | undefined; selected: ReadonlySet<number>; selecting: boolean; handlers: { current: BoardHandlers };
  onMoveTitle: (anime: Anime, target: number) => void;
}) {
  const t = useStrings();
  const { c, s } = useUI();
  const unrated = row.score === UNRATED_TIER;
  if (!row.items.length) return <View accessible accessibilityLabel={`${unrated ? t("Not rated") : row.label}, ${t("no titles")}`}
    style={{ height, marginBottom: ROW_GAP, flexDirection: "row", alignItems: "center", borderRadius: 10, backgroundColor: over ? c.accentSoft : "transparent", borderWidth: 1.5, borderColor: over ? c.accent : "transparent" }}>
    <Text numberOfLines={1} adjustsFontSizeToFit style={{ width: LABEL_WIDTH, textAlign: "center", fontSize: unrated ? 11 : 14, fontWeight: "800", color: over ? c.accent : c.muted, fontVariant: ["tabular-nums"] }}>{unrated ? t("Not rated") : row.label}</Text>
    <View style={{ flex: 1, height: height - 12, marginRight: ROW_PAD, borderRadius: 7, borderWidth: 1, borderStyle: "dashed", borderColor: over ? c.accent : c.border, justifyContent: "center", paddingHorizontal: 10 }}>
      {(over || unrated) && <Text style={[s.small, { fontSize: 11 }]}>{t(unrated ? "Drop here to clear a rating" : "Drop here")}</Text>}
    </View>
  </View>;
  return <View accessibilityRole="list" accessibilityLabel={`${unrated ? t("Not rated") : row.label}, ${row.items.length} ${row.items.length === 1 ? "title" : "titles"}`}
    style={{ height, marginBottom: ROW_GAP, flexDirection: "row", alignItems: "center", borderRadius: 14, backgroundColor: over ? c.accentSoft : c.surface, borderWidth: 1.5, borderColor: over ? c.accent : "transparent" }}>
    <View style={{ width: LABEL_WIDTH, alignItems: "center", justifyContent: "center", gap: 2, paddingHorizontal: 4 }}>
      <Text numberOfLines={unrated ? 2 : 1} adjustsFontSizeToFit style={[s.sectionTitle, { fontSize: unrated ? 12 : 19, color: unrated ? c.muted : c.accent, textAlign: "center" }]}>{unrated ? t("Not rated") : row.label}</Text>
      <Text style={[s.small, { fontSize: 11 }]}>{row.items.length.toLocaleString()}</Text>
    </View>
    {!draws ? <View style={{ flex: 1 }} />
        : <FlatList horizontal data={row.items} keyExtractor={(anime) => String(anime.id)} scrollEnabled={!dragging} showsHorizontalScrollIndicator={false}
          initialNumToRender={6} maxToRenderPerBatch={6} windowSize={5} removeClippedSubviews={false} style={{ flex: 1 }} contentContainerStyle={{ paddingRight: ROW_PAD, gap: POSTER_GAP }}
          getItemLayout={(_data, at) => ({ length: posterWidth + POSTER_GAP, offset: (posterWidth + POSTER_GAP) * at, index: at })}
          renderItem={({ item }) => <BoardPoster anime={item} row={index} rows={rows} tier={row.score} width={posterWidth} height={posterHeight}
            lifted={draggedIds?.includes(item.id) ?? false} selected={selected.has(item.id)} selecting={selecting} handlers={handlers} onMoveTitle={onMoveTitle} />} />}
  </View>;
});

/** One poster: tap opens it (or selects it in Select mode); press and hold, then drag, to move it to another row. */
function BoardPoster({ anime, row, rows, tier, width, height, lifted, selected, selecting, handlers, onMoveTitle }: {
  anime: Anime; row: number; rows: readonly RatingBoardTier[]; tier: number; width: number; height: number; lifted: boolean; selected: boolean; selecting: boolean;
  handlers: { current: BoardHandlers }; onMoveTitle: (anime: Anime, target: number) => void;
}) {
  const { c } = useUI();
  const format = useScoreFormat();
  const latest = useRef({ anime, row });
  useEffect(() => { latest.current = { anime, row }; });
  // The gesture keeps these callbacks and runs them on the JS thread during a touch, never while rendering.
  /* eslint-disable react-hooks/refs */
  const gesture = useMemo(() => {
    const pan = Gesture.Pan().runOnJS(true).activateAfterLongPress(HOLD_MS)
      .onStart((event) => handlers.current.start(latest.current.anime, latest.current.row, event.absoluteX, event.absoluteY, event.absoluteY - event.y))
      .onUpdate((event) => handlers.current.move(event.absoluteX, event.absoluteY))
      .onFinalize((_event, success) => handlers.current.finish(success, latest.current.anime.id));
    const press = Gesture.Tap().runOnJS(true).onEnd((_event, success) => { if (success) handlers.current.tap(latest.current.anime); });
    return Gesture.Exclusive(pan, press);
  }, [handlers]);
  /* eslint-enable react-hooks/refs */
  const up = neighbourTier(rows, tier, -1);
  const down = neighbourTier(rows, tier, 1);
  const label = `${anime.title}, ${anime.score != null ? spokenScore(anime.score, format) : "not rated"}${selecting ? (selected ? ", selected" : ", not selected") : ""}`;
  return <GestureDetector gesture={gesture}>
    <View collapsable={false} accessible accessibilityRole={selecting ? "checkbox" : "button"} accessibilityState={selecting ? { checked: selected } : undefined} accessibilityLabel={label}
      accessibilityHint={selecting ? "Tap to select. Hold and drag to move the selection to another row." : "Tap for rating and log actions. Hold and drag to another row to change the rating."}
      accessibilityActions={[{ name: "activate" }, ...(up != null ? [{ name: "up", label: "Move up a row" }] : []), ...(down != null ? [{ name: "down", label: "Move down a row" }] : [])]}
      onAccessibilityAction={(event) => {
        const action = event.nativeEvent.actionName;
        if (action === "activate") { handlers.current.tap(anime); return; }
        const target = action === "up" ? up : down;
        if (target != null) onMoveTitle(anime, target);
      }}
      style={{ width, height, borderRadius: 8, overflow: "hidden", backgroundColor: c.background, opacity: lifted ? 0.3 : 1, borderWidth: selected ? 3 : 0, borderColor: c.accent }}>
      {anime.cover ? <CoverImage uri={anime.cover} width={width} style={{ width: "100%", height: "100%" }} /> : <Text numberOfLines={4} style={{ color: c.muted, fontSize: 10, padding: 4 }}>{anime.title}</Text>}
      {selected && <View style={{ position: "absolute", left: 3, top: 3, width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: c.accentFill ?? c.accent }}>
        <Icon name="checkmark" size={13} color={c.accentText} />
      </View>}
      {anime.score != null && <View style={{ position: "absolute", right: 3, bottom: 3, paddingHorizontal: 4, paddingVertical: 2, borderRadius: 5, backgroundColor: "#090A0DE8" }}><Text style={{ color: c.artworkAccent ?? c.accent, fontSize: 10, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{displayScore(anime.score, format)}</Text></View>}
    </View>
  </GestureDetector>;
}
