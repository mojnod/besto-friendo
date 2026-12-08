import { Image, type ImageContentPosition } from "expo-image";
import { type ImageStyle, type StyleProp } from "react-native";
import { useImageRecovery } from "../design/image-recovery";
import { markMediaSeen, useMediaTransition } from "./fade-image";

/**
 * Keep originals on disk and decode at the displayed size. Decoded posters also stay in the image library's memory
 * cache, which holds them at that small size and has a fixed limit, so a long feed still cannot keep every poster; with
 * the disk cache alone, every poster scrolled back into view was decoded again and drew blank for a moment, which made
 * scrolling look jumpy. Failed downloads recover through useImageRecovery: spaced retries,
 * an immediate retry once any image gets through, and another when the app comes back.
 */
export function CoverImage({ uri, style, contentPosition, accessibilityLabel, transition, onError, onLoad }: {
  uri: string | null | undefined; width: number; style: StyleProp<ImageStyle>; contentPosition?: ImageContentPosition;
  accessibilityLabel?: string; transition?: number; onError?: () => void; onLoad?: () => void;
}) {
  const recovery = useImageRecovery(uri, { onLoad, onError });
  const fade = useMediaTransition(uri);
  return <Image key={`${uri ?? "empty"}:${recovery.attempt}`} source={uri ? { uri } : undefined} recyclingKey={uri ?? undefined}
    contentFit="cover" contentPosition={contentPosition} accessibilityLabel={accessibilityLabel} allowDownscaling
    cachePolicy="memory-disk" transition={transition ?? fade} style={style}
    onLoadStart={recovery.onLoadStart} onLoad={recovery.onLoad} onDisplay={() => { markMediaSeen(uri); recovery.onDisplay(); }} onError={recovery.onError} />;
}
