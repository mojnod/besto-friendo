import { EMPTY_LIBRARY, contrastIssues, parseLibrary, type ThemeLibrary } from "../design/custom-theme";
import type { ThemeRecord, ThemeRemote } from "./custom-theme-store";
import { readLocal, writeLocal } from "./local-store";

/**
 * Custom themes are kept on this phone only (there is no server to sync them to). The theme store still talks to a
 * "remote" so its revision checks work unchanged; this one is a second copy in local storage.
 */
const NAME = "custom-themes";

export function customThemeRemote(userId: string): ThemeRemote {
  async function read(): Promise<ThemeRecord> {
    const stored = await readLocal<{ definition: unknown; revision: number } | null>(NAME, userId, null);
    if (!stored) return { library: EMPTY_LIBRARY, revision: 0 };
    return { library: parseLibrary(stored.definition) ?? EMPTY_LIBRARY, revision: stored.revision };
  }
  return {
    read,
    async write(library: ThemeLibrary, revision: number) {
      if (library.selection.kind === "custom") {
        const selected = library.themes.find((theme) => theme.id === library.selection.id);
        if (!selected || contrastIssues(selected.tokens, selected.dark).length) throw new Error("Improve the highlighted contrast pairs before applying this theme.");
      }
      const current = await read();
      if (current.revision !== revision) throw new Error("Themes changed in another window. Reopen Theme Studio.");
      const next = { definition: library, revision: revision + 1 };
      await writeLocal(NAME, userId, next);
      return { library, revision: next.revision };
    },
  };
}
