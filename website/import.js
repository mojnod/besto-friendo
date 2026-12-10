const ANILIST_WEB_CLIENT_ID = "59647";
const ANILIST_API = "https://graphql.anilist.co";
const STATUS_MAP = {
  completed: "COMPLETED", watching: "CURRENT", reading: "CURRENT", current: "CURRENT",
  planned: "PLANNING", plan_to_watch: "PLANNING", plan_to_read: "PLANNING", planning: "PLANNING",
  on_hold: "PAUSED", paused: "PAUSED", dropped: "DROPPED", rewatching: "REPEATING", rereading: "REPEATING", repeating: "REPEATING",
};
const MANGA_TYPE = /^(manga|light\s*novel|novel|one-?shot|doujinshi|manhwa|manhua)$/i;

let rawCsv = "";
let parsedEntries = [];
let accessToken = "";
let viewer = null;
let abortCtrl = null;

const $ = (id) => document.getElementById(id);

function escapeHtml(value) {
  return String(value).replace(/[<>&"]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[ch]));
}

function parseCsv(input) {
  const text = input.replace(/^\uFEFF/, "");
  const rows = []; let row = []; let cell = ""; let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false; }
      else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = []; cell = "";
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

function parseDate(raw) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((raw || "").trim());
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

function parseZenbu(csv) {
  const rows = parseCsv(csv);
  if (rows.length < 2) throw new Error("CSV has no data rows.");
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name) => headers.indexOf(name);
  const malIdx = col("mal_id");
  if (malIdx < 0) throw new Error('Missing "mal_id" column. Make sure you exported a Zenbu CSV.');
  const titleIdx = col("title"), engIdx = col("title_english"), typeIdx = col("type"), statusIdx = col("status");
  const scoreIdx = col("score"), watchedIdx = col("watched_episodes") >= 0 ? col("watched_episodes") : col("read_chapters");
  const favIdx = col("favorite"), startIdx = col("started_at"), compIdx = col("completed_at"), repIdx = col("completed_rewatches");
  const byKey = new Map();
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const malId = Number((r[malIdx] || "").trim());
    if (!Number.isInteger(malId) || malId <= 0) continue;
    const mediaType = MANGA_TYPE.test((r[typeIdx] || "").trim()) ? "MANGA" : "ANIME";
    const status = STATUS_MAP[(r[statusIdx] || "").trim().toLowerCase()] || "PLANNING";
    const rawScore = (r[scoreIdx] || "").trim();
    const nScore = rawScore === "" ? NaN : Number(rawScore);
    const score = Number.isFinite(nScore) && nScore > 0 ? Math.min(10, nScore) : null;
    const scoreRaw = score != null ? Math.max(1, Math.min(100, Math.round(score * 10))) : null;
    const nProg = (r[watchedIdx] || "").trim() === "" ? NaN : Number(r[watchedIdx]);
    const progress = Number.isInteger(nProg) && nProg >= 0 ? nProg : null;
    const nRep = (r[repIdx] || "").trim() === "" ? NaN : Number(r[repIdx]);
    const repeat = Number.isInteger(nRep) && nRep > 0 ? nRep : null;
    byKey.set(mediaType + ":" + malId, {
      malId,
      title: (r[engIdx] || "").trim() || (r[titleIdx] || "").trim() || ("MAL #" + malId),
      mediaType, status, score, scoreRaw, progress, repeat,
      favorite: (r[favIdx] || "").trim().toLowerCase() === "true",
      startedAt: parseDate(r[startIdx]),
      completedAt: parseDate(r[compIdx]),
    });
  }
  return [...byKey.values()];
}

function updateReady() {
  $("import-btn").disabled = !(parsedEntries.length > 0 && accessToken && viewer && !abortCtrl);
}

function handleCsvText(text, filename) {
  rawCsv = text;
  $("parse-error").classList.add("hidden");
  try {
    parsedEntries = parseZenbu(text);
    if (!parsedEntries.length) throw new Error("No valid rows found in that CSV.");
    if (filename) $("dropzone-title").textContent = "Loaded: " + filename;
    const rated = parsedEntries.filter((e) => e.score != null).length;
    const decimals = parsedEntries.filter((e) => e.score != null && !Number.isInteger(e.score)).length;
    const favs = parsedEntries.filter((e) => e.favorite).length;
    $("stats-row").innerHTML = [
      parsedEntries.length + " titles",
      rated + " rated (" + decimals + " decimals)",
      favs + " favourites",
    ].map((s) => '<span class="stat-pill">' + escapeHtml(s) + "</span>").join("");
    $("preview-body").innerHTML = parsedEntries.slice(0, 6).map((e) => {
      const scoreLabel = e.score != null ? (e.score + " &rarr; " + (e.scoreRaw / 10).toFixed(1)) : "&mdash;";
      return "<tr><td>" + escapeHtml(e.title) +
        "</td><td>" + escapeHtml(e.status.toLowerCase()) +
        '</td><td class="num">' + scoreLabel +
        '</td><td class="num">' + (e.progress ?? "&mdash;") + "</td></tr>";
    }).join("");
    $("preview-box").classList.remove("hidden");
  } catch (err) {
    parsedEntries = [];
    $("preview-box").classList.add("hidden");
    $("parse-error").textContent = err.message || "Could not parse CSV.";
    $("parse-error").classList.remove("hidden");
  }
  updateReady();
}

function sleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
  });
}

async function aniListGql(query, variables, token, signal) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(ANILIST_API, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify({ query, variables }),
      signal,
    });
    if (res.status === 429 && attempt === 0) {
      const waitSec = Number(res.headers.get("Retry-After")) || 60;
      $("progress-text").textContent = "AniList rate limit reached — waiting " + waitSec + "s…";
      await sleep(waitSec * 1000, signal);
      continue;
    }
    const json = await res.json();
    if (!res.ok || (json.errors && !json.data)) {
      throw new Error(json.errors?.[0]?.message || ("AniList error (HTTP " + res.status + ")"));
    }
    return json.data;
  }
  throw new Error("AniList rate limit exceeded.");
}

async function verifyToken(token) {
  $("auth-error").classList.add("hidden");
  $("auth-status").classList.add("hidden");
  if (!token) return;
  try {
    const data = await aniListGql("query { Viewer { id name } }", {}, token);
    if (!data?.Viewer?.id) throw new Error("Token did not match an AniList account.");
    accessToken = token;
    viewer = data.Viewer;
    $("auth-status").textContent = "Connected as " + viewer.name + " (AniList #" + viewer.id + ")";
    $("auth-status").classList.remove("hidden");
  } catch (err) {
    accessToken = "";
    viewer = null;
    $("auth-error").textContent = err.message || "Could not verify token.";
    $("auth-error").classList.remove("hidden");
  }
  updateReady();
}

function fuzzyArg(d) { return "{ year: " + d.year + ", month: " + d.month + ", day: " + d.day + " }"; }

function saveField(alias, mediaId, e) {
  const args = ["mediaId: " + mediaId, "status: " + e.status];
  if (e.scoreRaw != null) args.push("scoreRaw: " + e.scoreRaw);
  if (e.progress != null && (e.progress > 0 || e.status !== "COMPLETED")) args.push("progress: " + e.progress);
  if (e.repeat != null && e.repeat > 0) args.push("repeat: " + e.repeat);
  if (e.startedAt) args.push("startedAt: " + fuzzyArg(e.startedAt));
  if (e.completedAt) args.push("completedAt: " + fuzzyArg(e.completedAt));
  return alias + ": SaveMediaListEntry(" + args.join(", ") + ") { id }";
}

async function runImport() {
  if (!parsedEntries.length || !accessToken || !viewer) return;
  abortCtrl = new AbortController();
  const { signal } = abortCtrl;
  const overwrite = $("opt-overwrite").checked;
  const importFavs = $("opt-favorites").checked;
  $("import-btn").disabled = true;
  $("cancel-btn").classList.remove("hidden");
  $("progress-wrap").classList.remove("hidden");
  $("result-box").classList.add("hidden");
  const setProg = (pct, msg) => {
    $("progress-fill").style.width = Math.round(pct * 100) + "%";
    $("progress-text").textContent = msg;
  };

  try {
    setProg(0.05, "Reading your existing AniList library & favourites…");
    const existingIds = new Set();
    const existingFavs = new Set();
    if (!overwrite || importFavs) {
      const lib = await aniListGql(
        `query ($userId: Int) {
          anime: MediaListCollection(userId: $userId, type: ANIME, perChunk: 500, chunk: 1) { lists { entries { mediaId } } }
          manga: MediaListCollection(userId: $userId, type: MANGA, perChunk: 500, chunk: 1) { lists { entries { mediaId } } }
          User(id: $userId) { favourites { anime(perPage: 50) { nodes { id } } manga(perPage: 50) { nodes { id } } } }
        }`,
        { userId: viewer.id }, accessToken, signal
      );
      for (const col of [lib.anime, lib.manga]) for (const l of col?.lists || []) for (const e of l?.entries || []) existingIds.add(e.mediaId);
      for (const n of [...(lib.User?.favourites?.anime?.nodes || []), ...(lib.User?.favourites?.manga?.nodes || [])]) existingFavs.add(n.id);
    }

    setProg(0.12, "Matching MAL IDs on AniList…");
    const resolveType = async (type) => {
      const ids = parsedEntries.filter((e) => e.mediaType === type).map((e) => e.malId);
      const map = new Map();
      for (let i = 0; i < ids.length; i += 50) {
        if (signal.aborted) break;
        const data = await aniListGql(
          "query ($ids: [Int], $type: MediaType) { Page(page: 1, perPage: 50) { media(idMal_in: $ids, type: $type) { id idMal } } }",
          { ids: ids.slice(i, i + 50), type }, null, signal
        );
        for (const m of data.Page?.media || []) if (m?.id && m.idMal) map.set(m.idMal, m.id);
      }
      return map;
    };
    const [animeMap, mangaMap] = await Promise.all([resolveType("ANIME"), resolveType("MANGA")]);

    const matched = [], unmatched = [];
    let skipped = 0;
    for (const e of parsedEntries) {
      const mediaId = (e.mediaType === "MANGA" ? mangaMap : animeMap).get(e.malId);
      if (!mediaId) { unmatched.push(e); continue; }
      if (!overwrite && existingIds.has(mediaId)) { skipped++; continue; }
      matched.push({ mediaId, entry: e });
    }

    let imported = 0, failed = 0, favsAdded = 0;
    const toFav = [];
    for (let i = 0; i < matched.length; i += 8) {
      if (signal.aborted) break;
      if (i > 0) await sleep(2200, signal);
      if (signal.aborted) break;
      const batch = matched.slice(i, i + 8);
      setProg(0.15 + 0.75 * (i / Math.max(1, matched.length)), "Importing " + Math.min(matched.length, i + batch.length) + " of " + matched.length + "…");
      try {
        await aniListGql("mutation { " + batch.map((b, idx) => saveField("e" + idx, b.mediaId, b.entry)).join(" ") + " }", {}, accessToken, signal);
        imported += batch.length;
        for (const b of batch) if (importFavs && b.entry.favorite && !existingFavs.has(b.mediaId)) toFav.push(b);
      } catch {
        if (signal.aborted) break;
        for (const b of batch) {
          if (signal.aborted) break;
          try {
            await aniListGql("mutation { " + saveField("e0", b.mediaId, b.entry) + " }", {}, accessToken, signal);
            imported++;
            if (importFavs && b.entry.favorite && !existingFavs.has(b.mediaId)) toFav.push(b);
          } catch { failed++; }
        }
      }
    }

    if (importFavs && toFav.length && !signal.aborted) {
      for (let i = 0; i < toFav.length; i += 8) {
        if (signal.aborted) break;
        await sleep(2200, signal);
        const batch = toFav.slice(i, i + 8);
        setProg(0.92, "Adding favourites (" + Math.min(toFav.length, i + batch.length) + " / " + toFav.length + ")…");
        try {
          const fields = batch.map((b, idx) => "f" + idx + ": ToggleFavourite(" + (b.entry.mediaType === "MANGA" ? "mangaId: " : "animeId: ") + b.mediaId + ") { anime { pageInfo { total } } }");
          await aniListGql("mutation { " + fields.join(" ") + " }", {}, accessToken, signal);
          favsAdded += batch.length;
        } catch {}
      }
    }

    setProg(1, signal.aborted ? "Import cancelled." : "Import complete!");
    $("result-box").innerHTML =
      '<p class="ok-msg">' + (signal.aborted ? "Cancelled — partial progress saved." : "Done!") + "</p>" +
      "<p>Imported: <strong>" + imported + "</strong> &middot; Skipped: <strong>" + skipped + "</strong> &middot; Favourites added: <strong>" + favsAdded + "</strong> &middot; Unmatched: <strong>" + unmatched.length + "</strong> &middot; Failed: <strong>" + failed + "</strong></p>" +
      '<p>Tip: to display decimal scores on anilist.co, set your Scoring System to <strong>10-Point Decimal</strong> or <strong>100-Point</strong> in <a href="https://anilist.co/settings/lists">AniList List Settings</a>.</p>';
    $("result-box").classList.remove("hidden");
  } catch (err) {
    if (!signal.aborted) {
      $("result-box").innerHTML = '<p class="error-msg">' + escapeHtml(err.message || "Import failed.") + "</p>";
      $("result-box").classList.remove("hidden");
    }
  } finally {
    abortCtrl = null;
    $("cancel-btn").classList.add("hidden");
    updateReady();
  }
}

const dz = $("dropzone"), fi = $("csv-file");
fi.addEventListener("change", () => {
  const file = fi.files?.[0];
  if (file) file.text().then((text) => handleCsvText(text, file.name));
});
dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("drag"); });
dz.addEventListener("dragleave", () => dz.classList.remove("drag"));
dz.addEventListener("drop", (e) => {
  e.preventDefault(); dz.classList.remove("drag");
  const file = e.dataTransfer?.files?.[0];
  if (file) file.text().then((text) => handleCsvText(text, file.name));
});
$("copy-csv-btn").addEventListener("click", async () => {
  if (!rawCsv) return;
  await navigator.clipboard.writeText(rawCsv);
  $("copy-csv-btn").textContent = "Copied! Paste in Besto Friendo → Settings → Import from Zenbu";
  setTimeout(() => { $("copy-csv-btn").textContent = "Copy CSV for Besto Friendo app"; }, 3000);
});
$("verify-btn").addEventListener("click", () => void verifyToken($("token-input").value.trim()));
$("import-btn").addEventListener("click", () => void runImport());
$("cancel-btn").addEventListener("click", () => abortCtrl?.abort());

if (ANILIST_WEB_CLIENT_ID) {
  $("oauth-row").classList.remove("hidden");
  $("oauth-btn").addEventListener("click", () => {
    try {
      if (rawCsv) sessionStorage.setItem("besto_import_csv", rawCsv);
    } catch {}
    location.href = "https://anilist.co/api/v2/oauth/authorize?client_id=" + encodeURIComponent(ANILIST_WEB_CLIENT_ID) + "&response_type=token";
  });
}

try {
  const savedCsv = sessionStorage.getItem("besto_import_csv");
  if (savedCsv) {
    sessionStorage.removeItem("besto_import_csv");
    handleCsvText(savedCsv, "Restored CSV");
  }
} catch {}

const hashToken = new URLSearchParams(location.hash.replace(/^#/, "")).get("access_token");
if (hashToken) {
  history.replaceState(null, "", location.pathname + location.search);
  $("token-input").value = hashToken;
  void verifyToken(hashToken);
}

const menuBtn = document.querySelector(".menu-button"), nav = document.getElementById("site-nav");
if (menuBtn && nav) menuBtn.addEventListener("click", () => {
  const open = nav.classList.toggle("open");
  menuBtn.setAttribute("aria-expanded", String(open));
});
