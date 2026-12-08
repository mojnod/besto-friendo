import { useCallback, useEffect, useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { fetchCharacter, peekCharacter, type CharacterPage } from "../../data/anilist/people";
import { messageOf } from "../../data/error-message";
import { AppearanceGrid, PersonAbout, PersonHero, PersonScreen, openStaff } from "../../components/person-screen";

/** A character: picture, names, AniList's description, and every title they appear in with their voice actor. */
export default function CharacterScreen() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const [page, setPage] = useState<CharacterPage | null>(() => peekCharacter(id));
  const [error, setError] = useState<string | null>(null);
  const [next, setNext] = useState(2);
  const [loadingMore, setLoadingMore] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setError(null);
    fetchCharacter(id).then((result) => { if (!active) return; if (result) { setPage(result); setNext(2); } else setError("This character is not on AniList."); },
      (cause) => { if (active) setError(messageOf(cause, "This character could not be loaded.")); });
    return () => { active = false; };
  }, [id, retry]);
  const more = useCallback(() => {
    if (!page || loadingMore) return;
    setLoadingMore(true);
    fetchCharacter(id, next).then((result) => {
      if (result) { setPage((current) => current && ({ ...current, appearances: { items: [...current.appearances.items, ...result.appearances.items.filter((item) => !current.appearances.items.some((old) => old.anime.id === item.anime.id))], hasMore: result.appearances.hasMore } })); setNext(next + 1); }
    }, () => undefined).finally(() => setLoadingMore(false));
  }, [id, next, page, loadingMore]);
  return <PersonScreen title="Character" loading={!page && !error} error={page ? null : error} onRetry={() => setRetry((value) => value + 1)}>
    {page && <>
      <PersonHero image={page.image} name={page.name} nativeName={page.nativeName} alternative={page.alternative} favourites={page.favourites} facts={page.facts} favourite={{ kind: "character", id: page.id, isFavourite: page.isFavourite }} key={`${page.id}:${page.isFavourite}`} />
      <PersonAbout text={page.description} siteUrl={page.siteUrl} />
      <AppearanceGrid title="Appearances" items={page.appearances.items} hasMore={page.appearances.hasMore} loadingMore={loadingMore} onMore={more} onPerson={(person) => openStaff(person.id)} empty="AniList lists no titles for this character." />
    </>}
  </PersonScreen>;
}
