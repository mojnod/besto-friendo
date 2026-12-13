import { useStrings } from "../data/languages";
import { useEffect, useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, type Href } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { Icon, useUI, type IconName } from "../design/ui";
import { auth, currentViewer, signInWithAniList } from "../data/auth";
import { ONBOARDING_KEY } from "../data/onboarding";
import { DISCORD_URL, supportMailto, type LegalPage } from "../data/legal";
import { LegalViewer } from "../components/legal-viewer";
import { AppUpdates } from "../components/app-updates";
import { ScreenHeader } from "../components/screen-header";

type Row = { label: string; detail: string; icon: IconName; href?: Href; legal?: LegalPage; support?: boolean; url?: string };

const accountRows: Row[] = [
  { label: "AniList profile & settings", detail: "Name, picture, banner, bio, title language and score format", icon: "person-outline", url: "https://anilist.co/settings" },
  { label: "Besto Type", detail: "Your archetype, traits and radar", icon: "person-circle-outline", href: "/besto-type" as Href },
];

const groups: { title: string; rows: Row[] }[] = [
  {
    title: "How You Use Besto Friendo",
    rows: [
      { label: "Appearance", detail: "Color, theme, motion and haptics", icon: "color-palette-outline", href: "/appearance" },
      { label: "Translation", detail: "App language", icon: "globe-outline", href: "/translation" as Href },
      { label: "Notifications", detail: "Episode and social alerts", icon: "notifications-outline", href: "/notification-settings" },
      { label: "Home layout", detail: "Choose sections and set their order", icon: "options-outline", href: "/home-settings" },
      { label: "Library & search", detail: "Poster size, your score/status and titles", icon: "star-outline", href: "/library-settings" },
      { label: "Quick Rate", detail: "Rate watched shows one card at a time", icon: "flash-outline", href: "/quick-rate" },
      // AniList's own importer reads a MyAnimeList export and matches it there; the list then shows up here as-is.
      { label: "Import from MyAnimeList", detail: "Bring your MAL list over with AniList's importer", icon: "cloud-download-outline", url: "https://anilist.co/settings/import" },
      { label: "Import from Zenbu (CSV)", detail: "Keep decimal ratings, dates and favourites from Zenbu", icon: "cloud-download-outline", href: "/import-zenbu" as Href },
    ],
  },
  {
    title: "Privacy & Safety",
    rows: [
      { label: "Hidden members", detail: "People whose posts you hid on this phone", icon: "eye-off-outline", href: "/blocked-users" },
      { label: "AniList privacy", detail: "Private profile, activity and list settings on AniList", icon: "shield-checkmark-outline", url: "https://anilist.co/settings/account" },
    ],
  },
  {
    title: "Legal",
    rows: [
      { label: "Terms of Use", detail: "The rules for using Besto Friendo", icon: "document-text-outline", legal: "terms" },
      { label: "Privacy Policy", detail: "What stays on your phone and what goes to AniList", icon: "lock-closed-outline", legal: "privacy" },
      { label: "Copyright & takedowns", detail: "Report content that infringes your copyright", icon: "flag-outline", href: "/copyright" },
    ],
  },
  {
    title: "About Besto Friendo",
    rows: [
      { label: "Help", detail: "Answers to every \"How do I…\"", icon: "help", href: "/help" as Href },
      { label: "Join Discord", detail: "Chat, share feedback and follow beta updates", icon: "chatbubbles-outline", url: DISCORD_URL },
      ...(supportMailto() ? [{ label: "Contact", detail: "Write to the developer", icon: "mail-outline", support: true } satisfies Row] : []),
      { label: "About Besto Friendo", detail: "Free, open source and built on AniList", icon: "information-circle-outline", href: "/feature/about" },
    ],
  },
];

function matches(row: Row, query: string) {
  return `${row.label} ${row.detail}`.toLocaleLowerCase().includes(query);
}

export default function Settings() {
  const t = useStrings();
  const { c, s } = useUI();
  const [signedIn, setSignedIn] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [legalPage, setLegalPage] = useState<LegalPage | null>(null);
  const version = Constants.expoConfig?.version;
  const query = search.trim().toLocaleLowerCase();
  const visibleAccountRows = useMemo(() => accountRows.filter((row) => !query || matches(row, query) || t(row.label).toLowerCase().includes(query)), [query, t]);
  const visibleGroups = useMemo(() => groups.map((group) => ({ ...group, rows: group.rows.filter((row) => !query || matches(row, query) || t(row.label).toLowerCase().includes(query)) })).filter((group) => group.rows.length), [query, t]);
  const viewer = signedIn ? currentViewer() : null;
  const showSignIn = !signedIn && (!query || "sign in log in anilist account".includes(query));
  const showLogOut = signedIn && (!query || "log out sign out".includes(query));
  const showAccountSection = showSignIn || visibleAccountRows.length > 0;

  useEffect(() => {
    void auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session)));
  }, []);

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true); setError("");
    try {
      await auth.signOut();
      await AsyncStorage.removeItem(ONBOARDING_KEY);
      router.replace("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not log out.");
      setSigningOut(false);
    }
  }

  function renderRows(rows: Row[]) {
    return rows.map((row, index) => <Pressable
      key={row.label}
      accessibilityRole="button"
      accessibilityHint={row.detail}
      onPress={() => { if (row.legal) setLegalPage(row.legal); else if (row.support) void Linking.openURL(supportMailto()!).catch(() => undefined); else if (row.url) void Linking.openURL(row.url).catch(() => undefined); else if (row.href) router.push(row.href); }}
      style={({ pressed }) => [styles.row, index < rows.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border }, { opacity: pressed ? 0.62 : 1 }]}
    >
      <Icon name={row.icon} size={22} />
      <Text numberOfLines={1} style={[s.body, { flex: 1, color: c.text, fontSize: 15 }]}>{t(row.label)}</Text>
      <Icon name="chevron-forward" size={18} color={c.muted} />
    </Pressable>);
  }

  const showUpdates = !query || t("App updates").toLowerCase().includes(query) || "app updates eas update check for updates version build channel restart download".includes(query);
  const hasResults = showUpdates || showSignIn || visibleAccountRows.length > 0 || visibleGroups.length > 0 || showLogOut;

  return <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.background }}>
    <ScreenHeader title={t("Settings and Activity")} />
    <ScrollView showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <View style={[styles.search, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Icon name="search-outline" size={19} color={c.muted} />
        <TextInput accessibilityLabel="Search settings" value={search} onChangeText={setSearch} placeholder={t("Search")} placeholderTextColor={c.muted} returnKeyType="search" style={[styles.searchInput, { color: c.text }]} />
        {!!search && <Pressable accessibilityRole="button" accessibilityLabel={t("Clear search")} onPress={() => setSearch("")} hitSlop={8}><Icon name="close-circle" size={18} color={c.muted} /></Pressable>}
      </View>

      {showAccountSection && <View style={styles.section}>
        <Text accessibilityRole="header" style={[styles.groupTitle, { color: c.muted }]}>{t("Your Account")}</Text>
        {!!viewer && <Text style={[s.small, { paddingBottom: 4 }]}>{t("Signed in to AniList as")} <Text style={{ color: c.text, fontWeight: "800" }}>{viewer.name}</Text></Text>}
        {showSignIn && <Pressable accessibilityRole="button" onPress={() => { setError(""); void signInWithAniList().then((ok) => { if (ok) setSignedIn(true); }).catch((cause: unknown) => { setError(cause instanceof Error && cause.message ? cause.message : "Could not sign in with AniList."); }); }} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.62 : 1 }]}>
          <Icon name="person-outline" size={22} color={c.accent} />
          <Text style={[s.body, { color: c.accent, flex: 1, fontSize: 15, fontWeight: "700" }]}>{t("Sign in with AniList")}</Text>
        </Pressable>}
        {!!visibleAccountRows.length && <View>{renderRows(visibleAccountRows)}</View>}
      </View>}

      {visibleGroups.map((group) => <View key={group.title} style={[styles.section, styles.separated, { borderTopColor: c.secondarySurface }]}>
        <Text accessibilityRole="header" style={[styles.groupTitle, { color: c.muted }]}>{t(group.title)}</Text>
        <View>{renderRows(group.rows)}</View>
      </View>)}

      {showUpdates && <AppUpdates version={version} />}

      {showLogOut && <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: signingOut }}
        disabled={signingOut}
        onPress={() => void signOut()}
        style={({ pressed }) => [styles.row, styles.logout, { borderTopColor: c.secondarySurface, opacity: signingOut ? 0.5 : pressed ? 0.62 : 1 }]}
      >
        <Icon name="log-out-outline" size={22} color={c.error} />
        <Text style={[s.body, { color: c.error, flex: 1, fontSize: 15 }]}>{signingOut ? t("Logging out…") : t("Log out")}</Text>
      </Pressable>}
      {/* Besto Friendo keeps no account to delete: AniList holds the list and posts, the phone holds the rest. */}
      {signedIn && !query && <Text style={[s.small, { paddingTop: 12 }]}>{t("To delete your list, posts or account, use AniList's settings. Logging out clears the list, feeds and profiles cached on this phone.")}</Text>}
      {!hasResults && <Text style={[s.body, { textAlign: "center", paddingVertical: 26 }]}>{t("No settings found for “{query}”.").replace("{query}", () => search.trim())}</Text>}
      {!!error && <Text accessibilityRole="alert" style={[s.small, { color: c.error, textAlign: "center" }]}>{error}</Text>}
    </ScrollView>
  <LegalViewer page={legalPage} onClose={() => setLegalPage(null)} />
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 40 },
  search: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingHorizontal: 13, marginBottom: 20 },
  searchInput: { flex: 1, minHeight: 46, fontSize: 15 },
  section: { gap: 6, marginBottom: 14 },
  separated: { borderTopWidth: 8, paddingTop: 18, marginHorizontal: -20, paddingHorizontal: 20, marginBottom: 0, paddingBottom: 12 },
  groupTitle: { fontSize: 14, fontWeight: "700", paddingHorizontal: 1, paddingBottom: 3 },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: 15, paddingHorizontal: 2 },
  logout: { borderTopWidth: 8, paddingTop: 10, marginHorizontal: -20, paddingHorizontal: 22, marginTop: 2 },
});
