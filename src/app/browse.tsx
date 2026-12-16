import { Redirect, useLocalSearchParams } from "expo-router";

/**
 * Browse used to be its own page; its filters now live on Search's Anime and Manga tabs. Old links (a title's genre
 * chips, saved deep links) land there with the same kind, genre and tag set.
 */
export default function BrowseRedirect() {
  const params = useLocalSearchParams<{ kind?: string; genre?: string; tag?: string }>();
  const forward: Record<string, string> = {};
  if (params.kind === "manga") forward.kind = "manga";
  if (params.genre) forward.genre = params.genre;
  if (params.tag) forward.tag = params.tag;
  return <Redirect href={{ pathname: "/search", params: forward }} />;
}
