import { useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ThemePreviewProvider } from "../design/theme";
import type { CustomTheme } from "../design/custom-theme";
import { Icon, useUI } from "../design/ui";
import { THEME_PREVIEW_AXES, THEME_PREVIEW_LIBRARY, THEME_PREVIEW_TITLES } from "../data/theme-preview";
import { HeaderContent } from "./header-content";
import { MainTabBar } from "./main-tab-bar";
import { ContinueTrackingCard, ContinueTrackingList, FollowShowsCard } from "./continue-tracking-card";
import { ExploreTabBar, type ExploreTab } from "./explore-tab-bar";
import { RankedCard, RankedRow } from "./explore-lists";
import { MergeSeasonsToggle, ViewModeToggle } from "./explore-controls";
import { FilterButton, FilterMenu, ScrollableUnderlineTabs } from "./app-ui";
import { UserAvatar } from "./user-avatar";
import { TypeRadar } from "./besto-type-card";
import { ProfileScoreSpread } from "./profile-score-spread";
import { ProfileRatingDistribution } from "./profile-stats";

export type ThemePreviewScreen = "Home" | "Charts" | "Profile";

export function ThemeStudioPreview({ theme, screen, onScreenChange, height = 560, horizontalInset = 20 }: { theme: CustomTheme; screen: ThemePreviewScreen; onScreenChange?: (screen: ThemePreviewScreen) => void; height?: number; horizontalInset?: number }) {
  return <ThemePreviewProvider theme={theme}><Preview key={screen} screen={screen} onScreenChange={onScreenChange} height={height} horizontalInset={horizontalInset} /></ThemePreviewProvider>;
}

/** Real screen presentation with fixture data and local actions; no screen controllers or account writes. */
function Preview({ screen, onScreenChange, height, horizontalInset }: { screen: ThemePreviewScreen; onScreenChange?: (screen: ThemePreviewScreen) => void; height: number; horizontalInset: number }) {
  const { c, s } = useUI();
  const scroll = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  const [watching, setWatching] = useState(() => THEME_PREVIEW_TITLES.slice(0, 2));
  const [pane, setPane] = useState<ExploreTab>(screen === "Charts" ? "Charts" : "Today");
  const [profileTab, setProfileTab] = useState("Overview");
  const [rating, setRating] = useState<number | null>(null);
  const [sort, setSort] = useState("Ranked");
  const [filterOpen, setFilterOpen] = useState(false);
  const [format, setFormat] = useState("Shows");
  const [view, setView] = useState<"Cards" | "List">("Cards");
  const [mergeSeasons, setMergeSeasons] = useState(true);
  const [message, setMessage] = useState("");
  const sample = (action: string) => setMessage(`${action} · Sample preview`);
  
  const selected = screen === "Profile" ? "profile" : "index";
  const ranked = format === "Shows" || format === "All" ? [...THEME_PREVIEW_TITLES].sort((a, b) => sort === "Most rated" ? b.ratingCount - a.ratingCount : b.community - a.community) : [];
  return <View style={{ gap: 8 }}>
    <View accessibilityLabel={`${screen} theme preview, sample content`} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ height, marginHorizontal: -horizontalInset, overflow: "hidden", borderTopWidth: 1, borderBottomWidth: 1, borderColor: c.border, backgroundColor: c.background }}>
      <HeaderContent variant={screen === "Profile" ? "profile" : "home"} unreadNotificationCount={2} onScrollToTop={() => scroll.current?.scrollTo({ y: 0, animated: true })} onNotifications={() => sample("Notifications")} onSettings={() => sample("Settings")} openProfileShare={screen === "Profile" ? () => sample("Share profile") : undefined} />
      {screen !== "Profile" && <ExploreTabBar value={pane} onPress={(next) => { setPane(next); scroll.current?.scrollTo({ y: 0, animated: false }); }} />}
      <ScrollView ref={scroll} nestedScrollEnabled showsVerticalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ paddingTop: screen === "Profile" ? 8 : 10, paddingBottom: 20 }}>
        {screen === "Profile" ? <View style={{ gap: 20 }}>
          <View style={{ paddingHorizontal: 20, gap: 20 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
              <UserAvatar url={null} name="Anime fan" size={72} />
              <View style={{ flex: 1, gap: 4 }}><Text style={[s.title, { fontSize: 22 }]}>Anime fan</Text><Text style={s.small}><Text style={{ color: c.text, fontWeight: "800" }}>64</Text> followers   <Text style={{ color: c.text, fontWeight: "800" }}>48</Text> following</Text></View>
            </View>
            <Text style={s.body}>Always looking for the next great story.</Text>
          </View>
          <ScrollableUnderlineTabs values={["Overview", "Ratings", "Activity", "Reviews"]} value={profileTab} onChange={(tab) => { if (tab === "Overview" || tab === "Ratings") setProfileTab(tab); else sample(tab); }} />
          <View style={{ paddingHorizontal: 20, gap: 20 }}>
            {profileTab === "Overview" ? <>
              <View pointerEvents="none" style={{ alignItems: "center", padding: 16, borderRadius: 18, backgroundColor: c.surface, gap: 6 }}>
                <Text style={s.cardTitle}>Your Besto Type</Text>
                <TypeRadar axes={THEME_PREVIEW_AXES} color={c.accent} size={200} />
              </View>
              <ProfileScoreSpread library={THEME_PREVIEW_LIBRARY} ownProfile />
            </> : <>
              <Text style={s.sectionTitle}>Rating Distribution</Text>
              <ProfileRatingDistribution library={THEME_PREVIEW_LIBRARY} selected={rating} onSelect={setRating} />
            </>}
          </View>
        </View> : pane === "Today" ? <View style={{ paddingHorizontal: 20, gap: 27 }}>
          <FollowShowsCard surface={c.surface} title="Nothing followed yet" subtitle="Follow a series airing now or coming up to see its next episode here." onPress={() => sample("Follow shows")} />
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Text style={s.sectionTitle}>Continue Tracking</Text><Pressable accessibilityRole="button" onPress={() => sample("Library")} style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5 }}><Text style={s.link}>Library</Text><Icon name="arrow-forward" size={16} color={c.link ?? c.accent} /></Pressable></View>
            <ContinueTrackingList surface={c.surface}>{watching.map((anime) => <ContinueTrackingCard key={anime.id} anime={anime} onOpen={() => sample(anime.title)} onLongPress={() => sample("Quick Log")} onLog={() => {
              setWatching((current) => current.map((item) => item.id === anime.id ? { ...item, watched: Math.min(item.episodes, item.watched + 1) } : item));
              sample("Episode logged");
            }} />)}</ContinueTrackingList>
          </View>
        </View> : <View style={{ paddingHorizontal: 20, gap: 20 }}>
          <View style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 }}>
            <FilterButton open={filterOpen} active={format !== "Shows" || sort !== "Ranked"} onPress={() => setFilterOpen(!filterOpen)} />
            <MergeSeasonsToggle value={mergeSeasons} onChange={setMergeSeasons} />
            <View style={{ flex: 1 }} /><ViewModeToggle view={view} onChange={setView} />
          </View>
          {filterOpen && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            <FilterMenu label="Format" values={["Shows", "Movies", "Specials", "All"]} value={format} onChange={setFormat} />
            <FilterMenu label="Sort" values={["Ranked", "Most rated"]} value={sort} onChange={setSort} />
          </ScrollView>}
          {width > 40 && <View style={{ flexDirection: view === "Cards" ? "row" : "column", flexWrap: "wrap", gap: view === "Cards" ? 8 : 0 }}>
            {ranked.map((item, index) => view === "Cards"
              ? <RankedCard key={item.id} item={item} index={index} score={item.community} showRank={pane === "Charts"} showYear={pane === "Charts"} showWatchers={pane === "Seasonal"} posterWidth={Math.floor((width - 48) / 2)} onOpen={() => sample(item.title)} onHold={() => sample("Quick Log")} />
              : <RankedRow key={item.id} item={item} index={index} score={item.community} showRank={pane === "Charts"} showYear={pane === "Charts"} onOpen={() => sample(item.title)} onHold={() => sample("Quick Log")} />)}
          </View>}
          {!ranked.length && <Text style={s.small}>No titles match these filters. Try another year, format, or genre.</Text>}
        </View>}
      </ScrollView>
      <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border, backgroundColor: c.navigationBackground ?? c.background }}><MainTabBar selected={selected} onNavigate={(name) => {
        if (name === "index" || name === "profile") onScreenChange?.(name === "profile" ? "Profile" : "Home");
        else sample(name === "library" ? "Library" : name === "lookup" ? "Search" : "Socials");
      }} /></View>
    </View>
    {!!message && <Text accessibilityLiveRegion="polite" style={s.small}>{message}</Text>}
  </View>;
}
