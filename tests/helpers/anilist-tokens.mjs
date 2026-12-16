// Turns parseAniListText's parts into the same flat description used for AniList's own rendering in
// tests/fixtures/anilist-markup.json: words with their styles, new-line markers, and picture/title/rule/list tokens.

const absUrl = (url) => (url || "").startsWith("/") ? `https://anilist.co${url}` : url || "";
const normUrl = (url) => decodeURI(absUrl(url).replace(/%(?!2[0-9A-F]|[3-7][0-9A-F])/gi, "%25")).replace(/%28/gi, "(").replace(/%29/gi, ")").replace(/^http:\/\//i, "https://");
const youtubeId = (url) => {
  const found = /(?:youtu\.be\/|[?&]v=|embed\/|shorts\/)([-_0-9A-Za-z]{10,15})/.exec(url || "");
  return found ? found[1] : null;
};

function builder() {
  const toks = [];
  let nl = true;
  return {
    toks,
    newline() { nl = true; },
    text(value, st) {
      // A word keeps the style of where it starts; a word glued to the one before joins it.
      let glued = !/^[\s ]/.test(value);
      for (const piece of value.split(/([\s ]+)/)) {
        if (!piece) continue;
        if (/^[\s ]+$/.test(piece)) { glued = false; continue; }
        const last = toks[toks.length - 1];
        if (glued && last && last.t === "w" && !nl && last.open) last.text += piece;
        else { toks.push({ t: "w", text: piece, st: { ...st }, nl, open: true }); nl = false; }
        glued = true;
      }
      const last = toks[toks.length - 1];
      if (/[\s ]$/.test(value) && last) last.open = false;
    },
    breakWord() { const last = toks[toks.length - 1]; if (last) last.open = false; },
    push(tok, st) { toks.push({ ...tok, st: { ...st }, nl }); nl = false; this.breakWord(); },
  };
}

/** @param inlineSpoiler (parts, index) => whether a spoiler sits inside its line. */
export function ourTokens(parts, inlineSpoiler) {
  const b = builder();
  const flags = (part, st) => {
    const s = { ...st };
    if (part.bold) s.b = true;
    if (part.italic) s.i = true;
    if (part.strike) s.s = true;
    if (part.underline) s.u = true;
    if (part.code) s.c = true;
    if (part.heading) s.h = part.headingLevel || 3;
    return s;
  };
  const walk = (list, st) => list.forEach((part, index) => {
    switch (part.kind) {
      case "text":
        if (/^\s*•\s+$/.test(part.text) || /^\s*\d+\. $/.test(part.text)) { b.push({ t: "li" }, st); break; }
        b.text(part.text.replace(/\n/g, " "), flags(part, st));
        break;
      case "link": b.text(part.text, { ...flags(part, st), a: normUrl(part.url) }); break;
      case "media": b.push({ t: "media", url: `${part.type}/${part.id}` }, st); break;
      case "image": b.push({ t: "img", url: normUrl(part.url), w: part.widthPercent !== undefined ? `${part.widthPercent}%` : part.width != null ? String(part.width) : "", hgt: part.height ? String(part.height) : "", link: part.link ? normUrl(part.link) : undefined }, st); break;
      case "video": { const id = youtubeId(part.url); b.push({ t: "video", url: id ? `yt:${id}` : normUrl(part.url) }, st); break; }
      case "break": b.newline(); b.breakWord(); break;
      case "rule": b.newline(); b.push({ t: "hr" }, st); b.newline(); break;
      case "code": b.newline(); part.text.split("\n").forEach((line, i) => { if (i) b.newline(); b.text(line, { ...st, pre: true }); b.breakWord(); }); b.newline(); break;
      case "quote": b.newline(); walk(part.parts, { ...st, q: (st.q || 0) + 1 }); b.newline(); b.breakWord(); break;
      case "center": b.newline(); walk(part.parts, { ...st, al: "c" }); b.newline(); b.breakWord(); break;
      case "right": b.newline(); walk(part.parts, { ...st, al: "r" }); b.newline(); b.breakWord(); break;
      case "spoiler": {
        const s = { ...st, sp: (st.sp || 0) + 1 };
        if (part.label) s.spl = part.label; else delete s.spl;
        const inline = inlineSpoiler(list, index);
        if (!inline) { b.newline(); b.breakWord(); }
        walk(part.parts, s);
        if (!inline) { b.newline(); b.breakWord(); }
        break;
      }
    }
  });
  walk(parts, {});
  return compact(b.toks);
}

/** Drops empty fields so two descriptions compare equal when they show the same thing. */
export function compact(toks) {
  for (let i = 1; i < toks.length; i++) if (toks[i - 1].t === "li") toks[i].nl = false;
  return toks.map((tok) => {
    const out = { ...tok };
    for (const key of ["url", "link"]) if (out[key]) out[key] = normUrl(out[key]);
    if (out.st) {
      if (out.st.a) out.st.a = normUrl(out.st.a);
      // A picture's look is its picture: text styles around it, and the link it already carries, change nothing.
      if (out.t === "img") {
        for (const key of ["b", "i", "s", "u", "c", "h"]) delete out.st[key];
        if (out.st.a && out.st.a === out.link) delete out.st.a;
      }
      for (const key of Object.keys(out.st)) if (!out.st[key]) delete out.st[key];
      if (!Object.keys(out.st).length) delete out.st;
    }
    if (out.w && /%$/.test(out.w) && parseFloat(out.w) > 100) out.w = "100%";
    for (const key of Object.keys(out)) if (out[key] === undefined || out[key] === false || out[key] === "") delete out[key];
    delete out.open;
    delete out.mixed;
    return out;
  });
}
