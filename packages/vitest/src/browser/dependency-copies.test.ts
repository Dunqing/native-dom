import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { startVitest } from "vitest/node";
import {
  DependencyCopiesPattern,
  packageName,
  type ResolveDifferences
} from "./dependency-copies.js";
import { nativeDomBrowser } from "./index.js";

const fixture = fileURLToPath(new URL("../../test/copies-fixture/", import.meta.url));
const modules = join(fixture, "node_modules");
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const file = (name: string) => join(modules, name, "index.js");

// node_modules from deps/ (node_modules is ignored by git).
function installFixture() {
  rmSync(modules, { recursive: true, force: true });
  for (const name of readdirSync(join(fixture, "deps"))) {
    cpSync(join(fixture, "deps", name), join(modules, name), { recursive: true });
  }
}

const differences = (overrides: Partial<ResolveDifferences> = {}): ResolveDifferences => ({
  root: fixture,
  cacheDir: join(modules, ".vite"),
  alias: [],
  dedupe: [],
  prebundled: [],
  viteConditions: ["node", "development", "import"],
  mainFields: [],
  nodeConditions: ["node", "node-addons", "import", "development"],
  ...overrides
});

function pattern(overrides?: Partial<ResolveDifferences>) {
  const result = new DependencyCopiesPattern();
  result.configure(differences(overrides));
  return result;
}

describe("DependencyCopiesPattern", () => {
  beforeAll(installFixture);

  it("leaves a package in Node when its dependencies resolve alike", () => {
    const copies = pattern();
    for (const name of ["uses-plain", "uses-conditional", "uses-aliased", "uses-prebundled"]) {
      expect(copies.test(file(name))).toBe(false);
    }
  });

  it("inlines a package whose dependency Vite resolves with other export conditions", () => {
    const copies = pattern({ viteConditions: ["browser", "development", "import"] });
    expect(copies.test(file("uses-conditional"))).toBe(true);
    expect(copies.test(file("uses-plain"))).toBe(false);
    // The package itself isn't affected by its own exports.
    expect(copies.test(join(modules, "conditional/browser.js"))).toBe(false);
  });

  it("leaves CommonJS files in Node, whose require() inlining wouldn't change", () => {
    const copies = pattern({ viteConditions: ["browser", "development", "import"] });
    expect(copies.test(file("requires-conditional"))).toBe(false);
    expect(copies.test(join(modules, "uses-conditional/index.cjs"))).toBe(false);
    expect(copies.test(join(modules, "uses-conditional/index.mjs"))).toBe(true);
  });

  it("inlines a package whose dependency is aliased, deduped or pre-bundled", () => {
    expect(pattern({ alias: [{ find: /^aliased$/ }] }).test(file("uses-aliased"))).toBe(true);
    expect(pattern({ alias: [{ find: "aliased" }] }).test(file("uses-aliased"))).toBe(true);
    expect(pattern({ alias: [{ find: "alias" }] }).test(file("uses-aliased"))).toBe(false);
    expect(pattern({ prebundled: ["prebundled"] }).test(file("uses-prebundled"))).toBe(true);
    // An alias of one of the package's subpaths.
    expect(pattern({ alias: [{ find: "aliased/sub.js" }] }).test(file("uses-aliased-sub"))).toBe(
      true
    );
    // Deduped to the root's copy, which is the one Node finds here too.
    expect(pattern({ dedupe: ["plain"] }).test(file("uses-plain"))).toBe(false);
  });

  it("inlines a package that reaches another copy through its dependencies", () => {
    const aliased = pattern({ alias: [{ find: "aliased" }] });
    expect(aliased.test(file("through-uses-aliased"))).toBe(true);
    expect(aliased.test(file("uses-plain"))).toBe(false);
    expect(pattern().test(file("through-uses-aliased"))).toBe(false);
  });

  it("compares mainFields with main for a package without exports", () => {
    const browserMain = join(modules, "plain/package.json");
    writeFileSync(
      browserMain,
      JSON.stringify({ name: "plain", type: "module", main: "index.js", browser: "browser.js" })
    );
    try {
      expect(pattern({ mainFields: ["browser"] }).test(file("uses-plain"))).toBe(true);
      expect(pattern({ mainFields: ["module"] }).test(file("uses-plain"))).toBe(false);
    } finally {
      cpSync(join(fixture, "deps/plain/package.json"), browserMain);
    }
  });

  it("leaves pre-bundled files, Vitest and files outside node_modules alone", () => {
    const copies = pattern({ prebundled: ["prebundled"], alias: [{ find: /^aliased$/ }] });
    const cached = join(modules, ".vite/deps/uses-prebundled.js");
    mkdirSync(join(modules, ".vite/deps"), { recursive: true });
    writeFileSync(cached, "");
    expect(copies.test(cached)).toBe(false);
    expect(copies.test(join(fixture, "src/aliased.js"))).toBe(false);
    expect(copies.test("/project/node_modules/vitest/dist/index.js")).toBe(false);
    expect(copies.test("/project/node_modules/@vitest/browser/dist/index.js")).toBe(false);
  });

  it("follows the environment's runtime dependency but not Vitest's dependencies", () => {
    const env = join(modules, "vitest-environment-native-dom");
    const plugin = join(modules, "@native-dom/vitest");
    cpSync(source("../../../vitest-environment/package.json"), join(env, "package.json"));
    cpSync(source("../../package.json"), join(plugin, "package.json"));
    // Vitest depends on an aliased package. The environment has its own runtime copy.
    cpSync(join(modules, "uses-aliased"), join(modules, "vitest"), { recursive: true });
    for (const dir of [modules, join(plugin, "node_modules")]) {
      cpSync(join(modules, "plain"), join(dir, "@native-dom/runtime"), { recursive: true });
    }
    const peer = pattern({ alias: [{ find: "aliased" }] });
    const alias = pattern({ alias: [{ find: "@native-dom/runtime" }] });
    const dedupe = pattern({ dedupe: ["@native-dom/runtime"] });
    for (const dir of [env, plugin]) {
      const entry = join(dir, "dist/index.js") + "?v=1";
      expect(peer.test(entry)).toBe(false);
      expect(alias.test(entry)).toBe(true);
      expect(dedupe.test(entry)).toBe(true);
    }
    expect(alias.test(join(plugin, "dist/browser/setup.js"))).toBe(false);
    expect(alias.test(join(plugin, "dist/reset.js"))).toBe(true);
  });

  it("matches nothing before it is configured", () => {
    expect(new DependencyCopiesPattern().test(file("uses-aliased"))).toBe(false);
  });

  it("names the package of an optimizeDeps.include entry", () => {
    expect(packageName("solid-js")).toBe("solid-js");
    expect(packageName("solid-js/web")).toBe("solid-js");
    expect(packageName("@solidjs/web/frames")).toBe("@solidjs/web");
    expect(packageName("vitest > @vitest/expect")).toBe("@vitest/expect");
  });
});

describe("nativeDomBrowser() and dependencies left to Node", () => {
  it("loads one copy of a package that a dependency imports", { timeout: 60_000 }, async () => {
    installFixture();
    const vitest = await startVitest(
      "test",
      [],
      {
        root: fixture,
        config: false,
        watch: false,
        reporters: [],
        include: ["copies.test.js"],
        environment: source("../index.ts")
      },
      {
        plugins: [
          nativeDomBrowser(),
          // As Solid's plugin does for its client posture.
          {
            name: "client-browser-condition",
            configEnvironment(name: string) {
              if (name === "client") return { resolve: { conditions: ["browser"] } };
            }
          }
        ],
        cacheDir: join(modules, ".vite"),
        optimizeDeps: { include: ["prebundled"] },
        resolve: {
          alias: {
            "aliased/sub.js": join(fixture, "src/aliased-sub.js"),
            aliased: join(fixture, "src/aliased.js"),
            "@native-dom/runtime/internal": source("../../../runtime/src/internal.ts"),
            "@native-dom/runtime": source("../../../runtime/src/index.ts")
          }
        }
      }
    );
    const files = vitest.state.getFiles();
    await vitest.close();
    const tasks = files.flatMap((entry) => [entry, ...(entry.tasks ?? [])]);
    const failures = tasks
      .filter((task) => task.result?.state === "fail")
      .map((task) => `${task.name}: ${task.result?.errors?.map((e) => e.message).join("; ")}`);
    expect(failures).toEqual([]);
    expect(tasks.filter((task) => task.result?.state === "pass")).toHaveLength(6);
  });
});
