import { useRef } from "react";
import { Image, type ImageErrorEventData, type ImageLoadEventData, type ImageProps, type ImageSource } from "expo-image";
import { useImageRecovery } from "../design/image-recovery";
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

function uriOf(source: ImageProps["source"]): string | undefined {
  if (!source || typeof source === "number" || Array.isArray(source)) return undefined;
  if (typeof source === "string") return source;
  return (source as ImageSource).uri;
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
 * once afterwards, and retried through useImageRecovery on transient errors. Give it a background colour in `style` so
 * the space it holds reads as "coming" while it loads.
 */
export function FadeImage(props: ImageProps) {
  const key = keyOf(props.source);
  const uri = uriOf(props.source);
  const remoteUri = uri && /^https?:\/\//i.test(uri) ? uri : undefined;
  const transition = useMediaTransition(key);
  const lastLoad = useRef<ImageLoadEventData | null>(null);
  const lastError = useRef<ImageErrorEventData | null>(null);
  const recovery = useImageRecovery(remoteUri, {
    onLoad: remoteUri ? () => { if (lastLoad.current) props.onLoad?.(lastLoad.current); } : undefined,
    onError: remoteUri ? () => { props.onError?.(lastError.current ?? { error: "Image failed to load" }); } : undefined,
  });
  const sourceKey = typeof props.source === "number" ? `asset-${props.source}` : (key ?? uri ?? "empty");
  return <Image
    key={`${sourceKey}:${recovery.attempt}`}
    cachePolicy="memory-disk"
    transition={transition}
    recyclingKey={key ?? undefined}
    {...props}
    priority={props.priority ?? "normal"}
    onLoadStart={() => {
      lastError.current = null;
      if (remoteUri) recovery.onLoadStart();
      props.onLoadStart?.();
    }}
    onLoad={(event) => {
      lastLoad.current = event;
      if (remoteUri) recovery.onLoad();
      else props.onLoad?.(event);
    }}
    onDisplay={() => {
      markMediaSeen(key);
      if (remoteUri) recovery.onDisplay();
      props.onDisplay?.();
    }}
    onError={(event) => {
      lastError.current = event;
      if (remoteUri) recovery.onError();
      else props.onError?.(event);
    }}
  />;
}
