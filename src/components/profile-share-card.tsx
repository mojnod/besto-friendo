import { useStrings } from "../data/languages";
import { useEffect, useRef, useState, type Ref } from "react";
import { Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { Image } from "expo-image";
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

export function profileCardLink({ name, siteUrl }: Pick<ProfileIdentity, "name" | "siteUrl">) {
  return isAniListProfile.test(siteUrl) ? siteUrl : `https://anilist.co/user/${encodeURIComponent(name)}`;
}

function ProfileShareCharacter({ id, scale, onDisplay, onError }: { id: ArchetypeId; scale: number; onDisplay: () => void; onError: () => void }) {
  return <ArchetypeArt id={id} height={206 * scale} onDisplay={onDisplay} onError={onError} />;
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
  const t = useStrings();
  const color = type ? familyColor(type.primary) : "#F25C61";
  const bright = lift(color, 0.36);
  const avatar = (type ? 52 : 138) * scale;
  const title = type ? 23 : 40;
  const initial = (Array.from(profile.name.trim())[0] ?? "?").toUpperCase();
  const link = profileCardLink(profile);
  const shortLink = link.replace(/^https:\/\//i, "");

  return <View ref={viewRef} collapsable={false} onLayout={onLayout}
    style={{ width, height: CARD_HEIGHT * scale, paddingHorizontal: 22 * scale, paddingTop: 22 * scale, paddingBottom: 20 * scale, backgroundColor: INK, overflow: "hidden" }}>
    <BestoWash first={color} second={type ? ARCHETYPE_TINT[type.secondary.id] : "#7954BD"} shape="tall" strength={0.82} still onReady={onWashReady} onError={onArtworkError} />
    {type ? <>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 * scale, paddingHorizontal: 12 * scale, paddingVertical: 10 * scale, borderRadius: 18 * scale, backgroundColor: "#0B0B0DA6", borderWidth: scale, borderColor: "#FFFFFF1C" }}>
        <View accessible accessibilityRole="image" accessibilityLabel={`${profile.name} profile picture`} style={{ width: avatar, height: avatar, borderRadius: avatar / 2, backgroundColor: "#211D29", overflow: "hidden", alignItems: "center", justifyContent: "center", borderColor: bright, borderWidth: 2 * scale }}>
          <Text allowFontScaling={false} style={{ color: bright, fontSize: avatar * 0.43, ...heavy() }}>{initial}</Text>
          {avatarVisible && profile.avatar && <Image source={{ uri: profile.avatar }} accessible={false} cachePolicy="memory-disk" contentFit="cover" transition={0}
            onDisplay={onAvatarDisplay} onError={onAvatarError} style={StyleSheet.absoluteFill} />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text allowFontScaling={false} style={{ color: bright, fontSize: 9.5 * scale, fontWeight: "800", letterSpacing: 1.3 * scale }}>ANILIST PROFILE</Text>
          <Text allowFontScaling={false} accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit
            style={{ color: "#FFFFFF", fontSize: title * scale, lineHeight: (title + 4) * scale, marginTop: 1 * scale, ...heavy() }}>{profile.name}</Text>
        </View>
      </View>
      <View style={{ alignItems: "center", marginTop: 4 * scale }}>
        <View style={{ marginBottom: -26 * scale }}>
          <ProfileShareCharacter id={type.primary.id} scale={scale} onDisplay={onArtReady} onError={onArtworkError} />
        </View>
        <Text allowFontScaling={false} style={{ color: bright, fontSize: 10 * scale, fontWeight: "800", letterSpacing: 1.5 * scale }}>BESTO TYPE</Text>
        <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={{ color: "#FFFFFF", marginTop: 2 * scale, fontSize: 31 * scale, lineHeight: 35 * scale, letterSpacing: -0.5 * scale, textAlign: "center", ...heavy() }}>{t(type.primary.name)}</Text>
        <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={{ color: MUTED, fontSize: 19 * scale, lineHeight: 23 * scale, textAlign: "center", ...heavy() }}>× {t(type.secondary.short)}</Text>
      </View>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", marginTop: 6 * scale }}>
        <View style={{ backgroundColor: "#0B0B0DB0", borderRadius: 999, padding: 9 * scale, borderWidth: scale, borderColor: "#FFFFFF18" }}>
          <TypeRadar axes={type.axes} color={bright} size={186 * scale} overArtwork onReady={onRadarReady} onError={onArtworkError} />
        </View>
      </View>
    </> : <>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 16 * scale }}>
        <Text allowFontScaling={false} style={{ color: bright, fontSize: 11 * scale, fontWeight: "800", letterSpacing: 1.5 * scale }}>ANILIST PROFILE</Text>
        <View accessible accessibilityRole="image" accessibilityLabel={`${profile.name} profile picture`} style={{ width: avatar, height: avatar, borderRadius: avatar / 2, backgroundColor: "#211D29", overflow: "hidden", alignItems: "center", justifyContent: "center", borderColor: bright, borderWidth: 2 * scale }}>
          <Text allowFontScaling={false} style={{ color: bright, fontSize: avatar * 0.43, ...heavy() }}>{initial}</Text>
          {avatarVisible && profile.avatar && <Image source={{ uri: profile.avatar }} accessible={false} cachePolicy="memory-disk" contentFit="cover" transition={0}
            onDisplay={onAvatarDisplay} onError={onAvatarError} style={StyleSheet.absoluteFill} />}
        </View>
        <Text allowFontScaling={false} accessibilityRole="header" numberOfLines={2} adjustsFontSizeToFit
          style={{ width: "100%", textAlign: "center", color: "#FFFFFF", fontSize: title * scale, lineHeight: (title + 4) * scale, ...heavy() }}>{profile.name}</Text>
      </View>
    </>}
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 * scale, marginTop: 8 * scale, paddingTop: 11 * scale, borderTopWidth: scale, borderTopColor: "#FFFFFF20" }}>
      <Wordmark color="#FFFFFF" size={13.5 * scale} />
      <View style={{ flexShrink: 1, paddingHorizontal: 11 * scale, paddingVertical: 5 * scale, borderRadius: 999, backgroundColor: "#0B0B0DC4", borderColor: "#FFFFFF28", borderWidth: scale }}>
        <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit style={{ color: "#FFFFFF", fontSize: 11.5 * scale, fontWeight: "700" }}>{shortLink}</Text>
      </View>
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
