import type { Anime } from "./anime";
import type { BrowseFilters, BrowseItem } from "./browse";
import { gemRank } from "./hidden-gems";

export function filterBrowseItems(items: BrowseItem[], library: Anime[], filters: BrowseFilters) {
  const statuses = new Map(library.map(item => [item.id, item.status]));
  const results = items.filter(item => {
    const completed = statuses.get(item.id) === "completed";
    if (filters.list === "Completed" && !completed) return false;
    if (filters.list === "Not completed" && completed) return false;
    if (filters.list === "Not on my list" && statuses.has(item.id)) return false;
    if (filters.sequels !== "Any" && item.prequels?.some(id => statuses.get(id) !== "completed")) return false;
    return true;
  });
  if (filters.sort !== "Hidden Gems") return results;
  const rank = (item: Anime) => gemRank(item.community, item.popularity ?? 0);
  return results.filter(item => item.popularity && item.community).sort((a,b) => rank(b) - rank(a));
}
