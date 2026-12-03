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

/** The adapter entry modules in `modules`, with the variable that turns each one's cleanup off. */
function adapterModules(modules: ReadonlyMap<string, ModuleNode>): [ModuleNode, string][] {
  const found: [ModuleNode, string][] = [];
  for (const [id, node] of modules) {
    // Match the id first: a `vi.mock` module's exports throw on a name the mock doesn't define.
    const adapter = adapters.find(([path]) => path.test(id));
    if (adapter && !pureEntry.test(id)) found.push([node, adapter[1]]);
  }
  return found;
}

// The module graph of a reused worker holds every module its files loaded, thousands on a
// large suite, and it only grows: Vitest invalidates a module in place rather than removing
// it. So the adapter entries are looked up again only when the graph's size changed, and
// their exports are read at each call, since an invalidated module gets new ones.
let scanned: ReadonlyMap<string, ModuleNode> | undefined;
let scannedSize = -1;
let scannedAdapters: [ModuleNode, string][] = [];

/** The `cleanup` functions of the adapter entry modules in `modules` that have been evaluated. */
export function loadedCleanups(
  modules: ReadonlyMap<string, ModuleNode> | undefined,
  env: Record<string, string | undefined> = process.env
): Set<() => unknown> {
  const cleanups = new Set<() => unknown>();
  if (!modules) return cleanups;
  if (modules !== scanned || modules.size !== scannedSize) {
    scanned = modules;
    scannedSize = modules.size;
    scannedAdapters = adapterModules(modules);
  }
  for (const [node, skip] of scannedAdapters) {
    if (env[skip]) continue;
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
