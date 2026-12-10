import { Linking, Pressable, Text } from "react-native";
import { Redirect, Stack, router, useLocalSearchParams } from "expo-router";
import { Card, Feature, Heading, Page, useUI } from "../../design/ui";
import { DISCORD_URL } from "../../data/legal";
import { PeopleSearchModal } from "../../components/people-search-modal";

/**
 * Older links into the app (notifications, settings rows) land here. Each goes to the screen
 * that now does that job; "people" is the Find People screen, "about" is About Besto Friendo.
 */
export default function FeatureScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  if (slug === "seasonal") return <Redirect href="/?section=Seasonal" />;
  if (slug === "persona") return <Redirect href={"/besto-type" as never} />;
  if (slug === "notifications") return <Redirect href="/notifications" />;
  if (slug === "compatibility" || slug === "people") return <PeopleSearchModal visible presentation="screen" onClose={() => router.back()} />;
  if (slug !== "about") return <Redirect href="/" />;
  return <>
    <Stack.Screen options={{ title: "About Besto Friendo" }} />
    <Page><About /></Page>
  </>;
}

function About() {
  const { s } = useUI();
  return <>
    <Heading title="Anime • Fandom • Friends" subtitle="Besto Friendo is a free, open-source anime and manga companion built on AniList." />
    <Card><Text style={s.body}>Your list, ratings, posts and follows live on your AniList account, so they stay in sync with AniList and every app that uses it. Besto Friendo has no servers or accounts of its own: your Besto Type, compatibility, score predictions and recommendations are worked out on this phone.</Text></Card>
    <Card><Text style={s.body}>Titles, characters and reviews come from AniList&apos;s public API. Besto Friendo is not affiliated with AniList.</Text></Card>
    <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(DISCORD_URL).catch(() => undefined)} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.link}>Join the Besto Friendo Discord</Text></Pressable>
    <Pressable accessibilityRole="link" onPress={() => void Linking.openURL("https://anilist.co/settings").catch(() => undefined)} style={{ minHeight: 44, justifyContent: "center" }}><Text style={s.link}>Edit your profile and settings on AniList</Text></Pressable>
    <Feature title="Browse Anime and Manga" subtitle="Search everything on AniList" icon="search-outline" href="/search" />
  </>;
}
