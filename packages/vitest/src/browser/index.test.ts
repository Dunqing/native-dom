import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { isMainThread } from "node:worker_threads";
import { describe, expect, it } from "vite-plus/test";
import { createVitest, startVitest } from "vitest/node";
import { nativeDomBrowser } from "./index.js";
import { bindingHasLayout, checkLayoutBinding } from "./layout-check.js";
import {
  checkVitestVersions,
  resolveVitestDist,
  resolveVitestDistModule,
  SUPPORTED_VITEST_MAJOR
} from "./vitest-internals.js";

const fixture = fileURLToPath(new URL("../../test/browser-fixture/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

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
    expect(test.environmentOptions).toEqual({
      nativeDom: { layout: true },
      "@native-dom/vitest/browser": { integerTimerIds: true }
    });
    expect(test.pool).toBe("threads");
    expect(test.css).toEqual({ include: /.+/ });
    expect(test.deps.optimizer.client).toEqual({ enabled: true });
  });

  it("puts its setup file first and keeps the project's settings", () => {
    const test = configured({
      setupFiles: "./setup.ts",
      pool: "forks",
      css: false,
      environmentOptions: { nativeDom: { url: "http://localhost/" } },
      server: { deps: { inline: ["my-lib"] } },
      deps: { optimizer: { client: { enabled: false, include: ["dep"] } } }
    });
    expect(test.setupFiles).toHaveLength(2);
    expect(test.setupFiles[0]).toMatch(/setup\.(ts|js)$/);
    expect(test.setupFiles[1]).toBe("./setup.ts");
    expect(test.pool).toBe("forks");
    expect(test.css).toBe(false);
    expect(test.environmentOptions).toEqual({
      nativeDom: { url: "http://localhost/", layout: true },
      "@native-dom/vitest/browser": { integerTimerIds: true }
    });
    expect(test.server.deps.inline).toContain("my-lib");
    expect(test.server.deps.inline.length).toBeGreaterThan(1);
    expect(test.deps.optimizer.client).toEqual({ enabled: false, include: ["dep"] });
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
