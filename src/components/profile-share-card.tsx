import { useEffect, useRef, useState, type Ref } from "react";
import { Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import type { UserProfile } from "../data/anilist/users";
import type { ArchetypeId, BestoProfile, BestoType } from "../data/besto-type";
import { BestoWash, lift } from "../design/besto-wash";
import { heavy } from "../design/fonts";
import { Icon, useUI } from "../design/ui";
import { ARCHETYPE_TINT, ArchetypeArt } from "./archetype-art";
import { familyColor, TypeRadar } from "./besto-type-card";
import { Wordmark } from "./wordmark";

type ProfileIdentity = Pick<UserProfile, "id" | "name" | "avatar" | "siteUrl">;
const CARD_WIDTH = 360;
const CARD_HEIGHT = 640;
const INK = "#0B0B0D";
const MUTED = "#D1D2DA";
const isAniListProfile = /^https:\/\/anilist\.co\/user\/[^/?#]+\/?$/i;
// eslint-disable-next-line @typescript-eslint/no-require-imports -- The browser has no native mask view manager.
const MaskedView = Platform.OS === "web" ? null : (require("@react-native-masked-view/masked-view") as typeof import("@react-native-masked-view/masked-view")).default;

export function profileCardLink({ name, siteUrl }: Pick<ProfileIdentity, "name" | "siteUrl">) {
  return isAniListProfile.test(siteUrl) ? siteUrl : `https://anilist.co/user/${encodeURIComponent(name)}`;
}

function ProfileShareCharacter({ id, scale, onDisplay, onError }: { id: ArchetypeId; scale: number; onDisplay: () => void; onError: () => void }) {
  const style = { position: "absolute" as const, left: -22 * scale, bottom: 6 * scale, width: 170 * scale, height: 228 * scale, overflow: "hidden" as const };
  const art = <ArchetypeArt id={id} height={style.height} onDisplay={onDisplay} onError={onError} style={{ position: "absolute", left: 0, bottom: 0 }} />;
  if (!MaskedView) return <View style={style}>{art}</View>;
  return <MaskedView style={style} androidRenderingMode="software" maskElement={
    <LinearGradient colors={["#000000", "#000000", "#00000000"]} locations={[0, 0.74, 1]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
  }>{art}</MaskedView>;
}

/** The visible preview is also the canvas captured for sharing. */
export function ProfileShareCard({ profile, type, width, viewRef, avatarVisible, onAvatarDisplay, onAvatarError, onLayout, onWashReady, onArtReady, onRadarReady, onArtworkError }: {
  profile: ProfileIdentity;
  type: BestoType | null;
  width: number;
  viewRef: Ref<View>;
  avatarVisible: boolean;
  onAvatarDisplay: () => void;
  onAvatarError: () => void;
  onLayout: () => void;
  onWashReady: () => void;
  onArtReady: () => void;
  onRadarReady: () => void;
  onArtworkError: () => void;
}) {
  const scale = width / CARD_WIDTH;
  const color = type ? familyColor(type.primary) : "#F25C61";
  const bright = lift(color, 0.38);
  const avatar = (type ? 68 : 138) * scale;
  const title = type ? 31 : 40;
  const initial = (Array.from(profile.name.trim())[0] ?? "?").toUpperCase();
  const link = profileCardLink(profile);

  return <View ref={viewRef} collapsable={false} onLayout={onLayout}
    style={{ width, height: CARD_HEIGHT * scale, padding: 24 * scale, backgroundColor: INK, overflow: "hidden" }}>
    <BestoWash first={color} second={type ? ARCHETYPE_TINT[type.secondary.id] : "#7954BD"} shape="tall" still onReady={onWashReady} onError={onArtworkError} />
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 * scale, marginBottom: 24 * scale }}>
      <Wordmark color="#FFFFFF" size={15 * scale} />
      <Text allowFontScaling={false} style={{ color: bright, fontSize: 10 * scale, fontWeight: "800", letterSpacing: 1.25 * scale }}>ANILIST PROFILE</Text>
    </View>
    <View style={{ flex: type ? undefined : 1, flexDirection: type ? "row" : "column", alignItems: "center", justifyContent: "center", gap: 14 * scale }}>
      <View accessible accessibilityRole="image" accessibilityLabel={`${profile.name} profile picture`} style={{ width: avatar, height: avatar, borderRadius: avatar / 2, backgroundColor: "#211D29", overflow: "hidden", alignItems: "center", justifyContent: "center", borderColor: bright, borderWidth: 2 * scale }}>
        <Text allowFontScaling={false} style={{ color: bright, fontSize: avatar * 0.43, ...heavy() }}>{initial}</Text>
        {avatarVisible && profile.avatar && <Image source={{ uri: profile.avatar }} accessible={false} cachePolicy="memory-disk" contentFit="cover" transition={0}
          onDisplay={onAvatarDisplay} onError={onAvatarError} style={StyleSheet.absoluteFill} />}
      </View>
      <Text allowFontScaling={false} accessibilityRole="header" numberOfLines={2} adjustsFontSizeToFit
        style={{ flexShrink: 1, width: type ? undefined : "100%", textAlign: type ? "left" : "center", color: "#FFFFFF", fontSize: title * scale, lineHeight: (title + 4) * scale, ...heavy() }}>{profile.name}</Text>
    </View>
    {type && <View style={{ flex: 1, marginTop: 20 * scale, borderTopWidth: scale, borderTopColor: "#FFFFFF30", paddingTop: 18 * scale, justifyContent: "center" }}>
      <Text allowFontScaling={false} style={{ color: bright, fontSize: 12 * scale, fontWeight: "800", letterSpacing: 1.4 * scale }}>BESTO TYPE</Text>
      <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={{ color: "#FFFFFF", marginTop: 6 * scale, fontSize: 35 * scale, lineHeight: 41 * scale, ...heavy() }}>{type.primary.name}</Text>
      <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={{ color: MUTED, fontSize: 24 * scale, lineHeight: 30 * scale, ...heavy() }}>× {type.secondary.short}</Text>
      <View style={{ height: 258 * scale, marginTop: 10 * scale, justifyContent: "flex-end" }}>
        <ProfileShareCharacter id={type.primary.id} scale={scale} onDisplay={onArtReady} onError={onArtworkError} />
        <View style={{ alignSelf: "flex-end", alignItems: "center", marginBottom: 8 * scale, gap: 12 * scale }}>
          <TypeRadar axes={type.axes} color={bright} size={151 * scale} overArtwork onReady={onRadarReady} onError={onArtworkError} />
          <Text allowFontScaling={false} style={{ color: MUTED, fontSize: 10 * scale }}>Taste radar</Text>
        </View>
      </View>
    </View>}
    <View style={{ minHeight: 43 * scale, paddingHorizontal: 12 * scale, marginTop: 10 * scale, borderRadius: 13 * scale, backgroundColor: "#14131CE8", borderColor: "#FFFFFF30", borderWidth: scale, justifyContent: "center" }}>
      <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={{ color: "#FFFFFF", fontSize: 15 * scale, fontWeight: "700", textAlign: "center" }}>{link.replace(/^https:\/\//i, "")}</Text>
    </View>
  </View>;
}

export function ProfileShareModal({ profile, besto, visible, onClose }: {
  profile: ProfileIdentity;
  besto: BestoProfile | null | undefined;
  visible: boolean;
  onClose: () => void;
}) {
  const { c, s } = useUI();
  const type = besto && besto.overall.confidence !== "none" ? besto.overall : null;
  if (!visible) return null;
  return <Modal visible presentationStyle="fullScreen" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.background }}>
        <View style={{ minHeight: 48, flexDirection: "row", alignItems: "center", paddingHorizontal: 8, gap: 8 }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close profile share" onPress={onClose}
            style={({ pressed }) => ({ width: 48, height: 48, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.72 : 1 })}>
            <Icon name="close" size={24} />
          </Pressable>
          <Text accessibilityRole="header" style={s.sectionTitle}>Share profile</Text>
        </View>
        <ProfileShareContent key={JSON.stringify([profile.id, profile.avatar, type?.primary.id, type?.secondary.id])}
          profile={profile} type={type} typeLoading={besto === undefined} />
      </SafeAreaView>
    </SafeAreaProvider>
  </Modal>;
}

function ProfileShareContent({ profile, type, typeLoading }: { profile: ProfileIdentity; type: BestoType | null; typeLoading: boolean }) {
  const { c, s } = useUI();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const width = Math.max(1, Math.min(480, window.width - insets.left - insets.right));
  const viewRef = useRef<View>(null);
  const sharing = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [laidOut, setLaidOut] = useState(false);
  const [washReady, setWashReady] = useState(false);
  const [artReady, setArtReady] = useState(false);
  const [radarReady, setRadarReady] = useState(false);
  const [artworkError, setArtworkError] = useState(false);
  const [avatar, setAvatar] = useState<"loading" | "shown" | "fallback">(profile.avatar ? "loading" : "fallback");
  useEffect(() => {
    if (avatar !== "loading") return;
    const timeout = setTimeout(() => setAvatar("fallback"), 4000);
    return () => clearTimeout(timeout);
  }, [avatar]);
  useEffect(() => {
    if (!(laidOut && !typeLoading && !artworkError && (!washReady || (type && (!artReady || !radarReady))))) return;
    const timeout = setTimeout(() => {
      setWashReady(true);
      setArtReady(true);
      setRadarReady(true);
    }, 4000);
    return () => clearTimeout(timeout);
  }, [laidOut, typeLoading, artworkError, washReady, type, artReady, radarReady]);

  const ready = laidOut && washReady && avatar !== "loading" && !typeLoading && !artworkError && (!type || (artReady && radarReady));
  async function share(image: boolean) {
    if (sharing.current || (image && (!ready || !viewRef.current))) return;
    sharing.current = true;
    setBusy(true);
    setError("");
    const title = `${profile.name} on AniList`;
    try {
      if (image) {
        if (Platform.OS === "web" || !await Sharing.isAvailableAsync()) {
          setError("Image sharing is unavailable here. You can share the AniList link.");
          return;
        }
        if (!viewRef.current) return;
        const uri = await captureRef(viewRef, { format: "png", result: "tmpfile", width: 1080, height: 1920 });
        if (viewRef.current) await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: title });
      } else {
        if (viewRef.current) await Share.share({ title, message: profileCardLink(profile) });
      }
    } catch {
      setError(image ? "Could not share the profile image. Try again or share the link." : "Could not share the profile link.");
    } finally {
      sharing.current = false;
      setBusy(false);
    }
  }

  return <>
    <ScrollView style={{ flex: 1 }} removeClippedSubviews={false} contentContainerStyle={{ flexGrow: 1, alignItems: "center", justifyContent: "center" }}>
      <ProfileShareCard profile={profile} type={type} width={width} viewRef={viewRef} avatarVisible={avatar !== "fallback"}
        onAvatarDisplay={() => setAvatar((current) => current === "loading" ? "shown" : current)} onAvatarError={() => setAvatar("fallback")}
        onLayout={() => setLaidOut(true)} onWashReady={() => setWashReady(true)} onArtReady={() => setArtReady(true)} onRadarReady={() => setRadarReady(true)} onArtworkError={() => setArtworkError(true)} />
    </ScrollView>
    <View style={{ padding: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, gap: 8 }}>
      {artworkError && <Text style={[s.small, { textAlign: "center" }]} accessibilityRole="alert">The card artwork could not load. Reopen the card to try again.</Text>}
      {!!error && <Text style={[s.small, { textAlign: "center" }]} accessibilityRole="alert">{error}</Text>}
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
        <ProfileShareButton label={artworkError ? "Image unavailable" : typeLoading ? "Loading Besto Type…" : !ready ? "Preparing card…" : "Share image"} icon="image-outline" primary disabled={busy || !ready} onPress={() => void share(true)} />
        <ProfileShareButton label="Share link" icon="link-outline" disabled={busy} onPress={() => void share(false)} />
      </View>
    </View>
  </>;
}

function ProfileShareButton({ label, icon, primary = false, disabled, onPress }: { label: string; icon: "image-outline" | "link-outline"; primary?: boolean; disabled: boolean; onPress: () => void }) {
  const { c } = useUI();
  const foreground = primary ? c.accentText : c.text;
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => ({ minHeight: 48, paddingHorizontal: 16, borderRadius: 24, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", borderWidth: primary ? 0 : 1, borderColor: c.border, backgroundColor: primary ? (c.accentFill ?? c.accent) : c.background, opacity: disabled ? 0.5 : pressed ? 0.72 : 1 })}>
    <Icon name={icon} size={17} color={foreground} />
    <Text style={{ color: foreground, fontWeight: "800" }}>{label}</Text>
  </Pressable>;
}
