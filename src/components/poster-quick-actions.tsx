import { noteRatingSaved } from "../data/review-prompt";
import { createContext, useContext, useEffect, useRef, useState, type PropsWithChildren } from "react";
import { router } from "expo-router";
import type { Anime } from "../data/anime";
import { useNoticeActions } from "../data/app-data";
import { cacheAnimePreview } from "../data/anime-detail";
import { emptyQuickLogEntry, REMOVE_FROM_LIBRARY, quickWatchStep, getActiveQuickLogUserId, getCachedQuickLogEntry, loadQuickLogEntry, quickLogSession, type QuickLogEntry } from "../data/quick-log";
import { RateLogSheet } from "./rate-log-sheet";
import { createEntryActionQueue } from "../data/entry-action-queue";

const PosterQuickActionContext = createContext<((anime: Anime) => void) | null>(null);

export function PosterQuickActionsProvider({ children }: PropsWithChildren) {
  const actions = usePosterQuickActions();
  return <PosterQuickActionContext.Provider value={actions.openAction}>{children}{actions.sheet}</PosterQuickActionContext.Provider>;
}

export function usePosterQuickAction() {
  return useContext(PosterQuickActionContext);
}

function usePosterQuickActions() {
  const { showNotice } = useNoticeActions();
  const [actionAnime, setActionAnime] = useState<Anime | null>(null);
  const [entryLoading, setEntryLoading] = useState(false);
  const [applyEntryChange] = useState(createEntryActionQueue);
  const [statusError, setStatusError] = useState("");
  const [loadedEntry, setLoadedEntry] = useState<{ animeId: number; userId: string | null; entry: QuickLogEntry | null } | null>(null);
  const [actionScore, setActionScore] = useState(7);
  const actionScoreEdited = useRef(false);
  const hasLoadedAction = loadedEntry !== null && actionAnime !== null && loadedEntry.animeId === actionAnime.id;
  const currentEntry = hasLoadedAction ? loadedEntry.entry : null;
  const currentUserId = hasLoadedAction ? loadedEntry.userId : null;

  useEffect(() => {
    if (!actionAnime) return;
    let active = true;
    void quickLogSession().then(async (userId) => ({ userId, entry: userId ? await loadQuickLogEntry(userId, actionAnime.id) : null }))
      .then(({ userId, entry }) => { if (active) { setLoadedEntry({ animeId: actionAnime.id, userId, entry }); if (!actionScoreEdited.current) setActionScore(entry?.score ?? 7); setEntryLoading(false); } })
      .catch((cause: unknown) => { if (active) { setStatusError(cause instanceof Error ? cause.message : "Could not load your watch activity."); setEntryLoading(false); } });
    return () => { active = false; };
  }, [actionAnime]);

  function openAction(item: Anime) {
    const userId = getActiveQuickLogUserId();
    const cached = userId ? getCachedQuickLogEntry(userId, item.id) : null;
    actionScoreEdited.current = false;
    setLoadedEntry(cached ? { animeId: item.id, userId, entry: cached } : null);
    setActionAnime(item);
    setActionScore(cached?.score ?? 7);
    setStatusError("");
    setEntryLoading(!cached);
  }

  async function saveAction(changes: Partial<QuickLogEntry> | "cycle", notice?: string, ratingSource?: "predicted") {
    if (!actionAnime || entryLoading) return;
    if (!currentUserId) { setActionAnime(null); router.push({ pathname: "/quick-log", params: { id: String(actionAnime.id) } }); return; }
    const previous = currentEntry ?? emptyQuickLogEntry;
    const animeId = actionAnime.id, userId = currentUserId;
    setStatusError("");
    // Shown at once and saved behind that (data/entry-action-queue.ts); the notice says what the member just did.
    if (changes === "cycle") showNotice(quickWatchStep(previous.status, actionAnime.kind).notice); else if (notice) showNotice(notice);
    try {
      const stored = await applyEntryChange({ userId, anime: actionAnime, shown: previous, change: changes, ratingSource,
        show: (entry) => setLoadedEntry((current) => current && current.animeId !== animeId ? current : { animeId, userId, entry }) });
      noteRatingSaved(previous.score, stored.score);
      return true;
    } catch (cause) { setStatusError(cause instanceof Error ? cause.message : "This change could not be saved."); return false; }
  }

  function openQuickLog() { if (!actionAnime) return; const id = actionAnime.id; setActionAnime(null); router.push({ pathname: "/quick-log", params: { id: String(id) } }); }
  function openDetails() { if (!actionAnime) return; const anime = actionAnime; cacheAnimePreview(anime); setActionAnime(null); router.push({ pathname: "/anime/[id]", params: { id: String(anime.id) } }); }
  function openAddToList() { if (!actionAnime) return; const id = actionAnime.id; setActionAnime(null); router.push({ pathname: "/add-to-list" as never, params: { id: String(id) } }); }

  const sheet = actionAnime && <RateLogSheet visible anime={actionAnime} entry={currentEntry} score={actionScore} signedIn={Boolean(currentUserId)} loading={entryLoading} saving={false} error={statusError} onClose={() => setActionAnime(null)} onOpenDetails={openDetails} onScoreChange={(next) => { actionScoreEdited.current = true; setActionScore(next); }} onSaveRating={(override) => { const rating = override?.score ?? actionScore; if (currentEntry?.score !== rating) void saveAction({ score: rating }, "Rating saved", override?.ratingSource); }} onToggleWatched={() => void saveAction("cycle")} onToggleLike={() => void saveAction({ favorite: !currentEntry?.favorite }, currentEntry?.favorite ? "Like removed" : "Liked")} onToggleWatchlist={() => void saveAction({ status: currentEntry?.status === "plan" ? null : "plan" }, currentEntry?.status === "plan" ? "Removed from planned" : "Added to planned")} onLogOrReview={openQuickLog} onAddToList={openAddToList} onRemove={() => { setActionAnime(null); void saveAction(REMOVE_FROM_LIBRARY, "Removed from your library"); }} />;
  return { openAction, sheet };
}
