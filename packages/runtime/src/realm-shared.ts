/**
 * In realm mode (@native-dom/vitest's vmThreads, vmForks and realmPool pools) each test
 * file's vm context runs the runtime again; the worker gives every realm one cache, under this
 * symbol on the realm's global, for data that comes out the same in each realm (vitest's
 * node/realm.ts). The symbol is there only while the runtime script runs, so it is read here,
 * at the top level. docs/design/realm-mode.md, "Per-file setup".
 */
const realmSharedData = (globalThis as Record<symbol, unknown>)[
  Symbol.for("native-dom.realm-shared-data")
] as { data<T>(key: string, compute: () => T): T } | undefined;

/**
 * `compute()`, or in a realm the value the worker's first realm computed for `key`. The
 * value must be JSON: the worker keeps a copy made in its own realm, so the cache holds no
 * realm's objects, and every realm gets that copy, so callers must not mutate or expose it.
 */
export function realmSharedValue<T>(key: string, compute: () => T): T {
  return realmSharedData === undefined ? compute() : realmSharedData.data(key, compute);
}
