import { mutate, gql } from "./anilist/client";
import { LIST_WRITE } from "./anilist/library";
import { currentViewer, refreshViewer } from "./auth";
import { getCachedCustomLists, noteCustomListsSaved } from "./quick-log";

/**
 * AniList custom lists: named lists of the member's own (set up in AniList's list settings) that a title on their
 * list can belong to as well as its status list.
 */
export type CustomListState = { names: string[]; enabled: string[]; onList: boolean };

/** The member's custom lists for anime or manga, and which of them the title is in. */
export async function loadCustomLists(mediaId: number, kind: "anime" | "manga"): Promise<CustomListState> {
  const viewer = currentViewer() ?? await refreshViewer();
  if (!viewer) throw new Error("Sign in with AniList to use custom lists.");
  const names = kind === "manga" ? viewer.mangaCustomLists : viewer.animeCustomLists;
  const cached = getCachedCustomLists(String(viewer.id), mediaId);
  if (cached) return { names, ...cached };
  const data = await gql<{ MediaList: { customLists?: ({ name: string; enabled: boolean } | null)[] | null } | null }>(
    `query ($userId: Int, $mediaId: Int) { MediaList(userId: $userId, mediaId: $mediaId) { customLists(asArray: true) } }`,
    { userId: viewer.id, mediaId },
    { auth: true, cacheTags: ["library"] },
  ).catch((cause: unknown) => {
    // "Not Found" means the title is not on the member's list yet.
    if (cause instanceof Error && /not found/i.test(cause.message)) return { MediaList: null };
    throw cause;
  });
  const enabled = (data.MediaList?.customLists ?? []).flatMap((list) => list?.enabled ? [list.name] : []);
  return { names, enabled, onList: Boolean(data.MediaList) };
}

/** Puts the title in exactly `enabled` of the member's custom lists. A title not on their list yet is added as Planning. */
export async function saveCustomLists(mediaId: number, enabled: string[], onList: boolean): Promise<void> {
  const data = await mutate<{ SaveMediaListEntry?: { id?: number | null } | null }>(
    `mutation ($mediaId: Int, $lists: [String], $status: MediaListStatus) { SaveMediaListEntry(mediaId: $mediaId, customLists: $lists, status: $status) { id } }`,
    { mediaId, lists: enabled, status: onList ? undefined : "PLANNING" },
    { invalidate: LIST_WRITE },
  );
  const viewerId = currentViewer()?.id;
  if (viewerId != null) noteCustomListsSaved(String(viewerId), mediaId, enabled, data?.SaveMediaListEntry?.id ?? undefined);
}
