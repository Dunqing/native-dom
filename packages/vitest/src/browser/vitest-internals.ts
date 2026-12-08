// Every private part of Vitest browser mode this package depends on, in one
// place. Vitest has no public API for running its browser client outside a
// browser, so these remain:
//
// - The runner globals @vitest/browser's client reads
//   (window.__vitest_browser_runner__, window.__vitest_worker__), faked by
//   installRunnerState().
// - Client modules outside the package exports, resolved by resolveVitestDist():
//   @vitest/browser/dist/context.js (page, userEvent, locators, utils),
//   @vitest/browser/dist/expect-element.js, @vitest/browser/dist/locators.js
//   (behind the locators.ts stand-in) and
//   @vitest/browser-playwright/dist/locators.js (the provider's locators, which
//   also set the __INTERNAL hooks @vitest/browser's own client uses).
// - vitest/internal/browser, which @vitest/browser's client gets through the
//   internal-browser.ts stand-in.
// - The worker state's current test file (currentTestPath()), the testPath a
//   browser command's context gets.
// - The deadline Vitest's runner keeps on itself while a test or hook runs (`_deadline`,
//   set by its withTimeout), which @vitest/browser's client reads from its runner to give an
//   action the test's remaining time; followRunnerDeadline() hands it the worker's runner's.
// - The worker state's rpc (its fetch and fetchWarmModules calls), wrapped by
//   refreshWarmModulesAfterEntry(), and the format of the module files Vitest's
//   fs module cache hands the worker (`tmp`: the code, "\n//# vitestSourceMap=",
//   the map), which it reads (readCachedModule()).
// - A test specification's `_docblock`, where Vitest's main process keeps the
//   environment and tags it reads from a file's docblock (getSpecificationDocblock),
//   overridden by keepProjectEnvironment().
//
// Everything else uses public exports: @vitest/browser/locators' Locator and
// selectorEngine, and the `vitest/browser` API. They are checked against the
// one Vitest major this package supports (AGENTS.md: only the latest), and
// checkVitestVersions() refuses any other with an error naming the package.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { TestProject } from "vitest/node";

export const SUPPORTED_VITEST_MAJOR = 5;

export interface VitestPackage {
  name: string;
  version: string;
}

/** Throws unless every package is of the supported Vitest major. */
export function checkVitestVersions(packages: VitestPackage[]): void {
  const wrong = packages.filter(
    ({ version }) => Number.parseInt(version, 10) !== SUPPORTED_VITEST_MAJOR
  );
  if (!wrong.length) return;
  const found = wrong.map(({ name, version }) => `${name}@${version}`).join(", ");
  throw new Error(
    `@native-dom/vitest/browser supports Vitest ${SUPPORTED_VITEST_MAJOR} only, and found ` +
      `${found}. It runs Vitest's browser-mode client in process through parts of it that ` +
      `aren't public and change between majors. Install vitest, @vitest/browser and ` +
      `@vitest/browser-playwright ${SUPPORTED_VITEST_MAJOR}.x.`
  );
}

export interface BrowserDist {
  /** @vitest/browser/dist */
  browser: string;
  /** @vitest/browser-playwright/dist */
  playwright: string;
}

const versionOf = (require: NodeJS.Require, name: string): VitestPackage => ({
  name,
  version: (require(`${name}/package.json`) as { version: string }).version
});

// @vitest/browser's client files are not in its package exports, so they are
// found from @vitest/browser-playwright, the project's provider (with pnpm,
// @vitest/browser is installed only as its dependency). Checks the versions of
// all three packages first.
export function resolveVitestDist(root: string): BrowserDist {
  const fromRoot = createRequire(join(root, "package.json"));
  let playwrightEntry: string;
  try {
    playwrightEntry = fromRoot.resolve("@vitest/browser-playwright");
  } catch {
    throw new Error(
      "@native-dom/vitest/browser: install @vitest/browser-playwright, the provider whose locators it runs"
    );
  }
  const fromPlaywright = createRequire(playwrightEntry);
  checkVitestVersions([
    versionOf(fromRoot, "vitest"),
    versionOf(fromRoot, "@vitest/browser-playwright"),
    versionOf(fromPlaywright, "@vitest/browser")
  ]);
  const browserEntry = fromPlaywright.resolve("@vitest/browser");
  return { browser: dirname(browserEntry), playwright: dirname(playwrightEntry) };
}

/** The module a private client path names, or undefined for any other specifier. */
export function resolveVitestDistModule(dist: BrowserDist, source: string): string | undefined {
  if (source.startsWith("@vitest/browser/dist/")) {
    return join(dist.browser, source.slice("@vitest/browser/dist/".length));
  }
  if (source.startsWith("@vitest/browser-playwright/dist/")) {
    return join(dist.playwright, source.slice("@vitest/browser-playwright/dist/".length));
  }
  return undefined;
}

/** The test file running in this worker, which Chromium mode passes to commands as testPath. */
export function currentTestPath(): string | undefined {
  const state = (globalThis as any).__vitest_worker__;
  return state?.filepath ?? state?.current?.file?.filepath;
}

/** The browser-mode config the client reads (`server.config` in `vitest/browser`). */
export function runnerConfig(): any {
  return (globalThis as any).__vitest_browser_runner__?.config;
}

/**
 * Fakes the runner globals @vitest/browser's client code reads, so its real
 * `page`, locator and `expect.element` code runs in native-dom's window.
 * Commands a browser provider would run go to `dispatch`; `cdp` is the session `cdp()`
 * returns.
 */
export function installRunnerState(
  dispatch: (name: string, args: unknown[]) => unknown,
  cdp?: unknown
): void {
  const w = globalThis as any;
  const win = (w.window ?? w) as any;

  if (!win.__vitest_worker__ && w.__vitest_worker__) {
    win.__vitest_worker__ = w.__vitest_worker__;
  }
  const workerConfig = w.__vitest_worker__?.config ?? {};
  const browserConfig = {
    ...workerConfig.browser,
    name: "chromium",
    provider: "playwright",
    locators: {
      testIdAttribute: "data-testid",
      errorFormat: "html",
      ...workerConfig.browser?.locators
    },
    // No trace viewer: no snapshots are taken.
    traceView: { mode: "off", ...workerConfig.browser?.traceView },
    // No actionTimeout unless the project sets one: an action then gets the test's remaining
    // time, as in Chromium mode (followRunnerDeadline()).
    providerOptions: { ...workerConfig.browser?.providerOptions }
  };
  if (w.__vitest_worker__?.config) {
    w.__vitest_worker__.config.browser = browserConfig;
  }

  const state = {
    provider: "playwright",
    sessionId: "native-dom",
    iframeId: "native-dom",
    config: { ...workerConfig, browser: browserConfig },
    runner: {
      get _deadline() {
        return deadlineRunner?.[DEADLINE];
      }
    },
    activeTraceTaskIds: new Set(),
    browserTraceAttempts: new Map(),
    // What `cdp()` returns.
    cdp,
    commands: {
      triggerCommand(name: string, args: unknown[]) {
        return dispatch(name, args ?? []);
      }
    }
  };
  win.__vitest_browser_runner__ = state;
  w.__vitest_browser_runner__ = state;
}

// Where followRunnerDeadline()'s accessor keeps a runner's deadline, and the runner that set
// one last: a worker runs one test or hook at a time.
const DEADLINE = Symbol.for("@native-dom/vitest/browser:deadline");
let deadlineRunner: { [DEADLINE]?: unknown } | undefined;

/**
 * Makes the fake runner state's `_deadline` the one Vitest's test runner sets on itself for the
 * test or hook running (withTimeout in Vitest's runner), which the worker doesn't expose: an
 * accessor on the runner class's prototype records it. @vitest/browser's client gives an action
 * without a timeout of its own (and no providerOptions.actionTimeout) the deadline's remaining
 * time, as in Chromium mode. A runner of another class (`test.runner`) keeps no deadline here,
 * and actions fall back to the provider's timeout (commands/locate.ts).
 */
export function followRunnerDeadline(Runner: { prototype: object }): void {
  Object.defineProperty(Runner.prototype, "_deadline", {
    configurable: true,
    get(this: { [DEADLINE]?: unknown }) {
      return this[DEADLINE];
    },
    set(this: { [DEADLINE]?: unknown }, deadline: unknown) {
      this[DEADLINE] = deadline;
      deadlineRunner = this;
    }
  });
}

type FetchArgs = [
  id: string,
  importer: string | undefined,
  environment: string,
  ...rest: unknown[]
];

interface WorkerRpc {
  fetch(...args: FetchArgs): Promise<any>;
  fetchWarmModules(environment: string, files: string[]): Promise<Record<string, any> | null>;
}

// What separates a cached module's code from its source map in the files Vitest's fs module
// cache writes (splitSourceMap in Vitest).
const SOURCE_MAP_SEPARATOR = Buffer.from("\n//# vitestSourceMap=");

// The code (before the separator) or the source map (after it) of a file Vitest's fs module
// cache wrote, decoded from the bytes into its own string; undefined when it is gone or empty.
function readCachedPart(tmp: string, part: "code" | "sourceMap"): string | undefined {
  let content: Buffer;
  try {
    content = readFileSync(tmp);
  } catch {
    return undefined;
  }
  const at = content.lastIndexOf(SOURCE_MAP_SEPARATOR);
  if (part === "code") return content.toString("utf8", 0, at === -1 ? content.length : at);
  return at === -1
    ? undefined
    : content.toString("utf8", at + SOURCE_MAP_SEPARATOR.length) || undefined;
}

/**
 * A `cached` fetch result (a module Vitest's fs module cache answers) as the code result the
 * module runner evaluates, whose code is read from the file each time it is asked for, and the
 * source map the first time. Vitest's own path reads the whole file into one string and slices
 * the code and the map out of it, and the runner keeps the result (`module.meta`) for as long
 * as the module is evaluated, so it keeps all of the file alive: the code, its map and the map's
 * sourcesContent, a two-byte string as soon as the module has one non-Latin-1 character. For
 * `@vuetify/v0`'s components chunk (521 KB) that is 4.7 MB per worker. The runner reads the
 * code once to evaluate the module (again only to evaluate it once more, for an automock), and
 * V8 keeps the evaluated source itself. Vitest reads the map for every stack frame it maps (it
 * checks `meta.sourceMap` before its decoded copy), so the map is kept once read. A file
 * without a map after the code is left to Vitest.
 */
function readCachedModule(result: any): any {
  if (!result?.cached || typeof result.tmp !== "string") return result;
  const { tmp } = result;
  let content: Buffer;
  try {
    content = readFileSync(tmp);
  } catch {
    // Vitest's own read reports it.
    return result;
  }
  const at = content.lastIndexOf(SOURCE_MAP_SEPARATOR);
  // No map after the code (a module without one, or a Vitest release that inlines it into the
  // code): Vitest's own read keeps nothing more than the code.
  if (at === -1 || at + SOURCE_MAP_SEPARATOR.length === content.length) return result;
  const { cached: _cached, tmp: _tmp, ...rest } = result;
  let sourceMap: string | undefined | null = null;
  return Object.defineProperties(rest, {
    code: { enumerable: true, configurable: true, get: () => readCachedPart(tmp, "code") },
    sourceMap: {
      enumerable: true,
      configurable: true,
      get: () => (sourceMap === null ? (sourceMap = readCachedPart(tmp, "sourceMap")) : sourceMap)
    }
  });
}

// A warm-modules snapshot whose `cached` entries are read as readCachedModule() reads them, each
// when the runner first asks for it.
function readWarmModules(warm: Record<string, any> | null): Record<string, any> | null {
  if (!warm) return warm;
  const result: Record<string, any> = {};
  for (const [id, entry] of Object.entries(warm)) {
    if (!entry?.cached) {
      result[id] = entry;
      continue;
    }
    let read: any;
    Object.defineProperty(result, id, {
      enumerable: true,
      configurable: true,
      get: () => (read ??= readCachedModule(entry))
    });
  }
  return result;
}

// The rpcs refreshWarmModulesAfterEntry() returned. Not a marker property: Vitest's rpc is a
// proxy that answers every property with a remote call.
const refreshedRpcs = new WeakSet<object>();

// Vite's unwrapId: drops the "/@id/" prefix and turns "__x00__" back into a NUL.
const unwrapId = (id: string) =>
  id.startsWith("/@id/") ? id.slice("/@id/".length).replace("__x00__", "\0") : id;

// What Vitest's getSpecificationDocblock() caches on a specification.
interface SpecificationDocblock {
  environment: { name: string; options: Record<string, unknown> | null };
  tags: string[];
}

/**
 * Runs every test file of the project in its own environment, as Chromium mode runs them all
 * in the browser: Vitest reads a file's `@vitest-environment` docblock for every pool but the
 * browser's, and lets it replace the project's environment, so a suite moved from happy-dom
 * or jsdom would run those files there. Their `@vitest-environment-options` go with them; the
 * project's environmentOptions apply. The docblock's `@module-tag`s are kept.
 */
export function keepProjectEnvironment(project: TestProject): void {
  const create = project.createSpecification;
  project.createSpecification = function (this: TestProject, ...args) {
    const specification = create.apply(this, args);
    let docblock: SpecificationDocblock | undefined;
    // An accessor, since Vitest clears and reads it again when the file changes in watch mode.
    Object.defineProperty(specification, "_docblock", {
      configurable: true,
      enumerable: true,
      get: () => docblock,
      set(value: SpecificationDocblock | undefined) {
        docblock = value && {
          ...value,
          // getSpecificationDocblock's default when the file names no environment.
          environment: { name: project.config.environment || "node", options: null }
        };
      }
    });
    return specification;
  } satisfies TestProject["createSpecification"];
}

/**
 * Asks Vitest's server for its warm-modules snapshot a second time, once this
 * run's test file has been fetched, and answers later dependency fetches from
 * it. Vitest's module runner requests the snapshot at the first dependency
 * fetch, which comes from the setup files before the test file is fetched, so
 * it covers only the setup files' graph (about 16 of 240 modules a file on
 * base-ui-solid); the rest are fetched one round trip at a time. Only the final
 * server fetch is replaced: the runner's mock, builtin, `cached` and first
 * snapshot checks still run before it. Remove this once Vitest requests the
 * snapshot after the test file's entry (docs/design/vitest-integration.md).
 *
 * The wrapper also reads the modules Vitest's fs module cache answers, from the server and
 * from both snapshots, so that the module runner doesn't keep their source maps
 * (readCachedModule()).
 */
export function refreshWarmModulesAfterEntry(
  state: any = (globalThis as any).__vitest_worker__
): void {
  const rpc: WorkerRpc | undefined = state?.rpc;
  if (!rpc || refreshedRpcs.has(rpc)) return;
  // The run's test files, read when an entry is fetched: a reused worker runs several.
  const files = () => (state.ctx?.files ?? []).map((file: any) => file.filepath as string);
  let snapshot: Promise<Record<string, any> | null> | undefined;
  let snapshotEnvironment: string | undefined;
  // The test file the snapshot was taken for. A reused worker's next file takes its own.
  let snapshotEntry: string | undefined;
  async function fetch(...args: FetchArgs) {
    const [id, importer, environment] = args;
    if (snapshot && importer != null && environment === snapshotEnvironment) {
      const warm = await snapshot;
      const rawId = unwrapId(id);
      // The snapshot crosses the worker boundary without its null prototype.
      const hit =
        warm &&
        (Object.hasOwn(warm, id) ? warm[id] : Object.hasOwn(warm, rawId) ? warm[rawId] : undefined);
      // A `cached` hit whose file is gone goes to the server, as Vitest's own snapshot path
      // falls back: Vitest reads the file of a `cached` fetch result without a fallback.
      if (hit && !(hit.cached && typeof hit.tmp === "string" && !existsSync(hit.tmp))) {
        return hit;
      }
    }
    const result = readCachedModule(await rpc!.fetch(...args));
    if (importer == null && result?.file && result.file !== snapshotEntry) {
      const entries = files();
      if (entries.includes(result.file)) {
        snapshotEntry = result.file;
        snapshotEnvironment = environment;
        snapshot = rpc!.fetchWarmModules(environment, entries).then(readWarmModules, () => null);
      }
    }
    return result;
  }
  // Vitest's own first snapshot.
  const fetchWarmModules = async (...args: Parameters<WorkerRpc["fetchWarmModules"]>) =>
    readWarmModules(await rpc!.fetchWarmModules(...args));
  state.rpc = new Proxy(rpc, {
    get(target, key) {
      if (key === "fetch") return fetch;
      if (key === "fetchWarmModules") return fetchWarmModules;
      return (target as any)[key];
    }
  });
  refreshedRpcs.add(state.rpc);
}
