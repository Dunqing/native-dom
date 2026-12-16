import { realpathSync } from "node:fs";
import { basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vitest/config";
import type { TestProject } from "vitest/node";
import {
  configureRealmPool,
  explicitIsolateOff,
  realmPool,
  realmPoolName
} from "./node/realm-pool.js";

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
    configureVitest({ project, vitest }) {
      // Every project's pool first: configureRealmPool() limits workers only when every project
      // in a sequence group is a realmPool() one, and hooks run project by project.
      for (const other of vitest.projects) if (explicitIsolateOff(other)) leaveDefaultPool(other);
      if ((project.config.pool as string) !== realmPoolName) return;
      if (explicitIsolateOff(project)) warnOnce("realm", realmIsolateWarning);
      configureRealmPool(project);
    },
    config(config) {
      // Edited in place: Vitest resolves projects from this object.
      const root = ((config as { test?: TestOptions }).test ??= {});
      addDefaultPool(root);
    }
  };
}

/**
 * Sets `realmPool()` as the pool of the root and of each extending inline project that runs
 * on native-dom's environment and sets no pool itself. A pool the
 * config or the CLI names stays. A project that doesn't extend the root doesn't get this
 * plugin, so its workers wouldn't be reused: it keeps Vitest's default. A project whose user
 * turns isolate off gets Vitest's default back once the CLI is resolved (leaveDefaultPool()).
 */
function addDefaultPool(root: TestOptions): void {
  // An extending project starts from the root options as written.
  const { pool, environment } = root;
  if (pool === undefined && nativeDomEnvironments.has(environment ?? "")) root.pool = defaultPool();
  for (const project of root.projects ?? []) {
    if (typeof project !== "object" || project === null) continue;
    const inline = project as InlineProject;
    const test = (inline.test ??= {});
    // `extends` true or unset inherits the root's options; a string names another file.
    if (inline.extends !== undefined && inline.extends !== true) continue;
    if (test.pool !== undefined || pool !== undefined) continue;
    if (nativeDomEnvironments.has(test.environment ?? environment ?? "")) test.pool = defaultPool();
  }
}

// The createPoolWorker functions of the realmPool() instances this plugin chose. Vitest's config
// merge copies a pool object's properties into a new object, but keeps a function as is, and
// keeps the user's own realmPool()'s function when it overrides the default.
const defaultPools = new WeakSet<object>();

function defaultPool(): ReturnType<typeof realmPool> {
  const pool = realmPool();
  defaultPools.add(pool.createPoolWorker);
  return pool;
}

/**
 * Gives a project whose user turned isolate off Vitest's default pool in place of the
 * realmPool() this plugin chose, and reports whether it did. realmPool() still runs each file
 * in a fresh realm, so it would keep the per-file setup cost that `isolate: false` turns off.
 * t694 (results/t694-research.md on coord/perf-2, monitor-native-dom c0d90cd, native-dom
 * 9624deb, 3 workers, median of 3 rounds) measured wall time against happy-dom with
 * `isolate: false`: realmPool 1.77x / 1.12x / 1.06x on React Query / Solid Query / Radix UI,
 * native-dom on Vitest's forks pool with `isolate: false` 0.94x / 1.03x / 0.95x, every test
 * passing. See docs/design/realm-mode.md "isolate: false".
 */
function leaveDefaultPool(project: TestProject): boolean {
  const config = project.config as TestProject["config"] & {
    poolRunner?: { createPoolWorker?: object };
  };
  const worker = config.poolRunner?.createPoolWorker;
  if (worker === undefined || !defaultPools.has(worker)) return false;
  // Vitest's default when nothing names a pool.
  config.pool = "forks";
  config.poolRunner = undefined;
  // Files now share a window: without the reset, one file's DOM reaches the next.
  if (!config.setupFiles.some(isReset)) warnOnce("reset", resetWarning);
  return true;
}

function isReset(file: string): boolean {
  try {
    return realpathSync(dirname(file)) === setupDir && basename(file).startsWith("reset.");
  } catch {
    return false;
  }
}

const realmIsolateWarning =
  'realmPool() runs each test file in a fresh realm, so `isolate: false` doesn\'t share one between files. For files that share modules and a window, use `pool: "forks"` with `isolate: false` and `@native-dom/vitest/reset`.';

const resetWarning =
  'With `isolate: false` and no pool, nativeDom() leaves Vitest\'s "forks" pool, where files in a worker share one window. List "@native-dom/vitest/reset" first in `setupFiles` to empty the document between files.';

const warned = new Set<string>();

// Once per process: each project's configureVitest hook can get here.
function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return;
  warned.add(key);
  process.emitWarning(message, { code: "NATIVE_DOM_REALM_ISOLATE" });
}
