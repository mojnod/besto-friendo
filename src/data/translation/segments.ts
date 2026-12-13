// Keep AniList's original syntax in place. Only prose goes through the provider.
// No placeholders to be reordered, translated or lost by the model.
export type Segment = { text: string; prose: boolean };
const protectedText = /```[\s\S]*?(?:```|(?![\s\S]))|`[^`\n]*`|<(pre|code|script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->|<(?:[^>"']|"[^"]*"|'[^']*')+>|&(?:#\d+|#x[\da-f]+|[a-z]+);|(?:img(?:\d+(?:\.\d+)?%?)?|youtube|webm)\((?:[^()\n]|\([^()\n]*\))*\)|!\[[^\]\n]*\]\([^)\n]*\)|\]\((?:[^()\n]|\([^()\n]*\))*\)|(?:https?:\/\/|www\.)[^\s<>]+|[\w.+-]+@[\w.-]+\.\w+|[@#][\p{L}\p{N}_-]+|(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier})[\u200d\ufe0f]*|^\s*(?:\d+\.|[-+>]+)\s+|[\\*_~!<>\[\]`#|%\r\n]/gimu;
const letters = /\p{L}/u;

export function segments(source: string, names: readonly string[] = []): Segment[] {
  const result: Segment[] = [];
  const keep = (text: string) => {
    if (!text) return;
    const last = result[result.length - 1];
    if (last && !last.prose) last.text += text;
    else result.push({ text, prose: false });
  };
  const known = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length);
  const namesPattern = known.length ? new RegExp("(" + known.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "gu") : null;
  function prose(value: string) {
    const chunks: string[] = [];
    let cursor = 0;
    if (namesPattern) {
      for (const match of value.matchAll(namesPattern)) {
        const end = match.index + match[0].length;
        // Don't split ordinary words around short usernames. CJK names may
        // occur without whitespace, so only require boundaries for Latin text.
        if (/^[A-Za-zÀ-ÖØ-öø-ÿĀ-ſ\d]/u.test(match[0]) && /[A-Za-zÀ-ÖØ-öø-ÿĀ-ſ\d]/u.test(value[match.index - 1] ?? "")) continue;
        if (/[A-Za-zÀ-ÖØ-öø-ÿĀ-ſ\d]$/u.test(match[0]) && /[A-Za-zÀ-ÖØ-öø-ÿĀ-ſ\d]/u.test(value[end] ?? "")) continue;
        chunks.push(value.slice(cursor, match.index), match[0]);
        cursor = end;
      }
    }
    chunks.push(value.slice(cursor));
    chunks.forEach((chunk, i) => {
      if (i % 2 || !letters.test(chunk)) return keep(chunk);
      for (const part of chunk.match(/.{1,700}?(?:[。！？]|[.?]\s+|$)|.{1,700}(?:\s+|$)|.{1,700}/gsu) ?? []) {
        const text = part.trim();
        if (!letters.test(text)) { keep(part); continue; }
        keep(part.slice(0, part.indexOf(text)));
        result.push({ text, prose: true });
        keep(part.slice(part.indexOf(text) + text.length));
      }
    });
  }
  let at = 0;
  for (const match of source.matchAll(protectedText)) {
    prose(source.slice(at, match.index));
    keep(match[0]);
    at = match.index + match[0].length;
  }
  prose(source.slice(at));
  return result;
}

export function enoughText(text: string) {
  const count = text.match(/\p{L}/gu)?.length ?? 0;
  return count >= (/[一-鿿ぁ-ヿ가-힣]/u.test(text) ? 4 : 9);
}

// Translations are untrusted prose, never new markup, mentions or embeds.
export function safeProse(translated: string, original: string) {
  const clean = translated.replace(/[\r\n]+/g, " ").trim();
  if (!clean || /(?:https?:\/\/|www\.|(?:img\d*|youtube|webm)\(|@\w)/i.test(clean)) return original;
  return clean.replace(/^[+\-](?=\s)/, char => String.fromCharCode(char.charCodeAt(0) + 0xfee0)).replace(/&(?=#?\w+;)/g, "＆").replace(/[<>*_~\[\]`\\#|%]/g, char => String.fromCharCode(char.charCodeAt(0) + 0xfee0));
}
