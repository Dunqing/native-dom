import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread } from "node:worker_threads";
import { describe, expect, it } from "vite-plus/test";
import { createVitest, startVitest } from "vitest/node";
import { nativeDom } from "../config.js";
import { instanceBrowser, nativeDomBrowser } from "./index.js";
import { bindingHasLayout, checkBrowserLayout, checkLayoutBinding } from "./layout-check.js";
import { resetOwnModules, type RunnerModule } from "./reuse.js";
import {
  checkVitestVersions,
  fetchEntriesAhead,
  keepProjectEnvironment,
  refreshWarmModulesAfterEntry,
  resolveVitestDist,
  resolveVitestDistModule,
  SUPPORTED_VITEST_MAJOR
} from "./vitest-internals.js";

const fixture = fileURLToPath(new URL("../../test/browser-fixture/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// A project whose node_modules holds a package with @testing-library/dom's shape (a CommonJS
// main and an ESM "module" build, no exports field) and one that re-exports it all.
const optimizerFixture = fileURLToPath(new URL("../../test/optimizer-fixture/", import.meta.url));
function installOptimizerFixture() {
  const modules = join(optimizerFixture, "node_modules");
  rmSync(modules, { recursive: true, force: true });
  cpSync(
    join(optimizerFixture, "deps/testing-library-dom"),
    join(modules, "@testing-library/dom"),
    {
      recursive: true
    }
  );
  cpSync(join(optimizerFixture, "deps/reexp"), join(modules, "reexp"), { recursive: true });
}

// The default environment, the package's dist, is checked by the consumer test.
function configured(test: Record<string, unknown> = {}) {
  const config = { root: fixture, test: { environment: "native-dom", ...test } };
  (nativeDomBrowser().config as (config: unknown) => void)(config);
  return config.test as Record<string, any>;
}

describe("nativeDomBrowser()", () => {
  it("runs the project on native-dom with layout, off the browser", () => {
    const test = configured({
      browser: { enabled: true, locators: { testIdAttribute: "data-test" } }
    });
    expect(test.browser).toEqual({ enabled: false, locators: { testIdAttribute: "data-test" } });
    // Browser mode's timeouts, which Vitest would pick from browser.enabled.
    expect(test.testTimeout).toBe(15_000);
    expect(test.hookTimeout).toBe(30_000);
    expect(test.environmentOptions).toEqual({
      nativeDom: { layout: true },
      "@native-dom/vitest/browser": { integerTimerIds: true, images: true }
    });
    expect(test.pool).toBe("threads");
    expect(test.css).toEqual({ include: /.+/ });
    expect(test.deps.optimizer.client).toEqual({ enabled: true });
  });

  it("replaces an inherited environment that isn't native-dom's", () => {
    for (const environment of ["jsdom", "happy-dom", "node"]) {
      expect(configured({ environment }).environment).toBe(source("../index.ts"));
    }
    expect(configured({ environment: "native-dom" }).environment).toBe("native-dom");
    expect(configured({ environment: "@native-dom/vitest" }).environment).toBe(
      "@native-dom/vitest"
    );
  });

  it("keeps the project's environment over a file's docblock, and its tags", () => {
    class Specification {
      _docblock: unknown = undefined;
      constructor(readonly moduleId: string) {}
    }
    const project = {
      config: { environment: "native-dom" },
      createSpecification: (moduleId: string) => new Specification(moduleId)
    };
    keepProjectEnvironment(project as any);
    const specification = project.createSpecification("/a.test.ts");
    expect(specification.moduleId).toBe("/a.test.ts");
    // What getSpecificationDocblock() caches for a file whose docblock names happy-dom and options.
    const read = (tag: string) => ({
      environment: { name: "happy-dom", options: { happyDOM: { url: "http://x/" } } },
      tags: [tag]
    });
    specification._docblock = read("db");
    expect(specification._docblock).toEqual({
      environment: { name: "native-dom", options: null },
      tags: ["db"]
    });
    // Watch mode clears it when the file changes, and reads it again.
    specification._docblock = undefined;
    expect(specification._docblock).toBeUndefined();
    specification._docblock = read("ui");
    expect(specification._docblock).toEqual({
      environment: { name: "native-dom", options: null },
      tags: ["ui"]
    });
  });

  it("emulates the browser of the instances it replaces, unless the option names one", () => {
    const instances = (...names: string[]) => names.map((browser) => ({ browser }));
    expect(
      configured({ browser: { instances: instances("chromium") } }).environmentOptions.nativeDom
    ).toEqual({ browser: "chromium", layout: true });
    expect(
      configured({
        browser: { instances: instances("firefox") },
        environmentOptions: { nativeDom: { browser: "chromium" } }
      }).environmentOptions.nativeDom
    ).toEqual({ browser: "chromium", layout: true });
    expect(instanceBrowser(undefined)).toBeUndefined();
    expect(instanceBrowser([])).toBeUndefined();
    expect(instanceBrowser(instances("chrome", "chromium"))).toBe("chromium");
    expect(instanceBrowser(instances("firefox"))).toBe("firefox");
    expect(() => instanceBrowser(instances("chromium", "firefox"))).toThrow(
      /instances name browsers of several profiles \(chromium, firefox\)/
    );
    expect(() => instanceBrowser(instances("webkit"))).toThrow(
      /no profile for the browser-mode instance "webkit"/
    );
  });

  it("puts its setup files first and keeps the project's settings", () => {
    const test = configured({
      setupFiles: "./setup.ts",
      pool: "forks",
      testTimeout: 1000,
      hookTimeout: 2000,
      css: false,
      environmentOptions: { nativeDom: { url: "http://localhost/" } },
      server: { deps: { inline: ["my-lib"] } },
      deps: { optimizer: { client: { enabled: false, include: ["dep"] } } }
    });
    expect(test.setupFiles).toHaveLength(3);
    expect(test.setupFiles[0]).toMatch(/fetch-ahead\.(ts|js)$/);
    expect(test.setupFiles[1]).toMatch(/setup\.(ts|js)$/);
    expect(test.setupFiles[2]).toBe("./setup.ts");
    expect(test.pool).toBe("forks");
    expect(test.testTimeout).toBe(1000);
    expect(test.hookTimeout).toBe(2000);
    expect(test.css).toBe(false);
    expect(test.environmentOptions).toEqual({
      nativeDom: { url: "http://localhost/", layout: true },
      "@native-dom/vitest/browser": { integerTimerIds: true, images: true }
    });
    expect(test.server.deps.inline).toContain("my-lib");
    expect(test.server.deps.inline.length).toBeGreaterThan(1);
    expect(test.deps.optimizer.client).toEqual({ enabled: false, include: ["dep"] });
  });

  it("adds the install it runs from to the fsModuleCache key", async () => {
    const plugin = nativeDomBrowser();
    (plugin.config as (config: unknown) => void)({ root: fixture, test: {} });
    const generators: (() => unknown)[] = [];
    const closers: (() => Promise<void>)[] = [];
    (plugin.configureVitest as (context: unknown) => void)({
      defineCacheKeyGenerator: (generator: () => unknown) => generators.push(generator),
      project: { config: {}, provide() {} },
      vitest: { onClose: (close: () => Promise<void>) => closers.push(close) }
    });
    await Promise.all(closers.map((close) => close()));
    expect(generators).toHaveLength(1);
    const key = generators[0]!();
    const manifest = source("../../package.json");
    const { version } = JSON.parse(readFileSync(manifest, "utf8"));
    expect(key).toContain(`${dirname(manifest)}@${version}`);
    expect(key).toContain(resolveVitestDist(fixture).browser);
  });

  it("allows Vite to serve its files and Vitest's client files from wherever they are", () => {
    const plugin = nativeDomBrowser();
    (plugin.config as (config: unknown) => void)({ root: fixture, test: {} });
    const resolved = { root: fixture, server: { fs: { allow: ["/workspace"] } } };
    (plugin.configResolved as (config: unknown) => void)(resolved);
    (plugin.configResolved as (config: unknown) => void)(resolved);
    const dist = resolveVitestDist(fixture);
    expect(resolved.server.fs.allow).toEqual([
      "/workspace",
      fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, ""),
      dist.browser,
      dist.playwright
    ]);
  });

  it("refuses a binding without layout", () => {
    const allowed = process.env.NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT;
    delete process.env.NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT;
    try {
      expect(() => checkLayoutBinding(() => false)).toThrow(
        /browser mode needs a @native-dom\/native-core binding built with the `layout` feature.*--features layout/
      );
      expect(() => checkLayoutBinding(() => true)).not.toThrow();
      // The binding this workspace built, whichever it is: the check reaches it.
      if (bindingHasLayout()) expect(() => checkLayoutBinding()).not.toThrow();
      else expect(() => checkLayoutBinding()).toThrow(/--features layout/);
    } finally {
      process.env.NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT = allowed;
    }
  });

  it("loads the binding in the main process only for a thread pool", () => {
    const allowed = process.env.NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT;
    delete process.env.NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT;
    try {
      const loads: string[] = [];
      const hasLayout = (pool: string) => () => (loads.push(pool), false);
      for (const pool of ["threads", "vmThreads"]) {
        expect(() => checkBrowserLayout(pool, hasLayout(pool))).toThrow(/--features layout/);
      }
      expect(() => checkBrowserLayout({ name: "native-dom-threads" }, hasLayout("reuse"))).toThrow(
        /--features layout/
      );
      checkBrowserLayout("forks", hasLayout("forks"));
      checkBrowserLayout({ name: "native-dom-forks" }, hasLayout("reuse forks"));
      expect(loads).toEqual(["threads", "vmThreads", "reuse"]);
    } finally {
      process.env.NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT = allowed;
    }
  });

  it("refuses NATIVE_DOM_LAYOUT=0", () => {
    const layout = process.env.NATIVE_DOM_LAYOUT;
    process.env.NATIVE_DOM_LAYOUT = "0";
    try {
      expect(() => checkBrowserLayout("forks", () => true)).toThrow(/NATIVE_DOM_LAYOUT=0/);
    } finally {
      if (layout === undefined) delete process.env.NATIVE_DOM_LAYOUT;
      else process.env.NATIVE_DOM_LAYOUT = layout;
    }
  });

  it("refuses a Vitest major other than the one it supports", () => {
    const supported = `${SUPPORTED_VITEST_MAJOR}.1.1`;
    expect(() =>
      checkVitestVersions([
        { name: "vitest", version: supported },
        { name: "@vitest/browser", version: `${SUPPORTED_VITEST_MAJOR}.0.0-beta.2` }
      ])
    ).not.toThrow();
    expect(() =>
      checkVitestVersions([
        { name: "vitest", version: supported },
        { name: "@vitest/browser", version: `${SUPPORTED_VITEST_MAJOR + 1}.0.0` }
      ])
    ).toThrow(
      `supports Vitest ${SUPPORTED_VITEST_MAJOR} only, and found @vitest/browser@${SUPPORTED_VITEST_MAJOR + 1}.0.0`
    );
    // The packages this workspace installed pass, and their dist is found.
    const dist = resolveVitestDist(fixture);
    expect(resolveVitestDistModule(dist, "@vitest/browser/dist/context.js")).toMatch(
      /@vitest[/\\]browser[/\\]dist[/\\]context\.js$/
    );
    expect(resolveVitestDistModule(dist, "@vitest/browser/locators")).toBeUndefined();
  });

  it("keeps the modules it resolves out of the client pre-bundle", () => {
    const plugin = nativeDomBrowser();
    const configEnvironment = plugin.configEnvironment as (name: string, config: any) => void;
    const optimizeDeps = {
      include: ["svelte", "vitest-browser-svelte", "a > @vitest/browser/context", "vitest/browser"],
      exclude: ["other"]
    };
    configEnvironment("client", { optimizeDeps });
    expect(optimizeDeps.exclude).toEqual([
      "other",
      "vitest-browser-svelte",
      "a > @vitest/browser/context",
      "vitest/browser"
    ]);
    const ssr = { optimizeDeps: { include: ["vitest-browser-svelte"] } };
    configEnvironment("ssr", ssr);
    expect(ssr.optimizeDeps).toEqual({ include: ["vitest-browser-svelte"] });
  });

  it("merges the project's optimizeDeps into the client optimizer's lists", () => {
    const configEnvironment = (plugin: ReturnType<typeof nativeDomBrowser>, optimizeDeps: any) =>
      (plugin.configEnvironment as (name: string, config: any) => void)("client", {
        optimizeDeps
      });
    const withLists = (client: Record<string, unknown>) => {
      const plugin = nativeDomBrowser();
      const config = { root: fixture, test: { deps: { optimizer: { client } } } };
      (plugin.config as (config: unknown) => void)(config);
      configEnvironment(plugin, {
        include: ["solid-js", "shared", "vitest-browser-solid", "dropped"],
        exclude: ["listed", "other"]
      });
      return config.test.deps.optimizer.client as Record<string, unknown>;
    };
    // Without lists of its own, Vitest uses optimizeDeps' and nothing changes.
    expect(withLists({})).toEqual({ enabled: true });
    expect(withLists({ include: ["listed", "shared"], exclude: ["dropped"] })).toEqual({
      enabled: true,
      // The project's own entries first; "dropped" stays out, as it excludes it.
      include: ["listed", "shared", "solid-js", "vitest-browser-solid"],
      // "listed" stays included; the plugin's own entry stays excluded.
      exclude: ["dropped", "other", "vitest-browser-solid"]
    });
  });

  it("keeps a project's optimizeDeps.include when it lists client includes", async () => {
    const vitest = await createVitest(
      "test",
      { root: fixture, config: false, watch: false, reporters: [] },
      {
        plugins: [nativeDomBrowser()],
        optimizeDeps: { include: ["from-project"] },
        test: { deps: { optimizer: { client: { include: ["from-test"] } } } }
      }
    );
    try {
      const { optimizeDeps } = vitest.projects[0]!.vite.environments.client!.config;
      expect(optimizeDeps.include).toEqual(["from-test", "from-project"]);
    } finally {
      await vitest.close();
    }
  });

  it("pre-bundles @testing-library/dom from its ESM build, keeping the project's plugins", () => {
    installOptimizerFixture();
    const userPlugin = { name: "user", resolveId: () => null };
    const plugins = (client: Record<string, unknown>) => {
      const plugin = nativeDomBrowser();
      (plugin.config as (config: unknown) => void)({ test: { deps: { optimizer: { client } } } });
      const optimizeDeps = { rolldownOptions: { plugins: [userPlugin] } };
      (plugin.configEnvironment as (name: string, config: any) => void)("client", {
        optimizeDeps
      });
      (plugin.configResolved as (config: unknown) => void)({
        root: optimizerFixture,
        server: { fs: { allow: [] } }
      });
      return optimizeDeps.rolldownOptions.plugins as any[];
    };
    const [kept, added, ...rest] = plugins({});
    expect(kept).toBe(userPlugin);
    expect(rest).toEqual([]);
    expect(added.name).toBe("native-dom:testing-library-dom-esm");
    const domPackage = join(optimizerFixture, "node_modules/@testing-library/dom");
    expect(added.resolveId("@testing-library/dom")).toBe(join(domPackage, "lib/dom.esm.js"));
    expect(added.resolveId("@testing-library/dom/lib/index.js")).toBeNull();
    // Nothing with the optimizer off.
    expect(plugins({ enabled: false })).toEqual([userPlugin]);
    // Nothing without a "module" field.
    writeFileSync(
      join(domPackage, "package.json"),
      JSON.stringify({ name: "@testing-library/dom", main: "lib/index.js" })
    );
    expect(plugins({})[1].resolveId("@testing-library/dom")).toBeNull();
  });

  it(
    "keeps @testing-library/dom's names in a package that re-exports them",
    {
      timeout: 60_000
    },
    async () => {
      installOptimizerFixture();
      let userPluginRan = false;
      const vitest = await startVitest(
        "test",
        [],
        {
          root: optimizerFixture,
          config: false,
          watch: false,
          reporters: [],
          include: ["reexp.test.js"],
          environment: source("../index.ts")
        },
        {
          plugins: [nativeDomBrowser()],
          cacheDir: join(optimizerFixture, "node_modules/.vite"),
          optimizeDeps: {
            include: ["reexp"],
            rolldownOptions: {
              plugins: [
                {
                  name: "user",
                  resolveId(id: string) {
                    if (id === "@testing-library/dom") userPluginRan = true;
                    return null;
                  }
                }
              ]
            }
          },
          resolve: {
            alias: {
              "@native-dom/runtime/internal": source("../../../runtime/src/internal.ts"),
              "@native-dom/runtime": source("../../../runtime/src/index.ts")
            }
          }
        }
      );
      const files = vitest.state.getFiles();
      await vitest.close();
      const tasks = files.flatMap((file) => [file, ...(file.tasks ?? [])]);
      const failures = tasks
        .filter((task) => task.result?.state === "fail")
        .map((task) => `${task.name}: ${task.result?.errors?.map((e) => e.message).join("; ")}`);
      expect(failures).toEqual([]);
      expect(tasks.filter((task) => task.result?.state === "pass")).toHaveLength(2);
      expect(userPluginRan).toBe(true);
    }
  );

  it("runs browser-mode tests in process", { timeout: 60_000 }, async () => {
    // The project's own commands, for test/fixture/commands*.test.ts: they run here, in
    // Vitest's main process.
    const counted: { testPath: string; sessionId: string }[] = [];
    const log: string[] = [];
    const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
    const where = (context: any) => ({
      mainThread: isMainThread,
      testPath: context.testPath,
      sessionId: context.sessionId,
      provider: context.provider.name
    });
    const commands = {
      where,
      count: (context: any) =>
        counted.push({ testPath: context.testPath, sessionId: context.sessionId }),
      echo: (_context: any, ...args: unknown[]) => ({
        args,
        returned: new TypeError("as a value")
      }),
      fail: (_context: any, message: string) => {
        throw new RangeError(message);
      },
      async delayed(_context: any, name: string, ms: number) {
        log.push(`start ${name}`);
        await sleep(ms);
        log.push(`end ${name}`);
        return name;
      },
      log: () => log,
      async viaContext(context: any) {
        const { mainThread, provider } = await context.triggerCommand("where");
        return { mainThread, provider };
      }
    };
    const vitest = await startVitest(
      "test",
      [],
      {
        root: fixture,
        config: false,
        watch: false,
        reporters: [],
        // The sources, so the test runs before a build.
        environment: source("../index.ts")
      },
      {
        plugins: [nativeDomBrowser()],
        test: { browser: { commands } },
        resolve: {
          alias: {
            "@native-dom/runtime/internal": source("../../../runtime/src/internal.ts"),
            "@native-dom/runtime": source("../../../runtime/src/index.ts")
          }
        }
      }
    );
    const results = vitest.state.getFiles().flatMap((file) => [file, ...(file.tasks ?? [])]);
    await vitest.close();
    const failures = results
      .filter((task) => task.result?.state === "fail")
      .map(
        (task) => `${task.name}: ${task.result?.errors?.map((error) => error.message).join("; ")}`
      );
    expect(failures).toEqual([]);
    // One main-process state for both files, each with its own session.
    expect(counted.map(({ testPath }) => basename(testPath)).sort()).toEqual([
      "commands-shared.test.ts",
      "commands.test.ts"
    ]);
    expect(new Set(counted.map(({ sessionId }) => sessionId)).size).toBe(2);
    expect(results.filter((task) => task.result?.state === "pass").length).toBeGreaterThanOrEqual(
      4
    );
  });
});

describe("nativeDomBrowser() with reused workers", () => {
  const reuseFixture = fileURLToPath(new URL("../../test/browser-reuse-fixture/", import.meta.url));

  // Both plugins' config hooks, then configResolved, as Vite runs them.
  async function configuredWith(plugins: any[], test: Record<string, unknown> = {}) {
    const config = {
      root: fixture,
      cacheDir: "/p/node_modules/.vite",
      server: { fs: { allow: [] } },
      test: { environment: "native-dom", ...test }
    };
    for (const plugin of plugins) await plugin.config(config, { command: "serve", mode: "test" });
    plugins[0].configResolved(config);
    return config.test as Record<string, any>;
  }

  it("runs its reuse setup first and inlines this package and Testing Library's DOM", async () => {
    const test = await configuredWith(
      [nativeDomBrowser(), nativeDom({ reuseWorkers: true, youngGeneration: false })],
      { setupFiles: "./setup.ts", server: { deps: { inline: ["my-lib"] } } }
    );
    expect(test.setupFiles.map((file: string) => basename(file))).toEqual([
      expect.stringMatching(/^reuse\.(ts|js)$/),
      expect.stringMatching(/^reset\.(ts|js)$/),
      expect.stringMatching(/^fetch-ahead\.(ts|js)$/),
      expect.stringMatching(/^setup\.(ts|js)$/),
      "setup.ts",
      expect.stringMatching(/^testing-library-cleanup\.(ts|js)$/)
    ]);
    const inline = test.server.deps.inline.map(String);
    expect(inline).toContain(String(/\/@native-dom\/vitest\/dist\//));
    expect(inline).toContain(String(/\/@testing-library\/(dom|jest-dom)\//));
    expect(inline).toContain("my-lib");
    // Vite's pre-bundled deps, which Vitest would otherwise leave to Node's ESM cache.
    const runsInVite = (id: string) =>
      test.server.deps.inline.some(
        (entry: unknown) =>
          entry instanceof RegExp && entry.source.includes("deps") && entry.test(id)
      );
    expect(runsInVite("/p/node_modules/.vite/deps/solid-js.js?v=1")).toBe(true);
    expect(runsInVite("/p/node_modules/.vite/deps_ssr/solid-js.js")).toBe(true);
    expect(runsInVite("/p/node_modules/.vite-other/deps/solid-js.js")).toBe(false);
    expect(runsInVite("/p/node_modules/solid-js/dist/solid.js")).toBe(false);
  });

  it("leaves a project without reused workers as it was", async () => {
    const test = await configuredWith([nativeDomBrowser(), nativeDom({ youngGeneration: false })]);
    expect(test.setupFiles.map((file: string) => basename(file))).toEqual([
      expect.stringMatching(/^fetch-ahead\.(ts|js)$/),
      expect.stringMatching(/^setup\.(ts|js)$/)
    ]);
    const inline = test.server.deps.inline.map(String);
    expect(inline).not.toContain(String(/\/@native-dom\/vitest\/dist\//));
    expect(inline.some((entry: string) => entry.includes("\\/deps"))).toBe(false);
    expect(inline.some((entry: string) => entry.includes("testing-library"))).toBe(false);
  });

  it("resets the package's modules that Vitest's resetModules skips", () => {
    const dir = "/p/node_modules/@native-dom/vitest/dist";
    const node = (file: string): RunnerModule => ({
      file,
      promise: Promise.resolve(),
      exports: {},
      evaluated: true,
      importers: new Set(["x"])
    });
    const modules = new Map([
      [`${dir}/browser/context.js?v=1`, node(`${dir}/browser/context.js`)],
      [`${dir}/browser/reuse.js?v=1`, node(`${dir}/browser/reuse.js`)],
      [`${dir}/reset.js?v=1`, node(`${dir}/reset.js`)],
      [`${dir}-other/a.js`, node(`${dir}-other/a.js`)]
    ]);
    expect(resetOwnModules(modules, dir, `${dir}/browser/reuse.js`)).toBe(2);
    expect(modules.get(`${dir}/reset.js?v=1`)!.evaluated).toBe(false);
    expect(modules.get(`${dir}/browser/context.js?v=1`)).toEqual({
      file: `${dir}/browser/context.js`,
      promise: undefined,
      exports: undefined,
      evaluated: false,
      importers: new Set()
    });
    for (const id of [`${dir}/browser/reuse.js?v=1`, `${dir}-other/a.js`]) {
      expect(modules.get(id)!.evaluated).toBe(true);
    }
  });

  it("runs every file of a reused worker from a reset document", { timeout: 60_000 }, async () => {
    const threads: { testPath: string; threadId: number }[] = [];
    // A package with module state, pre-bundled by the client optimizer.
    const modules = join(reuseFixture, "node_modules");
    rmSync(modules, { recursive: true, force: true });
    cpSync(join(reuseFixture, "deps/reuse-state"), join(modules, "reuse-state"), {
      recursive: true
    });
    const vitest = await startVitest(
      "test",
      [],
      {
        root: reuseFixture,
        config: false,
        watch: false,
        reporters: [],
        maxWorkers: 1,
        environment: source("../index.ts")
      },
      {
        plugins: [nativeDomBrowser(), nativeDom({ reuseWorkers: true, youngGeneration: false })],
        cacheDir: join(modules, ".vite"),
        optimizeDeps: { include: ["reuse-state"] },
        test: {
          browser: {
            commands: {
              record: (context: any, threadId: number) =>
                threads.push({ testPath: basename(context.testPath), threadId })
            }
          }
        },
        resolve: {
          alias: {
            "@native-dom/runtime/internal": source("../../../runtime/src/internal.ts"),
            "@native-dom/runtime": source("../../../runtime/src/index.ts")
          }
        }
      }
    );
    const results = vitest.state.getFiles().flatMap((file) => [file, ...(file.tasks ?? [])]);
    const setupFiles = vitest.projects[0]!.config.setupFiles.map((file) => basename(file));
    await vitest.close();
    const failures = results
      .filter((task) => task.result?.state === "fail")
      .map((task) => `${task.name}: ${task.result?.errors?.map((e) => e.message).join("; ")}`);
    expect(failures).toEqual([]);
    expect(setupFiles[0]).toMatch(/^reuse\.(ts|js)$/);
    expect(threads.map(({ testPath }) => testPath).sort()).toEqual([
      "first.test.ts",
      "second.test.ts"
    ]);
    // One worker ran both files.
    expect(new Set(threads.map(({ threadId }) => threadId)).size).toBe(1);
    // The client optimizer pre-bundled it (into <cacheDir>/vitest/<hash>/deps/).
    const vite = join(modules, ".vite");
    expect(
      readdirSync(vite, { recursive: true })
        .map(String)
        .filter((f) => f.endsWith("deps/reuse-state.js"))
    ).toHaveLength(1);
  });
});

describe("refreshWarmModulesAfterEntry()", () => {
  function fakeState() {
    const calls: string[] = [];
    // A cached module without a source map, which Vitest reads itself.
    const tmp = join(mkdtempSync(join(tmpdir(), "nd-warm-")), "a");
    writeFileSync(tmp, "export {};");
    const warm = {
      "/src/a.ts": { cached: true, tmp, file: "/src/a.ts", id: "/src/a.ts", url: "/src/a.ts" },
      // Its cache file was deleted since the snapshot.
      "/src/gone.ts": {
        cached: true,
        tmp: `${tmp}-gone`,
        file: "/src/gone.ts",
        id: "/src/gone.ts",
        url: "/src/gone.ts"
      },
      "\0virtual": { externalize: "x", type: "module" }
    };
    const methods = {
      fetch: async (id: string, importer: string | undefined, _environment: string) => {
        calls.push(`fetch ${id} ${importer ?? "-"}`);
        return { code: "", file: id, id, url: id };
      },
      fetchWarmModules: async (environment: string, files: string[]) => {
        calls.push(`warm ${environment} ${files.join(",")}`);
        return warm;
      },
      other: () => "other"
    };
    // Vitest's rpc answers every property with a remote call.
    const rpc = new Proxy(methods, {
      get: (target, key) => (target as any)[key] ?? (() => `remote ${String(key)}`)
    }) as typeof methods;
    const state = { rpc, ctx: { files: [{ filepath: "/test/a.test.ts" }] } };
    refreshWarmModulesAfterEntry(state);
    return { calls, state, warm, rpc };
  }

  it("asks for the snapshot after the test file's entry and answers dependencies from it", async () => {
    const { calls, state, warm } = fakeState();
    await state.rpc.fetch("/setup.ts", undefined, "client");
    await state.rpc.fetch("/src/a.ts", "/setup.ts", "client");
    expect(calls).toEqual(["fetch /setup.ts -", "fetch /src/a.ts /setup.ts"]);
    await state.rpc.fetch("/test/a.test.ts", undefined, "client");
    expect(await state.rpc.fetch("/src/a.ts", "/test/a.test.ts", "client")).toBe(warm["/src/a.ts"]);
    expect(await state.rpc.fetch("/@id/__x00__virtual", "/test/a.test.ts", "client")).toBe(
      warm["\0virtual"]
    );
    // Not in the snapshot, its cache file gone, the entry itself, another environment: the
    // server answers.
    await state.rpc.fetch("/src/b.ts", "/test/a.test.ts", "client");
    await state.rpc.fetch("/src/gone.ts", "/test/a.test.ts", "client");
    await state.rpc.fetch("/src/a.ts", undefined, "client");
    await state.rpc.fetch("/src/a.ts", "/test/a.test.ts", "ssr");
    expect(calls).toEqual([
      "fetch /setup.ts -",
      "fetch /src/a.ts /setup.ts",
      "fetch /test/a.test.ts -",
      "warm client /test/a.test.ts",
      "fetch /src/b.ts /test/a.test.ts",
      "fetch /src/gone.ts /test/a.test.ts",
      "fetch /src/a.ts -",
      "fetch /src/a.ts /test/a.test.ts"
    ]);
  });

  it("takes a new snapshot for each test file a reused worker runs", async () => {
    const { calls, state } = fakeState();
    await state.rpc.fetch("/test/a.test.ts", undefined, "client");
    await state.rpc.fetch("/test/a.test.ts", undefined, "client");
    state.ctx = { files: [{ filepath: "/test/b.test.ts" }] };
    await state.rpc.fetch("/test/b.test.ts", undefined, "client");
    expect(calls.filter((call) => call.startsWith("warm"))).toEqual([
      "warm client /test/a.test.ts",
      "warm client /test/b.test.ts"
    ]);
  });

  // A server whose modules import each other as Vite's SSR transform writes it; it answers
  // each fetch when the test lets it (release()), and logs what it was asked.
  function moduleServer(graph: Record<string, string[]>, failing = new Set<string>()) {
    const calls: string[] = [];
    const pending: (() => void)[] = [];
    const code = (id: string) =>
      (graph[id] ?? [])
        .map(
          (dep, i) =>
            `const __vite_ssr_import_${i}__ = await __vite_ssr_import__(${JSON.stringify(dep)}, {importedNames:["x"]});`
        )
        .concat('const later = () => __vite_ssr_dynamic_import__("/src/lazy.ts");')
        .join("\n");
    const rpc = {
      fetch: (id: string, importer: string | undefined, _environment: string, options?: any) => {
        calls.push(`fetch ${id} ${importer ?? "-"}${options?.cached ? " cached" : ""}`);
        return new Promise<any>((resolve, reject) =>
          pending.push(() =>
            failing.has(id)
              ? reject(new Error(`failed ${id} from ${importer}`))
              : resolve({
                  code: code(id),
                  file: `/p${id}`,
                  id: `/p${id}`,
                  url: id,
                  invalidate: true
                })
          )
        );
      },
      resolve: async (id: string, importer: string | undefined, _environment: string) => {
        calls.push(`resolve ${id} ${importer ?? "-"}`);
        return { id, file: id, url: id.replace(/^\/p/, "") };
      },
      fetchWarmModules: async (..._args: unknown[]) => ({
        "/src/warm.ts": { externalize: "file:///p/src/warm.ts", type: "module" }
      })
    };
    // Answers every fetch asked so far, and those they lead to, until none is left.
    const release = async () => {
      for (let i = 0; i < 50; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        pending.splice(0).forEach((answer) => answer());
      }
    };
    return { calls, rpc, release };
  }

  it("fetches a module's static imports at once and answers the runner's fetch with them", async () => {
    const server = moduleServer({
      "/test/a.test.ts": ["/src/a.ts", "/src/b.ts", "/src/warm.ts", "node:fs", "vitest"],
      "/src/a.ts": ["/src/c.ts", "/src/b.ts", "react"],
      "/src/b.ts": ["/src/c.ts"]
    });
    const state = { rpc: server.rpc, ctx: { files: [{ filepath: "/p/test/a.test.ts" }] } };
    refreshWarmModulesAfterEntry(state);
    const entry = state.rpc.fetch("/test/a.test.ts", undefined, "client", { cached: false });
    await server.release();
    await entry;
    // The entry's imports, in parallel, and theirs as each arrives; each module once, and
    // neither the module in the snapshot nor what the runner answers itself.
    expect(server.calls).toEqual([
      "fetch /test/a.test.ts -",
      "fetch /src/a.ts /p/test/a.test.ts",
      "fetch /src/b.ts /p/test/a.test.ts",
      "fetch /src/c.ts /p/src/a.ts",
      "fetch react /p/src/a.ts"
    ]);
    const a = await state.rpc.fetch("/src/a.ts", "/p/test/a.test.ts", "client", { cached: false });
    expect(a.id).toBe("/p/src/a.ts");
    // Another importer of a `/` URL gets the same module; a bare specifier is resolved from
    // its importer, so only that importer's request answers it.
    await state.rpc.fetch("/src/c.ts", "/p/src/b.ts", "client", { cached: false });
    await state.rpc.fetch("react", "/p/src/a.ts", "client", { cached: false });
    expect(server.calls).toHaveLength(5);
    const other = state.rpc.fetch("react", "/p/src/b.ts", "client", { cached: false });
    // Asked for again (a reused module's importActual), or with `cached`: the server answers.
    const again = state.rpc.fetch("/src/a.ts", "/p/test/a.test.ts", "client", { cached: false });
    const cached = state.rpc.fetch("/src/b.ts", "/p/test/a.test.ts", "client", { cached: true });
    await server.release();
    await Promise.all([other, again, cached]);
    expect(server.calls.slice(5)).toEqual([
      "fetch react /p/src/b.ts",
      "fetch /src/a.ts /p/test/a.test.ts",
      "fetch /src/b.ts /p/test/a.test.ts cached"
    ]);
  });

  it("fetches a module whose request ahead failed again, with the runner's arguments", async () => {
    const server = moduleServer(
      { "/test/a.test.ts": ["/src/a.ts"], "/src/b.ts": ["/src/a.ts"] },
      new Set(["/src/a.ts"])
    );
    const state = { rpc: server.rpc, ctx: { files: [{ filepath: "/p/test/a.test.ts" }] } };
    refreshWarmModulesAfterEntry(state);
    const entry = state.rpc.fetch("/test/a.test.ts", undefined, "client");
    await server.release();
    await entry;
    const fetched = state.rpc.fetch("/src/a.ts", "/p/src/b.ts", "client", { cached: false });
    const failure = expect(fetched).rejects.toThrow("failed /src/a.ts from /p/src/b.ts");
    await server.release();
    await failure;
    expect(server.calls).toEqual([
      "fetch /test/a.test.ts -",
      "fetch /src/a.ts /p/test/a.test.ts",
      "fetch /src/a.ts /p/src/b.ts"
    ]);
  });

  it("starts the later setup files and the test file as the runner imports them", async () => {
    const server = moduleServer({ "/test/a.test.ts": ["/src/a.ts"] });
    const state = {
      rpc: server.rpc,
      ctx: { files: [{ filepath: "/p/test/a.test.ts" }] },
      config: { setupFiles: ["/p/reuse.js", "/p/fetch-ahead.js", "/p/setup.js", "/p/own.ts"] },
      environment: { name: "native-dom", viteEnvironment: "client" }
    };
    refreshWarmModulesAfterEntry(state);
    // Already fetched and evaluated by the runner before the test file's entry arrives.
    await Promise.all([
      state.rpc.fetch("/src/a.ts", "/p/setup.js", "client", { cached: false }),
      server.release()
    ]);
    server.calls.length = 0;
    // As fileURLToPath() gives it on Windows, where Vitest's setupFiles have forward slashes.
    fetchEntriesAhead("\\p\\fetch-ahead.js", state);
    await server.release();
    expect(server.calls).toEqual([
      "resolve /p/setup.js -",
      "resolve /p/own.ts -",
      "resolve /p/test/a.test.ts -",
      "fetch /setup.js -",
      "fetch /own.ts -",
      "fetch /test/a.test.ts -"
    ]);
    // The runner's own resolve and fetch of each get those answers.
    for (const file of ["/p/setup.js", "/p/own.ts", "/p/test/a.test.ts"]) {
      const { url } = await state.rpc.resolve(file, undefined, "client");
      await state.rpc.fetch(url, undefined, "client", { cached: false });
    }
    expect(server.calls).toHaveLength(6);
    // A worker running several files (reused workers) starts none of them.
    const several = moduleServer({});
    const reused = {
      ...state,
      rpc: several.rpc,
      ctx: { files: [...state.ctx.files, ...state.ctx.files] }
    };
    refreshWarmModulesAfterEntry(reused);
    fetchEntriesAhead("/p/fetch-ahead.js", reused);
    await several.release();
    expect(several.calls).toEqual([]);
  });

  it("wraps the rpc once and forwards its other calls", () => {
    const { state, rpc } = fakeState();
    const wrapped = state.rpc;
    refreshWarmModulesAfterEntry(state);
    expect(state.rpc).toBe(wrapped);
    expect(state.rpc.other()).toBe("other");
    expect(state.rpc.fetchWarmModules).not.toBe(rpc.fetchWarmModules);
  });

  // A file as Vitest's fs module cache writes it: the code, then the map after the separator.
  function cachedModule(dir: string, name: string, file: string) {
    const tmp = join(dir, name);
    // "é" makes the file a two-byte string when read whole, as @vuetify/v0's chunks are.
    writeFileSync(
      tmp,
      `export const e = "é";\n//# vitestSourceMap={"version":3,"mappings":"AAAA"}`
    );
    return { cached: true, tmp, file, id: file, url: file, invalidate: false };
  }

  it("reads cached modules as their code and the source map when it is asked for", async () => {
    const dir = mkdtempSync(join(tmpdir(), "nd-maps-"));
    try {
      const own = cachedModule(dir, "own", "/p/src/own.ts");
      const warmDependency = cachedModule(dir, "warm-dep", "/p/node_modules/warm/index.mjs");
      const plain = { code: "", file: "/p/src/plain.ts", id: "/p/src/plain.ts", url: "/x" };
      // Vitest 5.1.0 writes the map into the code: left to Vitest.
      const inline = cachedModule(dir, "inline", "/p/src/inline.ts");
      writeFileSync(
        inline.tmp,
        "export {};\n//# sourceMappingURL=data:application/json;base64,e30="
      );
      const rpc = {
        fetch: async (id: string, ..._rest: unknown[]): Promise<any> =>
          id === "/p/src/own.ts" ? own : id === "/p/src/inline.ts" ? inline : plain,
        fetchWarmModules: async (..._args: unknown[]): Promise<Record<string, any>> => ({
          "/p/node_modules/warm/index.mjs": warmDependency,
          "/p/src/plain.ts": plain
        })
      };
      const state = { rpc, ctx: { files: [{ filepath: "/test/a.test.ts" }] } };
      refreshWarmModulesAfterEntry(state);
      const read = await state.rpc.fetch("/p/src/own.ts", "/test/a.test.ts", "client");
      expect(read).not.toHaveProperty("cached");
      expect(read).not.toHaveProperty("tmp");
      expect(read).toMatchObject({ file: "/p/src/own.ts", id: "/p/src/own.ts", invalidate: false });
      expect(read.code).toBe('export const e = "é";');
      expect(read.sourceMap).toBe('{"version":3,"mappings":"AAAA"}');
      // Read once: Vitest asks for it for every stack frame it maps.
      rmSync(own.tmp);
      expect(read.sourceMap).toBe('{"version":3,"mappings":"AAAA"}');
      expect(await state.rpc.fetch("/p/src/plain.ts", "/test/a.test.ts", "client")).toBe(plain);
      expect(await state.rpc.fetch("/p/src/inline.ts", "/test/a.test.ts", "client")).toBe(inline);
      // Vitest's own snapshot: each entry read when the runner asks for it.
      const warm = (await state.rpc.fetchWarmModules("client", ["/test/a.test.ts"]))!;
      expect(Object.hasOwn(warm, "/p/node_modules/warm/index.mjs")).toBe(true);
      expect(warm["/p/src/plain.ts"]).toBe(plain);
      rmSync(warmDependency.tmp);
      // Gone before it was read: left to Vitest's own read, which reports it.
      expect(warm["/p/node_modules/warm/index.mjs"]).toBe(warmDependency);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
