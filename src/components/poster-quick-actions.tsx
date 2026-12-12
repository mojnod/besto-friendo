import { noteRatingSaved } from "../data/review-prompt";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from "react";
import { router } from "expo-router";
import type { Anime } from "../data/anime";
import { useNoticeActions } from "../data/app-data";
import { cacheAnimePreview } from "../data/anime-detail";
import { emptyQuickLogEntry, REMOVE_FROM_LIBRARY, quickWatchStep, getActiveQuickLogUserId, getCachedQuickLogEntry, getFreshQuickLogEntry, loadQuickLogEntry, quickLogSession, type QuickLogEntry } from "../data/quick-log";
import { RateLogSheet } from "./rate-log-sheet";
import { createEntryActionQueue, type EntryChange } from "../data/entry-action-queue";

type OpenPoster = (anime: Anime, initialScore?: number) => void;
type Selection = {
  key: number;
  anime: Anime;
  userId: string | null;
  entry: QuickLogEntry | null;
  score: number;
  loading: boolean;
};

const PosterQuickActionContext = createContext<OpenPoster | null>(null);

export function usePosterQuickAction() {
  return useContext(PosterQuickActionContext);
}

export function PosterQuickActionsProvider({ children }: PropsWithChildren) {
  // A save can outlive the sheet. Keep the queue across opens, but isolate UI state by title.
  const [applyEntryChange] = useState(createEntryActionQueue);
  const [selection, setSelection] = useState<Selection | null>(null);
  const nextKey = useRef(0);
  const openAction = useCallback<OpenPoster>((anime, initialScore) => {
    const userId = getActiveQuickLogUserId();
    const fresh = userId ? getFreshQuickLogEntry(userId, anime.id) : null;
    const entry = fresh ?? (userId ? getCachedQuickLogEntry(userId, anime.id) : null);
    setSelection({ key: nextKey.current++, anime, userId, entry, score: entry?.score ?? initialScore ?? 7, loading: !fresh });
  }, []);

  return <PosterQuickActionContext.Provider value={openAction}>
    {children}
    {selection && <PosterActions key={selection.key} selection={selection} applyEntryChange={applyEntryChange}
      onClose={() => setSelection((current) => current === selection ? null : current)} />}
  </PosterQuickActionContext.Provider>;
}

function PosterActions({ selection, applyEntryChange, onClose }: {
  selection: Selection;
  applyEntryChange: ReturnType<typeof createEntryActionQueue>;
  onClose: () => void;
}) {
  const { anime } = selection;
  const { showNotice } = useNoticeActions();
  const [userId, setUserId] = useState(selection.userId);
  const [entry, setEntry] = useState(selection.entry);
  const [loading, setLoading] = useState(selection.loading);
  const [error, setError] = useState("");
  const [score, setScore] = useState(selection.score);
  const scoreEdited = useRef(false);

  useEffect(() => {
    if (!selection.loading) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      let member = selection.userId;
      try {
        member = await quickLogSession();
        if (signal.aborted) return;
        const latest = member
          ? getFreshQuickLogEntry(member, anime.id) ?? await loadQuickLogEntry(member, anime.id, { signal })
          : null;
        if (signal.aborted) return;
        setEntry(latest);
        if (!scoreEdited.current) setScore(latest?.score ?? 7);
      } catch (cause) {
        if (signal.aborted) return;
        setEntry(member ? getCachedQuickLogEntry(member, anime.id) : null);
        setError(cause instanceof Error ? cause.message : "Could not load your watch activity.");
      }
      setUserId(member);
      setLoading(false);
    })();
    return () => controller.abort();
  }, [selection, anime.id]);

  function openQuickLog() {
    onClose();
    router.push({ pathname: "/quick-log", params: { id: String(anime.id) } });
  }

  async function saveAction(change: EntryChange, notice?: string, ratingSource?: "predicted") {
    if (loading) return;
    if (!userId) return openQuickLog();
    const previous = entry ?? emptyQuickLogEntry;
    setError("");
    const confirmation = change === "cycle" ? quickWatchStep(previous.status, anime.kind).notice : notice;
    try {
      const stored = await applyEntryChange({ userId, anime, shown: previous, change, ratingSource, show: setEntry });
      if (confirmation) showNotice(confirmation);
      noteRatingSaved(previous.score, stored.score);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "This change could not be saved.");
    }
  }

  return <RateLogSheet visible anime={anime} entry={entry} score={score} signedIn={Boolean(userId)}
    loading={loading} saving={false} error={error} onClose={onClose}
    onOpenDetails={() => {
      cacheAnimePreview(anime);
      onClose();
      router.push({ pathname: "/anime/[id]", params: { id: String(anime.id) } });
    }}
    onScoreChange={(next) => { scoreEdited.current = true; setScore(next); }}
    onSaveRating={(override) => {
      const rating = override?.score ?? score;
      if (entry?.score !== rating) void saveAction({ score: rating }, "Rating saved", override?.ratingSource);
    }}
    onToggleWatched={() => void saveAction("cycle")}
    onToggleLike={() => void saveAction({ favorite: !entry?.favorite }, entry?.favorite ? "Like removed" : "Liked")}
    onToggleWatchlist={() => void saveAction({ status: entry?.status === "plan" ? null : "plan" }, entry?.status === "plan" ? "Removed from planned" : "Added to planned")}
    onLogOrReview={openQuickLog}
    onAddToList={() => { onClose(); router.push({ pathname: "/add-to-list" as never, params: { id: String(anime.id) } }); }}
    onRemove={() => { onClose(); void saveAction(REMOVE_FROM_LIBRARY, "Removed from your library"); }}
  />;
}
