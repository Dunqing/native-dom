import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vitest/config";
import { checkLayoutBinding } from "./layout-check.js";

// The package's own modules, next to this one: dist/*.js when built, src/*.ts in this repo's tests.
const ownModule = (name: string) => {
  const url = new URL(import.meta.url);
  const extension = url.pathname.endsWith(".ts") ? ".ts" : ".js";
  return fileURLToPath(new URL(`./${name}${extension}`, url));
};

// Packages that import `vitest/browser` (and so need the alias) run through
// Vite instead of Node. Testing Library stays in Node, loaded once per worker:
// inlining it cost Vuetify's suite about 1 s of wall time.
const inlineDependencies = [
  /\/@native-dom\/vitest-browser\//,
  /\/@vitest\/browser/,
  /\/vitest-browser-/
];

interface TestOptions {
  browser?: Record<string, unknown>;
  css?: unknown;
  deps?: { optimizer?: Record<string, { enabled?: boolean } | undefined> };
  environment?: string;
  environmentOptions?: Record<string, unknown> & { nativeDom?: Record<string, unknown> };
  pool?: string;
  server?: { deps?: { inline?: true | (string | RegExp)[] } };
  setupFiles?: string | string[];
}

interface BrowserDist {
  /** @vitest/browser/dist */
  browser: string;
  /** @vitest/browser-playwright/dist */
  playwright: string;
}

// @vitest/browser's client files are not in its package exports, so they are
// found from @vitest/browser-playwright, the project's provider (with pnpm,
// @vitest/browser is installed only as its dependency).
function findBrowserDist(root: string): BrowserDist {
  let playwrightEntry: string;
  try {
    playwrightEntry = createRequire(join(root, "package.json")).resolve(
      "@vitest/browser-playwright"
    );
  } catch {
    throw new Error(
      "@native-dom/vitest-browser: install @vitest/browser-playwright, the provider whose locators it runs"
    );
  }
  const browserEntry = createRequire(playwrightEntry).resolve("@vitest/browser");
  return { browser: dirname(browserEntry), playwright: dirname(playwrightEntry) };
}

// An optimizeDeps.include entry ("pkg", "pkg/sub" or "parent > pkg") naming a
// module this plugin inlines or resolves.
function handledByPlugin(entry: string): boolean {
  const id = entry.split(">").pop()!.trim();
  return /^vitest(\/|$)/.test(id) || inlineDependencies.some((pattern) => pattern.test(`/${id}/`));
}

const toArray = <T>(value: T | T[] | undefined): T[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];

/**
 * Runs a Vitest browser-mode project in Node on native-dom, with layout on:
 * `vitest/browser` (`page`, `userEvent`, locators, `expect.element`,
 * `commands`) resolves to an in-process provider that acts on native-dom's
 * DOM with Chromium's input semantics. Add it to the browser project's
 * plugins; it turns `test.browser` off for that project. It throws when the
 * native-dom binding is built without the `layout` feature.
 *
 * It leaves out `nativeDom()` from `@native-dom/vitest/config`: in browser
 * mode on threads its young-generation size added about a quarter to peak
 * memory without changing wall time (docs/design/defaults.md, "Browser mode").
 */
export function nativeDomBrowser(): Plugin {
  let dist: BrowserDist | undefined;
  const context = ownModule("context");
  const internalBrowser = ownModule("internal-browser");
  const locators = ownModule("locators");
  return {
    name: "native-dom:browser",
    enforce: "pre",
    config(config) {
      checkLayoutBinding();
      dist = findBrowserDist(resolve(config.root ?? "."));
      // Edited in place, as nativeDom() does: Vitest resolves projects from this object.
      const test = ((config as { test?: TestOptions }).test ??= {});
      // Keeps the browser options the client code reads (locators, provider options).
      test.browser = { ...test.browser, enabled: false };
      test.environment ??= createRequire(import.meta.url).resolve("@native-dom/vitest");
      test.environmentOptions = {
        ...test.environmentOptions,
        nativeDom: { ...test.environmentOptions?.nativeDom, layout: true },
        // Integer timer ids, as Chromium returns: browser-mode tests are written against a
        // browser (docs/design/defaults.md, "Timer handles"). Internal, not a user option.
        "@native-dom/vitest-browser": { integerTimerIds: true }
      };
      // Threads: as fast as forks or faster in browser-mode suites, with less memory.
      test.pool ??= "threads";
      // A browser loads the CSS a test imports; layout and hit testing need it.
      test.css ??= { include: /.+/ };
      test.setupFiles = [ownModule("setup"), ...toArray(test.setupFiles)];
      const deps = ((test.server ??= {}).deps ??= {});
      if (deps.inline !== true) deps.inline = [...inlineDependencies, ...toArray(deps.inline)];
      // A browser loads the dependencies Vite pre-bundles; in Node, Vitest's client
      // optimizer bundles those listed in optimizeDeps.include the same way (bits-ui:
      // its svelte entries, 0.15 of the suite's time).
      const optimizer = ((test.deps ??= {}).optimizer ??= {});
      optimizer.client = { ...optimizer.client, enabled: optimizer.client?.enabled ?? true };
    },
    // Before Vitest's own hook (order "post") reads optimizeDeps: modules this
    // plugin resolves or inlines stay out of the pre-bundle, or a bundle would get
    // its own copy of the in-process `vitest/browser`.
    configEnvironment(name, config) {
      if (name !== "client") return;
      const optimizeDeps = config.optimizeDeps;
      const own = (optimizeDeps?.include ?? []).filter(handledByPlugin);
      if (own.length) optimizeDeps!.exclude = [...(optimizeDeps!.exclude ?? []), ...own];
    },
    resolveId(source, importer) {
      if (source === "vitest/browser" || source === "@vitest/browser/context") return context;
      if (!dist) return;
      if (source.startsWith("@vitest/browser/dist/")) {
        return join(dist.browser, source.slice("@vitest/browser/dist/".length));
      }
      // Vitest's locators with this package's getIframeScale (locators.ts).
      if (source === "@vitest/browser/locators") return locators;
      if (source.startsWith("@vitest/browser-playwright/dist/")) {
        return join(dist.playwright, source.slice("@vitest/browser-playwright/dist/".length));
      }
      // @vitest/browser's client gets this package's wrapper (internal-browser.ts).
      if (source === "vitest/internal/browser" && importer?.startsWith(dist.browser)) {
        return internalBrowser;
      }
    }
  };
}

export default nativeDomBrowser;
