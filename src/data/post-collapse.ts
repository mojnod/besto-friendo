/** How tall (dp) a long post's body is shown in a feed before "See more". */
export const POST_COLLAPSED_HEIGHT = 420;
/** A body only this much taller than the cut is shown whole: hiding a line or two behind a button is not worth a tap. */
export const POST_COLLAPSE_SLACK = 60;

export type PostCollapse = {
  /** The clip's maxHeight, or undefined to show the whole body. */
  maxHeight: number | undefined;
  /** The bottom fade and the "See more"/"See less" button. */
  button: boolean;
  /** Whether the body is cut right now (the fade shows). */
  clipped: boolean;
};

/**
 * Whether a post body of `height` dp (null until it is measured) is cut in the feed. Before measuring, the clip sits
 * just above the cut, so a tall post never paints at full height and then jumps; a short one is never clipped.
 * The detail screen always shows the whole post.
 */
export function postCollapse(height: number | null, expanded: boolean, detail = false): PostCollapse {
  if (detail) return { maxHeight: undefined, button: false, clipped: false };
  if (height === null) return { maxHeight: expanded ? undefined : POST_COLLAPSED_HEIGHT + POST_COLLAPSE_SLACK, button: false, clipped: false };
  const long = height > POST_COLLAPSED_HEIGHT + POST_COLLAPSE_SLACK;
  if (!long) return { maxHeight: undefined, button: false, clipped: false };
  return expanded
    ? { maxHeight: undefined, button: true, clipped: false }
    : { maxHeight: POST_COLLAPSED_HEIGHT, button: true, clipped: true };
}

/** Posts opened with "See more" while the app runs, by post key, so a row that remounts while scrolling stays open. */
const expandedPosts = new Set<string>();
/** Last measured body heights by post key, so a remounted row starts at its known size. */
const measuredHeights = new Map<string, number>();
const MEASURED_LIMIT = 500;

export const isPostExpanded = (key: string) => expandedPosts.has(key);

export function setPostExpanded(key: string, expanded: boolean) {
  if (expanded) expandedPosts.add(key);
  else expandedPosts.delete(key);
}

export const measuredPostHeight = (key: string) => measuredHeights.get(key) ?? null;

export function rememberPostHeight(key: string, height: number) {
  measuredHeights.delete(key);
  measuredHeights.set(key, height);
  if (measuredHeights.size > MEASURED_LIMIT) measuredHeights.delete(measuredHeights.keys().next().value as string);
}
