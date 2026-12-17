/* eslint-disable react-hooks/immutability -- Sheet shared values are updated by transitions. */
import { deferRevealWhileEditing } from "../data/persona-progress";
import { noteRatingSaved } from "../data/review-prompt";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { WatchDates } from "../components/watch-dates";
import { WatchSessionSelector } from "../components/watch-session-selector";
import { SheetModal } from "../components/sheet-modal";
import { useSheetTopDrag } from "../design/sheet-drag";
import { BackHandler, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from "expo-router";
import { CoverImage } from "../components/cover-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLibraryData, useCatalogData, useNoticeActions } from "../data/app-data";
import { type Anime } from "../data/anime";
import { emptyQuickLogEntry, getCachedQuickLogEntry, getCachedQuickLogLibrary, isQuickLogPickerEligible, libraryIsFresh, loadQuickLogEditor, loadQuickLogLibrary, quickLogPickerPriority, quickLogSession, saveQuickLogEntry, type QuickLogEntry, type QuickLogStatus, loadQuickLogWatchSessions, saveQuickLogPastWatchDates, startQuickLogRewatch, cancelQuickLogRewatch, quickLogDateChanges, quickLogDateError, type QuickLogWatch, type QuickLogWatchSession } from "../data/quick-log";
import { getCachedAnimePreview } from "../data/anime-detail";
import { cachedMedia } from "../data/anilist/media-cache";
import { loadAnimeDetail } from "../data/title-page-cache";
import { NOTE_MAX_LENGTH } from "../data/reviews";
import { Icon, Poster, useUI } from "../design/ui";
import { Reveal, ProgressBar, useReducedMotion } from "../design/motion";
import { SmartRate } from "../components/smart-rate";
import { RatingScale, useRatingLabel } from "../components/rating-scale";
import { displayScore } from "../data/score-format";
import { LoadingSpinner } from "../components/loading-spinner";
import { showDialog } from "../design/dialog";
import { episodeNotOut, loadAiredInfo, type AiredInfo } from "../data/aired-episodes";
import { useHoldRepeat } from "../components/hold-repeat";
import { airingCountdown } from "../data/home-feed";
import { sheetEnter, sheetExit, useSheetMotion } from "../design/sheet-motion";
import Reanimated from "react-native-reanimated";
import { GestureDetector } from "react-native-gesture-handler";

const countdownFromNow = (nextAt: string | null) => airingCountdown(nextAt, Date.now());

// Manga uses AniList's reading words: Reading / Plan to read, and chapters in place of episodes.
function statusesFor(manga: boolean): { value: QuickLogStatus; label: string }[] {
  return [
    { value: "watching", label: manga ? "Reading" : "Watching" }, { value: "plan", label: manga ? "Plan to read" : "Plan to watch" },
    { value: "paused", label: "On hold" }, { value: "completed", label: "Completed" }, { value: "dropped", label: "Dropped" },
    { value: null, label: "Clear status" },
  ];
}

function previewStatus(status: QuickLogStatus): Anime["status"] {
  return status === "plan" ? "planned" : status === "paused" ? "on_hold" : status;
}
function previewEntry(anime: Anime): QuickLogEntry {
  const status = anime.status === "planned" ? "plan" : anime.status === "on_hold" ? "paused" : anime.status;
  return { ...emptyQuickLogEntry, score: anime.score, status, favorite: Boolean(anime.favorite), following: Boolean(anime.following), episodes: status === "completed" && anime.episodes > 0 ? anime.episodes : anime.watched };
}
function ScoreSlider({ value, onChange }: { value: number | null; onChange: (score: number) => void }) {
  const { c } = useUI();
  const label = useRatingLabel();
  return <View style={{ gap: 1 }}>
    <View style={{ minHeight: 30, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 }}><Icon name="star" color={c.accent} size={19} /><Text accessibilityLiveRegion="polite" style={{ color: c.accent, fontSize: 21, fontWeight: "800" }}>{value == null ? "—" : label(value)}</Text></View>
    <RatingScale value={value} onChange={onChange} />
  </View>;
}

export default function QuickLog() {
  useEffect(deferRevealWhileEditing, []);
  const { library, updateQuickLog } = useLibraryData();
  const { catalog } = useCatalogData();
  const { showNotice } = useNoticeActions();
  const { id: idParam } = useLocalSearchParams<{ id?: string }>();
  // Opened without a title, this is a picker of titles to log; Compare and Smart Rate no longer use it.
  const pickerMode = false;
  const requestedId = Number(idParam);
  const validRequestedId = Number.isInteger(requestedId) && requestedId > 0;
  const initialAnime = library.find((anime) => anime.id === requestedId) ?? getCachedAnimePreview(requestedId) ?? cachedMedia(requestedId) ?? catalog.find((anime) => anime.id === requestedId) ?? null;
  const opensAsPicker = !validRequestedId || Boolean(pickerMode);
  const initialSelectionFound = useRef(Boolean(initialAnime));
  const [selectionResolved, setSelectionResolved] = useState(Boolean(initialAnime) || !validRequestedId || Boolean(pickerMode));
  const { c, s } = useUI();
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const searchInput = useRef<TextInput | null>(null);
  const ignoreNextPickerKeyboardHide = useRef(false);
  const { offset: drawerOffset, scrim: scrimOpacity, panelStyle, scrimStyle } = useSheetMotion(opensAsPicker ? 0 : Math.max(windowHeight, 1), opensAsPicker ? 1 : 0);
  const didInitializeDrawer = useRef(false);
  const dismissingDrawer = useRef(false);
  const allowNavigationRemoval = useRef(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Anime | null>(initialAnime);
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  const [savedIds, setSavedIds] = useState<number[]>([]);
  const [savedLibrary, setSavedLibrary] = useState<Anime[]>([]);
  const initialDraft = initialAnime ? previewEntry(initialAnime) : emptyQuickLogEntry;
  const [original, setOriginal] = useState<QuickLogEntry | null>(null);
  const [draft, setDraft] = useState<QuickLogEntry>(initialDraft);
  const [statusCleared, setStatusCleared] = useState(false);
  const [ratingEditor, setRatingEditor] = useState<Anime | null>(null);
  const ratingEditing = ratingEditor !== null && ratingEditor === selected;
  const ratingEditLabel = ratingEditing ? "Cancel rating edit" : draft.score == null ? "Add rating" : "Edit rating";
  const manga = selected?.kind === "manga";
  const statuses = statusesFor(manga);
  const unit = manga ? "chapter" : "episode";
  const statusLabel = draft.status === null ? (manga ? "No reading status" : "No watch status") : statuses.find((option) => option.value === draft.status)?.label ?? "Choose status";
  const [episodeInput, setEpisodeInput] = useState(String(initialDraft.episodes));
  const [loading, setLoading] = useState(Boolean(initialAnime));
  const [saving, setSaving] = useState(false);
  const [saveConfirmed, setSaveConfirmed] = useState(false);
  const [originalWatch, setOriginalWatch] = useState<QuickLogWatch | null>(null);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [watchSessions, setWatchSessions] = useState<QuickLogWatchSession[]>([]);
  const [selectedWatchId, setSelectedWatchId] = useState<string | null>(null);
  const [pastDateDrafts, setPastDateDrafts] = useState<Record<string, { startDate: string; endDate: string }>>({});
  const selectedPastWatch = watchSessions.find((watch) => watch.id === selectedWatchId && watch.sequence < (originalWatch?.sequence ?? 1));
  const selectedDates = selectedPastWatch ? pastDateDrafts[selectedPastWatch.id] ?? selectedPastWatch : { startDate, endDate };
  const dateError = quickLogDateError(selectedDates.startDate, selectedDates.endDate);
  const [error, setError] = useState<string | null>(null);

  const [review, setReview] = useState("");
  const [originalReview, setOriginalReview] = useState("");
  const reviewScroll = useRef<ScrollView | null>(null);
  const [reviewFocused, setReviewFocused] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [availableHeight, setAvailableHeight] = useState(windowHeight);
  const sheetAvailableHeight = Math.max(0, Math.min(windowHeight, availableHeight) - insets.top - 12);
  const selectionPending = validRequestedId && !pickerMode && !selected && !selectionResolved;
  useEffect(() => {
    if (didInitializeDrawer.current) return;
    didInitializeDrawer.current = true;
    if (opensAsPicker || reducedMotion) {
      drawerOffset.value = 0;
      scrimOpacity.value = 1;
      return;
    }
    sheetEnter(scrimOpacity, drawerOffset);
  }, [opensAsPicker, reducedMotion, drawerOffset, scrimOpacity]);
  useEffect(() => {
    if (selected) return;
    // Open the keyboard as the sheet slides in, not after it lands.
    const timer = setTimeout(() => searchInput.current?.focus(), 60);
    return () => clearTimeout(timer);
  }, [selected]);
  useEffect(() => {
    let active = true;
    const requestedTitle = validRequestedId
      ? initialAnime ? Promise.resolve(initialAnime) : loadAnimeDetail(requestedId).then((result) => result?.anime ?? null)
      : Promise.resolve(null);
    void requestedTitle.then((anime) => {
      if (!active || !anime || initialSelectionFound.current) return;
      initialSelectionFound.current = true;
      const initial = previewEntry(anime);
      setSelected(anime); setDraft(initial); setOriginal(null); setEpisodeInput(String(initial.episodes)); setLoading(true); setSelectionResolved(true);
    }).catch(() => undefined);
    quickLogSession().then(async (id) => {
      if (!active) return;
      setUserId(id);
      if (!id && active) setLoading(false);
      if (active && validRequestedId && !initialSelectionFound.current) {
        await requestedTitle.catch(() => null);
        if (active) setSelectionResolved(true);
      } else if (active) setSelectionResolved(true);
    }).catch((cause: unknown) => {
      if (!active) return;
      setUserId(null); setLoading(false); setError(cause instanceof Error ? cause.message : "Could not load your library.");
      if (validRequestedId && !initialSelectionFound.current) void requestedTitle.catch(() => null).finally(() => { if (active) setSelectionResolved(true); });
      else setSelectionResolved(true);
    });
    return () => { active = false; };
  }, [requestedId, validRequestedId, initialAnime]);
  const needsPickerLibrary = Boolean(userId && selectionResolved && !selected);
  useEffect(() => {
    if (!userId || !needsPickerLibrary) return;
    let active = true;
    const show = (titles: Anime[]) => { if (active) { setSavedLibrary(titles); setSavedIds(titles.map((item) => item.id)); } };
    const cached = getCachedQuickLogLibrary(userId);
    if (cached) show(cached);
    if (!libraryIsFresh(userId)) {
      void loadQuickLogLibrary(userId, { priority: cached ? "background" : "foreground" }).then(show, () => {
        if (active && !cached) setError("Could not load your library.");
      });
    }
    return () => { active = false; };
  }, [userId, needsPickerLibrary]);
  useEffect(() => {
    if (!selected || !userId) return;
    let active = true;
    const controller = new AbortController();
    const cached = getCachedQuickLogEntry(userId, selected.id);
    if (cached) {
      const displayed = cached.status === "completed" && selected.episodes > 0 ? { ...cached, episodes: selected.episodes } : cached;
      void Promise.resolve().then(() => {
        if (active) { setOriginal(cached); setDraft(displayed); setStatusCleared(false); setEpisodeInput(String(displayed.episodes)); }
      });
    }
    void loadQuickLogEditor(userId, selected.id, { signal: controller.signal }).then(({ entry, note, watch, sessions }) => {
      if (active) {
        const displayed = entry.status === "completed" && selected.episodes > 0 ? { ...entry, episodes: selected.episodes } : entry;
        setOriginalWatch(watch); setStartDate(watch.startDate); setEndDate(watch.endDate); setOriginal(entry); setDraft(displayed); setEpisodeInput(String(displayed.episodes)); setReview(note); setOriginalReview(note);
        setWatchSessions(sessions); setSelectedWatchId(null); setPastDateDrafts({}); setStatusCleared(false);
      }
    }).catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Could not load this title."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [selected, userId]);
  // The list below is only on screen while no title is chosen. Opened on a title, building it
  // (merging the catalog, then filtering and sorting about 3,300 shows, again each time the
  // library arrives) was work done during the opening animation for a list nobody sees.
  const listShown = !selected;
  const all = useMemo(() => {
    if (!listShown) return [];
    const unique = new Map<number, Anime>();
    for (const item of catalog) unique.set(item.id, item);
    if (!userId) for (const item of library) unique.set(item.id, { ...unique.get(item.id), ...item, airing: unique.get(item.id)?.airing ?? item.airing });
    for (const item of savedLibrary) unique.set(item.id, item);
    return [...unique.values()];
  }, [catalog, library, savedLibrary, userId, listShown]);
  const items = useMemo(() => {
    if (userId === undefined || !listShown) return [];
    const term = query.trim().toLowerCase();
    // Position in the saved list, looked up in one step: includes() and indexOf() on every
    // comparison made this grow with the library times the catalog.
    const savedAt = new Map(savedIds.map((id, index) => [id, index] as const));
    let visible = term ? all.filter((item) => item.title.toLowerCase().includes(term))
      : userId ? all.filter((item) => savedAt.has(item.id)) : all.filter((item) => item.status === "watching" || item.airing);
    if (pickerMode) visible = visible.filter(isQuickLogPickerEligible);
    return visible.sort((a, b) => {
      const byPriority = quickLogPickerPriority(a) - quickLogPickerPriority(b);
      if (byPriority) return byPriority;
      const aSaved = savedAt.get(a.id) ?? -1;
      const bSaved = savedAt.get(b.id) ?? -1;
      if (aSaved >= 0 || bSaved >= 0) return (aSaved < 0 ? 999 : aSaved) - (bSaved < 0 ? 999 : bSaved);
      return a.title.localeCompare(b.title);
    }).slice(0, 60);
  }, [all, query, userId, savedIds, listShown, pickerMode]);
  const currentDatesChanged = Boolean(originalWatch && (startDate !== originalWatch.startDate || endDate !== originalWatch.endDate));
  const pastDateChanges = watchSessions.filter((watch) => watch.sequence < (originalWatch?.sequence ?? 1) && pastDateDrafts[watch.id]
    && (pastDateDrafts[watch.id].startDate !== watch.startDate || pastDateDrafts[watch.id].endDate !== watch.endDate));
  const datesChanged = currentDatesChanged || pastDateChanges.length > 0;
  const baselineEpisodes = original?.status === "completed" && selected && selected.episodes > 0 ? selected.episodes : original?.episodes;
  const changed = Boolean(original && (datesChanged || original.score !== draft.score || original.status !== draft.status || original.favorite !== draft.favorite || original.following !== draft.following || baselineEpisodes !== draft.episodes || originalReview !== review));
  const canSave = changed && !loading && !saving && Boolean(original && originalWatch) && userId !== undefined;
  const selectedAiring = Boolean(selected?.airing);
  // What the schedule says is out for the title being logged, for the "not out yet" question at save.
  const [airedState, setAiredState] = useState<{ id: number; info: AiredInfo | undefined } | null>(null);
  const selectedId = selected?.id ?? null;
  useEffect(() => {
    if (selectedId == null) return;
    let active = true;
    void loadAiredInfo([selectedId]).then((found) => { if (active) setAiredState({ id: selectedId, info: found.get(selectedId) }); }).catch(() => undefined);
    return () => { active = false; };
  }, [selectedId]);
  const airedInfo = airedState && airedState.id === selectedId ? airedState.info : undefined;
  const dismissPickerKeyboard = useCallback(() => {
    if (Platform.OS === "android" && !selected) ignoreNextPickerKeyboardHide.current = true;
    Keyboard.dismiss();
  }, [selected]);
  const dismissDrawer = useCallback((commitNavigation: () => void) => {
    if (dismissingDrawer.current) return;
    dismissingDrawer.current = true;
    if (reducedMotion) {
      allowNavigationRemoval.current = true;
      commitNavigation();
      return;
    }
    sheetExit(scrimOpacity, drawerOffset, windowHeight, (finished) => {
      if (!finished) { dismissingDrawer.current = false; return; }
      allowNavigationRemoval.current = true;
      commitNavigation();
    });
  }, [reducedMotion, scrimOpacity, drawerOffset, windowHeight]);
  useEffect(() => navigation.addListener("beforeRemove", (event) => {
    if (allowNavigationRemoval.current) { allowNavigationRemoval.current = false; return; }
    event.preventDefault();
    if (saving || dismissingDrawer.current) return;
    if (!changed) { dismissDrawer(() => navigation.dispatch(event.data.action)); return; }
    showDialog("Discard unsaved changes?", `Your log, ${manga ? "reading" : "watch"} dates, and review have not been saved.`, [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => dismissDrawer(() => navigation.dispatch(event.data.action)) },
    ]);
  }), [navigation, changed, saving, dismissDrawer, manga]);
  const requestClose = useCallback(() => {
    if (saving) return;
    dismissPickerKeyboard();
    const close = () => dismissDrawer(() => navigation.goBack());
    if (!changed) { close(); return; }
    showDialog("Discard unsaved changes?", `Your log, ${manga ? "reading" : "watch"} dates, and review have not been saved.`, [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: close },
    ]);
  }, [changed, dismissDrawer, dismissPickerKeyboard, navigation, saving, manga]);
  useFocusEffect(useCallback(() => {
    if (Platform.OS !== "android") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      requestClose();
      return true;
    });
    return () => subscription.remove();
  }, [requestClose]));
  useEffect(() => {
    if (Platform.OS !== "android" || selected) return;
    let keyboardVisible = Keyboard.isVisible();
    const shown = Keyboard.addListener("keyboardDidShow", () => { keyboardVisible = true; });
    const hidden = Keyboard.addListener("keyboardDidHide", () => {
      if (!keyboardVisible) return;
      keyboardVisible = false;
      // Some Android keyboards consume Back to hide themselves before BackHandler receives it.
      if (ignoreNextPickerKeyboardHide.current) { ignoreNextPickerKeyboardHide.current = false; return; }
      if (navigation.isFocused()) requestClose();
    });
    return () => { shown.remove(); hidden.remove(); };
  }, [navigation, requestClose, selected]);
  // The sheet follows the finger. With unsaved changes the close asks first, so it settles back
  // rather than waiting half-way down behind the question.
  const swipeToClose = useSheetTopDrag({ offset: drawerOffset, zone: 110, enabled: Boolean(selected) || selectionPending, onDismiss: () => {
    if (saving) return false;
    requestClose();
    return !changed;
  } });
  function selectAnime(anime: Anime) {
    if (userId === undefined) return;
    dismissPickerKeyboard();
    const initial = previewEntry(anime);
    setStatusCleared(false);
    setSelected(anime); setOriginal(null); setDraft(initial); setOriginalWatch(null); setStartDate(""); setEndDate("");
    setWatchSessions([]); setSelectedWatchId(null); setPastDateDrafts({});
    setReview(""); setOriginalReview("");
    setEpisodeInput(String(initial.episodes)); setLoading(Boolean(userId)); setError(null); setReviewFocused(false);
  }
  function chooseStatus(status: QuickLogStatus) {
    const episodes = status === "completed" && selected?.episodes ? selected.episodes : draft.episodes;
    setStatusCleared(status === null);
    setDraft({ ...draft, status, episodes }); setEpisodeInput(String(episodes));
  }
  function changeEpisode(value: number) {
    const episodes = Math.min(Math.max(0, value), selected?.episodes || 100000);
    const status = selected?.episodes && episodes >= selected.episodes ? "completed" : draft.status === "completed" && episodes < draft.episodes ? "watching" : episodes > 0 && (draft.status === null || draft.status === "plan") ? "watching" : draft.status;
    setDraft({ ...draft, episodes, status });
    setEpisodeInput(String(episodes));
  }
  // Holding + or − keeps stepping, faster the longer it is held, so logging a run of episodes is one press.
  const holdLess = useHoldRepeat(() => { if (draft.episodes <= 0) return false; changeEpisode(draft.episodes - 1); return true; });
  const holdMore = useHoldRepeat(() => {
    if (selected?.episodes && draft.episodes >= selected.episodes) return false;
    changeEpisode(draft.episodes + 1);
    return true;
  });
  function changeWatchDate(field: "startDate" | "endDate", value: string) {
    if (selectedPastWatch) {
      setPastDateDrafts((current) => ({ ...current, [selectedPastWatch.id]: { ...(current[selectedPastWatch.id] ?? { startDate: selectedPastWatch.startDate, endDate: selectedPastWatch.endDate }), [field]: value } }));
    } else if (field === "startDate") setStartDate(value);
    else setEndDate(value);
  }
  // Saving progress past the latest aired episode of a show still airing is asked about first: it is almost always a
  // slip of the stepper. "Save anyway" is there for a schedule that is late.
  function saveOrAsk() {
    if (selected && original && draft.episodes > (baselineEpisodes ?? original.episodes) && episodeNotOut(draft.episodes, airedInfo)) {
      const aired = airedInfo?.aired ?? 0;
      showDialog(`Episode ${draft.episodes} is not out yet`, `${selected.title} airs episode ${aired + 1} in ${countdownFromNow(airedInfo?.nextAt ?? null)}.`, [
        { text: "Cancel", style: "cancel" },
        { text: "Save anyway", onPress: () => void save() },
      ]);
      return;
    }
    void save();
  }
  async function save() {
    if (!selected || !original || !originalWatch || !changed || loading || saving || saveConfirmed || userId === undefined) return;
    const currentDateError = quickLogDateError(startDate, endDate);
    if (currentDateError) { setSelectedWatchId(null); setError(currentDateError); return; }
    for (const watch of pastDateChanges) {
      const dates = pastDateDrafts[watch.id];
      const validation = quickLogDateError(dates.startDate, dates.endDate);
      if (validation) { setSelectedWatchId(watch.id); setError(validation); return; }
    }
    if (!userId) { setError("Sign in to save your rating, progress, and review."); return; }
    if (selected.episodes > 0 && draft.episodes > selected.episodes) { setError(`This series has ${selected.episodes} ${unit}s.`); return; }
    const note = review.trim();
    if (note.length > NOTE_MAX_LENGTH) { setError(`Notes can be up to ${NOTE_MAX_LENGTH.toLocaleString()} characters.`); return; }
    setSaving(true); setError(null);
    let changesAcknowledged = false;
    const startEdited = startDate !== originalWatch.startDate;
    const endEdited = endDate !== originalWatch.endDate;
    try {
      const status = draft.status ?? (statusCleared ? null : currentDatesChanged && endDate ? "completed" : currentDatesChanged && startDate ? "watching" : null);
      const next = { ...draft, status, episodes: status === "completed" && selected.episodes > 0 ? selected.episodes : draft.episodes, following: selectedAiring && (status === "plan" || status === "watching") };
      const fields = { ...quickLogDateChanges(originalWatch, startDate, endDate), ...(review !== originalReview ? { notes: note || null } : {}) };
      const stored = await saveQuickLogEntry(userId, selected.id, original, next, selectedAiring, selected.episodes, { fields });
      const librarySaved = original.score !== stored.score || original.status !== stored.status || original.favorite !== stored.favorite || original.episodes !== stored.episodes;
      changesAcknowledged = librarySaved || original.following !== stored.following || currentDatesChanged || review !== originalReview;
      for (const watch of pastDateChanges) {
        const dates = pastDateDrafts[watch.id];
        const saved = await saveQuickLogPastWatchDates(userId, selected.id, watch, dates.startDate, dates.endDate);
        changesAcknowledged = true;
        setWatchSessions((current) => current.map((item) => item.id === saved.id ? saved : item));
      }
      const saved = { status: previewStatus(stored.status), watched: stored.episodes, favorite: stored.favorite, following: stored.following, score: stored.score };
      updateQuickLog(selected.id, saved);
      setSavedLibrary((current) => current.some((item) => item.id === selected.id)
        ? current.map((item) => item.id === selected.id ? { ...item, ...saved } : item)
        : [...current, { ...selected, ...saved }]);
      setOriginal(stored); setDraft(stored); setEpisodeInput(String(stored.episodes));
      setOriginalReview(note); setReview(note);
      if (!savedIds.includes(selected.id) && (draft.status !== null || draft.favorite || draft.episodes > 0 || draft.score !== null)) setSavedIds([selected.id, ...savedIds]);
      setSaveConfirmed(true);
      showNotice("Saved to your library");
      Keyboard.dismiss();
      const scoreBefore = original.score;
      dismissDrawer(() => { navigation.goBack(); noteRatingSaved(scoreBefore, stored.score); });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Quick Log could not be saved.";
      setError(changesAcknowledged ? `Some changes were saved, but the rest of your log could not be saved. ${message}` : message);
      try {
        const { entry, watch, sessions, note } = await loadQuickLogEditor(userId, selected.id, { cacheMs: 0 });
        setOriginal(entry); setOriginalWatch(watch); setWatchSessions(sessions); setOriginalReview(note);
        if (!startEdited) setStartDate(watch.startDate); if (!endEdited) setEndDate(watch.endDate);
        if (selectedWatchId && !sessions.some((item) => item.id === selectedWatchId && item.sequence < watch.sequence)) setSelectedWatchId(null);
      } catch { /* Keep the draft and save error for retry. */ }
    } finally { setSaving(false); }
  }

  // A small icon is easy to hit by accident, and a rewatch restarts progress, so it asks first.
  function confirmRewatch() {
    if (changed) { showDialog("Save your changes first", `Save or discard your edits, then start the ${manga ? "reread" : "rewatch"}.`); return; }
    showDialog(manga ? "Start a reread?" : "Start a rewatch?", manga ? "Your previous read and rating are kept. Progress restarts at chapter 0." : "Your previous watch and rating are kept. Progress restarts at episode 0.", [
      { text: "Cancel", style: "cancel" },
      { text: manga ? "Start reread" : "Start rewatch", onPress: () => void watchAgain() },
    ]);
  }

  async function watchAgain() {
    if (!selected || !userId || saving || loading || changed || original?.status !== "completed") return;
    setSaving(true); setError(null);
    try {
      const result = await startQuickLogRewatch(userId, selected.id);
      setOriginal(result.entry); setDraft(result.entry); setEpisodeInput(String(result.entry.episodes));
      setOriginalWatch(result.watch); setStartDate(result.watch.startDate); setEndDate(result.watch.endDate);
      setWatchSessions(await loadQuickLogWatchSessions(userId, selected.id)); setSelectedWatchId(null); setPastDateDrafts({});
      updateQuickLog(selected.id, { status: previewStatus(result.entry.status), watched: result.entry.episodes, score: result.entry.score, favorite: result.entry.favorite, following: result.entry.following });
      showNotice(`Started ${manga ? "read" : "watch"} ${result.watch.sequence}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not start a rewatch.");
      // An acknowledgement may have been lost. Reload before allowing another attempt.
      try {
        const { entry, watch, sessions } = await loadQuickLogEditor(userId, selected.id, { cacheMs: 0 });
        setOriginal(entry); setDraft(entry); setEpisodeInput(String(entry.episodes));
        setOriginalWatch(watch); setStartDate(watch.startDate); setEndDate(watch.endDate);
        setWatchSessions(sessions); setSelectedWatchId(null); setPastDateDrafts({});
        updateQuickLog(selected.id, { status: previewStatus(entry.status), watched: entry.episodes, score: entry.score, favorite: entry.favorite, following: entry.following });
      } catch { setOriginal(null); setOriginalWatch(null); }
    } finally { setSaving(false); }
  }

  function confirmCancelRewatch() {
    if (saving || loading || !originalWatch?.repeating) return;
    const hasPrevious = watchSessions.some((session) => session.sequence === originalWatch.sequence - 1);
    const restore = hasPrevious
      ? "The previous dates and progress saved on this device will be restored."
      : "This title will be marked completed. Previous dates and exact progress are unavailable on this device.";
    showDialog(manga ? "Cancel this reread?" : "Cancel this rewatch?", restore + " Your rating is kept." + (changed ? " Unsaved Quick Log edits will be discarded." : ""), [
      { text: manga ? "Keep reread" : "Keep rewatch", style: "cancel" },
      { text: manga ? "Cancel reread" : "Cancel rewatch", style: "destructive", onPress: () => void cancelRewatch() },
    ]);
  }

  async function cancelRewatch() {
    const current = watchSessions.find((watch) => watch.sequence === originalWatch?.sequence);
    if (!selected || !userId || !current || current.sequence < 2 || saving || loading) return;
    setSaving(true); setError(null);
    try {
      const result = await cancelQuickLogRewatch(userId, selected.id, current);
      setOriginal(result.entry); setDraft(result.entry); setEpisodeInput(String(result.entry.episodes));
      setOriginalWatch(result.watch); setStartDate(result.watch.startDate); setEndDate(result.watch.endDate);
      setWatchSessions(result.sessions); setSelectedWatchId(null); setPastDateDrafts({});
      setReview(originalReview);
      updateQuickLog(selected.id, { status: previewStatus(result.entry.status), watched: result.entry.episodes, score: result.entry.score, favorite: result.entry.favorite, following: result.entry.following });
      showNotice(manga ? "Reread cancelled." : "Rewatch cancelled.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not cancel the rewatch.");
      // Reload after an uncertain acknowledgement; never offer to cancel a different watch on retry.
      try {
        const { entry, watch, sessions } = await loadQuickLogEditor(userId, selected.id, { cacheMs: 0 });
        if (!watch.repeating || watch.sequence !== current.sequence) {
          setOriginal(entry); setDraft(entry); setEpisodeInput(String(entry.episodes));
          setOriginalWatch(watch); setStartDate(watch.startDate); setEndDate(watch.endDate);
          setSelectedWatchId(null); setPastDateDrafts({}); setReview(originalReview);
          updateQuickLog(selected.id, { status: previewStatus(entry.status), watched: entry.episodes, score: entry.score, favorite: entry.favorite, following: entry.following });
        }
        setWatchSessions(sessions);
      } catch { setOriginalWatch(null); }
    } finally { setSaving(false); }
  }

  const drawerContent = <>
    <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, scrimStyle, { backgroundColor: "#000000A8" }]} />
    <Pressable accessibilityRole="button" accessibilityLabel="Close quick log" onPress={requestClose} style={StyleSheet.absoluteFill} />
    {/* The full-screen picker fills the screen from the top rather than sitting on the bottom at a
        fixed height. With a fixed height, the screen getting shorter as the search keyboard opened
        left it too tall for a frame, its top above the screen, and then it shrank back: the picker
        looked like it slid down from the top. Filling the space, only its bottom edge moves. */}
    <GestureDetector gesture={swipeToClose}><Reanimated.View style={[!selected && !selectionPending && { flex: 1 }, panelStyle]}>
    <View style={[styles.sheet, !selected && !selectionPending && styles.fullScreenPicker, { backgroundColor: c.background }, !selected && !selectionPending ? { flex: 1 } : { height: selectionPending ? 184 : undefined, maxHeight: sheetAvailableHeight }]}>
    {/* Padded from the app's own safe-area insets, which are known before the first frame, so the
        picker is drawn in place at once rather than measuring the status bar and then moving. */}
    <View style={[styles.safeContent, { paddingTop: !selected && !selectionPending ? insets.top : 0, paddingBottom: insets.bottom }, (!selected || selectionPending) && { flex: 1 }]}>
      {selected || selectionPending ? <View accessibilityRole="adjustable" accessibilityLabel="Swipe down to close" style={styles.grabberHitTarget}><View style={[styles.grabber, { backgroundColor: c.muted }]} /></View> : null}
      {selectionPending ? <View accessibilityRole="progressbar" accessibilityLabel="Loading selected anime" style={{ minHeight: 118, alignItems: "center", justifyContent: "center", gap: 10 }}><LoadingSpinner /></View> : selected ? <View style={{ minHeight: 0, flexShrink: 1 }}>
        <ScrollView showsHorizontalScrollIndicator={false} ref={reviewScroll} style={{ maxHeight: Math.max(160, availableHeight - insets.top - 100), flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 12 }}>
          <Pressable accessibilityRole="link" accessibilityLabel={`Open ${selected.title} details`} accessibilityHint={manga ? "Opens this manga's details" : "Opens this anime's details"} onPress={() => router.push({ pathname: "/anime/[id]", params: { id: String(selected.id) } })} style={({ pressed }) => [styles.titleCard, { backgroundColor: c.surface, opacity: pressed ? 0.72 : 1 }]}><Poster anime={selected} compact /><View style={{ flex: 1, gap: 3 }}><Text numberOfLines={2} style={s.cardTitle}>{selected.title}</Text><Text style={[s.small, { fontSize: 11 }]}>{selectedAiring ? (manga ? "Releasing" : "Airing") : selected.episodes ? `${selected.episodes} ${manga ? "ch" : "eps"}` : manga ? "Chapter count unknown" : "Episode count unknown"}</Text></View><Icon name="chevron-forward" size={17} color={c.muted} /></Pressable>
          {loading ? <LoadingSpinner label="Loading your saved progress" minHeight={120} /> : <>
            {originalWatch && originalWatch.sequence > 1 ? <Reveal changeKey={`${selected.id}:${originalWatch.sequence}`} distance={4}><Text accessibilityLiveRegion="polite" style={[s.small, { color: c.accent }]}>{manga ? "Read" : "Watch"} {originalWatch.sequence} · {manga ? "Reread" : "Rewatch"}</Text></Reveal> : null}
            <View style={styles.episodeRow}>
              <Text style={[s.meta, { width: 55 }]}>STATUS</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={`Status: ${statusLabel}`} accessibilityState={{ expanded: statusOpen }} onPress={() => setStatusOpen(true)} style={[styles.statusDropdown, { flex: 1, backgroundColor: c.surface }]}><Text style={[s.cardTitle, { position: "absolute", left: 0, right: 0, textAlign: "center" }]}>{statusLabel}</Text><View pointerEvents="none" style={{ position: "absolute", right: 13, top: 0, bottom: 0, justifyContent: "center" }}><Icon name="chevron-down" size={18} color={c.muted} /></View></Pressable>
              {originalWatch && original?.status === "completed" ? <Pressable accessibilityRole="button" accessibilityLabel={manga ? "Start reread" : "Start rewatch"} accessibilityHint={manga ? "Starts a new read at chapter zero and keeps your previous read and rating" : "Starts a new watch at episode zero and keeps your previous watch and rating"} accessibilityState={{ disabled: saving, busy: saving }} disabled={saving} onPress={confirmRewatch} style={({ pressed }) => [styles.statusIcon, { backgroundColor: c.surface, opacity: saving || pressed ? 0.6 : 1 }]}><Icon name="refresh-outline" color={c.accent} size={22} /></Pressable> : null}
            </View>
            <View style={styles.episodeRow}>
              <Text style={[s.meta, { width: 55 }]}>{manga ? "CHAPTER" : "EPISODE"}</Text>
              <View style={[styles.episodeCard, { flex: 1, backgroundColor: c.surface, overflow: "hidden" }]}>
                <Pressable accessibilityRole="button" accessibilityLabel={manga ? "Decrease chapters read" : "Decrease episodes watched"} accessibilityHint="Hold to keep counting down" disabled={draft.episodes === 0} onPress={() => changeEpisode(draft.episodes - 1)} {...holdLess} style={styles.stepper}><Icon name="remove" color={draft.episodes ? c.text : c.muted} size={19} /></Pressable>
                <View style={styles.episodeValues}><TextInput accessibilityLabel={manga ? "Chapters read" : "Episodes watched"} keyboardType="number-pad" selectTextOnFocus value={episodeInput} onChangeText={(value) => { const clean = value.replace(/\D/g, "").slice(0, 6); const episodes = Math.min(Number(clean || 0), selected.episodes || 100000); const status = selected.episodes && episodes >= selected.episodes ? "completed" : draft.status === "completed" && episodes < draft.episodes ? "watching" : episodes > 0 && (draft.status === null || draft.status === "plan") ? "watching" : draft.status; setEpisodeInput(String(episodes)); setDraft({ ...draft, episodes, status }); }} style={[styles.episodeInput, { color: c.text }]} />{selected.episodes ? <><Text style={[styles.episodeSeparator, { color: c.muted }]}>/</Text><Text style={[styles.episodeTotal, { color: c.muted }]}>{selected.episodes}</Text></> : <Text style={[s.small, { fontSize: 12, marginLeft: 6 }]}>{manga ? "read" : "watched"}</Text>}</View>
                <Pressable accessibilityRole="button" accessibilityLabel={manga ? "Increase chapters read" : "Increase episodes watched"} accessibilityHint="Hold to keep counting up" disabled={Boolean(selected.episodes && draft.episodes >= selected.episodes)} onPress={() => changeEpisode(draft.episodes + 1)} {...holdMore} style={styles.stepper}><Icon name="add" size={19} /></Pressable>
                {selected.episodes > 0 && <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 0 }}><ProgressBar value={draft.episodes / selected.episodes} height={2} color={c.accent} track="transparent" /></View>}
              </View>
            </View>
            {originalWatch && <WatchSessionSelector sessions={watchSessions} manga={manga} currentSequence={originalWatch.sequence} selectedId={selectedPastWatch?.id ?? null} onSelect={setSelectedWatchId} disabled={saving} />}
            <View style={styles.episodeRow}>
              <Text style={[s.meta, { width: 55 }]}>DATES</Text>
              <View style={{ flex: 1 }}><WatchDates key={selectedPastWatch?.id ?? "current"} compact startDate={selectedDates.startDate} endDate={selectedDates.endDate} onStartChange={(value) => changeWatchDate("startDate", value)} onEndChange={(value) => changeWatchDate("endDate", value)} error={dateError} disabled={saving} /></View>
            </View>
            {!selectedPastWatch && originalWatch?.repeating && <Pressable accessibilityRole="button" accessibilityLabel={manga ? "Cancel reread" : "Cancel rewatch"} accessibilityState={{ disabled: saving }} disabled={saving} onPress={confirmCancelRewatch} style={({ pressed }) => ({ minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, opacity: saving || pressed ? 0.6 : 1 })}><Icon name="close-circle-outline" size={18} color={c.muted} /><Text style={s.small}>{manga ? "Cancel this reread" : "Cancel this rewatch"}</Text></Pressable>}
            <View style={{ gap: 5 }}>
              <View style={styles.episodeRow}>
                <Text style={[s.meta, { width: 55 }]}>RATING</Text>
                <View style={[styles.ratingCard, { backgroundColor: c.surface }]}>
                  {ratingEditing ? <Text style={[s.small, styles.ratingValue]}>Editing rating</Text>
                    : draft.score == null ? <Text style={[s.small, styles.ratingValue]}>No rating</Text>
                      : <Text accessibilityLabel={`Your rating: ${draft.score} / 10`} style={[s.cardTitle, styles.ratingValue]}>{draft.score}<Text style={[s.small, { color: c.muted }]}> / 10</Text></Text>}
                  <Pressable accessibilityRole="button" accessibilityLabel={ratingEditLabel}
                    accessibilityHint={ratingEditing ? "Restores the saved rating" : "Opens the rating slider"}
                    accessibilityState={{ expanded: ratingEditing, disabled: saving || !original }}
                    disabled={saving || !original} onPress={() => {
                      if (ratingEditing) { setDraft((value) => ({ ...value, score: original?.score ?? null })); setRatingEditor(null); }
                      else setRatingEditor(selected);
                    }} style={({ pressed }) => [styles.ratingEdit, { opacity: pressed || saving || !original ? 0.55 : 1 }]}>
                    <Icon name={ratingEditing ? "close" : "create-outline"} size={19} color={ratingEditing ? c.muted : c.accent} />
                  </Pressable>
                </View>
              </View>
              {ratingEditing && <>
                {!saving && selected && <SmartRate value={draft.score} key={selected.id} title={selected} manga={manga} onChange={score => setDraft(value => ({ ...value, score }))} />}
                <ScoreSlider value={draft.score} onChange={(score) => { if (!saving) setDraft((value) => ({ ...value, score })); }} />
                {draft.score != null && <Pressable accessibilityRole="button" accessibilityLabel="Clear rating" disabled={saving} onPress={() => setDraft((value) => ({ ...value, score: null }))} style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}><Text style={[s.small, { color: c.accent }]}>Clear rating</Text></Pressable>}
                {original && original.score !== draft.score && <Text accessibilityLiveRegion="polite" style={[s.small, { color: c.accent, fontWeight: "700" }]}>{`Rating changes on save: ${original.score ?? "Unrated"} → ${draft.score ?? "Unrated"}`}</Text>}
              </>}
            </View>
            <View style={{ gap: 5 }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={s.meta}>NOTES</Text>
                <Pressable accessibilityRole="link" accessibilityLabel="Write a full AniList review" hitSlop={6} onPress={() => router.push({ pathname: "/anime/[id]/write-review" as never, params: { id: String(selected.id) } } as never)}
                  style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, paddingHorizontal: 10, borderRadius: 18, backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
                  <Icon name="create-outline" size={16} color={c.accent} />
                  <Text style={{ color: c.accent, fontSize: 12.5, fontWeight: "700" }}>Write a Review</Text>
                </Pressable>
              </View>
              <TextInput accessibilityLabel="Notes on this title" placeholder="A note on your AniList list (what you thought, where you left off)" placeholderTextColor={c.muted} value={review} onChangeText={(value) => { setReview(value); }} onFocus={() => { setReviewFocused(true); setTimeout(() => reviewScroll.current?.scrollToEnd({ animated: true }), 280); }} onBlur={() => setReviewFocused(false)} maxLength={NOTE_MAX_LENGTH} multiline textAlignVertical="top" style={[styles.reviewInput, { minHeight: reviewFocused || review.length > 0 ? 92 : 54, backgroundColor: c.surface, color: c.text }]} />
              {(reviewFocused || review.length > 0) && <Text style={[s.small, { fontSize: 11, alignSelf: "flex-end" }]}>{review.length}/{NOTE_MAX_LENGTH.toLocaleString("en-US")}</Text>}
            </View>
          </>}
          {!!error && <Text accessibilityRole="alert" style={{ color: c.error, lineHeight: 20 }}>{error}</Text>}
          {!userId && !loading && <Text style={s.small}>Sign in with AniList to save your rating, progress and notes.</Text>}
        </ScrollView>
        <View pointerEvents="box-none" style={styles.actionDock}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close quick log" disabled={saving} onPress={requestClose} style={({ pressed }) => [styles.roundAction, { backgroundColor: c.surface, borderColor: c.border, opacity: saving || pressed ? 0.72 : 1 }]}><Icon name="close" size={22} /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Dismiss keyboard" onPress={() => Keyboard.dismiss()} style={{ flex: 1, height: 58 }} />
          <Pressable accessibilityRole="button" accessibilityLabel={saveConfirmed ? "Saved" : saving ? "Saving log and review" : canSave ? "Save log and review" : "Done"} accessibilityHint={canSave || saving || saveConfirmed ? undefined : "Nothing changed. Closes Quick Log"} accessibilityState={{ disabled: saving || saveConfirmed, busy: saving }} disabled={saving || saveConfirmed} onPress={() => { if (canSave) saveOrAsk(); else requestClose(); }} style={({ pressed }) => [styles.roundAction, { width: undefined, minWidth: 126, paddingHorizontal: 20, flexDirection: "row", gap: 8, backgroundColor: (c.accentFill ?? c.accent), borderColor: c.accent, opacity: pressed && !saving ? 0.82 : 1 }]}><Reveal changeKey={saveConfirmed ? "saved" : "idle"} distance={0} scaleFrom={0.88}><Icon name="checkmark" size={23} color={c.accentText} /></Reveal><Text accessibilityLiveRegion="polite" style={{ color: c.accentText, fontSize: 15, fontWeight: "700" }}>{saveConfirmed ? "Saved" : saving ? "Saving…" : canSave ? "Save" : "Done"}</Text></Pressable>
        </View>
        <SheetModal visible={statusOpen} onClose={() => setStatusOpen(false)} closeLabel="Close status" grabber>
          <View style={{ backgroundColor: c.background, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 22, paddingBottom: 34 }}>
            <Text style={[s.sectionTitle, { marginBottom: 8 }]}>Set Status</Text>
            {statuses.map((option) => <Pressable key={option.value ?? "clear"} accessibilityRole="button" accessibilityLabel={option.label} accessibilityState={{ selected: draft.status === option.value }} onPress={() => { chooseStatus(option.value); setStatusOpen(false); }} style={{ minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: c.border }}>
              <View style={{ flex: 1, paddingVertical: 12 }}>
                <Text style={[s.body, { color: draft.status === option.value ? c.accent : c.text }]}>{option.label}</Text>
                {option.value === null && <Text style={[s.small, { color: c.muted, marginTop: 4 }]}>Keeps your rating, like and {unit} progress.</Text>}
              </View>
              {draft.status === option.value && <Icon name="checkmark" color={c.accent} size={19} />}
            </Pressable>)}
          </View>
        </SheetModal>
      </View> : <View style={styles.searchContent}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><View style={[styles.search, { flex: 1, backgroundColor: c.surface, borderColor: c.border }]}><Icon name="search-outline" color={c.muted} size={19} /><TextInput ref={searchInput} accessibilityLabel={pickerMode ? "Find an anime to rate" : "Find an anime to log"} value={query} onChangeText={setQuery} placeholder={pickerMode ? "Search your shows" : "Search anime to update…"} placeholderTextColor={c.muted} hitSlop={{ top: 3, bottom: 3 }} style={[styles.input, { color: c.text }]} />{!!query && <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={6} onPress={() => setQuery("")} style={styles.clear}><Icon name="close-circle" size={19} color={c.muted} /></Pressable>}</View><Pressable accessibilityRole="button" accessibilityLabel="Close quick log" hitSlop={4} onPress={requestClose} style={[styles.roundAction, styles.pickerClose, { backgroundColor: c.surface, borderColor: c.border }]}><Icon name="close" size={22} /></Pressable></View>
        <ScrollView showsHorizontalScrollIndicator={false} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexDirection: "row", flexWrap: "wrap", alignContent: "flex-start", gap: 8, paddingBottom: 12 }}>
          {items.map((anime) => <Pressable key={anime.id} accessibilityRole="button" accessibilityLabel={pickerMode ? `${anime.title}${anime.score == null ? ", unrated" : `, rated ${displayScore(anime.score)}`}` : `Update ${anime.title}`} onPress={() => selectAnime(anime)} style={({ pressed }) => [styles.posterTile, { width: Math.floor((Math.min(windowWidth, 620) - 56) / 3), opacity: pressed ? 0.72 : 1 }]}>
            {/* The tile is the card colour while the poster loads, and the poster fades in. The title's own
                colour is a light beige for every title, which flashed white on a dark page. */}
            <View style={[styles.pickerPoster, { aspectRatio: 0.70, backgroundColor: c.surface }]}>{anime.cover ? <CoverImage uri={anime.cover} width={110} transition={reducedMotion ? 0 : 180} style={StyleSheet.absoluteFill} /> : <Text style={[styles.posterMotif, { color: c.text }]}>{anime.motif}</Text>}{anime.score != null && <View style={styles.scoreBadge}><Text style={{ color: c.accent, fontSize: 12, fontWeight: "800" }}>{displayScore(anime.score)}</Text></View>}</View>
            <Text numberOfLines={2} style={[s.small, { color: c.text, fontSize: 11, lineHeight: 14 }]}>{anime.title}</Text>
          </Pressable>)}
          {!items.length && userId === undefined && <View style={{ width: "100%" }}><LoadingSpinner label="Loading your library" minHeight={120} /></View>}
          {!items.length && userId !== undefined && <View style={{ width: "100%", paddingVertical: 26, gap: 8 }}><Text style={s.cardTitle}>{query ? "No matches here" : userId ? pickerMode ? "No eligible shows" : "No saved shows" : "Find your first title"}</Text><Text style={s.body}>{query ? "Try another title." : pickerMode ? "Shows that are unrated or unfinished appear here." : "Search for an anime to update its status, favorites, and progress."}</Text></View>}
          {!!error && <Text accessibilityRole="alert" style={{ color: c.error }}>{error}</Text>}
        </ScrollView>
      </View>}
    </View>
    </View>
    </Reanimated.View></GestureDetector>
  </>;
  // The picker and the sheet both render in this screen, which is already a transparent screen over
  // the app. The picker used to sit in a Modal of its own, a second Android window: the keyboard waited
  // for that window to be shown and focused, the window measured the status bar a frame late, and as
  // the keyboard was asked for, its content shrank before the keyboard drew, showing the screen under it
  // through the gap at the bottom.
  const drawer = <KeyboardAvoidingView onLayout={(event) => { const nextHeight = event.nativeEvent.layout.height; setAvailableHeight((current) => current === nextHeight ? current : nextHeight); }} style={styles.scrim} behavior={Platform.OS === "ios" ? "padding" : "height"}>{drawerContent}</KeyboardAvoidingView>;
  return drawer;
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: "flex-end" },
  sheet: { width: "100%", borderTopLeftRadius: 26, borderTopRightRadius: 26, overflow: "hidden" },
  fullScreenPicker: { borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  safeContent: { flexShrink: 1 },
  grabberHitTarget: { minHeight: 26, alignItems: "center", justifyContent: "center" },
  grabber: { width: 38, height: 4, borderRadius: 2 },
  searchContent: { flex: 1, minHeight: 0, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 10 },
  pickerClose: { width: 48, height: 48, borderRadius: 12, elevation: 0, shadowOpacity: 0 },
  search: { minHeight: 44, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 8 },
  input: { flex: 1, minHeight: 42, fontSize: 15 },
  clear: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  posterTile: { gap: 5 },
  pickerPoster: { width: "100%", borderRadius: 8, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  posterMotif: { fontSize: 42, fontWeight: "800" },
  scoreBadge: { position: "absolute", right: 5, bottom: 5, paddingHorizontal: 6, paddingVertical: 3, borderRadius: 8, backgroundColor: "#0B0B0DE8" },
  titleCard: { minHeight: 78, flexDirection: "row", alignItems: "center", gap: 10, padding: 8, borderRadius: 14 },
  episodeRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  episodeCard: { minHeight: 48, borderRadius: 12, flexDirection: "row", alignItems: "center", paddingHorizontal: 6 },
  ratingCard: { flex: 1, minHeight: 48, borderRadius: 12, flexDirection: "row", alignItems: "center", paddingLeft: 12 },
  ratingValue: { flex: 1, fontVariant: ["tabular-nums"] },
  ratingEdit: { width: 48, minHeight: 48, alignItems: "center", justifyContent: "center" },
  stepper: { width: 36, height: 40, alignItems: "center", justifyContent: "center" },
  statusIcon: { width: 48, minHeight: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  statusDropdown: { minHeight: 44, paddingHorizontal: 13, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  episodeValues: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  episodeInput: { width: 52, textAlign: "center", fontSize: 18, lineHeight: 23, fontWeight: "800", paddingVertical: 0 },
  episodeSeparator: { width: 20, textAlign: "center", fontSize: 13 },
  episodeTotal: { width: 52, textAlign: "center", fontSize: 18, lineHeight: 23, fontWeight: "800" },
  reviewInput: { borderRadius: 12, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8, fontSize: 14, lineHeight: 19 },
  actionDock: { minHeight: 62, paddingHorizontal: 20, paddingVertical: 6, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  roundAction: { width: 48, height: 48, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, alignItems: "center", justifyContent: "center", elevation: 10, shadowColor: "#000000", shadowOpacity: 0.24, shadowRadius: 9, shadowOffset: { width: 0, height: 4 } },
});
