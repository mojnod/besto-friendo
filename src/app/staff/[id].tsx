import { useCallback, useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { fetchStaff, peekStaff, type Paged, type Appearance } from "../../data/anilist/people";
import { usePersonPage, AppearanceGrid, PersonAbout, PersonHero, PersonScreen, openCharacter } from "../../components/person-screen";

const merge = (current: Paged<Appearance>, added: Paged<Appearance>): Paged<Appearance> => ({
  items: [...current.items, ...added.items.filter((item) => !current.items.some((old) => old.anime.id === item.anime.id))], hasMore: added.hasMore,
});

/** A voice actor or crew member: picture, facts, description, characters voiced and production credits. */
export default function StaffScreen() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  return <StaffDetails key={id} id={id} />;
}

function StaffDetails({ id }: { id: number }) {
  const { page, setPage, next, setNext, loading, error, onRetry } = usePersonPage(
    id, peekStaff, fetchStaff, { roles: 2, credits: 2 },
    "This person is not on AniList.", "This page could not be loaded.",
  );
  const [loadingMore, setLoadingMore] = useState<"roles" | "credits" | null>(null);
  const more = useCallback((list: "roles" | "credits") => {
    if (!page || loadingMore) return;
    setLoadingMore(list);
    fetchStaff(id, next[list], list).then((result) => {
      if (!result) return;
      setPage((current) => current && ({ ...current, [list]: merge(current[list], result[list]) }));
      setNext((value) => ({ ...value, [list]: value[list] + 1 }));
    }, () => undefined).finally(() => setLoadingMore(null));
  }, [id, next, page, loadingMore, setNext, setPage]);
  // Voice actors lead with their characters; directors and composers with their credits.
  const rolesFirst = page ? page.roles.items.length >= page.credits.items.length : true;
  const roles = page && <AppearanceGrid key="roles" title="Characters Voiced" items={page.roles.items} hasMore={page.roles.hasMore} loadingMore={loadingMore === "roles"} onMore={() => more("roles")} onPerson={(person) => openCharacter(person.id)} empty="No voice roles on AniList." />;
  const credits = page && <AppearanceGrid key="credits" title="Staff Credits" items={page.credits.items} hasMore={page.credits.hasMore} loadingMore={loadingMore === "credits"} onMore={() => more("credits")} empty="No staff credits on AniList." />;
  return <PersonScreen title="Staff" loading={loading} error={error} onRetry={onRetry}>
    {page && <>
      <PersonHero image={page.image} name={page.name} nativeName={page.nativeName} favourites={page.favourites} facts={page.facts} favourite={{ kind: "staff", id: page.id, isFavourite: page.isFavourite }} key={`${page.id}:${page.isFavourite}`} />
      <PersonAbout text={page.description} siteUrl={page.siteUrl} />
      {rolesFirst ? <>{page.roles.items.length > 0 && roles}{credits}</> : <>{credits}{page.roles.items.length > 0 && roles}</>}
    </>}
  </PersonScreen>;
}
