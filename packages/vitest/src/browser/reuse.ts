// The first setup file of a nativeDomBrowser() project that reuses workers
// (`nativeDom({ reuseWorkers: true })`). It makes this package's modules (`vitest/browser`'s
// context, the locators, commands and runner state, and the setup files after this one: the
// window reset, setup.js, the Testing Library cleanup) evaluate again for every file, as the rest
// of the project's modules do.
//
// TODO(vitest): link the upstream issue once it is filed.
// Before each file a reused worker resets the module runner's modules, but Vitest 5.1's
// resetModules skips ids matching /\/vitest\/dist\//, meant for Vitest's own dist, and that also
// matches .../@native-dom/vitest/dist/. These modules would keep the first file's instances while
// @vitest/browser's locators and expect.element are evaluated again: a locator from the first
// file's Locator class then fails the next file's `instanceof` checks, and the reset and cleanup
// setup files register their hooks for the first file only.
import { dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** A module runner node, as Vitest's resetModules sees it. */
export interface RunnerModule {
  file?: string | null;
  promise?: unknown;
  exports?: unknown;
  evaluated?: boolean;
  importers?: Set<string>;
}

/**
 * Resets the nodes of `modules` whose file is in `dir`, apart from `self`, the way Vitest's
 * resetModules does: the runner evaluates them again, from the code it already fetched.
 * Returns how many it reset.
 */
export function resetOwnModules(
  modules: ReadonlyMap<string, RunnerModule> | undefined,
  dir: string,
  self: string
): number {
  if (!modules) return 0;
  const prefix = dir.endsWith(sep) ? dir : dir + sep;
  let reset = 0;
  for (const [id, node] of modules) {
    const file = node.file ?? id;
    if (file === self || !file.startsWith(prefix)) continue;
    node.promise = undefined;
    node.exports = undefined;
    node.evaluated = false;
    node.importers?.clear();
    reset++;
  }
  return reset;
}

const self = fileURLToPath(import.meta.url);
resetOwnModules(
  (
    globalThis as {
      __vitest_worker__?: { evaluatedModules?: { idToModuleMap?: Map<string, RunnerModule> } };
    }
  ).__vitest_worker__?.evaluatedModules?.idToModuleMap,
  // The package's dist (or src, in its own tests): the parent of this module's directory.
  dirname(dirname(self)),
  self
);
