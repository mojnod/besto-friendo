import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, BackHandler, Easing, Platform, Pressable, Text, View, useWindowDimensions } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Icon, useUI } from "../design/ui";
import { useMotionReady, useReducedMotion } from "../design/motion";
import { ARCHETYPE_BY_AXIS, ARCHETYPE_BY_ID, AXIS_LABELS, FAMILY_BY_ID, type ArchetypeId } from "../data/besto-type/taxonomy";
import { withAlpha } from "../data/chart-colors";
import { easeOutBack, easeOutCubic, keyframeRanges, topIndex, type Keyframe } from "../data/onboarding-demo";
import { FadeImage } from "./fade-image";

/**
 * The onboarding story: a few auto-playing scenes, like a social story. Tap the right side to
 * go on and the left to go back, swipe either way, hold to pause. Every scene is driven by one
 * clock (`p`, 0 to 1 over the scene), so pausing simply freezes it, and the animation runs on
 * the native side. The scenes are examples: fixed scores and made-up members, real posters.
 */
export type StoryShow = { id: number; title: string; cover?: string };

const native = Platform.OS !== "web";
type Clock = Animated.Value;
const ClockContext = createContext<{ p: Clock; reduced: boolean; paused: boolean } | null>(null);
function useClock() {
  const value = useContext(ClockContext);
  if (!value) throw new Error("Story scenes need a clock");
  return value;
}

const track = (p: Clock, frames: readonly Keyframe[], ease = easeOutCubic) => p.interpolate({ ...keyframeRanges(frames, ease), extrapolate: "clamp" });
const tween = (p: Clock, from: number, to: number, out: readonly [number, number] = [0, 1], ease = easeOutCubic) => track(p, [[from, out[0]], [to, out[1]]], ease);

/** A value derived from the clock that a text needs (a counter): re-renders only when it changes. */
function useDerived<T>(read: (t: number) => T): T {
  const { p, reduced } = useClock();
  const [value, setValue] = useState(() => read(reduced ? 1 : 0));
  useEffect(() => {
    const id = p.addListener(({ value: t }) => {
      const next = read(t);
      setValue((current) => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    });
    return () => p.removeListener(id);
  }, [p, read]);
  return value;
}

function Poster({ show, width, height, radius = 5 }: { show?: StoryShow; width: number; height: number; radius?: number }) {
  const { c } = useUI();
  return <FadeImage source={show?.cover ? { uri: show.cover } : undefined} contentFit="cover" accessibilityLabel={show?.cover ? `${show.title} poster` : undefined} style={{ width, height, borderRadius: radius, backgroundColor: c.border }} />;
}

function Title({ children, caption }: { children: string; caption: string }) {
  const { p } = useClock();
  const { c, s } = useUI();
  return <Animated.View style={{ gap: 8, alignItems: "flex-start", opacity: tween(p, 0, 0.07), transform: [{ translateY: tween(p, 0, 0.09, [14, 0]) }] }}>
    <Text accessibilityRole="header" style={[s.title, { fontSize: 32, lineHeight: 38 }]}>{children}</Text>
    <Animated.Text style={[s.body, { color: c.muted, fontSize: 16, lineHeight: 22, opacity: tween(p, 0.03, 0.12) }]}>{caption}</Animated.Text>
  </Animated.View>;
}

function Frame({ title, caption, bottomSpace = 90, children }: { title: string; caption: string; bottomSpace?: number; children: ReactNode }) {
  return <View style={{ flex: 1, paddingHorizontal: 22, gap: 18 }}>
    <Title caption={caption}>{title}</Title>
    <View style={{ flex: 1, justifyContent: "center", paddingBottom: bottomSpace }}>{children}</View>
  </View>;
}

// ─── Scene 1: rate a show, and it is on AniList ─────────────────────────────────────────────

const RATING = 8.5;
const readRating = (t: number) => Math.round(RATING * easeOutCubic(Math.max(0, Math.min(1, (t - 0.12) / 0.4))) * 2) / 2;

function RateScene({ shows }: { shows: StoryShow[] }) {
  const { p } = useClock();
  const { c, s } = useUI();
  const featured = shows[0];
  const score = useDerived(readRating);
  return <Frame title="Rate It. Sync It." caption="Your anime and manga list lives on your AniList account.">
    <Animated.View accessible accessibilityLabel={`Example: ${featured.title} rated ${RATING} and saved to AniList`} style={{ borderRadius: 18, padding: 14, gap: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, opacity: tween(p, 0, 0.08), transform: [{ scale: tween(p, 0, 0.1, [0.96, 1]) }] }}>
      <View style={{ flexDirection: "row", gap: 14, alignItems: "center" }}>
        <Poster show={featured} width={72} height={100} radius={10} />
        <View style={{ flex: 1, gap: 6 }}>
          <Text numberOfLines={2} style={[s.cardTitle, { fontSize: 17 }]}>{featured.title}</Text>
          <Text style={s.meta}>COMPLETED</Text>
          <Text style={{ color: c.accent, fontSize: 34, fontWeight: "900" }}>{score.toFixed(1)}</Text>
        </View>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: c.border, overflow: "hidden" }}>
        <Animated.View style={{ height: 6, borderRadius: 3, backgroundColor: (c.accentFill ?? c.accent), transformOrigin: "left center", transform: [{ scaleX: tween(p, 0.12, 0.52, [0, RATING / 10]) }] }} />
      </View>
      <Animated.View style={{ flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, backgroundColor: c.accentSoft, opacity: tween(p, 0.6, 0.68), transform: [{ scale: tween(p, 0.6, 0.72, [0.6, 1], easeOutBack) }] }}>
        <Icon name="cloud-outline" size={15} color={c.accent} />
        <Text style={{ color: c.accent, fontWeight: "800", fontSize: 13 }}>Saved to AniList</Text>
      </Animated.View>
    </Animated.View>
  </Frame>;
}

// ─── Scene 2: Besto Type ────────────────────────────────────────────────────────────────────

const TYPE_BARS = [
  { axis: "action", value: 0.92 },
  { axis: "romance", value: 0.74 },
  { axis: "fantasy", value: 0.61 },
  { axis: "comedy", value: 0.48 },
  { axis: "strategy", value: 0.33 },
] as const;
const PRIMARY = ARCHETYPE_BY_ID.hypebeast;
const SECONDARY = ARCHETYPE_BY_ID.romantic;

function TypeScene() {
  const { p } = useClock();
  const { c, s } = useUI();
  const { height, fontScale } = useWindowDimensions();
  const compact = height < 660 || fontScale > 1.3;
  const family = FAMILY_BY_ID[PRIMARY.family];
  return <Frame title="Meet Your Besto Type" caption="12 archetypes, worked out from what you watch and read." bottomSpace={compact ? 24 : 60}>
    <View style={{ gap: compact ? 12 : 20 }}>
      <View style={{ gap: 10 }}>
        {TYPE_BARS.map((bar, index) => {
          const archetype = ARCHETYPE_BY_AXIS[bar.axis];
          const color = FAMILY_BY_ID[archetype.family].color;
          return <View key={bar.axis} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Text numberOfLines={1} style={[s.small, { width: 76, fontSize: 12 }]}>{AXIS_LABELS[bar.axis]}</Text>
            <View style={{ flex: 1, height: 10, borderRadius: 5, backgroundColor: c.border, overflow: "hidden" }}>
              <Animated.View style={{ height: 10, borderRadius: 5, backgroundColor: color, transformOrigin: "left center", transform: [{ scaleX: tween(p, 0.06 + index * 0.06, 0.4 + index * 0.06, [0, bar.value]) }] }} />
            </View>
          </View>;
        })}
      </View>
      <Animated.View style={{ overflow: "hidden", padding: 14, gap: 6, borderRadius: 18, borderWidth: 1, borderColor: withAlpha(family.color, 0.45), backgroundColor: c.surface, opacity: tween(p, 0.45, 0.58), transform: [{ translateY: tween(p, 0.45, 0.64, [14, 0]) }] }}>
        <LinearGradient pointerEvents="none" colors={[withAlpha(family.color, 0), withAlpha(family.color, 0.22)]} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0 }} />
        <Text style={[s.meta, { color: family.color }]}>{family.name.toUpperCase()}</Text>
        <Text accessibilityLabel={`${PRIMARY.name} with ${SECONDARY.short}`} style={[s.cardTitle, { fontSize: 22 }]}>{PRIMARY.name} <Text style={{ color: c.muted }}>×</Text> {SECONDARY.short}</Text>
        <Animated.Text style={[s.small, { opacity: tween(p, 0.68, 0.8) }]}>{PRIMARY.blurb}</Animated.Text>
      </Animated.View>
    </View>
  </Frame>;
}

// ─── Scenes 3 and 4: people, then compatibility ─────────────────────────────────────────────

const RING_TICKS = 30;
const PEOPLE = [
  { name: "Yuki", match: 92, type: "dreamer" },
  { name: "Mika", match: 88, type: "romantic" },
  { name: "Ren", match: 84, type: "mastermind" },
  { name: "Sora", match: 71, type: "comfort-seeker" },
] as const;
const BEST = topIndex(PEOPLE.map((person) => person.match));

function Avatar({ person, size }: { person: (typeof PEOPLE)[number]; size: number }) {
  const { c } = useUI();
  // Quiet initials, no colour: the accent is kept for the match ring, so the row reads as one calm set.
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" }}><Text style={{ color: c.text, fontSize: size * 0.4, fontWeight: "500" }}>{person.name[0]}</Text></View>;
}

function TypeChip({ id }: { id: ArchetypeId }) {
  const archetype = ARCHETYPE_BY_ID[id];
  const color = FAMILY_BY_ID[archetype.family].color;
  return <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: withAlpha(color, 0.18) }}><Text numberOfLines={1} style={{ color, fontSize: 11, fontWeight: "900" }}>{archetype.short}</Text></View>;
}

const RING_START = (index: number) => 0.06 + index * 0.05;
const RING_SPAN = 0.5;
const readPercents = (t: number) => PEOPLE.map((person, index) => Math.round(person.match * easeOutCubic(Math.max(0, Math.min(1, (t - RING_START(index)) / RING_SPAN)))));

function Ring({ index, size }: { index: number; size: number }) {
  const { p } = useClock();
  const { c } = useUI();
  const person = PEOPLE[index];
  const lit = Math.round((RING_TICKS * person.match) / 100);
  const start = RING_START(index);
  return <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
    {Array.from({ length: RING_TICKS }, (_, tick) => {
      const at = start + (RING_SPAN * (tick + 1)) / Math.max(1, lit);
      return <View key={tick} pointerEvents="none" style={{ position: "absolute", width: size, height: size, alignItems: "center", transform: [{ rotate: `${(tick * 360) / RING_TICKS}deg` }] }}>
        <View style={{ width: 3, height: 7, borderRadius: 2, backgroundColor: c.border }} />
        {tick < lit && <Animated.View style={{ position: "absolute", width: 3, height: 7, borderRadius: 2, backgroundColor: (c.accentFill ?? c.accent), opacity: tween(p, at, at + 0.012) }} />}
      </View>;
    })}
    <Avatar person={person} size={size - 22} />
  </View>;
}

function CompatibilityScene() {
  const { p } = useClock();
  const { c } = useUI();
  const percents = useDerived(readPercents);
  return <Frame title="Find Your Besto Friendo" caption="See how closely your taste matches anyone on AniList.">
    <View accessible accessibilityLabel={`Example: compatibility with four members, the best match is ${PEOPLE[BEST].name} at ${PEOPLE[BEST].match} percent`} style={{ flexDirection: "row", justifyContent: "space-between" }}>
      {PEOPLE.map((person, index) => {
        const isBest = index === BEST;
        return <Animated.View key={person.name} style={{ width: 76, alignItems: "center", gap: 8, opacity: isBest ? 1 : tween(p, 0.74, 0.84, [1, 0.3]) }}>
          <Animated.View style={{ transform: [{ scale: isBest ? tween(p, 0.74, 0.88, [1, 1.16], easeOutBack) : 1 }] }}><Ring index={index} size={68} /></Animated.View>
          <Animated.Text style={{ color: c.text, fontSize: 14, fontWeight: "800", opacity: tween(p, 0.02 + index * 0.05, 0.12 + index * 0.05) }}>{person.name}</Animated.Text>
          <TypeChip id={person.type} />
          <Animated.Text style={{ color: isBest ? c.accent : c.muted, fontSize: 16, fontWeight: "900", transform: [{ scale: isBest ? tween(p, 0.74, 0.88, [1, 1.25], easeOutBack) : 1 }] }}>{percents[index]}%</Animated.Text>
        </Animated.View>;
      })}
    </View>
  </Frame>;
}

// ─── Scene 5: compare, then discover ────────────────────────────────────────────────────────

const SHARED = [{ you: 9, them: 9.5 }, { you: 8, them: 8 }, { you: 7.5, them: 7 }] as const;
const PICKS = [9.1, 8.7, 8.4] as const;

function CompareScene({ shows }: { shows: StoryShow[] }) {
  const { p } = useClock();
  const { c, s } = useUI();
  const top = PEOPLE[BEST];
  return <Frame title="Compare. Discover." caption="Where you agree, and what each of you should try next.">
    <View style={{ gap: 16 }}>
      <Animated.View style={{ borderRadius: 16, padding: 12, gap: 4, backgroundColor: c.surface, borderWidth: 1, borderColor: c.accent, opacity: tween(p, 0, 0.08), transform: [{ scale: tween(p, 0, 0.1, [0.96, 1]) }] }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingBottom: 4 }}>
          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6 }}><TypeChip id={PRIMARY.id} /><Icon name="swap-horizontal" size={16} color={c.muted} /><TypeChip id={top.type} /></View>
          <Avatar person={top} size={26} />
        </View>
        {SHARED.map((row, index) => <Animated.View key={index} style={{ flexDirection: "row", alignItems: "center", gap: 9, minHeight: 38, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 4, opacity: tween(p, 0.1 + index * 0.1, 0.18 + index * 0.1), transform: [{ translateX: tween(p, 0.1 + index * 0.1, 0.22 + index * 0.1, [-18, 0]) }] }}>
          <Poster show={shows[index]} width={24} height={33} />
          <Text numberOfLines={1} style={[s.small, { flex: 1, color: c.text }]}>{shows[index]?.title}</Text>
          <Text style={{ width: 34, textAlign: "center", color: c.text, fontWeight: "800", fontSize: 14 }}>{row.you.toFixed(1)}</Text>
          <Text style={{ width: 34, textAlign: "center", color: row.you === row.them ? c.text : c.accent, fontWeight: "800", fontSize: 14 }}>{row.them.toFixed(1)}</Text>
        </Animated.View>)}
      </Animated.View>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {PICKS.map((predicted, index) => <Animated.View key={index} style={{ flex: 1, opacity: tween(p, 0.5 + index * 0.1, 0.58 + index * 0.1), transform: [{ translateY: tween(p, 0.5 + index * 0.1, 0.66 + index * 0.1, [40, 0], easeOutBack) }] }}>
          <Poster show={shows[3 + index]} width={92} height={120} radius={12} />
          <Animated.View style={{ position: "absolute", right: 6, bottom: 6, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8, backgroundColor: "#0B0B0DE8", transform: [{ scale: tween(p, 0.66 + index * 0.1, 0.78 + index * 0.1, [0, 1], easeOutBack) }] }}><Text style={{ color: c.accent, fontWeight: "900", fontSize: 13 }}>{predicted.toFixed(1)}</Text></Animated.View>
        </Animated.View>)}
      </View>
    </View>
  </Frame>;
}

// ─── Scene 6: the community ─────────────────────────────────────────────────────────────────

const readLikes = (t: number) => t >= 0.5 ? 25 : 24;

function CommunityScene({ shows }: { shows: StoryShow[] }) {
  const { p } = useClock();
  const { c, s } = useUI();
  const likes = useDerived(readLikes);
  const at = (index: number) => 0.04 + index * 0.16;
  const card = (index: number) => ({ opacity: tween(p, at(index), at(index) + 0.08), transform: [{ translateY: tween(p, at(index), at(index) + 0.14, [26, 0], easeOutBack) }] });
  const cardStyle = { borderRadius: 16, padding: 12, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, minHeight: 60, justifyContent: "center" } as const;
  return <Frame title="Join the Conversation" caption="Posts, GIFs, reviews and follows, shared on AniList.">
    <View style={{ gap: 10 }}>
      <Animated.View style={[cardStyle, card(0), { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }]}>
        <View style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 12, backgroundColor: c.border }}><Text style={[s.small, { color: c.text }]}>That ending!!</Text></View>
        <Animated.View style={{ opacity: tween(p, at(0) + 0.14, at(0) + 0.2), transform: [{ scale: tween(p, at(0) + 0.14, at(0) + 0.26, [0.5, 1], easeOutBack) }] }}><View style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 12, backgroundColor: (c.accentFill ?? c.accent) }}><Text style={{ color: c.accentText, fontSize: 13, fontWeight: "700" }}>Best episode yet</Text></View></Animated.View>
      </Animated.View>
      <Animated.View style={[cardStyle, card(1), { flexDirection: "row", alignItems: "center", gap: 10 }]}>
        <Icon name="chatbox-ellipses-outline" size={20} color={c.muted} />
        <Text numberOfLines={1} style={[s.small, { flex: 1, color: c.text }]}>“Never wastes a scene.”</Text>
        <View style={{ width: 24, height: 24, alignItems: "center", justifyContent: "center" }}>
          <Animated.View style={{ position: "absolute", opacity: tween(p, 0.5, 0.52, [1, 0]) }}><Icon name="heart-outline" size={22} color={c.muted} /></Animated.View>
          <Animated.View style={{ position: "absolute", opacity: tween(p, 0.5, 0.52), transform: [{ scale: track(p, [[0.5, 0.4], [0.56, 1.5], [0.64, 1]], easeOutBack) }] }}><Icon name="heart" size={22} color={c.accent} /></Animated.View>
        </View>
        <Text style={{ minWidth: 20, color: likes === 25 ? c.accent : c.muted, fontWeight: "800", fontSize: 14 }}>{likes}</Text>
      </Animated.View>
      <Animated.View style={[cardStyle, card(2), { flexDirection: "row", alignItems: "center", gap: 8 }]}>
        {[0, 1, 2].map((slot) => <Animated.View key={slot} style={{ opacity: tween(p, at(2) + 0.1 + slot * 0.05, at(2) + 0.16 + slot * 0.05), transform: [{ translateX: tween(p, at(2) + 0.1 + slot * 0.05, at(2) + 0.22 + slot * 0.05, [24, 0]) }] }}>
          <Poster show={shows[slot + 1]} width={34} height={46} radius={6} />
          <View style={{ position: "absolute", left: -3, top: -3, minWidth: 16, height: 16, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: slot === 0 ? (c.accentFill ?? c.accent) : "#0B0B0DE8" }}><Text style={{ color: slot === 0 ? c.accentText : c.text, fontSize: 10, fontWeight: "900" }}>{slot + 1}</Text></View>
        </Animated.View>)}
        <View style={{ marginLeft: "auto" }}><Icon name="podium-outline" size={20} color={c.muted} /></View>
      </Animated.View>
      <Animated.View style={[cardStyle, card(3), { flexDirection: "row", alignItems: "center", gap: 10 }]}>
        <Avatar person={PEOPLE[2]} size={34} />
        <Text style={[s.cardTitle, { flex: 1, fontSize: 14 }]}>Ren</Text>
        <View style={{ minWidth: 92, minHeight: 32, alignItems: "center", justifyContent: "center" }}>
          <Animated.View style={{ position: "absolute", opacity: tween(p, 0.78, 0.8, [1, 0]), paddingHorizontal: 16, minHeight: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: (c.accentFill ?? c.accent) }}><Text style={{ color: c.accentText, fontWeight: "800", fontSize: 13 }}>Follow</Text></Animated.View>
          <Animated.View style={{ position: "absolute", opacity: tween(p, 0.78, 0.8), transform: [{ scale: track(p, [[0.78, 0.9], [0.84, 1.08], [0.9, 1]], easeOutBack) }], paddingHorizontal: 16, minHeight: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: c.accentSoft, borderWidth: 1, borderColor: c.accent }}><Text style={{ color: c.accent, fontWeight: "800", fontSize: 13 }}>Following</Text></Animated.View>
        </View>
      </Animated.View>
    </View>
  </Frame>;
}

// ─── The player ─────────────────────────────────────────────────────────────────────────────

const SCENES: readonly { id: string; duration: number; render: (shows: StoryShow[]) => ReactNode }[] = [
  { id: "rate", duration: 5200, render: (shows) => <RateScene shows={shows} /> },
  { id: "type", duration: 5600, render: () => <TypeScene /> },
  { id: "match", duration: 6400, render: () => <CompatibilityScene /> },
  { id: "compare", duration: 6000, render: (shows) => <CompareScene shows={shows} /> },
  { id: "community", duration: 6400, render: (shows) => <CommunityScene shows={shows} /> },
];
export const STORY_SCENE_COUNT = SCENES.length;
const HOLD_MS = 220;
const TRANSITION_SHIFT = 28;
const SWIPE_PX = 48;

/** The story needs eight shows; while the catalog loads, blank stand-ins keep it playing. */
function padShows(anime: StoryShow[]): StoryShow[] {
  return Array.from({ length: 8 }, (_, index) => anime[index] ?? { id: -(index + 1), title: "Anime" });
}

export function OnboardingStory({ anime, startAt = 0, onDone, onBack }: { anime: StoryShow[]; startAt?: number; onDone: () => void; onBack: () => void }) {
  const { c, s } = useUI();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const ready = useMotionReady();
  const shows = useMemo(() => padShows(anime), [anime]);
  const [index, setIndex] = useState(Math.max(0, Math.min(SCENES.length - 1, startAt)));
  const [paused, setPaused] = useState(false);
  const [p] = useState(() => new Animated.Value(0));
  const pausedAt = useRef(0);
  const touch = useRef({ x: 0, y: 0, held: false, moved: false, timer: null as ReturnType<typeof setTimeout> | null });

  // Scenes hand over with a short slide and fade: the old one eases out, the new one eases in from the
  // other side. The clock is held still while that happens, then starts on the new scene.
  const [fade] = useState(() => new Animated.Value(1));
  const [offset] = useState(() => new Animated.Value(0));
  const changing = useRef(false);
  const change = (target: number, direction: 1 | -1) => {
    if (changing.current) return;
    changing.current = true;
    const settle = () => { pausedAt.current = 0; p.setValue(reduced ? 1 : 0); setPaused(false); setIndex(target); };
    if (reduced) { settle(); changing.current = false; return; }
    p.stopAnimation();
    Animated.parallel([
      Animated.timing(fade, { toValue: 0, duration: 160, easing: Easing.in(Easing.quad), useNativeDriver: native, isInteraction: false }),
      Animated.timing(offset, { toValue: -direction * TRANSITION_SHIFT, duration: 160, easing: Easing.in(Easing.quad), useNativeDriver: native, isInteraction: false }),
    ]).start(() => {
      settle();
      offset.setValue(direction * TRANSITION_SHIFT);
      Animated.parallel([
        Animated.timing(fade, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: native, isInteraction: false }),
        Animated.timing(offset, { toValue: 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: native, isInteraction: false }),
      ]).start(() => { changing.current = false; });
    });
  };
  const next = () => { if (index >= SCENES.length - 1) onDone(); else change(index + 1, 1); };
  const prev = () => { if (index <= 0) onBack(); else change(index - 1, -1); };
  // The phone's back gesture steps back through the scenes, and from the first one to the welcome, instead of closing the app.
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => { prev(); return true; });
    return () => subscription.remove();
  });

  useEffect(() => {
    if (!ready) return;
    if (reduced) { p.setValue(1); return; }
    if (paused) return;
    const from = pausedAt.current;
    p.setValue(from);
    const animation = Animated.timing(p, { toValue: 1, duration: SCENES[index].duration * (1 - from), easing: Easing.linear, useNativeDriver: native, isInteraction: false });
    animation.start(({ finished }) => { if (finished) { if (index >= SCENES.length - 1) onDone(); else change(index + 1, 1); } });
    return () => animation.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, reduced, paused, index, p, onDone]);

  const hold = () => p.stopAnimation((value) => { pausedAt.current = value; setPaused(true); });
  const release = () => { touch.current.held = false; if (!reduced) setPaused(false); };
  const clearHold = () => { if (touch.current.timer) { clearTimeout(touch.current.timer); touch.current.timer = null; } };

  return <ClockContext.Provider value={{ p, reduced, paused }}>
    <View style={{ flex: 1, backgroundColor: c.background, paddingTop: insets.top + 8 }}>
      <View style={{ flexDirection: "row", gap: 4, paddingHorizontal: 14 }}>
        {SCENES.map((scene, position) => <View key={scene.id} accessible accessibilityRole="progressbar" accessibilityLabel={`Scene ${position + 1} of ${SCENES.length}`} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: c.border, overflow: "hidden" }}>
          {position < index || (reduced && position === index)
            ? <View style={{ flex: 1, backgroundColor: c.text }} />
            : position === index ? <Animated.View style={{ flex: 1, backgroundColor: c.text, transformOrigin: "left center", transform: [{ scaleX: p }] }} /> : null}
        </View>)}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44, paddingHorizontal: 14 }}>
        <View />
        <Pressable accessibilityRole="button" accessibilityLabel="Skip the intro" onPress={onDone} hitSlop={10} style={{ minHeight: 40, paddingHorizontal: 8, justifyContent: "center", zIndex: 3 }}><Text style={s.link}>Skip</Text></Pressable>
      </View>
      <View style={{ flex: 1 }}>
        {/* The animated wrapper stays put; only the scene inside is re-keyed, or React Native would stop the fade-in when the old wrapper unmounts. */}
        <Animated.View pointerEvents="none" style={{ flex: 1, opacity: fade, transform: [{ translateX: offset }] }}><View key={index} style={{ flex: 1 }}>{SCENES[index].render(shows)}</View></Animated.View>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={`Intro, scene ${index + 1} of ${SCENES.length}`}
          accessibilityActions={[{ name: "increment", label: "Next scene" }, { name: "decrement", label: "Previous scene" }]}
          onAccessibilityAction={(event) => { if (event.nativeEvent.actionName === "increment") next(); else prev(); }}
          onStartShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(event) => {
            const state = touch.current;
            state.x = event.nativeEvent.pageX; state.y = event.nativeEvent.pageY; state.held = false; state.moved = false;
            clearHold();
            state.timer = setTimeout(() => { state.held = true; state.timer = null; hold(); }, HOLD_MS);
          }}
          onResponderMove={(event) => {
            const state = touch.current;
            if (Math.abs(event.nativeEvent.pageX - state.x) > 12 || Math.abs(event.nativeEvent.pageY - state.y) > 12) { state.moved = true; if (!state.held) clearHold(); }
          }}
          onResponderRelease={(event) => {
            const state = touch.current;
            clearHold();
            const dx = event.nativeEvent.pageX - state.x;
            const dy = event.nativeEvent.pageY - state.y;
            const wasHeld = state.held;
            if (wasHeld) release();
            if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) { if (dx < 0) next(); else prev(); return; }
            if (wasHeld || state.moved) return;
            if (event.nativeEvent.pageX < width * 0.35) prev(); else next();
          }}
          onResponderTerminate={() => { clearHold(); if (touch.current.held) release(); }}
          style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }}
        />
      </View>
      {reduced && <View style={{ paddingHorizontal: 22, paddingBottom: Math.max(20, insets.bottom + 8) }}><Button title={index >= SCENES.length - 1 ? "Continue" : "Next"} onPress={next} /></View>}
    </View>
  </ClockContext.Provider>;
}
