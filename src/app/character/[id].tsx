import { useCallback, useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { fetchCharacter, peekCharacter } from "../../data/anilist/people";
import { usePersonPage, AppearanceGrid, PersonAbout, PersonHero, PersonScreen, openStaff } from "../../components/person-screen";

/** A character: picture, names, AniList's description, and every title they appear in with their voice actor. */
export default function CharacterScreen() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  return <CharacterDetails key={id} id={id} />;
}

function CharacterDetails({ id }: { id: number }) {
  const { page, setPage, next, setNext, loading, error, onRetry } = usePersonPage(
    id, peekCharacter, fetchCharacter, 2,
    "This character is not on AniList.", "This character could not be loaded.",
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const more = useCallback(() => {
    if (!page || loadingMore) return;
    setLoadingMore(true);
    fetchCharacter(id, next).then((result) => {
      if (result) { setPage((current) => current && ({ ...current, appearances: { items: [...current.appearances.items, ...result.appearances.items.filter((item) => !current.appearances.items.some((old) => old.anime.id === item.anime.id))], hasMore: result.appearances.hasMore } })); setNext(next + 1); }
    }, () => undefined).finally(() => setLoadingMore(false));
  }, [id, next, page, loadingMore, setNext, setPage]);
  return <PersonScreen title="Character" loading={loading} error={error} onRetry={onRetry}>
    {page && <>
      <PersonHero image={page.image} name={page.name} nativeName={page.nativeName} alternative={page.alternative} favourites={page.favourites} facts={page.facts} favourite={{ kind: "character", id: page.id, isFavourite: page.isFavourite }} key={`${page.id}:${page.isFavourite}`} />
      <PersonAbout text={page.description} siteUrl={page.siteUrl} />
      <AppearanceGrid title="Appearances" items={page.appearances.items} hasMore={page.appearances.hasMore} loadingMore={loadingMore} onMore={more} onPerson={(person) => openStaff(person.id)} empty="AniList lists no titles for this character." />
    </>}
  </PersonScreen>;
}
