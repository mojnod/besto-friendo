/* eslint-disable react-hooks/immutability -- Gesture worklets intentionally update shared values. */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Linking, Modal, Platform, Pressable, Share, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import * as Sharing from "expo-sharing";
import { cacheDirectory, deleteAsync, downloadAsync, makeDirectoryAsync, moveAsync, readAsStringAsync, StorageAccessFramework, writeAsStringAsync } from "expo-file-system/legacy";
import { StatusBar } from "expo-status-bar";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Reanimated, { cancelAnimation, useAnimatedStyle, useSharedValue, withDecay, withSpring, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, useUI } from "../design/ui";
import { useReducedMotion } from "../design/motion";
import { haptic } from "../design/haptics";
import { useStrings } from "../data/languages";
import { useNoticeActions } from "../data/app-data";
import { ActionSheet, type ActionSheetItem } from "./action-sheet";
import {
  EXTERNAL_IMAGE_HEADERS, clampPan, clampZoom, closeImageActions, closeImageViewer, containSize, doubleTapTarget, getImageViewerState, imageFileName,
  imageHost, imageMimeType, isPictureResponse, openImageViewer, panLimit, pinchOffset, rubberZoom, shouldDismiss, showImageActions, subscribeImageViewer,
  type ImageTarget,
} from "./image-viewer-model";

/**
 * The full-screen picture viewer and the picture menu, for pictures in AniList posts, bios and replies.
 *
 *   openImageViewer(url, { link?, openLink? })   shows the picture full screen: pinch or double tap to zoom (up to 5x),
 *                                                drag to move around a zoomed picture, swipe down or Back to close.
 *   showImageActions(url, { link?, openLink? })  the long-press menu: share the picture, share its link, open it in the
 *                                                browser, save it to the phone (and "Open link" for a linked picture).
 *
 * `ImageViewerHost`, mounted once in the root layout, draws both. Everything here is JavaScript on top of modules the
 * app already ships (expo-image, expo-file-system, expo-sharing), so it goes out as an over-the-air update.
 */
export { openImageViewer, showImageActions, closeImageViewer, closeImageActions, EXTERNAL_IMAGE_HEADERS };
export type { ImageViewerOptions } from "./image-viewer-model";

type Notify = (message: string) => void;
type Translate = (key: string) => string;
type DownloadedPicture = { uri: string; mimeType: string; name: string };

// Pictures downloaded for sharing or saving live here; the folder is emptied before each new one.
const PICTURE_FOLDER = "shared-pictures/";

/** Downloads the picture into the cache folder, as a browser would ask for it first and then plainly (as the feed does). */
async function downloadPicture(url: string): Promise<DownloadedPicture> {
  if (!cacheDirectory) throw new Error("No cache folder");
  const folder = `${cacheDirectory}${PICTURE_FOLDER}`;
  await deleteAsync(folder, { idempotent: true }).catch(() => undefined);
  await makeDirectoryAsync(folder, { intermediates: true });
  const path = `${folder}${imageFileName(url)}`;
  let result = await downloadAsync(url, path, { headers: EXTERNAL_IMAGE_HEADERS }).catch(() => null);
  if (!result || result.status >= 400) {
    await deleteAsync(path, { idempotent: true }).catch(() => undefined);
    result = await downloadAsync(url, path);
  }
  const type = result.mimeType ?? result.headers?.["Content-Type"] ?? result.headers?.["content-type"] ?? null;
  if (result.status >= 400 || !isPictureResponse(type)) throw new Error(`Not a picture (${result.status})`);
  // The link may not say what the picture is (or say it wrongly); the server's answer names the file.
  const name = imageFileName(url, type);
  let uri = result.uri;
  if (`${folder}${name}` !== path) {
    try { await moveAsync({ from: path, to: `${folder}${name}` }); uri = `${folder}${name}`; } catch { /* Keep the first name. */ }
  }
  return { uri, mimeType: imageMimeType(url, type), name };
}

async function shareLink(url: string, notify: Notify, t: Translate) {
  // Android's share sheet offers Copy for a shared link, which stands in for a clipboard.
  try { await Share.share({ message: url }); }
  catch { notify(t("Could not share this picture.")); }
}

async function sharePicture(url: string, notify: Notify, t: Translate) {
  let file: DownloadedPicture;
  try {
    if (Platform.OS === "web" || !await Sharing.isAvailableAsync()) { await shareLink(url, notify, t); return; }
    file = await downloadPicture(url);
  } catch {
    // The picture could not be downloaded: its link is the next best thing to share.
    await shareLink(url, notify, t);
    return;
  }
  try { await Sharing.shareAsync(file.uri, { mimeType: file.mimeType, dialogTitle: t("Share picture") }); }
  catch { await shareLink(url, notify, t); }
}

// The folder pictures are saved to, chosen once per session (Android's folder picker grants access to it).
let saveFolder: string | null = null;

async function savePicture(url: string, notify: Notify, t: Translate) {
  if (Platform.OS !== "android") { await sharePicture(url, notify, t); return; }
  try {
    if (!saveFolder) {
      let start: string | null = null;
      try { start = StorageAccessFramework.getUriForDirectoryInRoot("Pictures"); } catch { /* Start wherever the picker likes. */ }
      const permission = await StorageAccessFramework.requestDirectoryPermissionsAsync(start);
      if (!permission.granted) { notify(t("Choose a folder to save pictures to.")); return; }
      saveFolder = permission.directoryUri;
    }
    const file = await downloadPicture(url);
    const data = await readAsStringAsync(file.uri, { encoding: "base64" });
    let target: string;
    try { target = await StorageAccessFramework.createFileAsync(saveFolder, file.name, file.mimeType); }
    catch (error) { saveFolder = null; throw error; } // The folder may be gone or no longer ours: ask again next time.
    await writeAsStringAsync(target, data, { encoding: "base64" });
    notify(t("Picture saved"));
  } catch {
    notify(t("Could not save this picture."));
  }
}

function openInBrowser(url: string, notify: Notify, t: Translate) {
  Linking.openURL(url).catch(() => notify(t("Could not open the browser.")));
}

function openTargetLink(target: ImageTarget, notify: Notify, t: Translate) {
  if (!target.link) return;
  // Leave the viewer first, so a link into the app is not opened underneath it.
  closeImageViewer();
  if (target.openLink) { try { target.openLink(target.link); } catch { notify(t("Could not open this link.")); } return; }
  Linking.openURL(target.link).catch(() => notify(t("Could not open this link.")));
}

const TOAST_MS = 2600;

/** Mount once, at the root, inside the app's data (notices) and theme providers. */
export function ImageViewerHost() {
  const t = useStrings();
  const { showNotice } = useNoticeActions();
  const { viewer, menu } = useSyncExternalStore(subscribeImageViewer, getImageViewerState, getImageViewerState);
  // The menu keeps its last picture while it slides away.
  const [shownMenu, setShownMenu] = useState(menu);
  if (menu && menu !== shownMenu) setShownMenu(menu);
  // Notices are drawn under the viewer, so while it is open they show inside it.
  const [toast, setToast] = useState<{ message: string; id: number } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast((current) => current?.id === toast.id ? null : current), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);
  const notify = useCallback((message: string) => {
    if (getImageViewerState().viewer) setToast({ message, id: Date.now() });
    else showNotice(message);
  }, [showNotice]);
  const items = useMemo<ActionSheetItem[]>(() => {
    if (!shownMenu) return [];
    const { url } = shownMenu;
    return [
      ...(shownMenu.link ? [{ label: t("Open link"), icon: "open-outline" as const, onPress: () => openTargetLink(shownMenu, notify, t) }] : []),
      ...(!viewer ? [{ label: t("View full screen"), icon: "image-outline" as const, onPress: () => openImageViewer(url, shownMenu) }] : []),
      { label: t("Share picture"), icon: "share-social-outline", onPress: () => void sharePicture(url, notify, t) },
      { label: t("Share link"), icon: "link-outline", onPress: () => void shareLink(url, notify, t) },
      { label: t("Open in browser"), icon: "globe-outline", onPress: () => openInBrowser(url, notify, t) },
      { label: t("Save to phone"), icon: "cloud-download-outline", onPress: () => void savePicture(url, notify, t) },
    ];
  }, [shownMenu, viewer, notify, t]);
  return <>
    {viewer && <PictureViewer key={viewer.url} target={viewer} toast={toast?.message ?? null} notify={notify} />}
    <ActionSheet visible={!!menu} title={shownMenu ? imageHost(shownMenu.url) : undefined} items={items} onClose={closeImageActions} />
  </>;
}

const BACKDROP = "#000000";
const CHROME = "#FFFFFF";
const BUTTON_FILL = "#00000073";
const SETTLE = { duration: 220 };
const SPRING = { damping: 26, stiffness: 260, mass: 0.8 };

function PictureViewer({ target, toast, notify }: { target: ImageTarget; toast: string | null; notify: Notify }) {
  const { s } = useUI();
  const t = useStrings();
  const reduced = useReducedMotion();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const { url } = target;
  const [attempt, setAttempt] = useState<"initial" | "retry" | "failed">("initial");
  const [loaded, setLoaded] = useState(false);
  const [chrome, setChrome] = useState(true);
  const source = useMemo(() => attempt === "retry" ? { uri: url } : { uri: url, headers: EXTERNAL_IMAGE_HEADERS }, [url, attempt]);

  const viewportWidth = useSharedValue(window.width);
  const viewportHeight = useSharedValue(window.height);
  const imageWidth = useSharedValue(0);
  const imageHeight = useSharedValue(0);
  const scale = useSharedValue(1);
  const offsetX = useSharedValue(0);
  const offsetY = useSharedValue(0);
  const dismissY = useSharedValue(0);
  const pinching = useSharedValue(false);
  const rebase = useSharedValue(true);
  const start = useSharedValue({ scale: 1, x: 0, y: 0, focalX: 0, focalY: 0, dismiss: 0 });
  const focal = useSharedValue({ x: 0, y: 0 });

  const toggleChrome = useCallback(() => setChrome((shown) => !shown), []);
  const openMenu = useCallback(() => { haptic("tap"); showImageActions(url, target); }, [url, target]);

  const gesture = useMemo(() => {
    const settle = (value: SharedValue<number>, to: number) => {
      "worklet";
      value.value = reduced ? to : withTiming(to, SETTLE);
    };
    const content = () => {
      "worklet";
      return containSize(imageWidth.value, imageHeight.value, viewportWidth.value, viewportHeight.value);
    };
    // Past the edge a drag meets growing resistance, then springs back on release.
    const resist = (value: number, limit: number) => {
      "worklet";
      if (value > limit) return limit + (value - limit) * 0.3;
      if (value < -limit) return -limit + (value + limit) * 0.3;
      return value;
    };
    const pinch = Gesture.Pinch()
      .onStart((event) => {
        pinching.value = true;
        cancelAnimation(scale); cancelAnimation(offsetX); cancelAnimation(offsetY);
        if (dismissY.value !== 0) settle(dismissY, 0);
        const fx = event.focalX - viewportWidth.value / 2, fy = event.focalY - viewportHeight.value / 2;
        start.value = { ...start.value, scale: scale.value, x: offsetX.value, y: offsetY.value, focalX: fx, focalY: fy };
        focal.value = { x: fx, y: fy };
      })
      .onUpdate((event) => {
        const from = start.value;
        const next = rubberZoom(from.scale * event.scale);
        const fx = event.focalX - viewportWidth.value / 2, fy = event.focalY - viewportHeight.value / 2;
        focal.value = { x: fx, y: fy };
        scale.value = next;
        offsetX.value = pinchOffset(from.x, from.scale, from.focalX, fx, next);
        offsetY.value = pinchOffset(from.y, from.scale, from.focalY, fy, next);
      })
      .onEnd(() => {
        const from = start.value;
        const next = clampZoom(scale.value);
        const size = content();
        const x = next <= 1 ? 0 : clampPan(pinchOffset(from.x, from.scale, from.focalX, focal.value.x, next), size.width, viewportWidth.value, next);
        const y = next <= 1 ? 0 : clampPan(pinchOffset(from.y, from.scale, from.focalY, focal.value.y, next), size.height, viewportHeight.value, next);
        settle(scale, next); settle(offsetX, x); settle(offsetY, y);
      })
      .onFinalize(() => { pinching.value = false; rebase.value = true; });

    const pan = Gesture.Pan().averageTouches(true)
      .onStart(() => { rebase.value = true; })
      .onUpdate((event) => {
        if (pinching.value) { rebase.value = true; return; }
        if (rebase.value) {
          rebase.value = false;
          cancelAnimation(offsetX); cancelAnimation(offsetY); cancelAnimation(dismissY);
          start.value = { ...start.value, x: offsetX.value - event.translationX, y: offsetY.value - event.translationY, dismiss: dismissY.value - event.translationY };
        }
        if (scale.value > 1.01) {
          const size = content();
          offsetX.value = resist(start.value.x + event.translationX, panLimit(size.width, viewportWidth.value, scale.value));
          offsetY.value = resist(start.value.y + event.translationY, panLimit(size.height, viewportHeight.value, scale.value));
          return;
        }
        // The whole picture follows a vertical drag; down far enough closes the viewer. Up meets resistance.
        const drag = start.value.dismiss + event.translationY;
        dismissY.value = drag < 0 ? drag * 0.35 : drag;
      })
      .onEnd((event) => {
        if (pinching.value) return;
        if (scale.value > 1.01) {
          const size = content();
          const limitX = panLimit(size.width, viewportWidth.value, scale.value), limitY = panLimit(size.height, viewportHeight.value, scale.value);
          const outside = (value: number, limit: number) => value > limit || value < -limit;
          if (reduced || outside(offsetX.value, limitX)) settle(offsetX, clampPan(offsetX.value, size.width, viewportWidth.value, scale.value));
          else offsetX.value = withDecay({ velocity: event.velocityX, clamp: [-limitX, limitX] });
          if (reduced || outside(offsetY.value, limitY)) settle(offsetY, clampPan(offsetY.value, size.height, viewportHeight.value, scale.value));
          else offsetY.value = withDecay({ velocity: event.velocityY, clamp: [-limitY, limitY] });
          return;
        }
        if (shouldDismiss(dismissY.value, event.velocityY, viewportHeight.value)) {
          if (reduced) { scheduleOnRN(closeImageViewer); return; }
          dismissY.value = withTiming(viewportHeight.value, { duration: 180 }, (finished) => { if (finished) scheduleOnRN(closeImageViewer); });
          return;
        }
        dismissY.value = reduced ? 0 : withSpring(0, SPRING);
      });

    const doubleTap = Gesture.Tap().numberOfTaps(2).maxDelay(260)
      .onEnd((event, success) => {
        if (!success) return;
        const next = doubleTapTarget(scale.value, event.x, event.y, { width: viewportWidth.value, height: viewportHeight.value }, content());
        cancelAnimation(offsetX); cancelAnimation(offsetY);
        settle(scale, next.scale); settle(offsetX, next.x); settle(offsetY, next.y);
      });
    const singleTap = Gesture.Tap().onEnd((_event, success) => { if (success) scheduleOnRN(toggleChrome); });
    const longPress = Gesture.LongPress().minDuration(450).onStart(() => { scheduleOnRN(openMenu); });
    return Gesture.Race(Gesture.Simultaneous(pinch, pan), Gesture.Exclusive(doubleTap, singleTap), longPress);
  }, [reduced, imageWidth, imageHeight, viewportWidth, viewportHeight, scale, offsetX, offsetY, dismissY, pinching, rebase, start, focal, toggleChrome, openMenu]);

  const pictureStyle = useAnimatedStyle(() => {
    const away = Math.min(1, Math.abs(dismissY.value) / Math.max(1, viewportHeight.value));
    return { transform: [{ translateX: offsetX.value }, { translateY: offsetY.value + dismissY.value }, { scale: scale.value * (1 - away * 0.25) }] };
  });
  const backdropStyle = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, Math.abs(dismissY.value) / Math.max(1, viewportHeight.value * 0.45)) * 0.85 }));
  const chromeStyle = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, Math.abs(dismissY.value) / 80) }));

  const button = (label: string, icon: "close" | "ellipsis-horizontal", onPress: () => void) =>
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={onPress}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: BUTTON_FILL, opacity: pressed ? 0.6 : 1 })}>
      <Icon name={icon} size={22} color={CHROME} />
    </Pressable>;

  return <Modal visible transparent animationType={reduced ? "none" : "fade"} onRequestClose={closeImageViewer} statusBarTranslucent navigationBarTranslucent>
    <StatusBar style="light" />
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: BACKDROP }, backdropStyle]} />
      <GestureDetector gesture={gesture}>
        <View collapsable={false} style={{ flex: 1 }} onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          viewportWidth.value = width; viewportHeight.value = height;
        }}>
          <Reanimated.View style={[StyleSheet.absoluteFill, pictureStyle]}>
            {attempt !== "failed" && <Image key={attempt} source={source} contentFit="contain" allowDownscaling={false} autoplay transition={reduced ? 0 : 120}
              accessibilityLabel={/\.gif(\?|$)/i.test(url) ? t("GIF") : t("Picture")}
              onLoad={(event) => { imageWidth.value = event.source.width; imageHeight.value = event.source.height; setLoaded(true); }}
              onError={() => setAttempt(attempt === "initial" ? "retry" : "failed")}
              style={StyleSheet.absoluteFill} />}
          </Reanimated.View>
          {!loaded && attempt !== "failed" && <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
            <ActivityIndicator size="large" color={CHROME} accessibilityLabel={t("Loading")} />
          </View>}
          {attempt === "failed" && <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", padding: 32, gap: 14 }]}>
            <Text style={[s.body, { color: CHROME, textAlign: "center" }]}>{t("This picture could not be loaded.")}</Text>
            <Pressable accessibilityRole="button" onPress={() => openInBrowser(url, notify, t)} style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 18, borderRadius: 22, justifyContent: "center", borderWidth: 1, borderColor: "#FFFFFF55", opacity: pressed ? 0.6 : 1 })}>
              <Text style={[s.small, { color: CHROME, fontWeight: "800" }]}>{t("Open in browser")}</Text>
            </Pressable>
          </View>}
        </View>
      </GestureDetector>
      {chrome && <Reanimated.View pointerEvents="box-none" style={[{ position: "absolute", top: insets.top + 8, left: insets.left + 12, right: insets.right + 12, flexDirection: "row", justifyContent: "space-between" }, chromeStyle]}>
        {button(t("Close"), "close", closeImageViewer)}
        {button(t("More options"), "ellipsis-horizontal", () => showImageActions(url, target))}
      </Reanimated.View>}
      {!!toast && <View pointerEvents="none" style={{ position: "absolute", left: 24, right: 24, bottom: insets.bottom + 24, alignItems: "center" }}>
        <Text accessibilityLiveRegion="polite" style={[s.small, { color: CHROME, backgroundColor: "#1C1C1FE6", paddingHorizontal: 16, paddingVertical: 10, borderRadius: 18, overflow: "hidden", textAlign: "center" }]}>{toast}</Text>
      </View>}
    </GestureHandlerRootView>
  </Modal>;
}
