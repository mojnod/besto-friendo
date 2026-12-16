import { useStrings } from "../../data/languages";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { AppState, BackHandler, Pressable, Text, View, useWindowDimensions, type FlatList, type ViewToken } from "react-native";
import Reanimated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, useUI } from "../../design/ui";
import { CHROME_STACK_HEIGHT, ChromeFrame, useChromeScroll, useChromeTopInset, useRegisterScrollToTop, useScrollChromeActions } from "../../design/scroll-chrome";
import { auth, signInWithAniList } from "../../data/auth";
import { deletePost, fetchFeed, fetchUserFeed, saveTextPost, toggleLike, type FeedFilter, type FeedPost } from "../../data/anilist/activity";
import { fetchForumFeed, FORUM_CATEGORIES, type ForumCategoryId } from "../../data/anilist/forum";
import { FEED_FRESH_MS, feedFresh, readCachedFeed, subscribeFeedsInvalidated, writeFeed, invalidateFeeds, type FeedTab } from "../../data/feed-cache";
import { blockUser, isBlocked, useBlockedUsers } from "../../data/blocks";
import { messageOf } from "../../data/error-message";
import { useNoticeActions } from "../../data/app-data";
import { usePagePreference } from "../../data/use-page-preference";
import { showDialog } from "../../design/dialog";
import { PullToRefresh } from "../../components/pull-to-refresh";
import { BackToTop } from "../../components/scroll-floating";
import { SwipeTabs } from "../../components/swipe-tabs";
import { FilterMenu } from "../../components/app-ui";
import { PostCard, PostMenu } from "../../components/post-card";
import { PostDetail } from "../../components/post-detail";
import { feedLayout } from "../../design/feed-layout";
import { PostComposer } from "../../components/post-composer";
import { FeedPageSkeleton, FeedSkeleton } from "../../components/feed-skeleton";
import { FadeInOnce } from "../../design/motion";

const tabs = ["Following", "Global", "You"] as const satisfies readonly FeedTab[];
const FILTER_LABELS: Record<FeedFilter, string> = { all: "Everything", text: "Posts", list: "List Updates", anime: "Anime Updates", manga: "Manga Updates", forum: "Forum Threads" };
const FILTERS = Object.keys(FILTER_LABELS) as FeedFilter[];
const FEED_BOTTOM_CLEARANCE = 124;
/**
 * How far down a feed must be scrolled before it keeps the shown post in place as rows above it change size.
 * Near the top there is nothing above to hold, and anchoring there pins the empty space below the header
 * instead, so arriving posts pushed the feed down on first load.
 */
const ANCHOR_AFTER = 400;
const ANCHOR = { minIndexForVisible: 0 } as const;

type FeedState = { posts: FeedPost[]; page: number; hasMore: boolean; loaded: boolean; loading: boolean; loadingMore: boolean; refreshing: boolean; error: string; appendError: string };
const emptyFeed: FeedState = { posts: [], page: 0, hasMore: true, loaded: false, loading: false, loadingMore: false, refreshing: false, error: "", appendError: "" };
const initialFeeds = (): Record<FeedTab, FeedState> => ({ Following: { ...emptyFeed }, Global: { ...emptyFeed }, You: { ...emptyFeed } });

type VisibilityStore = {
  isVisible: (which: FeedTab, key: string) => boolean;
  update: (which: FeedTab, next: Set<string>) => void;
  subscribe: (which: FeedTab, key: string, listener: () => void) => () => void;
};

function createVisibilityStore(): VisibilityStore {
  const sets: Record<FeedTab, Set<string>> = { Following: new Set(), Global: new Set(), You: new Set() };
  const listeners = new Map<string, Set<() => void>>();
  const slot = (which: FeedTab, key: string) => `${which}:${key}`;
  const isVisible = (which: FeedTab, key: string) => sets[which].size === 0 || sets[which].has(key);
  const update = (which: FeedTab, next: Set<string>) => {
    const prev = sets[which];
    if (prev.size === next.size && [...next].every((key) => prev.has(key))) return;
    const prevEmpty = prev.size === 0;
    const nextEmpty = next.size === 0;
    sets[which] = next;
    if (prevEmpty !== nextEmpty) {
      const prefix = `${which}:`;
      for (const [id, group] of listeners) if (id.startsWith(prefix)) group.forEach((fn) => fn());
      return;
    }
    for (const key of prev) if (!next.has(key)) listeners.get(slot(which, key))?.forEach((fn) => fn());
    for (const key of next) if (!prev.has(key)) listeners.get(slot(which, key))?.forEach((fn) => fn());
  };
  const subscribe = (which: FeedTab, key: string, listener: () => void) => {
    const id = slot(which, key);
    const group = listeners.get(id) ?? new Set();
    listeners.set(id, group);
    group.add(listener);
    return () => {
      group.delete(listener);
      if (!group.size) listeners.delete(id);
    };
  };
  return { isVisible, update, subscribe };
}

const FeedPostItem = memo(function FeedPostItem({
  post, which, active, now, onLike, onMenu, visibility, onOpen, selected,
}: {
  onOpen?: (post: FeedPost) => void; selected: boolean;
  post: FeedPost; which: FeedTab; active: boolean; now: number;
  onLike: (post: FeedPost) => void; onMenu: (post: FeedPost) => void; visibility: VisibilityStore;
}) {
  const subscribe = useCallback((listener: () => void) => visibility.subscribe(which, post.key, listener), [visibility, which, post.key]);
  const snapshot = useCallback(() => visibility.isVisible(which, post.key), [visibility, which, post.key]);
  const onScreen = useSyncExternalStore(subscribe, snapshot, () => true);
  return <FadeInOnce id={`post:${post.key}`}><PostCard post={post} now={now} onLike={onLike} onMenu={onMenu} selected={selected} onOpen={onOpen} visible={active && onScreen} /></FadeInOnce>;
});

/**
 * Socials: AniList activity from people you follow, everyone, and you, with a box to post (GIFs welcome). The Forum
 * Threads filter turns each feed into AniList's forum: every thread by latest reply (Global), the threads you
 * subscribe to (Following) and the ones you started (You), narrowed by forum category.
 */
export default function Community() {
  const t = useStrings();
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const top = CHROME_STACK_HEIGHT + useChromeTopInset(); // the chrome, plus the status bar the page runs behind
  const { showNotice } = useNoticeActions();
  const { section } = useLocalSearchParams<{ section?: string }>();
  const requested = tabs.find((value) => value === section);
  const [tab, setTab] = useState<FeedTab>(requested ?? "Following");
  const [filter, setFilter] = usePagePreference("communityFilter");
  const [category, setCategory] = useState<ForumCategoryId>(null);
  const forum = filter === "forum";
  /** What a feed's saved copy is filed under: the filter, and the category when it shows the forum. */
  const feedKey = forum ? `forum:${category ?? "all"}` : filter;
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [feeds, setFeeds] = useState(initialFeeds);
  const held = useRef(feeds);
  useLayoutEffect(() => { held.current = feeds; }, [feeds]);
  const stale = useRef(new Set<FeedTab>());
  // When each feed's first page last came from AniList (or the saved copy it opened from), so a feed left on screen
  // or come back to after a while refreshes itself, Following and You the same as Global.
  const fetchedAt = useRef<Record<FeedTab, number>>({ Following: 0, Global: 0, You: 0 });
  const [resumes, setResumes] = useState(0);
  const requests = useRef<Partial<Record<FeedTab, AbortController>>>({});
  const [menuPost, setMenuPost] = useState<FeedPost | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [focused, setFocused] = useState(false);
  const scrollRefs = useRef(new Map<FeedTab, FlatList<FeedPost>>());
  const [viewabilityConfig] = useState({ itemVisiblePercentThreshold: 10, minimumViewTime: 60 });
  const [visibility] = useState(createVisibilityStore);
  const [viewabilityHandlers] = useState(() => new Map(tabs.map((which) => [which, ({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const next = new Set<string>();
    for (const token of viewableItems) {
      if (token.isViewable && token.key) next.add(token.key);
    }
    visibility.update(which, next);
  }] as const)));
  const offsets = useRef<Record<FeedTab, number>>({ Following: 0, Global: 0, You: 0 });
  const [anchored, setAnchored] = useState<Record<FeedTab, boolean>>({ Following: false, Global: false, You: false });
  const chrome = useScrollChromeActions();
  const blockedVersion = useBlockedUsers();

  const visible = useMemo(() => {
    void blockedVersion;
    return Object.fromEntries(tabs.map((which) => [which, feeds[which].posts.filter((post) => !isBlocked(post.user.id))])) as Record<FeedTab, FeedPost[]>;
  }, [feeds, blockedVersion]);

  const { width } = useWindowDimensions();
  const [selection, setSelection] = useState<{ tab: FeedTab; key: string } | null>(null);
  const selected = selection?.tab === tab ? visible[tab].find((row) => row.key === selection.key) : undefined;
  // Drop stale selections immediately on a tab switch, deletion, block or feed reset.
  if (selection && !selected) setSelection(null);
  const { wide, split, column, gutter } = feedLayout(width, !!selected);
  const openPane = useCallback((post: FeedPost) => setSelection({ tab, key: post.key }), [tab]);
  const closePane = useCallback(() => setSelection(null), []);

  // Keep the same detail and reply draft mounted when the display folds.
  const paneOpen = !!selected;
  useFocusEffect(useCallback(() => {
    if (!paneOpen) return;
    chrome?.progress.set(0);
    chrome?.navigationProgress.set(0);
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      closePane();
      return true;
    });
    return () => back.remove();
  }, [paneOpen, chrome, closePane]));

  const restart = useCallback(() => {
    for (const request of Object.values(requests.current)) request?.abort();
    requests.current = {};
    const empty = initialFeeds();
    held.current = empty;
    fetchedAt.current = { Following: 0, Global: 0, You: 0 };
    setFeeds(empty);
  }, []);
  const viewerRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const { subscription } = auth.onAuthStateChange((_event, session) => {
      const next = session?.user.id ?? null;
      if (viewerRef.current === next) return;
      viewerRef.current = next;
      // Another member's feeds (and their likes) must not stay on screen.
      restart();
      setViewerId(next);
    }).data;
    return () => {
      subscription.unsubscribe();
      for (const request of Object.values(requests.current)) request?.abort();
    };
  }, [restart]);

  useEffect(() => subscribeFeedsInvalidated(() => { for (const value of tabs) stale.current.add(value); }), []);
  // Back from the background: check the shown feed's age again.
  useEffect(() => {
    let last = AppState.currentState;
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active" && last !== "active") { setNow(Date.now()); setResumes((value) => value + 1); }
      last = next;
    });
    return () => subscription.remove();
  }, []);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    setNow(Date.now());
    if (offsets.current[tab] <= 1 && chrome?.progress) chrome.progress.set(0);
    return () => setFocused(false);
  }, [tab, chrome]));

  useFocusEffect(useCallback(() => {
    if (!requested) return;
    setTab(requested);
    router.setParams({ section: undefined });
  }, [requested]));

  const onScroll = useChromeScroll((offset) => {
    offsets.current[tab] = offset;
    const away = offset > ANCHOR_AFTER;
    setAnchored((current) => current[tab] === away ? current : { ...current, [tab]: away });
  }, tab, !paneOpen, undefined, CHROME_STACK_HEIGHT);
  useRegisterScrollToTop((animated) => scrollRefs.current.get(tab)?.scrollToOffset({ offset: 0, animated }));

  const patch = useCallback((which: FeedTab, change: Partial<FeedState> | ((state: FeedState) => Partial<FeedState>)) => {
    setFeeds((current) => ({ ...current, [which]: { ...current[which], ...(typeof change === "function" ? change(current[which]) : change) } }));
  }, []);

  const needsAccount = (which: FeedTab) => which !== "Global" && !viewerId;

  const load = useCallback(async (which: FeedTab, page: number, mode: "open" | "refresh" | "more" = "open") => {
    if (which !== "Global" && !viewerId) { patch(which, { loaded: true, loading: false, hasMore: false }); return; }
    if (mode !== "refresh" && requests.current[which]) return;
    requests.current[which]?.abort();
    const controller = new AbortController();
    requests.current[which] = controller;
    if (mode === "more") patch(which, { loadingMore: true, appendError: "" });
    else patch(which, { loading: true, loadingMore: false, refreshing: mode === "refresh", error: "" });
    try {
      const result = forum
        ? await fetchForumFeed(which === "Global" ? "global" : which === "Following" ? "subscribed" : "user", { userId: viewerId, categoryId: category, page, signal: controller.signal, force: mode === "refresh" })
        : which === "You" ? await fetchUserFeed(viewerId!, filter, page, controller.signal, mode === "refresh") : await fetchFeed(which === "Global" ? "global" : "following", filter, page, controller.signal, viewerId, undefined, mode === "refresh");
      if (controller.signal.aborted) return;
      if (page === 1) { writeFeed(viewerId, which, feedKey, result); fetchedAt.current[which] = Date.now(); }
      stale.current.delete(which);
      patch(which, (state) => ({
        posts: page === 1 ? result.posts : [...state.posts, ...result.posts.filter((post) => !state.posts.some((known) => known.id === post.id))],
        page, hasMore: result.hasMore, loaded: true, loading: false, loadingMore: false, refreshing: false, error: "", appendError: "",
      }));
    } catch (cause) {
      if (controller.signal.aborted) return;
      const message = messageOf(cause, "Could not load posts from AniList.");
      // A feed already showing posts keeps them; the error shows above them with Try Again.
      patch(which, mode === "more" ? { loadingMore: false, appendError: message } : { loading: false, refreshing: false, loaded: true, error: message });
      if (mode !== "more") fetchedAt.current[which] = 0;
    } finally {
      if (requests.current[which] === controller) delete requests.current[which];
    }
  }, [viewerId, filter, forum, category, feedKey, patch]);

  // Open a feed from its saved first page, then refresh it if that copy is old.
  const open = useCallback(async (which: FeedTab, signal: AbortSignal) => {
    const state = held.current[which];
    // Age alone refreshes a feed only while it shows its first page near the top; one scrolled further keeps its pages
    // (pull to refresh still works) rather than snapping back to page 1.
    const old = Date.now() - fetchedAt.current[which] >= FEED_FRESH_MS && state.page <= 1 && (offsets.current[which] ?? 0) < 400;
    if (state.loaded && !stale.current.has(which) && (!old || state.error || requests.current[which] || (which !== "Global" && !viewerId))) return;
    if (!state.posts.length) {
      const pending = requests.current;
      const saved = await readCachedFeed(viewerId, which, feedKey);
      if (signal.aborted || pending !== requests.current || requests.current[which] || held.current[which] !== state) return;
      if (saved && !held.current[which].posts.length) {
        fetchedAt.current[which] = saved.at;
        patch(which, { posts: saved.posts, page: 1, hasMore: saved.hasMore, loaded: true });
        if (feedFresh(saved) && !stale.current.has(which)) return;
      }
    }
    void load(which, 1);
  }, [viewerId, feedKey, patch, load]);

  // A new filter or forum category starts every feed again (including when the saved filter finishes loading from disk).
  const lastFeedKey = useRef(feedKey);
  useEffect(() => {
    if (lastFeedKey.current === feedKey) return;
    lastFeedKey.current = feedKey;
    restart();
  }, [feedKey, restart]);
  useEffect(() => {
    if (!focused) return;
    const controller = new AbortController();
    void open(tab, controller.signal);
    return () => controller.abort();
  }, [focused, tab, open, resumes]);

  const changeFilter = (next: FeedFilter) => {
    if (next === filter) return;
    lastFeedKey.current = next === "forum" ? `forum:${category ?? "all"}` : next;
    restart();
    setFilter(next);
  };
  const changeCategory = (next: ForumCategoryId) => {
    if (next === category) return;
    lastFeedKey.current = forum ? `forum:${next ?? "all"}` : filter;
    restart();
    setCategory(next);
  };

  const updatePost = useCallback((id: string, change: (post: FeedPost) => FeedPost) => {
    setFeeds((current) => Object.fromEntries(tabs.map((which) => [which, { ...current[which], posts: current[which].posts.map((post) => post.id === id ? change(post) : post) }])) as Record<FeedTab, FeedState>);
  }, []);

  const like = useCallback((post: FeedPost) => {
    if (!viewerId) { showNotice("Sign in with AniList to like posts."); return; }
    const liked = !post.liked;
    updatePost(post.id, (row) => ({ ...row, liked, likeCount: Math.max(0, row.likeCount + (liked ? 1 : -1)) }));
    void toggleLike(post.id, post.kind === "thread" ? "THREAD" : "ACTIVITY")
      .then((result) => updatePost(post.id, (row) => ({ ...row, ...result })))
      .catch((cause: unknown) => {
        updatePost(post.id, (row) => ({ ...row, liked: post.liked, likeCount: post.likeCount }));
        showNotice(messageOf(cause, "Your like could not be saved."));
      });
  }, [viewerId, updatePost, showNotice]);

  const removePost = useCallback((post: FeedPost) => {
    showDialog("Delete this post?", "It will be deleted from AniList with its replies.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => {
        void deletePost(post.id).then(() => {
          setFeeds((current) => Object.fromEntries(tabs.map((which) => [which, { ...current[which], posts: current[which].posts.filter((row) => row.id !== post.id) }])) as Record<FeedTab, FeedState>);
          invalidateFeeds();
        }, (cause: unknown) => showNotice(messageOf(cause, "The post could not be deleted.")));
      } },
    ]);
  }, [showNotice]);

  const hidePerson = useCallback((post: FeedPost) => {
    showDialog(`Hide ${post.user.name}?`, "Their posts and replies are hidden on this phone, and you unfollow them. AniList has no block list, so they can still see your profile on AniList.", [
      { text: "Cancel", style: "cancel" },
      { text: "Hide", style: "destructive", onPress: () => { void blockUser(post.user.id).then(() => showNotice(`${post.user.name} is hidden`)); } },
    ]);
  }, [showNotice]);

  const publish = useCallback(async (text: string) => {
    const post = await saveTextPost(text);
    setFeeds((current) => ({
      ...current,
      Following: { ...current.Following, posts: [post, ...current.Following.posts] },
      You: { ...current.You, posts: [post, ...current.You.posts] },
    }));
    invalidateFeeds();
    stale.current.delete("Following");
    stale.current.delete("You");
  }, []);

  const page = (which: FeedTab) => {
    const state = feeds[which];
    const posts = visible[which];
    const showSkeleton = !state.error && !posts.length && (!state.loaded || state.loading);
    return <View style={{ flex: 1, width: column, marginLeft: gutter }} accessibilityElementsHidden={paneOpen && !split} importantForAccessibility={paneOpen && !split ? "no-hide-descendants" : "auto"}>
    <PullToRefresh refreshing={state.refreshing} onRefresh={() => void load(which, 1, "refresh")} indicatorTop={top} enabled={which === tab && !needsAccount(which)}>
      <Reanimated.FlatList
        ref={(instance) => { if (instance) scrollRefs.current.set(which, instance as unknown as FlatList<FeedPost>); else scrollRefs.current.delete(which); }}
        data={posts}
        keyExtractor={(post) => post.key}
        renderItem={({ item }) => (
          <FeedPostItem post={item} which={which} selected={which === tab && selected?.key === item.key} onOpen={wide ? openPane : undefined} active={focused && which === tab && (!paneOpen || split)} now={now} onLike={like} onMenu={setMenuPost} visibility={visibility} />
        )}
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={viewabilityHandlers.get(which)}
        showsVerticalScrollIndicator={false}
        style={{ flex: 1 }}
        initialNumToRender={5}
        maxToRenderPerBatch={4}
        windowSize={5}
        // Keep the visible post anchored when pictures in earlier rows finish loading, once scrolled into the feed.
        maintainVisibleContentPosition={anchored[which] ? ANCHOR : undefined}
        removeClippedSubviews={false}
        onEndReached={() => { if (state.loaded && state.hasMore && !state.loading && !state.loadingMore && !state.appendError && posts.length) void load(which, state.page + 1, "more"); }}
        onEndReachedThreshold={0.6}
        onScroll={which === tab ? onScroll : undefined}
        scrollEventThrottle={16}
        overScrollMode="never"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: top + 10 }}
        ListHeaderComponent={<View style={{ gap: 10, paddingBottom: 4 }}>
          {viewerId && which !== "Global" && !forum && <PostComposer placeholder={t("What are you watching or reading?")} onSubmit={publish} />}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <FilterMenu label={t("Show")} icon="funnel-outline" values={FILTERS} value={filter} display={(value) => FILTER_LABELS[value as FeedFilter]} onChange={(value) => changeFilter(value as FeedFilter)} />
            {forum && <FilterMenu label={t("Category")} values={FORUM_CATEGORIES.map((item) => item.name)} value={FORUM_CATEGORIES.find((item) => item.id === category)?.name ?? "All Categories"} onChange={(value) => changeCategory(FORUM_CATEGORIES.find((item) => item.name === value)?.id ?? null)} />}
            <View style={{ flex: 1 }} />
            <Pressable accessibilityRole="button" accessibilityLabel={t("Find People")} onPress={() => router.push("/feature/people" as never)} hitSlop={6} style={{ width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: c.surface }}>
              <Icon name="person-add-outline" size={19} color={c.accent} />
            </Pressable>
          </View>
          {showSkeleton && <FeedSkeleton label={`Loading ${which.toLowerCase()} posts`} />}
          {!!state.error && <View style={{ gap: 8, marginTop: 12 }}>
            <Text accessibilityRole="alert" style={s.small}>{state.error}</Text>
            <Pressable accessibilityRole="button" onPress={() => void load(which, 1)} style={{ alignSelf: "flex-start", paddingVertical: 8 }}><Text style={s.link}>{t("Try Again")}</Text></Pressable>
          </View>}
        </View>}
        ListEmptyComponent={needsAccount(which)
          ? <View style={{ gap: 12, marginTop: 16 }}>
            <Text style={s.body}>{which === "You" ? "Sign in with AniList to see your own posts and list updates." : "Sign in with AniList to see posts from people you follow."}</Text>
            <Pressable accessibilityRole="button" onPress={() => void signInWithAniList()} style={({ pressed }) => ({ alignSelf: "flex-start", minHeight: 44, paddingHorizontal: 18, borderRadius: 22, justifyContent: "center", backgroundColor: (c.accentFill ?? c.accent), opacity: pressed ? 0.8 : 1 })}><Text style={{ color: "#FFFFFF", fontWeight: "800" }}>{t("Sign In with AniList")}</Text></Pressable>
          </View>
          : state.loaded && !state.loading && !state.error ? <View style={{ gap: 10, marginTop: 16 }}>
            <Text style={s.body}>{forum
              ? which === "Following" ? "Threads you subscribe to on AniList show up here." : which === "You" ? "Threads you start on AniList show up here." : "No threads in this category right now."
              : which === "Following" ? "Nothing here yet. Follow people on AniList, or find fans with your taste." : which === "You" ? "Your posts and list updates show up here." : "No posts to show right now."}</Text>
            {which === "Following" && !forum && <Pressable accessibilityRole="button" onPress={() => router.push("/feature/people" as never)}><Text style={s.link}>{t("Find People")}</Text></Pressable>}
          </View> : null}
        ListFooterComponent={<View style={{ minHeight: FEED_BOTTOM_CLEARANCE + insets.bottom }}>
          {state.loadingMore && <FeedPageSkeleton />}
          {!!state.appendError && <Pressable accessibilityRole="button" onPress={() => void load(which, state.page + 1, "more")} style={{ minHeight: 48, justifyContent: "center" }}>
            <Text numberOfLines={2} style={s.small}>{state.appendError}</Text>
            <Text style={s.link}>{t("Try Again")}</Text>
          </Pressable>}
        </View>}
      />
    </PullToRefresh>
    </View>;
  };

  return <View style={{ flex: 1, backgroundColor: c.background }}>
    <ChromeFrame topInset={insets.top}>
      <SwipeTabs fullHideNavigation tabs={tabs} value={tab} onChange={setTab} renderPage={(which) => page(which)} />
    </ChromeFrame>
    {selected ? <View style={{ position: "absolute", top: insets.top + CHROME_STACK_HEIGHT, bottom: chrome?.navigationHeight ?? insets.bottom, right: gutter, width: column, backgroundColor: c.background, borderLeftWidth: split ? 1 : 0, borderLeftColor: c.border }}>
      <PostDetail key={selected.key} id={selected.id} pane={{
        post: selected, onClose: closePane, onLike: like, onMenu: setMenuPost,
        onReplyChange: (id, delta) => updatePost(id, (row) => ({ ...row, replyCount: Math.max(0, row.replyCount + delta) })),
      }} />
    </View> : <BackToTop />}
    <PostMenu post={menuPost} viewerId={viewerId} onClose={() => setMenuPost(null)} onDelete={removePost} onHide={hidePerson} />
  </View>;
}
