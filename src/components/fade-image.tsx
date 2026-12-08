import { Image, type ImageProps, type ImageSource } from "expo-image";
import { useReducedMotion } from "../design/motion";

/** How long a picture takes to fade in the first time it arrives: quick enough to read as fast, slow enough not to pop. */
export const MEDIA_FADE_MS = 160;
const SEEN_LIMIT = 1500;
const seen = new Set<string>();

function keyOf(source: ImageProps["source"]): string | null {
  if (!source) return null;
  if (typeof source === "string") return source;
  if (typeof source === "number" || Array.isArray(source)) return null;
  const value = source as ImageSource;
  return value.cacheKey ?? value.uri ?? null;
}

/**
 * The fade a picture gets: its first arrival this session fades in; after that it is almost certainly in memory, so it
 * draws at once. expo-image fades every display, cached or not, which made scrolling back up shimmer.
 */
export function useMediaTransition(key: string | null | undefined): number {
  const reduced = useReducedMotion();
  return reduced || !key || seen.has(key) ? 0 : MEDIA_FADE_MS;
}

export function markMediaSeen(key: string | null | undefined) {
  if (!key) return;
  if (seen.size >= SEEN_LIMIT) seen.delete(seen.values().next().value!);
  seen.add(key);
}

/**
 * Every picture that comes over the network: kept in memory and on disk, faded in the first time it arrives, drawn at
 * once afterwards. Give it a background colour in `style` so the space it holds reads as "coming" while it loads.
 */
export function FadeImage(props: ImageProps) {
  const key = keyOf(props.source);
  const transition = useMediaTransition(key);
  return <Image cachePolicy="memory-disk" transition={transition} recyclingKey={key ?? undefined} {...props}
    onDisplay={() => { markMediaSeen(key); props.onDisplay?.(); }} />;
}
