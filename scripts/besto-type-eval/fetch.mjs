// Samples public AniList members from recent list activity and saves their anime and manga lists (scored, with genres
// and tags) to lists.json for eval.mjs. One request every 2.5 s keeps well under AniList's 30 a minute.
import fs from "node:fs";

const OUT = new URL("./lists.json", import.meta.url);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function gql(query, variables) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await sleep(2500);
    const response = await fetch("https://graphql.anilist.co", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ query, variables }) });
    if (response.status === 429) { await sleep((Number(response.headers.get("Retry-After")) || 60) * 1000); continue; }
    const body = await response.json();
    if (body.errors && !body.data) throw new Error(JSON.stringify(body.errors).slice(0, 200));
    return body.data;
  }
  throw new Error("rate limited");
}

const saved = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : { users: {} };
const want = Number(process.argv[2] ?? 60);

// Members seen in recent anime and manga list updates.
const seen = new Map();
for (const type of ["ANIME_LIST", "MANGA_LIST"]) {
  for (const page of [1, 2, 3]) {
    const data = await gql(`query ($page: Int, $type: ActivityType) { Page(page: $page, perPage: 50) { activities(type: $type, sort: [ID_DESC]) { ... on ListActivity { user { id name statistics { anime { count meanScore } manga { count meanScore } } } } } } }`, { page, type });
    for (const row of data.Page.activities) if (row?.user) seen.set(row.user.id, row.user);
  }
}
// Members who score: a mean score of 0 means they never rate.
const candidates = [...seen.values()].filter((user) => user.statistics.anime.meanScore > 0 && user.statistics.anime.count >= 60);
console.log(`seen ${seen.size}, scoring candidates ${candidates.length}`);

const LIST = `query ($userId: Int, $type: MediaType) { MediaListCollection(userId: $userId, type: $type, chunk: 1, perChunk: 500) {
  lists { isCustomList entries { status score(format: POINT_10_DECIMAL) progress repeat
    media { id format episodes chapters averageScore popularity seasonYear genres tags { name rank isMediaSpoiler } } } } } }`;
const FAVS = `query ($userId: Int) { User(id: $userId) { favourites { anime(perPage: 25) { nodes { id } } manga(perPage: 25) { nodes { id } } } } }`;

let done = Object.keys(saved.users).length;
for (const user of candidates) {
  if (done >= want) break;
  if (saved.users[user.id]) continue;
  try {
    const record = { name: user.name };
    const favs = await gql(FAVS, { userId: user.id }).catch(() => null);
    const favourites = new Set([...(favs?.User?.favourites?.anime?.nodes ?? []), ...(favs?.User?.favourites?.manga?.nodes ?? [])].map((node) => node.id));
    for (const type of ["ANIME", "MANGA"]) {
      if (type === "MANGA" && !(user.statistics.manga.meanScore > 0 && user.statistics.manga.count >= 40)) continue;
      const data = await gql(LIST, { userId: user.id, type });
      const entries = new Map();
      for (const list of data.MediaListCollection?.lists ?? []) {
        if (list.isCustomList) continue;
        for (const entry of list.entries) entries.set(entry.media.id, { ...entry, favourite: favourites.has(entry.media.id) });
      }
      record[type.toLowerCase()] = [...entries.values()];
    }
    saved.users[user.id] = record;
    done++;
    fs.writeFileSync(OUT, JSON.stringify(saved));
    console.log(`${done}/${want} ${user.name}: anime ${record.anime?.length ?? 0}, manga ${record.manga?.length ?? 0}`);
  } catch (cause) { console.log(`skip ${user.id}: ${cause.message}`); }
}
console.log("saved", Object.keys(saved.users).length, "members");
