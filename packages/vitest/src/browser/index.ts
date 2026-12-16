import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vitest/config";
import { realmWarningsOffOption } from "../node/realm-leak-warning.js";
import {
  configureRealmPool,
  realmPool,
  realmPoolName,
  warningsOption
} from "../node/realm-pool.js";
export { realmPool, type RealmPoolOptions } from "../node/realm-pool.js";
import { checkBrowserLayout } from "./layout-check.js";
import { fileCommands } from "./commands/files.js";
import { MAIN_COMMANDS_KEY, serveMainCommands } from "./commands/main.js";
import {
  browserClient,
  DependencyCopiesPattern,
  packageName,
  type ResolveDifferences
} from "./dependency-copies.js";
import {
  type BrowserDist,
  keepProjectEnvironment,
  resolveVitestDist,
  resolveVitestDistModule
} from "./vitest-internals.js";

// The package's own modules, next to this one: dist/browser/*.js when built, src/browser/*.ts in
// this repo's tests. `../index` is the environment.
const ownModule = (name: string) => {
  const url = new URL(import.meta.url);
  const extension = url.pathname.endsWith(".ts") ? ".ts" : ".js";
  return fileURLToPath(new URL(`./${name}${extension}`, url));
};

// Packages that import `vitest/browser` (and so need the alias) run through
// Vite instead of Node. Testing Library stays in Node, loaded once per worker:
// inlining it cost Vuetify's suite about 1 s of wall time.
const inlineDependencies = [browserClient, /\/@vitest\/browser/, /\/vitest-browser-/];

// This package's own directory: dist when built, src in this repo's tests. Vite serves the setup
// files, the environment and the client modules from it.
const ownDir = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");

// `test.environment` values that name this package's environment: Vitest resolves "native-dom" to
// vitest-environment-native-dom, which re-exports it.
const nativeDomEnvironments = new Set([
  "native-dom",
  "@native-dom/vitest",
  "vitest-environment-native-dom",
  ownModule("../index")
]);

interface OptimizerOptions {
  enabled?: boolean;
  include?: string[];
  exclude?: string[];
}

interface TestOptions {
  browser?: Record<string, unknown>;
  css?: unknown;
  deps?: { optimizer?: Record<string, OptimizerOptions | undefined> };
  environment?: string;
  environmentOptions?: Record<string, unknown> & { nativeDom?: Record<string, unknown> };
  hookTimeout?: number;
  pool?: string | { name: string };
  server?: { deps?: { inline?: true | (string | RegExp)[] } };
  setupFiles?: string | string[];
  testTimeout?: number;
}

// An optimizeDeps.include entry ("pkg", "pkg/sub" or "parent > pkg") naming a
// module this plugin inlines or resolves.
function handledByPlugin(entry: string): boolean {
  const id = entry.split(">").pop()!.trim();
  return /^vitest(\/|$)/.test(id) || inlineDependencies.some((pattern) => pattern.test(`/${id}/`));
}

// The install this plugin runs from: the package directory and its version. Vitest 5's
// fsModuleCache key covers plugin names, not what they resolve to, so a test file transformed
// with another install copy's paths (this package's modules, Vitest's browser dist) would be
// served from a cache directory shared by both copies.
function installIdentity(): string {
  const manifest = fileURLToPath(new URL("../../package.json", import.meta.url));
  const { version } = JSON.parse(readFileSync(manifest, "utf8")) as { version?: unknown };
  return `${dirname(manifest)}@${String(version)}`;
}

const unique = (values: string[]) => [...new Set(values)];

const toArray = <T>(value: T | T[] | undefined): T[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

// Chromium mode resolves test files with Vite's client conditions ("browser"). Outside browser
// mode Vitest gives every environment Vite's server conditions ("node",
// "development|production"; getDefaultResolveOptions), so a package whose exports name "browser"
// before "node" loaded its server build: MathLive's defines no <math-field> (t751). This adds
// "browser" and keeps "node": Vuetify's tests need @vue/test-utils' "node" build (its exports
// name "node" first), which dropping "node" replaced with its ESM build, failing 1,301 of 1,491
// tests (t751). A package that names "node" first keeps its Node build, unlike Chromium mode.
export function clientConditions(conditions: readonly string[] = []): string[] {
  return unique([...conditions, "browser"]);
}

// TODO(vitest): link the upstream issue once it is filed.
// Temporary workaround for a Vitest 5.1 bug: outside browser mode Vitest resolves with
// `mainFields: []` and without the "module" condition (getDefaultResolveOptions), and the
// client optimizer inherits that. @testing-library/dom has no exports field, so it is
// pre-bundled from its CommonJS main, and an ESM bundle can't re-export a CommonJS module's
// names: a pre-bundled package that does `export * from "@testing-library/dom"`
// (@solidjs/testing-library) loses screen, waitFor and every query. Remove this when the
// peer range's floor (>=5.0.0) is raised to a Vitest release with the fix
// (docs/design/vitest-integration.md).
const TESTING_LIBRARY_DOM = "@testing-library/dom";

// The ESM build named by the package's "module" field, as the project resolves it.
function testingLibraryDomModule(root: string): string | undefined {
  let manifest: string;
  try {
    manifest = createRequire(join(root, "package.json")).resolve(
      `${TESTING_LIBRARY_DOM}/package.json`
    );
  } catch {
    return undefined;
  }
  const { module } = JSON.parse(readFileSync(manifest, "utf8")) as { module?: unknown };
  return typeof module === "string" ? join(dirname(manifest), module) : undefined;
}

interface ResolveOptions {
  alias?: readonly { find: string | RegExp }[];
  conditions?: readonly string[];
  dedupe?: readonly string[];
  mainFields?: readonly string[];
}

// The parts of Vite's resolved config resolveDifferences reads (vite isn't a dependency).
interface ResolvedViteConfig {
  root: string;
  cacheDir?: string;
  isProduction?: boolean;
  resolve?: ResolveOptions;
  optimizeDeps?: { disabled?: boolean | string; include?: string[] };
  environments?: Record<
    string,
    { resolve?: ResolveOptions; optimizeDeps?: ResolvedViteConfig["optimizeDeps"] } | undefined
  >;
  ssr?: { resolve?: { conditions?: readonly string[] } };
}

// What Vite's client environment, which serves the test files, resolves differently from Node
// in Vitest's workers (dependency-copies.ts).
function resolveDifferences(config: ResolvedViteConfig): ResolveDifferences {
  const client = config.environments?.client;
  const mode = (condition: string) =>
    condition === "development|production"
      ? config.isProduction
        ? "production"
        : "development"
      : condition;
  const optimizeDeps = client?.optimizeDeps ?? config.optimizeDeps ?? {};
  const resolve = { ...config.resolve, ...client?.resolve };
  return {
    root: config.root,
    cacheDir: config.cacheDir ?? join(config.root, "node_modules/.vite"),
    alias: config.resolve?.alias ?? [],
    dedupe: resolve.dedupe ?? [],
    prebundled:
      optimizeDeps.disabled === true ? [] : toArray(optimizeDeps.include).map(packageName),
    viteConditions: [...(resolve.conditions ?? []).map(mode), "import"],
    mainFields: resolve.mainFields ?? [],
    // Node's own conditions, then the --conditions Vitest starts its workers with
    // (resolveConditions in Vitest: Vite's ssr.resolve.conditions).
    nodeConditions: [
      "node",
      "node-addons",
      "import",
      ...((process.features as { require_module?: boolean }).require_module ? ["module-sync"] : []),
      ...(config.ssr?.resolve?.conditions ?? []).map(mode)
    ]
  };
}

// Browser names of Vitest's providers (Playwright's, WebdriverIO's) by the profile that
// emulates them.
const instanceProfiles: Record<string, "chromium" | "firefox"> = {
  chromium: "chromium",
  chrome: "chromium",
  edge: "chromium",
  firefox: "firefox"
};

/**
 * The profile of the browser-mode instances a project lists (`test.browser.instances[].browser`),
 * or undefined when it lists none. Throws for instances of several browsers, since a process
 * emulates one, and for a browser without a profile (WebKit, Safari).
 */
export function instanceBrowser(instances: unknown): "chromium" | "firefox" | undefined {
  if (!Array.isArray(instances)) return undefined;
  const names = unique(
    instances
      .map((instance) => (instance as { browser?: unknown } | null)?.browser)
      .filter((name): name is string => typeof name === "string")
  );
  for (const name of names) {
    if (!Object.hasOwn(instanceProfiles, name)) {
      throw new TypeError(
        `nativeDomBrowser(): native-dom has no profile for the browser-mode instance ` +
          `${JSON.stringify(name)}; it emulates "chromium" or "firefox". Set ` +
          "test.environmentOptions.nativeDom.browser to choose one."
      );
    }
  }
  const profiles = [...new Set(names.map((name) => instanceProfiles[name]))];
  if (profiles.length > 1) {
    throw new TypeError(
      `nativeDomBrowser(): test.browser.instances name browsers of several profiles ` +
        `(${names.join(", ")}), and a process emulates one. Use a project per browser, or set ` +
        "test.environmentOptions.nativeDom.browser."
    );
  }
  return profiles[0];
}

export interface NativeDomBrowserOptions {
  /**
   * Turns off native-dom's realm warnings: NATIVE_DOM_REALM_LEAK, NATIVE_DOM_REALM_LEFTOVER
   * and NATIVE_DOM_REALM_ENVIRONMENT. To turn off one of them, use
   * `NODE_OPTIONS=--disable-warning=<code>`.
   */
  suppressRealmWarnings?: boolean;
}

/**
 * Runs a Vitest browser-mode project in Node on native-dom, with layout on:
 * `vitest/browser` (`page`, `userEvent`, locators, `expect.element`,
 * `commands`) resolves to an in-process provider that acts on native-dom's
 * DOM with Chromium's input semantics. The project's own `test.browser.commands`
 * run in Vitest's main process, as in Chromium mode. Add it to the browser project's
 * plugins; it turns `test.browser` off for that project. It emulates the browser the
 * project's `test.browser.instances` name (`environmentOptions.nativeDom.browser`, which
 * wins when set; docs/design/browser-profiles.md).
 *
 * It sets no V8 flags: the young-generation size is the user's `test.execArgv`
 * (docs/diagnostics.md, "Performance tuning"), and in browser mode larger
 * semi-spaces added about a quarter to peak memory without changing wall time.
 */
export function nativeDomBrowser(options: NativeDomBrowserOptions = {}): Plugin {
  const quiet = warningsOption("nativeDomBrowser", options);
  let dist: BrowserDist | undefined;
  // The project root, from configResolved: Vitest's --root isn't in the config yet.
  let root: string | undefined;
  let clientOptimizer: OptimizerOptions | undefined;
  const context = ownModule("context");
  const internalBrowser = ownModule("internal-browser");
  const locators = ownModule("locators");
  const dependencyCopies = new DependencyCopiesPattern();
  return {
    name: "native-dom:browser",
    enforce: "pre",
    config(config) {
      dist = resolveVitestDist(resolve(config.root ?? "."));
      // Edited in place, as nativeDom() does: Vitest resolves projects from this object.
      const test = ((config as { test?: TestOptions }).test ??= {});
      const nativeDomOptions = test.environmentOptions?.nativeDom as
        | { browser?: unknown }
        | undefined;
      // The profile of the browser this project ran in; an explicit option wins.
      const browser =
        nativeDomOptions?.browser === undefined
          ? instanceBrowser(test.browser?.instances)
          : undefined;
      // Keeps the browser options the client code reads (locators, provider options).
      test.browser = { ...test.browser, enabled: false };
      // Browser mode's default timeouts, which Vitest picks from browser.enabled: 15 s per test
      // and 30 s per hook, where Node tests get 5 s and 10 s.
      test.testTimeout ??= 15_000;
      test.hookTimeout ??= 30_000;
      // Chromium mode ignores `environment`, so a browser project often inherits the root's
      // (jsdom, happy-dom, node): only native-dom's environment is kept.
      if (!nativeDomEnvironments.has(test.environment ?? "")) {
        test.environment = ownModule("../index");
      }
      test.environmentOptions = {
        ...test.environmentOptions,
        nativeDom: {
          ...(browser === undefined ? {} : { browser }),
          ...test.environmentOptions?.nativeDom,
          layout: true
        },
        // Browser-mode defaults for tests written against a browser (docs/design/environments.md
        // and docs/design/image-loading.md). Internal, not user options.
        "@native-dom/vitest/browser": {
          integerTimerIds: true,
          images: true,
          inlineScripts: true,
          testerFrame: true
        },
        // Read by realmPool(), including one the user set (realm-leak-warning.ts).
        ...(quiet ? { [realmWarningsOffOption]: true } : {})
      };
      // A realm per file, as Chromium gives each file an iframe.
      test.pool ??= realmPool({ suppressRealmWarnings: quiet });
      checkBrowserLayout();
      // A browser loads the CSS a test imports; layout and hit testing need it.
      test.css ??= { include: /.+/ };
      // fetch-ahead first: it starts fetching the other setup files and the test file.
      test.setupFiles = [ownModule("fetch-ahead"), ownModule("setup"), ...toArray(test.setupFiles)];
      const deps = ((test.server ??= {}).deps ??= {});
      if (deps.inline !== true) deps.inline = [...inlineDependencies, ...toArray(deps.inline)];
      // A browser loads the dependencies Vite pre-bundles; in Node, Vitest's client
      // optimizer bundles those listed in optimizeDeps.include the same way (bits-ui:
      // its svelte entries, 0.15 of the suite's time).
      const optimizer = ((test.deps ??= {}).optimizer ??= {});
      clientOptimizer = optimizer.client = {
        ...optimizer.client,
        enabled: optimizer.client?.enabled ?? true
      };
    },
    // The project's own browser commands, and Vitest's file commands, run here, in Vitest's
    // main process, as in Chromium mode (commands/main.ts); commands registered in process
    // with registerCommands() take precedence. Also adds this install to the fsModuleCache key.
    configureVitest({ defineCacheKeyGenerator, project, vitest }) {
      // Chromium mode ignores a file's `@vitest-environment` docblock; Vitest would let it
      // replace native-dom for this project's pool.
      keepProjectEnvironment(project);
      // Apply VM defaults only after Vitest resolves CLI overrides.
      if (project.config.pool === realmPoolName) configureRealmPool(project);
      // Different install copies (or Vitest copies) sharing one fsModuleCache directory get
      // different keys (installIdentity above).
      const cacheKey = `native-dom:browser:${installIdentity()}:${dist?.browser}:${dist?.playwright}`;
      defineCacheKeyGenerator(() => cacheKey);
      // Vitest's own file commands, then the project's, which replace them by name as in
      // Chromium mode.
      const commands = {
        ...fileCommands,
        ...Object.fromEntries(
          Object.entries(project.config.browser?.commands ?? {}).filter(
            ([name]) => !name.startsWith("__vitest")
          )
        )
      };
      const served = serveMainCommands(project, commands as any);
      (project.provide as (key: string, value: unknown) => void)(MAIN_COMMANDS_KEY, served.info);
      vitest.onClose(served.close);
    },
    // Before Vitest's own hook (order "post") reads optimizeDeps: modules this
    // plugin resolves or inlines stay out of the pre-bundle, or a bundle would get
    // its own copy of the in-process `vitest/browser`.
    configEnvironment(name, config) {
      if (name !== "client") return;
      const resolveOptions = (config.resolve ??= {});
      resolveOptions.conditions = clientConditions(resolveOptions.conditions);
      const optimizeDeps = (config.optimizeDeps ??= {});
      const include = optimizeDeps.include ?? [];
      const client = clientOptimizer ?? {};
      const explicit = client.include ?? [];
      const own = [...include, ...explicit].filter(handledByPlugin);
      if (own.length) optimizeDeps.exclude = unique([...(optimizeDeps.exclude ?? []), ...own]);
      // Vitest's optimizer takes deps.optimizer.client's include and exclude in place of
      // optimizeDeps' (resolveOptimizerConfig: `testOptions.include || viteOptions.include`),
      // which would drop what the project and its plugins list there (Solid's plugin
      // includes solid-js). Merge them; an entry the project names in one of client's
      // lists stays there.
      if (client.include) {
        client.include = unique([
          ...client.include,
          ...include.filter((entry) => !client.exclude?.includes(entry))
        ]);
      }
      if (client.exclude) {
        client.exclude = unique([
          ...client.exclude,
          ...(optimizeDeps.exclude ?? []).filter(
            (entry) => !explicit.includes(entry) || handledByPlugin(entry)
          )
        ]);
      }
      // The Vitest bug above: the optimizer bundles @testing-library/dom from its ESM build,
      // when the project has it. Only the optimizer; the module runner resolves it as
      // Vitest configures it.
      if (client.enabled) {
        let domModule: string | null | undefined;
        const rolldownOptions = (optimizeDeps.rolldownOptions ??= {});
        rolldownOptions.plugins = [
          ...toArray(rolldownOptions.plugins),
          {
            name: "native-dom:testing-library-dom-esm",
            resolveId(source: string) {
              if (source !== TESTING_LIBRARY_DOM || !root) return null;
              return (domModule ??= testingLibraryDomModule(root) ?? null);
            }
          }
        ];
      }
    },
    configResolved(config) {
      root = config.root;
      // Vite serves files outside `server.fs.allow` to no one, the module runner included. This
      // package's setup file, environment and client modules, and Vitest's browser client files
      // this plugin resolves, sit wherever they are installed: pnpm's global virtual store, or an
      // install shared above the workspace. Appended to the resolved list, so Vite's default (the
      // workspace root) or the project's own list still applies.
      const allow = config.server.fs.allow;
      for (const dir of [ownDir, dist?.browser, dist?.playwright]) {
        if (dir && !allow.includes(dir)) allow.push(dir);
      }
      // The resolved config Vitest reads its test options from, after every plugin's config hook.
      const test = (config as unknown as { test?: TestOptions }).test;
      if (!test) return;
      // What Vite serves on the tester's origin, so `<link>` and `@import` load the style sheets
      // a Chromium tester page would (served-files.ts; docs/design/resources.md).
      const environmentOptions = (test.environmentOptions ??= {});
      environmentOptions["@native-dom/vitest/browser"] = {
        ...(environmentOptions["@native-dom/vitest/browser"] as Record<string, unknown>),
        servedFiles: {
          root: config.root,
          publicDir: config.publicDir || "",
          allow: [...config.server.fs.allow]
        }
      };
      const deps = ((test.server ??= {}).deps ??= {});
      if (deps.inline !== true) {
        dependencyCopies.configure(resolveDifferences(config as ResolvedViteConfig));
        deps.inline = [...toArray(deps.inline), dependencyCopies];
      }
    },
    resolveId(source, importer) {
      if (source === "vitest/browser" || source === "@vitest/browser/context") return context;
      if (!dist) return;
      const distModule = resolveVitestDistModule(dist, source);
      if (distModule) return distModule;
      // Vitest's locators with this package's getIframeScale (locators.ts).
      if (source === "@vitest/browser/locators") return locators;
      // @vitest/browser's client gets this package's wrapper (internal-browser.ts).
      if (source === "vitest/internal/browser" && importer?.startsWith(dist.browser)) {
        return internalBrowser;
      }
    }
  };
}

export default nativeDomBrowser;
