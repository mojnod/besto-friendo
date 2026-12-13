import type { Trie } from "opencc-js";

// OpenCC's longer phrase rules take precedence over individual characters.
// Yield between chunks so building the Traditional dictionary doesn't stall a feed swipe.
async function build(traditional: boolean) {
  const { Trie, Locale } = await import("opencc-js");
  const trie = new Trie();
  const dictionaries = traditional ? Locale.from.cn[0] : Locale.to.cn[0];
  for (const dict of [...dictionaries].reverse()) {
    if (typeof dict !== "string") { trie.loadDict(dict); continue; }
    for (let start = 0; start < dict.length;) {
      const split = dict.indexOf("|", start + 6000);
      if (split === -1) { trie.loadDict(dict.slice(start)); break; }
      trie.loadDict(dict.slice(start, split));
      start = split + 1;
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  }
  return trie;
}

let simplified: Promise<Trie> | undefined;
let traditional: Promise<Trie> | undefined;
export async function convertChinese(text: string, target: string) {
  if (!/[㐀-鿿]/u.test(text)) return text;
  const trie = target === "zh-Hant" ? (traditional ??= build(true)) : (simplified ??= build(false));
  return (await trie).convert(text);
}
