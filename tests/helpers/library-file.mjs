/** An in-memory stand-in for the member library files. Saves land at once; `removed` counts folder deletions. */
export function memoryLibraryFiles(initial = {}) {
  const store = new Map(Object.entries(initial).map(([id, rows]) => [id, JSON.parse(JSON.stringify(rows))]));
  const state = { removed: 0, saves: 0 };
  return {
    store,
    state,
    readLibraryFile: async (userId) => (store.has(userId) ? JSON.parse(JSON.stringify(store.get(userId))) : null),
    saveLibraryFile: (userId, rows, saved) => { state.saves++; store.set(userId, JSON.parse(JSON.stringify(rows))); saved?.(); },
    removeLibraryFiles: () => { state.removed++; store.clear(); },
  };
}
