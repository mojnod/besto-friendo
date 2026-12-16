import { tasteLayout } from "../design/taste-layout";
import { useStrings } from "../data/languages";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Linking, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { GestureDetector, type GestureType } from "react-native-gesture-handler";
import { router, useFocusEffect } from "expo-router";
import Reanimated from "react-native-reanimated";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { raised, Icon, useUI } from "../design/ui";
import { createOffsetStore } from "../design/scroll-window";
import { dragLockHandlers, sidewaysScrollerGesture } from "../design/drag-lock";
import { haptic } from "../design/haptics";
import { useMountedPages } from "../design/lazy-pages";
import { useSwipeTabMotion } from "../design/swipe-tab-motion";
import { showDialog } from "../design/dialog";
import { withAlpha } from "../data/chart-colors";
import { auth, signInWithAniList } from "../data/auth";
import type { Anime } from "../data/anime";
import { fetchUserProfile, patchUserProfile, peekUserProfile, readSavedUserProfile, type FavouriteStaff, type UserProfile } from "../data/anilist/users";
import { fetchFollowers, fetchFollowing, fetchUserFeed, saveTextPost, sendMessage, setFollowing, toggleLike, deletePost, type FeedPost, type FeedUser } from "../data/anilist/activity";
import { type ProfileReview } from "../data/profile-reviews";
import { getCachedQuickLogLibrary, libraryIsFresh, loadQuickLogLibrary, readCachedQuickLogLibrary, subscribeQuickLogChanges } from "../data/quick-log";
import { paintProfileActivity, paintProfileReviews, patchProfileActivity, peekProfileActivity, peekProfileReviews, profileReviewsCache, requestProfileRefresh, takeProfileRefresh } from "../data/profile-cache";
import { AXIS_LABELS, BESTO_TYPE_MIN_TITLES, COMPATIBILITY_WEIGHTS, computeCompatibility, useBestoProfile, type Compatibility } from "../data/besto-type";
import { getProfilePreview } from "../data/profile-preview";
import { blockUser, isBlocked, unblockUser, useBlockedUsers } from "../data/blocks";
import { invalidateFeeds } from "../data/feed-cache";
import { messageOf } from "../data/error-message";
import { useNoticeActions } from "../data/app-data";
import { ProfileBio } from "./profile-bio";
import { BestoTypeCard, TypeRadar, familyColor } from "./besto-type-card";
import { ProfileLibrary } from "./profile-library";
import { ProfileShareModal } from "./profile-share-card";
import { ProfileDiary } from "./profile-diary";
import { ProfileStatsTab } from "./profile-anilist-stats";
import { ProfileOverviewCharts } from "./profile-overview-charts";
import { CoverImage } from "./cover-image";
import { ProfilePosterRow } from "./profile-poster-row";
import { ProfileReviewCard, ReviewCardsSkeleton } from "./profile-review-card";
import { PostCard, PostMenu, openProfile, reportOnAniList } from "./post-card";
import { PrivateMessageButton } from "./private-message";
import { PostComposer } from "./post-composer";
import { FeedSkeleton } from "./feed-skeleton";
import { UserAvatar } from "./user-avatar";
import { SheetModal } from "./sheet-modal";
import { ActionSheet } from "./action-sheet";
import { LoadingSpinner, InlineSpinner } from "./loading-spinner";
import { PullToRefresh, usePullOffset } from "./pull-to-refresh";
import { FadeImage } from "./fade-image";
import { BestoWash } from "../design/besto-wash";
import { heavy } from "../design/fonts";

// Your own profile has a Diary where others' have Activity: your posts already have Social's You feed.
const TABS = ["Overview", "Library", "Analytics", "Activity", "Reviews"] as const;
const OWN_TABS = ["Overview", "Library", "Analytics", "Diary", "Reviews"] as const;
type ProfileTab = typeof TABS[number] | typeof OWN_TABS[number];

const BAND_WORDS: Record<Compatibility["band"], string> = { vhigh: "Besto friendo material", high: "Great match", mid: "Good match", low: "Some overlap", vlow: "Opposites" };

function useViewerId() {
  const [viewerId, setViewerId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const { subscription } = auth.onAuthStateChange((_event, session) => setViewerId(session?.user.id ?? null)).data;
    return () => subscription.unsubscribe();
  }, []);
  return viewerId;
}

/** A list read this recently is current: the app's own changes update it as they are made. */
const PROFILE_LIBRARY_FRESH_MS = 5 * 60_000;

function useLibrary(userId: string | null, own: boolean, refreshKey = 0) {
  const [state, setState] = useState<{ userId: string | null; items: Anime[]; loading: boolean; error: string }>(() => {
    const cached = userId ? getCachedQuickLogLibrary(userId) : null;
    return { userId, items: cached ?? [], loading: Boolean(userId && !cached), error: "" };
  });
  const [revision, setRevision] = useState(0);
  useEffect(() => subscribeQuickLogChanges((changed) => { if (changed === userId) setRevision((value) => value + 1); }), [userId]);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    const held = getCachedQuickLogLibrary(userId);
    const force = takeProfileRefresh(userId, "library");
    setState({ userId, items: held ?? [], loading: !held, error: "" });
    void (async () => {
      // Your own list: the copy saved on this phone first, so the profile never waits on AniList to show it.
      const saved = held ?? (own ? await readCachedQuickLogLibrary(userId).catch(() => null) : null);
      if (!active) return;
      if (saved && !held) setState({ userId, items: saved, loading: false, error: "" });
      if (saved && !force && libraryIsFresh(userId, PROFILE_LIBRARY_FRESH_MS)) return;
      try {
        const items = await loadQuickLogLibrary(userId, { persist: own, force });
        if (active) setState({ userId, items, loading: false, error: "" });
      } catch (cause) {
        if (active) setState((current) => ({ ...current, loading: false, error: current.items.length ? "" : messageOf(cause, "This list could not be loaded. It may be private.") }));
      }
    })();
    return () => { active = false; };
  }, [userId, own, revision, refreshKey]);
  return state.userId === userId ? state : { userId, items: [], loading: true, error: "" };
}

/** A member's profile, yours or anyone's: AniList profile, Besto Type, compatibility, list, posts and reviews. */
export function ProfileScreen({ routeId, compareOnOpen = false }: { routeId?: string; compareOnOpen?: boolean } = {}) {
  const t = useStrings();
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { showNotice } = useNoticeActions();
  const viewerId = useViewerId();
  const targetId = routeId || viewerId || null;
  const byName = Boolean(targetId && !/^\d+$/.test(targetId));
  const profileRequest = useRef(0);
  useEffect(() => { profileRequest.current += 1; }, [targetId]);
  const [profileEntry, setProfileEntry] = useState<{ target: string | null; profile: UserProfile | null; state: "loading" | "ready" | "missing" | "error" }>(() => {
    const initial = targetId && !byName ? peekUserProfile(targetId) : null;
    return { target: targetId, profile: initial, state: initial ? "ready" : "loading" };
  });
  const cachedInitial = targetId && !byName ? peekUserProfile(targetId) : null;
  const profile = profileEntry.target === targetId ? profileEntry.profile : cachedInitial;
  const profileState = profileEntry.target === targetId ? profileEntry.state : (cachedInitial ? "ready" : "loading");
  const userId = profile?.id ?? (targetId && !byName ? targetId : null);
  const own = Boolean(userId && viewerId && userId === viewerId);
  const tabs = own ? OWN_TABS : TABS;
  const [tabIndex, setTabIndex] = useState(0);
  const activeIndex = Math.min(tabIndex, tabs.length - 1);
  const mounted = useMountedPages(activeIndex, tabs.length);
  const { swipe, moveTo, tabWidth, pageStyle, indicatorStyle } = useSwipeTabMotion(activeIndex, tabs.length, width, setTabIndex);
  const selectTab = (nextIndex: number) => {
    if (nextIndex !== activeIndex) haptic("step");
    moveTo(nextIndex);
    setTabIndex(nextIndex);
  };
  const [followBusy, setFollowBusy] = useState(false);
  const [peopleSheet, setPeopleSheet] = useState<"Followers" | "Following" | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sharingProfileId, setSharingProfileId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const pull = usePullOffset();
  const blockedVersion = useBlockedUsers();
  const scrollRef = useRef<ScrollView>(null);
  const viewportHeight = useRef(0);
  const offsets = useMemo(() => createOffsetStore(), []);
  const library = useLibrary(userId, own, refreshKey);
  const besto = useBestoProfile(userId, own);
  const myLibrary = useLibrary(!own && viewerId ? viewerId : null, true);
  const myBesto = useBestoProfile(!own && viewerId ? viewerId : null, true);

  const loadProfile = useCallback(async (force = false) => {
    if (!targetId) return;
    const serial = ++profileRequest.current;
    // The copy saved on this phone from the last visit paints the header while AniList is asked.
    if (!byName && !peekUserProfile(targetId)) {
      const saved = await readSavedUserProfile(targetId);
      if (saved && saved.id === targetId && profileRequest.current === serial) {
        setProfileEntry((current) => current.target === targetId && current.profile?.id === targetId ? current : { target: targetId, profile: saved, state: "ready" });
      }
    }
    try {
      const next = await fetchUserProfile(targetId, { byName, force });
      if (profileRequest.current !== serial) return;
      setProfileEntry({ target: targetId, profile: next, state: next ? "ready" : "missing" });
    } catch {
      if (profileRequest.current !== serial) return;
      setProfileEntry((current) => current.target === targetId && current.state === "ready" ? current : { target: targetId, profile: current.target === targetId ? current.profile : null, state: "error" });
    }
  }, [targetId, byName]);
  useFocusEffect(useCallback(() => { void loadProfile(); }, [loadProfile]));

  // Undefined means calculating. Null means there is no comparison to show.
  const compatibility = useMemo(() => {
    if (own || !viewerId || !userId) return null;
    if ((!myLibrary.loading && !myLibrary.items.length) || (!library.loading && !library.items.length)) return null;
    if (myLibrary.loading || library.loading || myBesto === undefined || besto === undefined) return undefined;
    return computeCompatibility({ titles: myLibrary.items, type: myBesto?.overall ?? null }, { titles: library.items, type: besto?.overall ?? null });
  }, [own, viewerId, userId, myLibrary.loading, library.loading, myLibrary.items, library.items, myBesto, besto]);
  const [compareOpen, setCompareOpen] = useState(compareOnOpen);

  async function toggleFollow() {
    if (!profile) return;
    if (!viewerId) { showNotice("Sign in with AniList to follow people."); return; }
    setFollowBusy(true);
    try {
      const following = await setFollowing(profile.id, !profile.isFollowing);
      const change = { isFollowing: following, followers: Math.max(0, profile.followers + (following === profile.isFollowing ? 0 : following ? 1 : -1)) };
      setProfileEntry({ target: targetId, profile: { ...profile, ...change }, state: "ready" });
      patchUserProfile(profile.id, change);
      invalidateFeeds();
    } catch (cause) { showNotice(messageOf(cause, "Could not update follow.")); }
    finally { setFollowBusy(false); }
  }

  const refreshProfile = useCallback(async () => {
    if (refreshing || !userId) return;
    setRefreshing(true);
    requestProfileRefresh(userId);
    setRefreshKey((key) => key + 1);
    try {
      await Promise.allSettled([
        loadProfile(true),
        loadQuickLogLibrary(userId, { persist: own, force: true }),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, userId, own, loadProfile]);

  if (viewerId === undefined && !routeId) return <View style={{ flex: 1, backgroundColor: c.background }}><LoadingSpinner label={t("Loading profile")} /></View>;
  if (!targetId) return <View style={{ flex: 1, backgroundColor: c.background, paddingTop: insets.top + 40, paddingHorizontal: 24, gap: 14 }}>
    <Text accessibilityRole="header" style={s.title}>{t("Your Profile")}</Text>
    <Text style={s.body}>{t("Sign in with AniList to see your list, your Besto Type and your posts. Besto Friendo has no accounts of its own: your AniList account is your profile.")}</Text>
    <Pressable accessibilityRole="button" onPress={() => void signInWithAniList()} style={({ pressed }) => ({ alignSelf: "flex-start", minHeight: 48, paddingHorizontal: 22, borderRadius: 24, justifyContent: "center", backgroundColor: (c.accentFill ?? c.accent), opacity: pressed ? 0.8 : 1 })}><Text style={{ color: "#FFFFFF", fontWeight: "800" }}>{t("Sign In with AniList")}</Text></Pressable>
    <Pressable accessibilityRole="button" onPress={() => router.push("/settings")}><Text style={s.link}>{t("Settings")}</Text></Pressable>
  </View>;

  const hidden = Boolean(!own && userId && isBlocked(userId));
  void blockedVersion;
  const preview = userId ? getProfilePreview(userId) : null;
  const name = profile?.name ?? preview?.username ?? (byName && targetId ? targetId : "Profile");
  const bannerHeight = 150;
  const header = <View>
    <View style={{ height: bannerHeight + insets.top, backgroundColor: c.surface }}>
      {/* No AniList banner: the Besto Type sweep in the member's Besto Type colours instead of a flat panel. */}
      {!profile?.banner && besto && <BestoWash first={familyColor(besto.overall.primary)} second={familyColor(besto.overall.secondary)} />}
      {profile?.banner && <FadeImage source={{ uri: profile.banner }} contentFit="cover" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} accessibilityIgnoresInvertColors />}
      <LinearGradient pointerEvents="none" colors={[withAlpha(c.background, 0), withAlpha(c.background, 0.95)]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 80 }} />
      {!routeId && <View style={{ position: "absolute", top: insets.top + 6, right: 12, flexDirection: "row", gap: 8 }}>
        {userId && profile?.id === userId && <Pressable accessibilityRole="button" accessibilityLabel="Share your profile card" onPress={() => setSharingProfileId(profile.id)} style={roundButton(c)}><Icon name="share-social-outline" size={20} color="#FFFFFF" /></Pressable>}
        <Pressable accessibilityRole="button" accessibilityLabel={t("Open settings")} onPress={() => router.push("/settings")} style={roundButton(c)}><Icon name="settings-outline" size={20} color="#FFFFFF" /></Pressable>
      </View>}
    </View>
    <View style={{ paddingHorizontal: 20, marginTop: -44, gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 14 }}>
        <View style={{ borderRadius: 48, borderWidth: 3, borderColor: c.background }}>
          <UserAvatar userId={userId} url={profile?.avatar ?? preview?.avatarUrl} name={name} size={88} />
        </View>
        <View style={{ flex: 1, paddingBottom: 6, gap: 2 }}>
          <Text accessibilityRole="header" numberOfLines={1} style={[s.title, { fontSize: 24 }, heavy()]}>{name}</Text>
          {/* AniList's own supporter badge, with the words the member chose on AniList. Besto Friendo has no perks of its own. */}
          {profile?.donator && <View accessible accessibilityLabel={`AniList supporter: ${profile.donator.badge}`} style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, backgroundColor: c.accentSoft }}>
            <Icon name="heart" size={11} color={c.accent} />
            <Text numberOfLines={1} style={{ color: c.accent, fontSize: 11, fontWeight: "800" }}>{profile.donator.badge}</Text>
          </View>}
          {profile?.isFollower && !own && <Text style={[s.small, { fontSize: 12 }]}>{t("Follows you")}</Text>}
        </View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 18 }}>
        <Pressable accessibilityRole="button" disabled={!userId} onPress={() => setPeopleSheet("Followers")}><Text style={s.small}><Text style={{ color: c.text, fontWeight: "800" }}>{(profile?.followers ?? 0).toLocaleString()}</Text> {t("followers")}</Text></Pressable>
        <Pressable accessibilityRole="button" disabled={!userId} onPress={() => setPeopleSheet("Following")}><Text style={s.small}><Text style={{ color: c.text, fontWeight: "800" }}>{(profile?.following ?? 0).toLocaleString()}</Text> {t("following")}</Text></Pressable>
      </View>
      {!own && profile && <View style={{ flexDirection: "row", gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: followBusy, selected: profile.isFollowing }} disabled={followBusy} onPress={() => void toggleFollow()}
          style={({ pressed }) => ({ flex: 1, minHeight: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: profile.isFollowing ? c.surface : (c.accentFill ?? c.accent), borderWidth: profile.isFollowing ? 1 : 0, borderColor: c.border, opacity: pressed ? 0.8 : 1 })}>
          {followBusy ? <InlineSpinner color={profile.isFollowing ? c.accent : "#FFFFFF"} /> : <Text style={{ color: profile.isFollowing ? c.text : "#FFFFFF", fontWeight: "800" }}>{t(profile.isFollowing ? "Following" : profile.followRequested ? "Requested" : "Follow")}</Text>}
        </Pressable>
        {viewerId && !hidden && <PrivateMessageButton key={`${viewerId}:${profile.id}`} recipientId={profile.id} name={profile.name} />}
        {compatibility !== null && <Pressable accessibilityRole="button" disabled={!compatibility} accessibilityState={{ busy: !compatibility, disabled: !compatibility }} accessibilityLabel={compatibility ? `${compatibility.percent}% compatible. Open breakdown` : "Calculating compatibility"} onPress={() => setCompareOpen(true)} style={({ pressed }) => ({ minHeight: 42, minWidth: 88, justifyContent: "center", paddingHorizontal: 10, borderRadius: 21, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.accentSoft, opacity: pressed ? 0.8 : 1 })}>
          {compatibility ? <><Icon name="people-outline" size={17} color={c.accent} /><Text style={{ color: c.accent, fontWeight: "800" }}>{compatibility.percent}%</Text></> : <InlineSpinner />}
        </Pressable>}
        <Pressable accessibilityRole="button" accessibilityLabel="More options" onPress={() => setMenuOpen(true)} style={({ pressed }) => ({ width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}><Icon name="ellipsis-horizontal" size={20} /></Pressable>
      </View>}
    </View>
    <View accessibilityRole="tablist" style={{ flexDirection: "row", marginTop: 14, borderBottomWidth: 1, borderBottomColor: c.border }}>
      {tabs.map((item, index) => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: index === activeIndex }} onPress={() => selectTab(index)} style={{ flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center" }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={[s.small, { fontWeight: index === activeIndex ? "800" : "600", color: index === activeIndex ? c.text : c.muted }]}>{t(item)}</Text>
      </Pressable>)}
      <Reanimated.View collapsable={false} pointerEvents="none" style={[{ position: "absolute", bottom: -1, left: 0, height: 3, backgroundColor: (c.accentFill ?? c.accent), borderRadius: 3, width: tabWidth, transform: [{ translateX: activeIndex * tabWidth }] }, indicatorStyle]} />
    </View>
  </View>;

  const renderPage = (item: ProfileTab, active: boolean) => {
    if (!userId) return <LoadingSpinner label={t("Loading profile")} />;
    if (item === "Overview") return <Overview profile={profile} library={library.items} libraryLoading={library.loading} libraryError={library.error} active={active} refreshKey={refreshKey} besto={besto} compatibility={compatibility} own={own} userId={userId} name={name} onCompare={() => setCompareOpen(true)} myBestoColor={myBesto ? familyColor(myBesto.overall.primary) : undefined} pageSwipeGesture={swipe} />;
    if (item === "Analytics") return <ProfileStatsTab key={`${userId}:${refreshKey}`} userId={userId} library={library.items} libraryLoading={library.loading} own={own} name={name} active={active} pageSwipeGesture={swipe} />;
    if (item === "Library") return <View style={{ paddingHorizontal: 20, paddingTop: 12 }}><ProfileLibrary library={library.items} loading={library.loading} ownProfile={own} signedIn={Boolean(viewerId)} error={library.error} userId={userId} refreshKey={refreshKey} offsets={offsets} scrollRef={scrollRef} viewportHeight={viewportHeight} active={active} /></View>;
    if (item === "Diary") return <ProfileDiary userId={userId} refreshKey={refreshKey} />;
    if (item === "Activity") return <ActivityTab key={userId} userId={userId} own={own} viewerId={viewerId ?? null} name={name} refreshKey={refreshKey} />;
    return <ReviewsTab key={userId} userId={userId} own={own} refreshKey={refreshKey} />;
  };

  const body = profileState === "missing" ? <Text style={[s.body, { padding: 20 }]}>{t("This AniList member could not be found.")}</Text>
    : profileState === "error" && !profile ? <Pressable onPress={() => void loadProfile(true)} style={{ padding: 20 }}><Text style={s.body}>{t("The profile could not be loaded.")}</Text><Text style={s.link}>{t("Try Again")}</Text></Pressable>
      : hidden && userId ? <View style={{ padding: 20, gap: 8 }}><Text style={s.body}>{t("You hid this member. Their posts are hidden on this phone.")}</Text><Pressable onPress={() => void unblockUser(userId)}><Text style={s.link}>{t("Show Them Again")}</Text></Pressable></View>
        : !userId ? <View style={{ paddingTop: 24 }}><LoadingSpinner label={t("Loading profile")} /></View>
          : <GestureDetector gesture={swipe}>
            <View style={{ overflow: "hidden" }}>
              <Reanimated.View collapsable={false} style={[{ width: width * tabs.length, flexDirection: "row", transform: [{ translateX: -activeIndex * width }] }, pageStyle]}>
                {tabs.map((item, pageIndex) => {
                  const active = pageIndex === activeIndex;
                  return <View key={item} accessibilityElementsHidden={!active} importantForAccessibility={active ? "auto" : "no-hide-descendants"} pointerEvents={active ? "auto" : "none"} style={{ width, flexGrow: 0 }}>
                    {mounted[pageIndex] ? (
                      active ? renderPage(item, true) : <View style={{ position: "absolute", top: 0, left: 0, right: 0 }}>{renderPage(item, false)}</View>
                    ) : null}
                  </View>;
                })}
              </Reanimated.View>
            </View>
          </GestureDetector>;

  return <View style={{ flex: 1, backgroundColor: c.background }}>
    <PullToRefresh refreshing={refreshing} onRefresh={() => void refreshProfile()} indicatorTop={insets.top + 12} scrollOffset={pull.offset} enabled={Boolean(userId)}>
      <Reanimated.ScrollView ref={scrollRef as never} showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 118 + insets.bottom }} keyboardShouldPersistTaps="handled"
        onLayout={(event) => { viewportHeight.current = event.nativeEvent.layout.height; }}
        onScroll={(event) => { pull.scrollProps.onScroll(event); offsets.set(event.nativeEvent.contentOffset.y); }} scrollEventThrottle={16}>
        {header}
        {body}
      </Reanimated.ScrollView>
    </PullToRefresh>
    {/* The banner runs up behind the status bar, so there is no title bar repeating the name. A light shade keeps the
        clock readable over the banner and over whatever scrolls under it, and the back button floats over both. */}
    <LinearGradient pointerEvents="none" colors={["#000000A0", "#00000000"]} style={{ position: "absolute", top: 0, left: 0, right: 0, height: insets.top + 24 }} />
    {routeId && <Pressable accessibilityRole="button" accessibilityLabel={t("Back")} onPress={() => router.back()} hitSlop={6} style={({ pressed }) => [roundButton(c), { position: "absolute", top: insets.top + 6, left: 12, opacity: pressed ? 0.7 : 1 }]}><Icon name="arrow-back" size={20} color="#FFFFFF" /></Pressable>}
    <PeopleSheet userId={peopleSheet && userId ? userId : null} kind={peopleSheet ?? "Followers"} onClose={() => setPeopleSheet(null)} />
    {compatibility && <CompatibilitySheet visible={compareOpen} onClose={() => setCompareOpen(false)} name={name} compatibility={compatibility} theirLibrary={library.items} myBesto={myBesto ?? null} theirBesto={besto ?? null} width={width} />}
    {profile && !own && userId && <ActionSheet visible={menuOpen} title={name} onClose={() => setMenuOpen(false)} items={[
      { label: t("Open on AniList"), icon: "open-outline", onPress: () => { void Linking.openURL(profile.siteUrl).catch(() => undefined); } },
      { label: t("Share Profile"), icon: "share-social-outline", onPress: () => setSharingProfileId(profile.id) },
      { label: t("Report on AniList"), icon: "flag-outline", onPress: () => reportOnAniList(profile.siteUrl, "member") },
      ...(viewerId ? [{ label: t(hidden ? "Show {name}" : "Hide {name}").replace("{name}", () => name), icon: "eye-off-outline" as const, destructive: !hidden, onPress: () => {
        if (hidden) { void unblockUser(userId); return; }
        showDialog(t("Hide {name}?").replace("{name}", () => name), t("Their posts and replies are hidden on this phone, and you unfollow them. AniList has no block list, so they can still see your profile on AniList."), [
          { text: t("Cancel"), style: "cancel" },
          { text: t("Hide"), style: "destructive", onPress: () => { void blockUser(userId).then(() => showNotice(t("{name} is hidden").replace("{name}", () => name))); } },
        ]);
      } }] : []),
    ]} />}
    {userId && profile?.id === userId && <ProfileShareModal visible={sharingProfileId === userId} profile={profile} besto={besto} onClose={() => setSharingProfileId(null)} />}
  </View>;
}

const roundButton = (c: { surface: string }) => ({ width: 38, height: 38, borderRadius: 19, alignItems: "center" as const, justifyContent: "center" as const, backgroundColor: "#00000066", borderWidth: 0, borderColor: c.surface });

/** A row of portraits: favourite characters or staff, as their AniList profile shows them. */
function FavouritePeople({ title, people, detail, describe, onOpen, pageSwipeGesture }: {
  title: string; people: { id: number; name: string; image: string | null }[];
  detail?: (person: { id: number; name: string; image: string | null }) => string | null;
  describe: (person: { id: number; name: string; image: string | null }) => string;
  onOpen: (person: { id: number; name: string; image: string | null }) => void;
  pageSwipeGesture?: GestureType;
}) {
  const { c, s } = useUI();
  const row = <ScrollView showsVerticalScrollIndicator={false} horizontal {...dragLockHandlers} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
    {people.map((person) => {
      const line = detail?.(person);
      return <Pressable key={person.id} accessibilityRole="link" accessibilityLabel={`${person.name}${line ? `, ${line}` : ""}`} accessibilityHint={describe(person)} onPress={() => onOpen(person)}
        style={({ pressed }) => ({ width: 84, gap: 5, opacity: pressed ? 0.7 : 1 })}>
        <View style={{ width: 84, height: 118, borderRadius: 10, overflow: "hidden", backgroundColor: c.surface }}><CoverImage uri={person.image} width={84} style={{ width: "100%", height: "100%" }} /></View>
        <Text numberOfLines={2} style={[s.small, { fontSize: 11, color: c.text, fontWeight: "700" }]}>{person.name}</Text>
        {!!line && <Text numberOfLines={1} style={[s.small, { fontSize: 10 }]}>{line}</Text>}
      </Pressable>;
    })}
  </ScrollView>;
  return <View style={{ gap: 10 }}>
    <Text accessibilityRole="header" style={s.sectionTitle}>{title}</Text>
    {pageSwipeGesture ? <GestureDetector gesture={sidewaysScrollerGesture(pageSwipeGesture)}>{row}</GestureDetector> : row}
  </View>;
}

/** Who they are on AniList: their bio, their Besto Type, their ratings and activity at a glance, and everything they have favourited. The full numbers live in Analytics. */
const TYPE_CARD_HEIGHT = 144;
const COMPATIBILITY_CARD_HEIGHT = 100;

function CalculatingCard({ label, minHeight }: { label: string; minHeight: number }) {
  const { c, s } = useUI();
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{ busy: true }}
    style={{ minHeight, borderRadius: 18, ...raised(c), flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 10 }}>
    <InlineSpinner /><Text style={s.small}>{label}…</Text>
  </View>;
}

function Overview({ profile, library, libraryLoading, libraryError, active, refreshKey, besto, compatibility, own, userId, name, onCompare, myBestoColor, pageSwipeGesture }: {
  profile: UserProfile | null; library: Anime[]; libraryLoading: boolean; libraryError: string; active: boolean; refreshKey: number; besto: ReturnType<typeof useBestoProfile>; compatibility: Compatibility | null | undefined;
  own: boolean; userId: string; name: string; onCompare: () => void; myBestoColor?: string; pageSwipeGesture?: GestureType;
}) {
  const t = useStrings();
  const { c, s } = useUI();
  return <View style={{ paddingHorizontal: 20, paddingTop: 16, gap: 22 }}>
    {profile?.about?.trim()
      ? <ProfileBio key={userId} source={profile.about} own={own} />
      : own && profile ? <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL("https://anilist.co/settings").catch(() => undefined); }} style={{ padding: 14, borderRadius: 16, ...raised(c), gap: 4 }}>
        <Text style={s.cardTitle}>{t("Add an About section")}</Text>
        <Text style={s.small}>{t("Your AniList bio shows here. Write it in AniList's settings.")}</Text>
      </Pressable> : null}
    {besto === undefined || (besto && besto.overall.confidence !== "none")
      ? <View style={{ gap: 10 }}>
        <Text accessibilityRole="header" style={s.sectionTitle}>{t(own ? "Your Besto Type" : "{name}'s Besto Type").replace("{name}", () => name)}</Text>
        <View style={{ minHeight: TYPE_CARD_HEIGHT, justifyContent: "center" }}>
          {besto === undefined ? <CalculatingCard label={t("Calculating Besto Type")} minHeight={TYPE_CARD_HEIGHT} />
            : <BestoTypeCard compact profile={besto} onPress={() => router.push({ pathname: "/besto-type", params: own ? {} : { id: userId, name } } as never)} />}
        </View>
      </View>
      : <View style={{ padding: 16, borderRadius: 18, ...raised(c), gap: 6 }}>
          <Text style={s.cardTitle}>{t(own ? "Your Besto Type is still forming" : "{name}'s Besto Type is still forming").replace("{name}", () => name)}</Text>
          <Text style={s.small}>{libraryError || t("It appears automatically after {n} anime or manga ratings.").replace("{n}", String(BESTO_TYPE_MIN_TITLES))}</Text>
          {own && <Pressable accessibilityRole="button" onPress={() => router.push("/quick-rate")}><Text style={s.link}>{t("Rate Some Titles")}</Text></Pressable>}
        </View>}
    {compatibility === undefined ? <CalculatingCard label={t("Calculating compatibility")} minHeight={COMPATIBILITY_CARD_HEIGHT} /> : compatibility && <Pressable accessibilityRole="button" onPress={onCompare} style={({ pressed }) => ({ minHeight: COMPATIBILITY_CARD_HEIGHT, justifyContent: "center", padding: 16, borderRadius: 18, ...raised(c), overflow: "hidden", gap: 8, opacity: pressed ? 0.8 : 1 })}>
      {/* Their colour shading into yours: the one wash that carries two people. */}
      <BestoWash first={besto ? familyColor(besto.overall.primary) : c.accent} second={myBestoColor} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Text style={{ color: c.text, fontSize: 34, ...heavy() }}>{compatibility.percent}%</Text>
        <View style={{ flex: 1 }}><Text style={s.cardTitle}>{t(BAND_WORDS[compatibility.band])}</Text><Text style={s.small}>{t("Your taste compared with {name}'s").replace("{name}", () => name)}</Text></View>
        <Icon name="chevron-forward" size={18} color={c.muted} />
      </View>
      {!!compatibility.theyIntroduce.length && <Text style={s.small}>{t("{name} could get you into {topics}.").replace("{topics}", compatibility.theyIntroduce.slice(0, 2).map(axis => t(AXIS_LABELS[axis])).join(", ")).replace("{name}", () => name)}</Text>}
    </Pressable>}
    {/* How they rate and how often they are on AniList, as Zenbu's profile showed them; the full charts live in Analytics. */}
    <ProfileOverviewCharts userId={userId} library={library} libraryLoading={libraryLoading} libraryError={libraryError} own={own} active={active} refreshKey={refreshKey} />
    {!!profile?.favourites.anime.length && <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>{t("Favourite Anime")}</Text>
      <ProfilePosterRow items={profile.favourites.anime.map((anime) => ({ id: anime.id, title: anime.title, cover: anime.cover }))} accessibilityPrefix="Open favourite" pageSwipeGesture={pageSwipeGesture} />
    </View>}
    {!!profile?.favourites.manga.length && <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>{t("Favourite Manga")}</Text>
      <ProfilePosterRow items={profile.favourites.manga.map((anime) => ({ id: anime.id, title: anime.title, cover: anime.cover }))} accessibilityPrefix="Open favourite" pageSwipeGesture={pageSwipeGesture} />
    </View>}
    {!!profile?.favourites.characters.length && <FavouritePeople title={t("Favourite Characters")} people={profile.favourites.characters}
      describe={() => "Opens character"}
      onOpen={(person) => router.push({ pathname: "/character/[id]" as never, params: { id: String(person.id) } } as never)}
      pageSwipeGesture={pageSwipeGesture} />}
    {!!profile?.favourites.staff.length && <FavouritePeople title={t("Favourite Staff")} people={profile.favourites.staff}
      detail={(person) => (person as FavouriteStaff).role} describe={() => "Opens staff"}
      onOpen={(person) => router.push({ pathname: "/staff/[id]" as never, params: { id: String(person.id) } } as never)}
      pageSwipeGesture={pageSwipeGesture} />}
    {!!profile?.favourites.studios.length && <View style={{ gap: 10 }}>
      <Text accessibilityRole="header" style={s.sectionTitle}>{t("Favourite Studios")}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {profile.favourites.studios.map((studio) => <Pressable key={studio.id} accessibilityRole="link" accessibilityLabel={studio.name}
          onPress={() => router.push({ pathname: "/studio/[id]" as never, params: { id: String(studio.id) } } as never)}
          style={({ pressed }) => ({ minHeight: 40, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 20, backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
          <Icon name="business-outline" size={15} color={c.accent} /><Text style={{ color: c.text, fontSize: 13, fontWeight: "700" }}>{studio.name}</Text>
        </Pressable>)}
      </View>
    </View>}
    {profile && <Pressable accessibilityRole="link" onPress={() => { void Linking.openURL(profile.siteUrl).catch(() => undefined); }} style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 }}>
      <Text style={s.link}>{t("Open on AniList")}</Text><Icon name="open-outline" size={15} color={c.link ?? c.accent} />
    </Pressable>}
  </View>;
}

function ActivityTab({ userId, own, viewerId, name, refreshKey }: { userId: string; own: boolean; viewerId: string | null; name: string; refreshKey: number }) {
  const t = useStrings();
  const { s } = useUI();
  const { showNotice } = useNoticeActions();
  // The first page saved from the last visit is on screen at once; AniList's answer replaces it.
  const [saved] = useState(() => peekProfileActivity(userId));
  const [posts, setPosts] = useState<FeedPost[]>(() => saved?.posts ?? []);
  const [page, setPage] = useState(saved ? 1 : 0);
  const [hasMore, setHasMore] = useState(saved?.hasMore ?? true);
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState(refreshKey);
  const [error, setError] = useState("");
  const [menuPost, setMenuPost] = useState<FeedPost | null>(null);
  const [now] = useState(() => Date.now());
  if (lastRefresh !== refreshKey) {
    setLastRefresh(refreshKey);
    setLoading(true); setError("");
  }
  const activityRequest = useRef(0);
  const load = useCallback((next: number) => {
    const serial = ++activityRequest.current;
    const work = next === 1
      ? paintProfileActivity(userId, (result, fresh) => {
          if (serial !== activityRequest.current) return;
          setPosts(result.posts); setPage(1); setHasMore(result.hasMore);
          // A saved empty page is not proof there are none now: keep the skeleton until AniList says so.
          if (fresh || result.posts.length) setLoading(false);
        }, takeProfileRefresh(userId, "activity"))
      : fetchUserFeed(userId, "all", next).then((result) => {
          if (serial !== activityRequest.current) return;
          setPosts((current) => [...current, ...result.posts]);
          setPage(next); setHasMore(result.hasMore);
        });
    return work.catch((cause) => {
      if (serial === activityRequest.current) setError(messageOf(cause, "Posts could not be loaded."));
    }).finally(() => { if (serial === activityRequest.current) setLoading(false); });
  }, [userId]);
  useEffect(() => {
    void load(1);
    return () => { activityRequest.current += 1; };
  }, [load, refreshKey]);
  function loadNext() {
    setLoading(true); setError("");
    void load(posts.length ? page + 1 : 1);
  }
  function like(post: FeedPost) {
    if (!viewerId) { showNotice("Sign in with AniList to like posts."); return; }
    const liked = !post.liked;
    const update = (change: Partial<FeedPost>) => {
      setPosts((current) => current.map((row) => row.id === post.id ? { ...row, ...change } as FeedPost : row));
      patchProfileActivity(userId, (current) => current.map((row) => row.id === post.id ? { ...row, ...change } as FeedPost : row));
    };
    update({ liked, likeCount: Math.max(0, post.likeCount + (liked ? 1 : -1)) });
    void toggleLike(post.id, "ACTIVITY").then(update, () => update({ liked: post.liked, likeCount: post.likeCount }));
  }
  return <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 8 }}>
    {viewerId && <PostComposer placeholder={t(own ? "What are you watching or reading?" : "Write publicly on {name}'s profile").replace("{name}", () => name)} submitLabel={t(own ? "Post" : "Post publicly")} onSubmit={async (text) => {
      const post = own ? await saveTextPost(text) : await sendMessage(userId, text, false);
      setPosts((current) => [post, ...current]);
      if (own) patchProfileActivity(userId, (current) => [post, ...current]);
      invalidateFeeds();
    }} />}
    {loading && !posts.length && <FeedSkeleton label={t("Loading posts")} rows={3} />}
    {!!error && <Pressable onPress={loadNext}><Text style={s.small}>{error}</Text><Text style={s.link}>{t("Try Again")}</Text></Pressable>}
    {!loading && !error && !posts.length && <Text style={[s.small, { paddingVertical: 12 }]}>{t("No posts yet.")}</Text>}
    {posts.filter((post) => !isBlocked(post.user.id)).map((post) => <PostCard key={post.key} post={post} now={now} onLike={like} onMenu={setMenuPost} />)}
    {hasMore && posts.length > 0 && <Pressable accessibilityRole="button" disabled={loading} onPress={loadNext} style={{ minHeight: 48, justifyContent: "center", alignItems: "center" }}>{loading ? <InlineSpinner /> : <Text style={s.link}>{t("Show More")}</Text>}</Pressable>}
    <PostMenu post={menuPost} viewerId={viewerId} onClose={() => setMenuPost(null)}
      onDelete={(post) => { void deletePost(post.id).then(() => { setPosts((current) => current.filter((row) => row.id !== post.id)); patchProfileActivity(userId, (current) => current.filter((row) => row.id !== post.id)); invalidateFeeds(); }, (cause: unknown) => showNotice(messageOf(cause, "The post could not be deleted."))); }}
      onHide={(post) => { void blockUser(post.user.id); }} />
  </View>;
}

function ReviewsTab({ userId, own, refreshKey }: { userId: string; own: boolean; refreshKey: number }) {
  const t = useStrings();
  const { s } = useUI();
  const [reviews, setReviews] = useState<ProfileReview[] | null>(() => {
    // An empty saved list shows "no reviews" at once only while it is fresh enough not to be asked for again.
    const saved = profileReviewsCache.peek(userId);
    return saved && (saved.value.length || profileReviewsCache.isFresh(saved)) ? saved.value : null;
  });
  const [error, setError] = useState("");
  const [lastRefresh, setLastRefresh] = useState(refreshKey);
  if (lastRefresh !== refreshKey) {
    setLastRefresh(refreshKey);
    setError("");
  }
  useEffect(() => {
    let active = true;
    // Saved reviews at once; an empty saved list waits for AniList before saying there are none.
    void paintProfileReviews(userId, (items, fresh) => { if (active && (fresh || items.length)) setReviews(items); }, takeProfileRefresh(userId, "reviews"))
      // A saved empty list still fresh enough to skip AniList is the answer: show it rather than the skeleton.
      .then(() => { if (active) setReviews((current) => current ?? peekProfileReviews(userId) ?? []); })
      .catch((cause: unknown) => { if (active) setError(messageOf(cause, "Reviews could not be loaded.")); });
    return () => { active = false; };
  }, [userId, refreshKey]);
  return <View style={{ paddingHorizontal: 20, paddingTop: 14, gap: 12 }}>
    {!reviews && !error && <ReviewCardsSkeleton author={false} />}
    {!!error && <Text style={s.small}>{error}</Text>}
    {reviews && !reviews.length && <Text style={s.small}>{t(own ? "You have not written an AniList review yet. Open a title and choose Write a Review." : "No reviews yet.")}</Text>}
    {reviews?.map((review) => <ProfileReviewCard key={review.id} review={review} lines={3} />)}
  </View>;
}

function PeopleSheet({ userId, kind, onClose }: { userId: string | null; kind: "Followers" | "Following"; onClose: () => void }) {
  const t = useStrings();
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [people, setPeople] = useState<FeedUser[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(Boolean(userId));
  const target = userId && userId + ":" + kind;
  const [previousTarget, setPreviousTarget] = useState(target);
  if (previousTarget !== target) {
    setPreviousTarget(target);
    if (target) { setPeople([]); setPage(0); setHasMore(false); setLoading(true); }
  }
  const request = useRef(0);
  const load = useCallback((id: string, next: number) => {
    const serial = ++request.current;
    const fetchPeople = kind === "Followers" ? fetchFollowers : fetchFollowing;
    return fetchPeople(id, next).then((result) => {
      if (serial !== request.current) return;
      setPeople((current) => next === 1 ? result.users : [...current, ...result.users]);
      setPage(next); setHasMore(result.hasMore);
    }).catch(() => { /* The sheet shows what loaded. */ })
      .finally(() => { if (serial === request.current) setLoading(false); });
  }, [kind]);
  useEffect(() => {
    if (userId) void load(userId, 1);
    return () => { request.current += 1; };
  }, [userId, load]);
  return <SheetModal visible={Boolean(userId)} onClose={onClose} closeLabel={`Close ${kind.toLowerCase()}`} grabber>
    <View style={{ height: height * 0.7, backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 18, paddingBottom: insets.bottom }}>
      <Text accessibilityRole="header" style={[s.sectionTitle, { paddingHorizontal: 18, paddingBottom: 8 }]}>{t(kind)}</Text>
      <FlatList removeClippedSubviews={false} data={people.filter((person) => !isBlocked(person.id))} keyExtractor={(person) => person.id} contentContainerStyle={{ paddingHorizontal: 18 }}
        onEndReached={() => { if (userId && hasMore && !loading) { setLoading(true); void load(userId, page + 1); } }} onEndReachedThreshold={0.5}
        renderItem={({ item }) => <Pressable accessibilityRole="link" onPress={() => { onClose(); setTimeout(() => openProfile(item), 140); }} style={({ pressed }) => ({ minHeight: 60, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 1, borderBottomColor: c.border, opacity: pressed ? 0.7 : 1 })}>
          <UserAvatar userId={item.id} url={item.avatar} name={item.name} size={38} />
          <Text numberOfLines={1} style={[s.cardTitle, { flex: 1 }]}>{item.name}</Text>
          <Icon name="chevron-forward" size={17} color={c.muted} />
        </Pressable>}
        ListEmptyComponent={loading ? <LoadingSpinner label={`Loading ${kind.toLowerCase()}`} /> : <Text style={[s.small, { paddingVertical: 20 }]}>{t("Nobody here yet.")}</Text>}
        ListFooterComponent={loading && people.length ? <View style={{ padding: 14, alignItems: "center" }}><InlineSpinner /></View> : null} />
    </View>
  </SheetModal>;
}

/** The compatibility breakdown: the four parts, shared loves, biggest disagreements and what each could introduce. */
function CompatibilitySheet({ visible, onClose, name, compatibility, theirLibrary, myBesto, theirBesto, width }: {
  visible: boolean; onClose: () => void; name: string; compatibility: Compatibility; theirLibrary: Anime[];
  myBesto: ReturnType<typeof useBestoProfile> | null; theirBesto: ReturnType<typeof useBestoProfile> | null; width: number;
}) {
  const t = useStrings();
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const layout = tasteLayout(width, fontScale);
  const split = layout.split && !!myBesto && !!theirBesto;
  const byId = useMemo(() => new Map(theirLibrary.map((anime) => [anime.id, anime])), [theirLibrary]);
  // Each factor's score is a share from 0 to 1 (computeCompatibility), so it is scaled to a percentage here. It used to
  // be printed as it was, which rounded every bar to 0% or 1% beside a 64% match.
  const factor = (label: string, value: { score: number } | null, weight: number) => { const percent = value ? Math.round(value.score * 100) : 0; return <View key={label} style={{ gap: 4 }}>
    <View style={{ flexDirection: "row" }}><Text style={[s.small, { flex: 1, color: c.text, fontWeight: "700" }]}>{t(label)} <Text style={{ color: c.muted, fontWeight: "400" }}>({Math.round(weight * 100)}%)</Text></Text><Text style={[s.small, { fontVariant: ["tabular-nums"] }]}>{value ? `${percent}%` : t("Not enough yet")}</Text></View>
    <View style={{ height: 8, borderRadius: 4, backgroundColor: c.border, overflow: "hidden" }}><View style={{ width: `${percent}%`, height: 8, borderRadius: 4, backgroundColor: (c.accentFill ?? c.accent) }} /></View>
  </View>; };
  const myColor = myBesto ? familyColor(myBesto.overall.primary) : c.accent;
  const theirColor = theirBesto ? familyColor(theirBesto.overall.primary) : c.muted;
  return <SheetModal visible={visible} onClose={onClose} closeLabel="Close compatibility" grabber>
    <ScrollView style={{ maxHeight: height * 0.85, backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24 }} contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 24, gap: 18, width: "100%", maxWidth: layout.contentWidth, alignSelf: "center" }}>
      <View style={{ alignItems: "center", gap: 4 }}>
        <Text style={{ color: c.accent, fontSize: 48, lineHeight: 54, ...heavy() }}>{compatibility.percent}%</Text>
        <Text style={s.cardTitle}>{t(BAND_WORDS[compatibility.band])}</Text>
        <Text style={[s.small, { textAlign: "center" }]}>{t("You and {name}, worked out on this phone from your AniList lists").replace("{name}", () => name)}</Text>
      </View>
      <View style={{ flexDirection: split ? "row" : "column", gap: split ? layout.gap : 18, alignItems: split ? "center" : "stretch" }}>
        {myBesto && theirBesto && <View style={{ flex: split ? 1 : undefined, alignItems: "center", gap: 6 }}>
          <TypeRadar axes={myBesto.overall.axes} color={myColor} compare={{ axes: theirBesto.overall.axes, color: theirColor }} size={split ? 288 : Math.min(260, width - 80)} />
          <Text style={[s.small, { textAlign: "center" }]}><Text style={{ color: myColor, fontWeight: "800" }}>{t("You")}: {t(myBesto.overall.primary.name)} × {t(myBesto.overall.secondary.short)}</Text>{"\n"}<Text style={{ color: theirColor, fontWeight: "800" }}>{name}: {t(theirBesto.overall.primary.name)} × {t(theirBesto.overall.secondary.short)}</Text></Text>
        </View>}
        <View style={{ flex: split ? 1 : undefined, gap: 18 }}>
          <View style={{ gap: 12 }}>
            {factor("Ratings", compatibility.factors.ratings, COMPATIBILITY_WEIGHTS.ratings)}
            {factor("Archetypes", compatibility.factors.archetypes, COMPATIBILITY_WEIGHTS.archetypes)}
            {factor("Themes", compatibility.factors.themes, COMPATIBILITY_WEIGHTS.themes)}
            {factor("Favourites", compatibility.factors.favourites, COMPATIBILITY_WEIGHTS.favourites)}
          </View>
          {!!compatibility.theyIntroduce.length && <Text style={s.body}>{t("{name} leans into {topics} more than you do.").replace("{topics}", compatibility.theyIntroduce.map(axis => t(AXIS_LABELS[axis])).join(", ")).replace("{name}", () => name)}</Text>}
          {!!compatibility.youIntroduce.length && <Text style={s.body}>{t("You could get {name} into {topics}.").replace("{topics}", compatibility.youIntroduce.map(axis => t(AXIS_LABELS[axis])).join(", ")).replace("{name}", () => name)}</Text>}
        </View>
      </View>
      {!!compatibility.sharedLoves.length && <View style={{ gap: 8 }}>
        <Text accessibilityRole="header" style={s.sectionTitle}>{t("You Both Love")}</Text>
        <ProfilePosterRow items={compatibility.sharedLoves.flatMap((id) => { const anime = byId.get(id); return anime ? [{ id, title: anime.title, cover: anime.cover }] : []; })} />
      </View>}
      {!!compatibility.theirPicks.length && <View style={{ gap: 8 }}>
        <Text accessibilityRole="header" style={s.sectionTitle}>{t("{name}'s Picks for You").replace("{name}", () => name)}</Text>
        <ProfilePosterRow items={compatibility.theirPicks.flatMap((id) => { const anime = byId.get(id); return anime ? [{ id, title: anime.title, cover: anime.cover, score: anime.score }] : []; })} showScore />
      </View>}
      {!!compatibility.biggestGaps.length && <View style={{ gap: 8 }}>
        <Text accessibilityRole="header" style={s.sectionTitle}>{t("Biggest Disagreements")}</Text>
        {compatibility.biggestGaps.slice(0, 5).map(([id, mine, theirs]) => <View key={id} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text numberOfLines={1} style={[s.small, { flex: 1, color: c.text }]}>{byId.get(id)?.title ?? "Title"}</Text>
          <Text style={[s.small, { color: myColor, fontWeight: "800" }]}>{mine.toFixed(1)}</Text>
          <Text style={s.small}>vs</Text>
          <Text style={[s.small, { color: theirColor, fontWeight: "800" }]}>{theirs.toFixed(1)}</Text>
        </View>)}
      </View>}
    </ScrollView>
  </SheetModal>;
}
