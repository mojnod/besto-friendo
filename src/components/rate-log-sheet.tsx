/* eslint-disable react-hooks/immutability -- Sheet shared values are updated by transitions. */
import { SheetPressable } from "./sheet-pressable";
import { anilistUrl } from "../data/anilist/media";
import { useEffect, useRef, useState } from "react";
import { router } from "expo-router";
import { useSheetDrag } from "../design/sheet-drag";
import { Modal, Pressable, Share, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Anime } from "../data/anime";
import { isEmptyQuickLogEntry, quickWatchStep, type QuickLogEntry } from "../data/quick-log";
import { showDialog } from "../design/dialog";
import { Icon, useUI } from "../design/ui";
import { Pop, useReducedMotion } from "../design/motion";
import { RatingScale } from "./rating-scale";
import { LoadingSpinner } from "./loading-spinner";
import { UNRELEASED_MESSAGE } from "../data/release";
import { sheetEnter, sheetExit, useSheetMotion } from "../design/sheet-motion";
import Reanimated from "react-native-reanimated";
// Gesture-handler's scroll view, not React Native's: the buttons inside are gesture-handler Pressables on Android, and
// under React Native's scroll view a quick tap ended before the button claimed it, so only a slow press registered.
import { GestureDetector, GestureHandlerRootView, ScrollView } from "react-native-gesture-handler";
import { loadScorePrediction, type ScorePrediction } from "../data/score-prediction";

type Props = {
  visible: boolean;
  anime: Anime;
  entry: QuickLogEntry | null;
  score: number;
  signedIn: boolean;
  loading?: boolean;
  saving?: boolean;
  error?: string | null;
  onClose: () => void;
  onOpenDetails: () => void;
  onScoreChange: (score: number) => void;
  /** Saves the slider's score, or `override` (an accepted prediction, after its quick check). */
  onSaveRating: (override?: { score: number; ratingSource?: "predicted" }) => void;
  onToggleWatched: () => void;
  onToggleLike: () => void;
  onToggleWatchlist: () => void;
  onLogOrReview: () => void;
  onAddToList: () => void;
  /** Takes the title out of the library; offered when it has an entry. The sheet asks first. */
  onRemove?: () => void;
};

export function RateLogSheet({ visible, anime, entry, score, signedIn, loading = false, saving = false, error, onClose, onOpenDetails, onScoreChange, onSaveRating, onToggleWatched, onToggleLike, onToggleWatchlist, onLogOrReview, onAddToList, onRemove }: Props) {
  const { c, s } = useUI();
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  const mountedRef = useRef(visible);
  const shown = useRef(false);
  const { scrim: scrimOpacity, offset: drawerOffset, panelStyle, scrimStyle } = useSheetMotion(Math.max(height, 1));
  // Scrolling only when the actions do not fit. A scroll view with nothing to scroll still claims
  // vertical drags on Android, which would stop a drag from moving the sheet.
  const [scrollBox, setScrollBox] = useState(0);
  const [scrollContent, setScrollContent] = useState(0);
  const scrollable = scrollContent > scrollBox + 1;
  // The handle and the title block under it. The rating slider further down keeps its own drags.
  // Some screens take this sheet off screen the moment it closes, so a drag-close first slides it
  // the rest of the way out, then closes.
  const swipeToClose = useSheetDrag({ offset: drawerOffset, enabled: !saving, onDismiss: () => {
    if (saving) return false;
    sheetExit(scrimOpacity, drawerOffset, height, (finished) => { if (finished) onClose(); }, reducedMotion ? 0 : 160);
  } });
  useEffect(() => {
    if (visible) {
      if (shown.current) return;
      shown.current = true;
      mountedRef.current = true;
      if (reducedMotion) {
        scrimOpacity.value = 1;
        drawerOffset.value = 0;
        return;
      }
      scrimOpacity.value = 0;
      drawerOffset.value = Math.max(height, 1);
      sheetEnter(scrimOpacity, drawerOffset);
      return;
    }
    if (!shown.current || !mountedRef.current) return;
    shown.current = false;
    if (reducedMotion) {
      requestAnimationFrame(() => { mountedRef.current = false; setMounted(false); });
      return;
    }
    sheetExit(scrimOpacity, drawerOffset, height, (finished) => { if (finished) { mountedRef.current = false; setMounted(false); } });
  }, [visible, reducedMotion, height, scrimOpacity, drawerOffset]);
  // An unrated title gets a predicted score. The request is given 1.5 s: past that, the slider shows and stays,
  // rather than the prediction moving the thumb under a finger.
  const unreleased = Boolean(anime.unreleased);
  const wantsPrediction = visible && signedIn && !loading && !unreleased && entry?.score == null;
  const [prediction, setPrediction] = useState<{ id: number; value: ScorePrediction | null } | null>(null);
  useEffect(() => {
    if (!wantsPrediction) return;
    let active = true;
    const settle = (value: ScorePrediction | null) => { if (active) setPrediction((current) => current?.id === anime.id ? current : { id: anime.id, value }); };
    const timer = setTimeout(() => settle(null), 1500);
    loadScorePrediction(anime.id).then(settle, () => settle(null)).finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); };
  }, [wantsPrediction, anime.id]);
  const predictionHeld = prediction?.id === anime.id ? prediction : null;
  const predictionPending = wantsPrediction && !predictionHeld;
  const shownPrediction = wantsPrediction ? predictionHeld?.value ?? null : null;
  // A title they have watched opens on the slider set to the prediction: right, it is one tap on Rate; off, one drag.
  // For a title they have not started (no status, or planned) the slider is left alone and the prediction is a hint.
  const seen = Boolean(entry && ((entry.status != null && entry.status !== "plan") || entry.episodes > 0));
  const presetFor = shownPrediction && seen ? anime.id : null;
  useEffect(() => { if (presetFor != null && shownPrediction) onScoreChange(shownPrediction.score); }, [presetFor]); // eslint-disable-line react-hooks/exhaustive-deps -- once per title, not on every drag
  const keptPrediction = Boolean(shownPrediction && seen && score === shownPrediction.score);
  const manga = anime.kind === "manga";
  const watch = quickWatchStep(entry?.status, anime.kind);
  const planned = entry?.status === "plan";
  const share = () => Share.share({ title: anime.title, message: `${anime.title}
${anilistUrl(anime.kind ?? "anime", anime.id)}` });
  // A title that has not aired yet can be liked and planned, not watched or rated.
  const statusActions = [
    ...(unreleased ? [] : [{ label: watch.label, hint: watch.action, icon: watch.next === "rewatch" ? "checkmark-circle" as const : manga ? "book-outline" as const : "eye-outline" as const, active: watch.next !== "watching", action: onToggleWatched }]),
    { label: "Like", icon: entry?.favorite ? "heart" as const : "heart-outline" as const, active: Boolean(entry?.favorite), action: onToggleLike },
    { label: planned ? "Planned" : unreleased ? "Plan" : anime.kind === "manga" ? "Reading list" : "Watchlist", icon: planned ? "bookmark" as const : "bookmark-outline" as const, active: planned, action: onToggleWatchlist },
  ];
  const actions = [
    ...(unreleased ? [] : [
      { label: "Log or review", icon: "add-outline" as const, action: onLogOrReview },
    ]),
    { label: "Add to list", icon: "list-outline" as const, action: onAddToList },
    // Their own ratings, status changes and logged episodes for this title, newest first.
    ...(signedIn && entry && !isEmptyQuickLogEntry(entry) ? [{ label: "History", icon: "time-outline" as const, action: () => { onClose(); router.push({ pathname: "/title-history", params: { id: String(anime.id), title: anime.title } }); } }] : []),
    { label: "Share", icon: "share-social-outline" as const, action: () => { void share(); } },
    // For a title logged by mistake: clearing everything deletes the library row (save_quick_log).
    ...(onRemove && signedIn && entry && !isEmptyQuickLogEntry(entry) ? [{ label: "Remove from library", icon: "trash-outline" as const, action: () => showDialog(`Remove ${anime.title} from your library?`, `This clears its status, ${manga ? "chapter" : "episode"} progress, rating, like and ${manga ? "reading" : "watch"} dates. A review you wrote stays.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: onRemove },
    ]) }] : []),
  ];
  return <Modal visible={visible || mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
    <GestureHandlerRootView style={{ flex: 1, justifyContent: "flex-end" }}>
      <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, scrimStyle, { backgroundColor: "#000000A8" }]} />
      <Pressable accessibilityRole="button" accessibilityLabel={manga ? "Close manga actions" : "Close anime actions"} onPress={onClose} style={StyleSheet.absoluteFill} />
      <Reanimated.View style={panelStyle}>
      <View style={{ width: "100%", maxWidth: 620, maxHeight: Math.min(height * 0.92, height - insets.top - 16), alignSelf: "center", backgroundColor: c.background, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingBottom: Math.max(insets.bottom, 12) }}>
        {/* The handle and the title are the drag area: a downward drag that starts on either moves the
            sheet, taken even from the title's link, and a tap still opens the title. They carry the
            handlers themselves, so it does not depend on measuring where the sheet is on screen. */}
        <GestureDetector gesture={swipeToClose}><View collapsable={false}>
          <View accessibilityRole="adjustable" accessibilityLabel="Swipe down to close" style={{ height: 26, alignItems: "center", justifyContent: "center" }}><View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: c.border }} /></View>
          {/* The title sits above the scroll view, with the handle, so the whole top of the sheet drags it
              down. On Android a scroll view claims a vertical drag natively and cancels the sheet's, so
              anything inside it could not move the sheet, and only the thin handle strip did. */}
          <SheetPressable accessibilityRole="link" accessibilityLabel={`Open ${anime.title} details`} accessibilityHint={manga ? "Opens this manga's details" : "Opens this anime's details"} onPress={onOpenDetails} style={({ pressed }) => ({ minHeight: 68, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 22, paddingBottom: 14, opacity: pressed ? 0.68 : 1 })}><View style={{ flex: 1, gap: 4 }}><Text numberOfLines={2} style={s.sectionTitle}>{anime.title}</Text><Text style={s.small}>{anime.year || ""}{anime.episodes ? ` · ${anime.episodes} ${manga ? "chapters" : "episodes"}` : ""}</Text></View><Icon name="chevron-forward" color={c.muted} size={18} /></SheetPressable>
        </View></GestureDetector>
        <ScrollView keyboardShouldPersistTaps="handled" scrollEnabled={scrollable} onLayout={(event) => setScrollBox(event.nativeEvent.layout.height)} onContentSizeChange={(_width, contentHeight) => setScrollContent(contentHeight)} showsHorizontalScrollIndicator={false} bounces={false} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 2 }}>
          <View style={{ flexDirection: "row", borderTopWidth: 1, borderBottomWidth: 1, borderColor: c.border }}>
            {statusActions.map((option) => <SheetPressable key={"hint" in option ? "watch-status" : option.label} accessibilityRole="button" accessibilityHint={"hint" in option ? option.hint : undefined} accessibilityState={{ selected: option.active, disabled: saving || loading }} disabled={saving || loading} onPress={option.action} style={({ pressed }) => ({ flex: 1, minHeight: 72, alignItems: "center", justifyContent: "center", gap: 4, opacity: saving || loading ? 0.5 : pressed ? 0.68 : 1 })}><Pop trigger={option.active}><Icon name={option.icon} size={23} color={option.active ? c.accent : c.muted} /></Pop><Text style={[s.small, { fontSize: 12, color: option.active ? c.accent : c.text }]}>{option.label}</Text></SheetPressable>)}
          </View>
          <View style={{ paddingHorizontal: 22, paddingTop: 13, paddingBottom: 10, gap: 3, borderBottomWidth: 1, borderColor: c.border }}>
            {unreleased ? <View style={{ minHeight: 64, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8 }}><View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 9, minHeight: 32, borderRadius: 8, backgroundColor: c.accentSoft }}><Icon name="time-outline" size={17} color={c.accent} /><Text style={[s.small, { color: c.accent, fontWeight: "800" }]}>Upcoming</Text></View><Text accessibilityRole="alert" style={[s.small, { flex: 1 }]}>{UNRELEASED_MESSAGE}</Text></View> : loading || predictionPending ? <View accessibilityRole="progressbar" accessibilityLabel={loading ? "Loading your saved rating" : "Loading your predicted score"} style={{ minHeight: 133, alignItems: "center", justifyContent: "center", gap: 10 }}><LoadingSpinner /></View> : <>
              {shownPrediction && <View accessible accessibilityLabel={`${seen ? "Set to our prediction" : "We think you'd rate it"} ${shownPrediction.score.toFixed(2)}, based on ${shownPrediction.basis} shows you rated like it`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 34, marginBottom: 4, paddingHorizontal: 12, borderRadius: 17, alignSelf: "center", backgroundColor: c.accentSoft }}>
                <Icon name="sparkles-outline" size={14} color={c.accent} /><Text style={[s.small, { color: c.text }]}>{seen ? "Our prediction " : "We think you’d rate it "}<Text style={{ color: c.accent, fontWeight: "800" }}>{shownPrediction.score.toFixed(2)}</Text>{seen ? " · drag if it’s off" : ""}</Text>
              </View>}
              <View style={{ minHeight: 30, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 }}><Icon name="star" color={c.accent} size={19} /><Text style={{ color: c.accent, fontSize: 21, fontWeight: "800" }}>{score.toFixed(2)}</Text></View>
              <RatingScale value={score} onChange={onScoreChange} />
              <SheetPressable accessibilityRole="button" accessibilityState={{ disabled: saving || Boolean(signedIn && entry?.score === score) }} disabled={saving || Boolean(signedIn && entry?.score === score)} onPress={() => onSaveRating(keptPrediction ? { score, ratingSource: "predicted" } : undefined)} style={({ pressed }) => ({ minHeight: 48, justifyContent: "center", alignItems: "center", borderRadius: 10, opacity: saving ? 0.5 : pressed ? 0.65 : 1 })}><Text style={[s.small, { color: c.accent, fontWeight: "800" }]}>{!signedIn ? "Sign in to rate" : entry?.score == null ? "Rate" : "Update rating"}</Text></SheetPressable>
            </>}
          </View>
          {actions.map((action) => <SheetPressable key={action.label} accessibilityRole="button" disabled={saving} onPress={action.action} style={({ pressed }) => ({ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 13, paddingHorizontal: 24, opacity: saving ? 0.5 : pressed ? 0.65 : 1 })}><Icon name={action.icon} color={c.muted} size={19} /><Text style={[s.cardTitle, { fontSize: 14 }]}>{action.label}</Text></SheetPressable>)}
          {!!error && <Text accessibilityRole="alert" style={[s.small, { color: c.accent, paddingHorizontal: 24, paddingVertical: 7 }]}>{error}</Text>}
        </ScrollView>
      </View>
      </Reanimated.View>
    </GestureHandlerRootView>
  </Modal>;
}
