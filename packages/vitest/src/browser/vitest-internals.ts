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
// - The worker state's rpc (its fetch and fetchWarmModules calls), wrapped by
//   refreshWarmModulesAfterEntry().
//
// Everything else uses public exports: @vitest/browser/locators' Locator and
// selectorEngine, and the `vitest/browser` API. They are checked against the
// one Vitest major this package supports (AGENTS.md: only the latest), and
// checkVitestVersions() refuses any other with an error naming the package.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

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
 * Commands a browser provider would run go to `dispatch`.
 */
export function installRunnerState(dispatch: (name: string, args: unknown[]) => unknown): void {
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
    providerOptions: { actionTimeout: 5000, ...workerConfig.browser?.providerOptions }
  };
  if (w.__vitest_worker__?.config) {
    w.__vitest_worker__.config.browser = browserConfig;
  }

  const state = {
    provider: "playwright",
    sessionId: "native-dom",
    iframeId: "native-dom",
    config: { ...workerConfig, browser: browserConfig },
    runner: {},
    activeTraceTaskIds: new Set(),
    browserTraceAttempts: new Map(),
    cdp: undefined,
    commands: {
      triggerCommand(name: string, args: unknown[]) {
        return dispatch(name, args ?? []);
      }
    }
  };
  win.__vitest_browser_runner__ = state;
  w.__vitest_browser_runner__ = state;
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

// The rpcs refreshWarmModulesAfterEntry() returned. Not a marker property: Vitest's rpc is a
// proxy that answers every property with a remote call.
const refreshedRpcs = new WeakSet<object>();

// Vite's unwrapId: drops the "/@id/" prefix and turns "__x00__" back into a NUL.
const unwrapId = (id: string) =>
  id.startsWith("/@id/") ? id.slice("/@id/".length).replace("__x00__", "\0") : id;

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
 */
export function refreshWarmModulesAfterEntry(
  state: any = (globalThis as any).__vitest_worker__
): void {
  const rpc: WorkerRpc | undefined = state?.rpc;
  if (!rpc || refreshedRpcs.has(rpc)) return;
  const files = new Set<string>((state.ctx?.files ?? []).map((file: any) => file.filepath));
  let snapshot: Promise<Record<string, any> | null> | undefined;
  let snapshotEnvironment: string | undefined;
  async function fetch(...args: FetchArgs) {
    const [id, importer, environment] = args;
    if (snapshot && importer != null && environment === snapshotEnvironment) {
      const warm = await snapshot;
      const rawId = unwrapId(id);
      // The snapshot crosses the worker boundary without its null prototype.
      const hit =
        warm &&
        (Object.hasOwn(warm, id) ? warm[id] : Object.hasOwn(warm, rawId) ? warm[rawId] : undefined);
      if (hit) return hit;
    }
    const result = await rpc!.fetch(...args);
    if (!snapshot && importer == null && result?.file && files.has(result.file)) {
      snapshotEnvironment = environment;
      snapshot = rpc!.fetchWarmModules(environment, [...files]).catch(() => null);
    }
    return result;
  }
  state.rpc = new Proxy(rpc, {
    get(target, key) {
      return key === "fetch" ? fetch : (target as any)[key];
    }
  });
  refreshedRpcs.add(state.rpc);
}
