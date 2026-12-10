import { useEffect, useState } from "react";
import { Image, type ImageContentPosition } from "expo-image";
import { type ImageStyle, type StyleProp } from "react-native";
import { optimizeAniListCoverUrl } from "../design/anilist-image-url";
import { useImageRecovery } from "../design/image-recovery";
import { markMediaSeen, useMediaTransition } from "./fade-image";

/**
 * Keep originals on disk and decode at the displayed size. For AniList CDN posters, requests the smallest crisp
 * CDN size (`small` / `medium`) for the rendered `width` and falls back to the original URL if that variant fails.
 * Decoded posters also stay in the image library's memory cache, which holds them at that small size and has a fixed
 * limit. Failed downloads recover through useImageRecovery: spaced retries, an immediate retry once any image gets
 * through, and another when the app comes back.
 */
export function CoverImage({ uri, width, style, contentPosition, accessibilityLabel, transition, onError, onLoad }: {
  uri: string | null | undefined; width: number; style: StyleProp<ImageStyle>; contentPosition?: ImageContentPosition;
  accessibilityLabel?: string; transition?: number; onError?: () => void; onLoad?: () => void;
}) {
  const optimized = optimizeAniListCoverUrl(uri, width);
  const [fallbackUri, setFallbackUri] = useState<string | null>(null);
  useEffect(() => { setFallbackUri(null); }, [uri, width]);
  const activeUri = fallbackUri ?? optimized;
  const recovery = useImageRecovery(activeUri, {
    onLoad,
    onError: () => {
      if (optimized && uri && activeUri === optimized && optimized !== uri) {
        setFallbackUri(uri);
        return;
      }
      onError?.();
    },
  });
  const fade = useMediaTransition(activeUri);
  return <Image key={`${activeUri ?? "empty"}:${recovery.attempt}`} source={activeUri ? { uri: activeUri } : undefined} recyclingKey={activeUri ?? undefined}
    contentFit="cover" contentPosition={contentPosition} accessibilityLabel={accessibilityLabel} allowDownscaling
    cachePolicy="memory-disk" transition={transition ?? fade} style={style}
    onLoadStart={recovery.onLoadStart} onLoad={recovery.onLoad} onDisplay={() => { markMediaSeen(activeUri); recovery.onDisplay(); }} onError={recovery.onError} />;
}
