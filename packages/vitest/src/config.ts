import { realpathSync } from "node:fs";
import { basename, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vitest/config";
import type { TestProject, TestSpecification, Vitest } from "vitest/node";
import {
  configureRealmPool,
  explicitIsolateOff,
  implicitPool,
  realmPool,
  realmPoolName,
  warningsOption
} from "./node/realm-pool.js";
import { vmMemoryLimitOption } from "./node/realm-gc.js";
import { realmWarningsOffOption } from "./node/realm-leak-warning.js";

export { realmPool, type RealmPoolOptions } from "./node/realm-pool.js";

export interface NativeDomOptions {
  /**
   * Turns off native-dom's realm warnings: NATIVE_DOM_REALM_LEAK, NATIVE_DOM_REALM_LEFTOVER,
   * NATIVE_DOM_REALM_ENVIRONMENT and NATIVE_DOM_REALM_DOCBLOCK, in realmPool() and in Vitest's
   * vmThreads and vmForks pools. To turn off one of them, use
   * `NODE_OPTIONS=--disable-warning=<code>`.
   */
  suppressRealmWarnings?: boolean;
}

type PoolOption = string | { name: string };

interface TestOptions {
  environment?: string;
  environmentOptions?: Record<string, unknown>;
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
 * Applies native-dom's settings to a Vitest config: `environment: "native-dom"` when the config
 * names no environment, `realmPool()` as the default pool of native-dom projects, and Vite's
 * file access to the reset setup files. V8 flags such as the young-generation size are the
 * user's, set in `test.execArgv` (docs/diagnostics.md, "Performance tuning").
 */
export function nativeDom(options: NativeDomOptions = {}): Plugin {
  const quiet = warningsOption("nativeDom", options);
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
    // realmPool()'s worker defaults wait for Vitest to resolve CLI overrides. Another plugin's
    // configureVitest hook can then replace a project's pool, as @cloudflare/vitest-plugin does.
    // This hook records each pool before the hooks of the plugins listed after nativeDom(),
    // which include a project's own plugins after the root's, and acts once every hook has run.
    async configureVitest({ project, vitest }) {
      configuredPools.set(project, poolOf(project));
      // Vitest 5.1.2 calls every project's configureVitest hooks in one synchronous pass
      // (Vitest._attachProjectServers) and then awaits them, so the other plugins' hooks have
      // set their pools once this resumes.
      await Promise.resolve();
      for (const other of vitest.projects) leaveDefaultEnvironment(other);
      // Every project's pool first: configureRealmPool() limits workers only when every project
      // in a sequence group is a realmPool() one, and hooks run project by project.
      for (const other of vitest.projects) if (explicitIsolateOff(other)) leaveDefaultPool(other);
      markVmMemoryLimit(project, vitest);
      if (quiet) markWarningsOff(project);
      if ((project.config.pool as string) !== realmPoolName) {
        if (!quiet && docblockOnly(project)) watchDocblocks(vitest, project);
        return;
      }
      if (explicitIsolateOff(project)) warnOnce("realm", realmIsolateWarning, isolateCode);
      configureRealmPool(project);
    },
    config(config) {
      // Edited in place: Vitest resolves projects from this object.
      const root = ((config as { test?: TestOptions }).test ??= {});
      if (root.environment === undefined && !projectEnvironments(root.projects))
        addDefaultEnvironment(root);
      addDefaultPool(root, quiet);
    }
  };
}

/**
 * Tells the workers of a Vitest vm-pool project that the user set `vmMemoryLimit` (Vitest reads
 * it from the root config), so they leave out realm-gc's memory hints: Vitest then replaces a
 * worker once its used heap reaches the limit, which the hints would otherwise keep it under.
 * Vitest doesn't send the limit to its workers. A file with docblock environment options gets
 * those in place of the config's, and with them the hints.
 */
function markVmMemoryLimit(project: TestProject, vitest: Vitest): void {
  const pool = project.config.pool as string;
  // Vitest treats a falsy limit as unset and falls back to its default (getWorkerMemoryLimit).
  if ((pool !== "vmThreads" && pool !== "vmForks") || !vitest.config.vmMemoryLimit) return;
  const options = (project.config.environmentOptions ??= {}) as Record<string, unknown>;
  options[vmMemoryLimitOption] = true;
}

/**
 * Marks a project for suppressRealmWarnings. Its vmThreads or vmForks workers and realmPool()
 * read the mark from the environment options. A file with docblock environment options gets
 * those in place of the config's; a worker that saw the mark keeps it (environment.ts).
 */
function markWarningsOff(project: TestProject): void {
  const options = (project.config.environmentOptions ??= {}) as Record<string, unknown>;
  options[realmWarningsOffOption] = true;
}

/**
 * Sets `environment: "native-dom"` on the root and on each inline project that extends it: an
 * extending project starts from the root options as written, before this hook changed them.
 */
function addDefaultEnvironment(root: TestOptions): void {
  setDefaultEnvironment(root);
  for (const project of (root.projects ?? []) as InlineProject[]) {
    // `extends` true or unset inherits the root's options; a string names another file.
    if (project.extends === undefined || project.extends === true)
      setDefaultEnvironment((project.test ??= {}));
  }
}

// Marks the environment this plugin chose, so leaveDefaultEnvironment() can tell it from one the
// user wrote. Vitest merges environment options into each project's resolved config.
const defaultEnvironmentOption = "@native-dom/vitest/defaultEnvironment";

function setDefaultEnvironment(test: TestOptions): void {
  test.environment = "native-dom";
  (test.environmentOptions ??= {})[defaultEnvironmentOption] = true;
}

type ConfiguredPool = [pool: unknown, runner: unknown];

// Each project's pool as Vitest resolved it from the config and the CLI, before the
// configureVitest hooks of the plugins after nativeDom().
const configuredPools = new WeakMap<TestProject, ConfiguredPool>();

function poolOf(project: TestProject): ConfiguredPool {
  const config = project.config as TestProject["config"] & { poolRunner?: unknown };
  return [config.pool, config.poolRunner];
}

/**
 * Gives Vitest's default environment, "node", back to a project that got "native-dom" from
 * addDefaultEnvironment() and whose pool another plugin's configureVitest hook replaced, as
 * @cloudflare/vitest-plugin does with a pool that rejects any environment but "node". A pool
 * from the config or the CLI keeps "native-dom", and so does an environment the user wrote.
 * See docs/design/public-api.md, "A pool another plugin sets gets the default environment back".
 */
function leaveDefaultEnvironment(project: TestProject): void {
  const configured = configuredPools.get(project);
  if (configured === undefined) return;
  // Once: leaveDefaultPool() changes pools after this.
  configuredPools.delete(project);
  const { config } = project;
  const options = config.environmentOptions as Record<string, unknown> | undefined;
  if (config.environment !== "native-dom" || options?.[defaultEnvironmentOption] !== true) return;
  const [pool, runner] = poolOf(project);
  if (pool !== configured[0] || runner !== configured[1]) config.environment = "node";
}

/**
 * Whether the project list may name an environment: an inline project that sets one, or an
 * entry this hook can't read (a file, glob, function or promise). nativeDom() then leaves the
 * root's environment unset, so a project that sets none keeps Vitest's "node".
 */
function projectEnvironments(projects: unknown[] | undefined): boolean {
  return (projects ?? []).some(
    (entry) =>
      typeof entry !== "object" ||
      entry === null ||
      typeof (entry as { then?: unknown }).then === "function" ||
      (entry as InlineProject).test?.environment !== undefined
  );
}

/**
 * Sets `realmPool()` as the pool of the root and of each extending inline project that runs
 * on native-dom's environment and sets no pool itself. A pool the
 * config or the CLI names stays. A project that doesn't extend the root doesn't get this
 * plugin, so its workers wouldn't be reused: it keeps Vitest's default. A project whose user
 * turns isolate off gets Vitest's default back once the CLI is resolved (leaveDefaultPool()).
 */
function addDefaultPool(root: TestOptions, quiet: boolean): void {
  // An extending project starts from the root options as written.
  const { pool, environment } = root;
  if (pool === undefined && nativeDomEnvironments.has(environment ?? ""))
    root.pool = defaultPool(quiet);
  for (const project of root.projects ?? []) {
    if (typeof project !== "object" || project === null) continue;
    const inline = project as InlineProject;
    const test = (inline.test ??= {});
    // `extends` true or unset inherits the root's options; a string names another file.
    if (inline.extends !== undefined && inline.extends !== true) continue;
    if (test.pool !== undefined || pool !== undefined) continue;
    if (nativeDomEnvironments.has(test.environment ?? environment ?? ""))
      test.pool = defaultPool(quiet);
  }
}

// The createPoolWorker functions of the realmPool() instances this plugin chose. Vitest's config
// merge copies a pool object's properties into a new object, but keeps a function as is, and
// keeps the user's own realmPool()'s function when it overrides the default.
const defaultPools = new WeakSet<object>();

function defaultPool(quiet: boolean): ReturnType<typeof realmPool> {
  const pool = realmPool({ suppressRealmWarnings: quiet });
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
  if (!config.setupFiles.some(isReset)) warnOnce("reset", resetWarning, isolateCode);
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

const isolateCode = "NATIVE_DOM_REALM_ISOLATE";

/**
 * Whether files of this project can select native-dom only by docblock: the
 * project's environment isn't native-dom's and Vitest chose its pool. The
 * plugin picks realmPool() from the project's environment in its config hook,
 * before any file is read, so such files run on Vitest's pool. It warns
 * instead of choosing realmPool() for the project: realmPool() starts a fresh
 * fork for each node file, and in such a project most files are node files.
 * See docs/design/realm-mode.md "Environment by docblock".
 */
function docblockOnly(project: TestProject): boolean {
  const { browser, environment } = project.config;
  return !browser.enabled && !nativeDomEnvironments.has(environment) && implicitPool(project);
}

type DocblockSpecification = TestSpecification & {
  _docblock?: { environment?: { name?: string } };
};

const docblockProjects = new WeakMap<Vitest, Set<TestProject>>();
const docblockListed = 10;

/**
 * Warns once, at the end of a run, when files of a docblockOnly() project
 * selected native-dom. Vitest creates its reporters after configureVitest, so
 * the reporter goes in the resolved `reporters` list. It reads the environment
 * Vitest resolved for each file (the specification's `_docblock`, which isn't
 * public): without it, nothing warns.
 */
function watchDocblocks(vitest: Vitest, project: TestProject): void {
  const known = docblockProjects.get(vitest);
  if (known) return void known.add(project);
  const projects = new Set([project]);
  docblockProjects.set(vitest, projects);
  let specifications: readonly DocblockSpecification[] = [];
  (vitest.config.reporters as unknown[]).push({
    onTestRunStart(started: readonly TestSpecification[]) {
      specifications = started;
    },
    onTestRunEnd() {
      const paths = specifications
        .filter(({ project, _docblock }) => {
          const name = _docblock?.environment?.name;
          return projects.has(project) && name !== undefined && nativeDomEnvironments.has(name);
        })
        .map(({ moduleId }) => moduleId);
      specifications = [];
      if (paths.length)
        warnOnce(
          "docblock",
          docblockWarning(paths, vitest.config.root),
          "NATIVE_DOM_REALM_DOCBLOCK"
        );
    }
  });
}

export function docblockWarning(paths: readonly string[], root: string): string {
  const count = paths.length === 1 ? "1 test file selects" : `${paths.length} test files select`;
  const sorted = [...paths].sort();
  const listed = sorted.slice(0, docblockListed).map((path) => `\n  ${relative(root, path)}`);
  if (sorted.length > docblockListed) listed.push(`\n  and ${sorted.length - docblockListed} more`);
  return (
    `${count} native-dom with a @vitest-environment comment in a project whose environment ` +
    "isn't native-dom, so they ran on Vitest's default pool, not in realm mode: nativeDom() " +
    "chooses realmPool() from the project's environment. For realm mode, give these files a " +
    'project with `environment: "native-dom"` (realmPool() starts a fresh fork for each node ' +
    "file, so keep node files in another project), or set the project's `pool`, which also " +
    `silences this warning:${listed.join("")}`
  );
}

const warned = new Set<string>();

// Once per process: each project's configureVitest hook can get here.
function warnOnce(key: string, message: string, code: string): void {
  if (warned.has(key)) return;
  warned.add(key);
  process.emitWarning(message, { code });
}
