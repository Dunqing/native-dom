import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vitest/config";
import { configureRealmPool, realmPool, realmPoolName } from "./node/realm-pool.js";

export { realmPool } from "./node/realm-pool.js";

type PoolOption = string | { name: string };

interface TestOptions {
  environment?: string;
  pool?: PoolOption;
  projects?: unknown[];
}

// `test.environment` values that name native-dom's environment.
const nativeDomEnvironments = new Set([
  "native-dom",
  "@native-dom/vitest",
  "vitest-environment-native-dom"
]);

interface InlineProject {
  extends?: unknown;
  test?: TestOptions;
}

// `@native-dom/vitest/reset`'s directory: `dist` in the package, `src` when its tests run the
// sources.
const setupDir = dirname(fileURLToPath(import.meta.url));

/**
 * Applies native-dom's settings to a Vitest config: `realmPool()` as the default pool of
 * native-dom projects, and Vite's file access to the reset setup files. It takes no options;
 * V8 flags such as the young-generation size are the user's, set in `test.execArgv`
 * (docs/diagnostics.md, "Performance tuning").
 */
export function nativeDom(): Plugin {
  return {
    name: "native-dom",
    // Vite serves files outside `server.fs.allow` to no one, the module runner included, and
    // `@native-dom/vitest/reset`, which a project with `isolate: false` lists in its setup files,
    // sits wherever the package really is: in pnpm's global virtual store, or a harness's
    // install outside the project. Appended to the resolved list, so Vite's default (the
    // workspace root) or the user's own list still applies.
    configResolved(config) {
      const allow = config.server.fs.allow;
      if (!allow.includes(setupDir)) allow.push(setupDir);
    },
    // realmPool()'s worker defaults wait for Vitest to resolve CLI overrides.
    configureVitest({ project }) {
      if ((project.config.pool as string) === realmPoolName) configureRealmPool(project);
    },
    config(config) {
      // Edited in place: Vitest resolves projects from this object.
      const root = ((config as { test?: TestOptions }).test ??= {});
      addDefaultPool(root);
    }
  };
}

/**
 * Each inline project of the root config, with its `test` options (created if missing) and
 * whether it inherits the root's: `extends` true or unset does; a string names another file.
 */
function* inlineProjects(root: TestOptions): Generator<{ test: TestOptions; inherits: boolean }> {
  for (const project of root.projects ?? []) {
    if (typeof project !== "object" || project === null) continue;
    const inline = project as InlineProject;
    yield {
      test: (inline.test ??= {}),
      inherits: inline.extends === undefined || inline.extends === true
    };
  }
}

/**
 * Sets `realmPool()` as the pool of the root and of each extending inline project that runs
 * on native-dom's environment and sets no pool itself. A pool the
 * config or the CLI names stays. A project that doesn't extend the root doesn't get this
 * plugin, so its workers wouldn't be reused: it keeps Vitest's default.
 */
function addDefaultPool(root: TestOptions): void {
  // An extending project starts from the root options as written.
  const { pool, environment } = root;
  if (pool === undefined && nativeDomEnvironments.has(environment ?? "")) root.pool = realmPool();
  for (const { test, inherits } of inlineProjects(root)) {
    if (!inherits || test.pool !== undefined || pool !== undefined) continue;
    if (nativeDomEnvironments.has(test.environment ?? environment ?? "")) test.pool = realmPool();
  }
}
