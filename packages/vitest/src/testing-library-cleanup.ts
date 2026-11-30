// A setup file for `nativeDom({ reuseWorkers: true })`, listed last. Testing Library's adapters
// register `afterEach(cleanup)` when their module loads, and only with Vitest's globals on. A
// reused worker loads an adapter once, for the first file that imports it, so later files
// would never unmount what they render. This registers the cleanup again for every file.
//
// It calls the `cleanup` of the adapter modules the file itself loaded, found in the worker's
// module graph, rather than importing the adapters: an import from this package resolves
// from where the package is installed, which can be a different copy or build (Preact and
// Solid ship separate `import` and `require` builds) from the one the test file got.
import { afterEach } from "vitest";

/** Each adapter's entry modules and the variable that turns its auto cleanup off. */
const adapters: readonly [RegExp, string][] = [
  [/\/node_modules\/@testing-library\/react\//, "RTL_SKIP_AUTO_CLEANUP"],
  [/\/node_modules\/@testing-library\/vue\//, "VTL_SKIP_AUTO_CLEANUP"],
  [/\/node_modules\/@testing-library\/svelte\//, "STL_SKIP_AUTO_CLEANUP"],
  [/\/node_modules\/@testing-library\/preact\//, "PTL_SKIP_AUTO_CLEANUP"],
  [/\/node_modules\/@solidjs\/testing-library\//, "STL_SKIP_AUTO_CLEANUP"]
];

// The `pure` entries are how a test opts out of the auto cleanup.
const pureEntry = /(^|[/.])pure(\.esm)?\.[cm]?js$/;

interface ModuleNode {
  exports?: { cleanup?: unknown };
}

interface WorkerState {
  evaluatedModules?: { idToModuleMap?: Map<string, ModuleNode> };
}

/** The `cleanup` functions of the adapter entry modules in `modules` that have been evaluated. */
export function loadedCleanups(
  modules: ReadonlyMap<string, ModuleNode> | undefined,
  env: Record<string, string | undefined> = process.env
): Set<() => unknown> {
  const cleanups = new Set<() => unknown>();
  if (!modules) return cleanups;
  for (const [id, node] of modules) {
    // Match the id first: a `vi.mock` module's exports throw on a name the mock doesn't define.
    const adapter = adapters.find(([path]) => path.test(id));
    if (!adapter || env[adapter[1]] || pureEntry.test(id)) continue;
    let cleanup: unknown;
    try {
      cleanup = node.exports?.cleanup;
    } catch {
      continue;
    }
    if (typeof cleanup === "function") cleanups.add(cleanup as () => unknown);
  }
  return cleanups;
}

if (typeof (globalThis as { afterEach?: unknown }).afterEach === "function") {
  afterEach(async () => {
    const state = (globalThis as { __vitest_worker__?: WorkerState }).__vitest_worker__;
    for (const cleanup of loadedCleanups(state?.evaluatedModules?.idToModuleMap)) await cleanup();
  });
}
