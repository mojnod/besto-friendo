import { Image, type ImageSource } from "expo-image";
import { useEffect, useState } from "react";
import { View, type ColorValue, type ImageStyle, type StyleProp } from "react-native";
import { AvatarInitial } from "./avatar-initial";
import { optimizeAniListAvatarUrl } from "../design/anilist-image-url";
import { useImageRecovery } from "../design/image-recovery";
import { markMediaSeen, useMediaTransition } from "./fade-image";

/** A member's round profile picture. With `name` and no picture (`source` is a bundled placeholder), their initial shows instead. */
export function MemberAvatar({ source, name, size, label, gapColor, backgroundColor, style, onLoad, onError, transition }: {
  source: ImageSource | number | null;
  name?: string | null;
  size: number;
  userId?: string | null;
  label: string;
  gapColor: ColorValue;
  backgroundColor?: ColorValue;
  style?: StyleProp<ImageStyle>;
  onLoad?: () => void;
  onError?: () => void;
  transition?: number;
}) {
  const initial = (source == null || typeof source === "number") && name != null;
  // An initial has nothing to load; a caller waiting on onLoad (a share image) still hears it.
  useEffect(() => { if (initial) onLoad?.(); }, [initial, onLoad]);
  const rawUri = source && typeof source === "object" && "uri" in source ? source.uri : undefined;
  const optimizedUri = optimizeAniListAvatarUrl(rawUri, size) ?? undefined;
  const [failedOptimized, setFailedOptimized] = useState<string | null>(null);
  const remoteUri = optimizedUri && failedOptimized === optimizedUri ? rawUri : optimizedUri;
  const activeSource = remoteUri && source && typeof source === "object" && "uri" in source ? { ...source, uri: remoteUri } : source;
  // A downloaded picture recovers from a dropped connection like every other image.
  const recovery = useImageRecovery(remoteUri, {
    onLoad,
    onError: () => {
      if (optimizedUri && rawUri && remoteUri === optimizedUri && optimizedUri !== rawUri) {
        setFailedOptimized(optimizedUri);
        return;
      }
      onError?.();
    },
  });
  const fade = useMediaTransition(remoteUri);
  const picture = initial || !activeSource ? <AvatarInitial name={name} size={size} /> : <Image key={`${remoteUri ?? "bundled"}:${recovery.attempt}`} source={activeSource}
    recyclingKey={remoteUri} cachePolicy="memory-disk" allowDownscaling transition={remoteUri ? transition ?? fade : undefined} contentFit="cover"
    onLoadStart={remoteUri ? recovery.onLoadStart : undefined} onLoad={remoteUri ? recovery.onLoad : onLoad}
    onDisplay={remoteUri ? () => { markMediaSeen(remoteUri); recovery.onDisplay(); } : undefined} onError={remoteUri ? recovery.onError : onError}
    style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor }, style]} />;
  return <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width: size, height: size, borderRadius: size / 2, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: gapColor }}>
    {picture}
  </View>;
}
