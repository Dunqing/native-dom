import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test, vi } from "vitest";
import { createVitest } from "vitest/node";
import { nativeDom, realmPool } from "./config.js";
import { userMemoryLimit } from "./node/realm-gc.js";
import { implicitWorkerLimit } from "./node/realm-pool.js";

type Test = {
  environment?: string;
  pool?: string | { name: string };
  projects?: unknown[];
};

function apply(test: Test): Test {
  const config = { test };
  (nativeDom().config as (config: object) => void)(config);
  return config.test;
}

// A stand-in vitest-environment-native-dom in root's node_modules: Vitest resolves
// `environment: "native-dom"` to it.
function standInEnvironment(root: string) {
  const environment = join(root, "node_modules", "vitest-environment-native-dom");
  mkdirSync(environment, { recursive: true });
  writeFileSync(join(environment, "package.json"), '{"type":"module","main":"index.js"}');
  writeFileSync(
    join(environment, "index.js"),
    'export default { name: "native-dom", viteEnvironment: "ssr", setup: () => ({ teardown() {} }) };'
  );
}

// Writes a config with nativeDom() at the root and `projects`, source text that can call the
// fixture's workersPlugin(), into a new directory with a stand-in environment. Extending projects
// inherit the plugins of a config file, not those passed to createVitest().
function poolPluginRoot(projects: string): string {
  const fixture = fileURLToPath(new URL("../test/pool-plugin-fixture/", import.meta.url));
  const root = mkdtempSync(join(fixture, "run-"));
  standInEnvironment(root);
  const source = (path: string) => JSON.stringify(fileURLToPath(new URL(path, import.meta.url)));
  writeFileSync(
    join(root, "vitest.config.ts"),
    `import { nativeDom } from ${source("./config.ts")};
    import { workersPlugin } from ${source("../test/pool-plugin-fixture/workers-plugin.ts")};
    export default { plugins: [nativeDom()], test: { projects: ${projects} } };`
  );
  return root;
}

describe("nativeDom plugin", () => {
  test("allows Vite to serve the setup files from wherever the package is", () => {
    const resolved = { server: { fs: { allow: ["/workspace"] } } };
    const hook = nativeDom().configResolved as (config: object) => void;
    hook(resolved);
    hook(resolved);
    expect(resolved.server.fs.allow).toHaveLength(2);
    expect(resolved.server.fs.allow[1]).toBe(
      fileURLToPath(new URL(".", import.meta.url)).replace(/\/$/, "")
    );
  });

  test("defaults native-dom projects to realmPool(), keeping a pool they set", () => {
    const name = realmPool().name;
    const poolOf = (test: Test) => {
      const pool = apply(test).pool;
      return typeof pool === "object" ? pool.name : pool;
    };
    expect(poolOf({ environment: "native-dom" } as Test)).toBe(name);
    expect(poolOf({ environment: "@native-dom/vitest" } as Test)).toBe(name);
    expect(poolOf({ environment: "native-dom", pool: "forks" } as Test)).toBe("forks");
    expect(poolOf({ environment: "jsdom" } as Test)).toBeUndefined();
    // nativeDom() sets the environment the config leaves unset.
    expect(poolOf({})).toBe(name);
    const projects = apply({
      environment: "node",
      projects: [
        { test: { environment: "native-dom" } },
        { extends: true, test: { environment: "native-dom", pool: "threads" } },
        { extends: "./other.config.ts", test: { environment: "native-dom" } },
        { extends: true, test: {} }
      ]
    } as Test).projects as { test: Test }[];
    expect(
      projects.map(({ test }) => (test.pool as { name: string } | undefined)?.name ?? test.pool)
    ).toEqual([name, "threads", undefined, undefined]);
  });

  test("rejects an unknown option", () => {
    expect(() => nativeDom({ supressRealmWarnings: true } as never)).toThrow(
      'Unknown nativeDom() option "supressRealmWarnings". The only option is "suppressRealmWarnings".'
    );
    expect(() => realmPool({ quiet: true } as never)).toThrow(TypeError);
  });

  test('sets `environment: "native-dom"` when the config names no environment', () => {
    expect(apply({}).environment).toBe("native-dom");
    expect(apply({ environment: "jsdom" }).environment).toBe("jsdom");
    // Extending projects get it too; one that extends another file doesn't.
    const inherited = apply({
      projects: [{ extends: true, test: { name: "a" } }, { extends: "./other.config.ts" }]
    });
    expect(inherited.environment).toBe("native-dom");
    const [extending, other] = inherited.projects as { test?: Test }[];
    expect(extending!.test).toMatchObject({
      environment: "native-dom",
      pool: { name: realmPool().name }
    });
    expect(other!.test?.environment).toBeUndefined();
    // A project that names an environment, or one the hook can't read, keeps Vitest's "node"
    // for the projects that name none.
    for (const projects of [
      [
        { extends: true, test: { environment: "node" } },
        { extends: true, test: {} }
      ],
      ["packages/*"],
      [() => ({})]
    ])
      expect(apply({ projects }).environment).toBeUndefined();
  });

  test("resolves the environment it sets in inline projects", async () => {
    const resolved = async (projects: object[]) => {
      const run = await createVitest(
        "test",
        {
          root: fileURLToPath(new URL("../test/", import.meta.url)),
          config: false,
          watch: false,
          reporters: []
        },
        { plugins: [nativeDom()], test: { projects } }
      );
      try {
        return run.projects.map(({ config }) => [
          config.environment,
          (config.pool as unknown as { name?: string }).name ?? config.pool
        ]);
      } finally {
        await run.close();
      }
    };
    const realm = realmPool().name;
    expect(
      await resolved([{ extends: true, test: { name: "a" } }, { test: { name: "b" } }])
    ).toEqual([
      ["native-dom", realm],
      ["native-dom", realm]
    ]);
    // A project that names an environment keeps Vitest's "node" for the others.
    expect(
      await resolved([
        { extends: true, test: { name: "server", environment: "node" } },
        { extends: true, test: { name: "other" } }
      ])
    ).toEqual([
      ["node", "forks"],
      ["node", "forks"]
    ]);
  });

  test("lets a docblock environment replace the one it sets", { timeout: 30_000 }, async () => {
    const root = mkdtempSync(join(fileURLToPath(new URL("../test/", import.meta.url)), "default-"));
    standInEnvironment(root);
    const check = (name: string) =>
      `import { expect, test } from "vitest";
      test("t", () => expect(globalThis.__vitest_worker__.ctx.environment.name).toBe("${name}"));`;
    writeFileSync(join(root, "dom.test.js"), check("native-dom"));
    // Split, or Vitest would read this file's own docblock.
    writeFileSync(join(root, "node.test.js"), `// @vitest-${"environment"} node\n${check("node")}`);
    const vitest = await createVitest(
      "test",
      { root, config: false, watch: false, reporters: [] },
      // Vitest's pool: the stand-in has no setupVM for realmPool().
      { plugins: [nativeDom()], test: { pool: "forks" } }
    );
    try {
      await vitest.start();
      const states = vitest.state.getFiles().map((file) => [file.name, file.result?.state]);
      expect(states.sort()).toEqual([
        ["dom.test.js", "pass"],
        ["node.test.js", "pass"]
      ]);
    } finally {
      await vitest.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("resolves the default to kept realm workers", async () => {
    const run = await createVitest(
      "test",
      {
        root: fileURLToPath(new URL("../test/", import.meta.url)),
        config: false,
        watch: false,
        reporters: []
      },
      { plugins: [nativeDom()], test: { environment: "native-dom" } }
    );
    try {
      expect(run.projects[0]!.config).toMatchObject({ pool: realmPool().name, isolate: false });
    } finally {
      await run.close();
    }
  });

  test("gives realmPool() kept workers, keeping explicit and CLI choices", async () => {
    const root = fileURLToPath(new URL("../test/", import.meta.url));
    const cases = [
      [{}, { pool: realmPool().name, isolate: false }],
      [
        { isolate: true, maxWorkers: 7 },
        { pool: realmPool().name, isolate: true, maxWorkers: 7 }
      ],
      [{ pool: "threads" }, { pool: "threads", isolate: true }]
    ] as const;
    for (const [overrides, expected] of cases) {
      const run = await createVitest(
        "test",
        { root, config: false, watch: false, reporters: [], ...overrides },
        { plugins: [nativeDom()], test: { pool: realmPool() } }
      );
      try {
        const { config } = run.projects[0]!;
        expect(config).toMatchObject(expected);
        if (!("maxWorkers" in overrides) && expected.pool !== "threads") {
          expect(config.maxWorkers).toBeLessThanOrEqual(implicitWorkerLimit());
        }
      } finally {
        await run.close();
      }
    }
  });

  test("leaves out the memory hints on vm pools where the user set vmMemoryLimit", async () => {
    const root = fileURLToPath(new URL("../test/", import.meta.url));
    const cases = [
      [{ pool: "vmThreads", vmMemoryLimit: "512MB" }, true],
      [{ pool: "vmForks", vmMemoryLimit: 0.25 }, true],
      [{ pool: "vmThreads" }, false],
      [{ pool: "vmThreads", vmMemoryLimit: 0 }, false],
      [{ pool: "forks", vmMemoryLimit: "512MB" }, false],
      [{ vmMemoryLimit: "512MB" }, false]
    ] as const;
    for (const [overrides, expected] of cases) {
      const run = await createVitest(
        "test",
        { root, config: false, watch: false, reporters: [], ...overrides },
        { plugins: [nativeDom()], test: { environment: "native-dom" } }
      );
      try {
        // What the project's workers get as setupVM's options, and so whether they skip the hints.
        const options = run.projects[0]!.serializedConfig.environmentOptions;
        expect([overrides, userMemoryLimit(options)]).toEqual([overrides, expected]);
      } finally {
        await run.close();
      }
    }
  });

  test("leaves Vitest's pool to projects whose user turned isolate off", async () => {
    const root = fileURLToPath(new URL("../test/", import.meta.url));
    const warn = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
    const poolsOf = async (cli: object, test: object) => {
      const run = await createVitest(
        "test",
        { root, config: false, watch: false, reporters: [], ...cli },
        { plugins: [nativeDom()], test: { environment: "native-dom", ...test } }
      );
      try {
        return run.projects.map(({ config }) => [config.name, config.pool, config.isolate]);
      } finally {
        await run.close();
      }
    };
    const reset = fileURLToPath(new URL("./reset.ts", import.meta.url));
    try {
      const realm = realmPool().name;
      expect(await poolsOf({ isolate: false }, { setupFiles: [reset] })).toEqual([
        ["", "forks", false]
      ]);
      expect(warn).not.toHaveBeenCalled();
      // Without the reset, files would share a window: one warning.
      expect(await poolsOf({ isolate: false }, {})).toEqual([["", "forks", false]]);
      expect(await poolsOf({}, { isolate: false })).toEqual([["", "forks", false]]);
      // Vitest's filled-in isolate: true isn't the user's choice.
      expect(await poolsOf({}, {})).toEqual([["", realm, false]]);
      expect(
        await poolsOf(
          {},
          {
            projects: [
              { extends: true, test: { name: "off", isolate: false } },
              { extends: true, test: { name: "on" } }
            ]
          }
        )
      ).toEqual([
        ["off", "forks", false],
        ["on", realm, true]
      ]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]![0]).toContain("@native-dom/vitest/reset");
      // An explicit realmPool() stays, with one warning.
      expect(await poolsOf({ isolate: false }, { pool: realmPool() })).toEqual([
        ["", realm, false]
      ]);
      await poolsOf({ isolate: false }, { pool: realmPool() });
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn.mock.calls[1]![0]).toContain('pool: "forks"');
      expect(warn.mock.calls[1]![1]).toMatchObject({ code: "NATIVE_DOM_REALM_ISOLATE" });
    } finally {
      warn.mockRestore();
    }
  });

  test("decides every project's pool before limiting realmPool() workers", async () => {
    const root = fileURLToPath(new URL("../test/", import.meta.url));
    const warn = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
    try {
      const projects = [
        { extends: true, test: { name: "on" } },
        { extends: true, test: { name: "off", isolate: false } }
      ];
      const results = [];
      for (const order of [projects, [...projects].reverse()]) {
        const run = await createVitest(
          "test",
          { root, config: false, watch: false, reporters: [] },
          { plugins: [nativeDom()], test: { environment: "native-dom", projects: order } }
        );
        try {
          const counts = Object.fromEntries(
            run.projects.map(({ config }) => [config.name, [config.pool, config.maxWorkers]])
          );
          results.push(counts);
        } finally {
          await run.close();
        }
      }
      // The same counts in either order. Before, "on" first limited both projects and "off"
      // first limited neither (equal only where implicitWorkerLimit() is Vitest's own count).
      expect(results[0]).toEqual(results[1]);
      expect(results[0]!.off![0]).toBe("forks");
    } finally {
      warn.mockRestore();
    }
  });

  test("gives Vitest's environment back where another plugin replaces the pool", async () => {
    const resolved = async (projects: string, cli: object = {}) => {
      const root = poolPluginRoot(projects);
      const run = await createVitest("test", { root, watch: false, reporters: [], ...cli });
      try {
        return run.projects.map(({ config }) => [
          config.name,
          config.environment,
          (config.pool as unknown as { name?: string }).name ?? config.pool
        ]);
      } finally {
        await run.close();
        rmSync(root, { recursive: true, force: true });
      }
    };
    const realm = realmPool().name;
    const worker = `{ extends: true, plugins: [workersPlugin()], test: { name: "worker" } }`;
    expect(await resolved(`[${worker}, { extends: true, test: { name: "dom" } }]`)).toEqual([
      ["worker", "node", "workers-pool"],
      ["dom", "native-dom", realm]
    ]);
    // A pool from the CLI or the config keeps the environment.
    expect(
      await resolved(`[${worker}, { extends: true, test: { name: "dom" } }]`, { pool: "threads" })
    ).toEqual([
      ["worker", "node", "workers-pool"],
      ["dom", "native-dom", "threads"]
    ]);
    expect(
      await resolved(`[${worker}, { extends: true, test: { name: "dom", pool: "forks" } }]`)
    ).toEqual([
      ["worker", "node", "workers-pool"],
      ["dom", "native-dom", "forks"]
    ]);
    // So does an environment the user wrote.
    expect(
      await resolved(
        `[{ extends: true, plugins: [workersPlugin()], test: { name: "worker", environment: "native-dom" } }]`
      )
    ).toEqual([["worker", "native-dom", "workers-pool"]]);
  });

  test("runs a project whose pool another plugin replaces", { timeout: 30_000 }, async () => {
    // Both projects extend the root, and the Worker project names no environment.
    const root = poolPluginRoot(`[
      { extends: true, plugins: [workersPlugin()], test: { name: "worker", include: ["worker.*"] } },
      // Vitest's pool: the stand-in environment has no setupVM for realmPool().
      { extends: true, test: { name: "dom", include: ["dom.*"], pool: "forks" } }
    ]`);
    const check = (name: string) =>
      `import { expect, test } from "vitest";
      test("t", () => expect(globalThis.__vitest_worker__.ctx.environment.name).toBe("${name}"));`;
    writeFileSync(join(root, "dom.test.js"), check("native-dom"));
    writeFileSync(join(root, "worker.test.js"), check("node"));
    const vitest = await createVitest("test", { root, watch: false, reporters: [] });
    try {
      await vitest.start();
      const states = vitest.state.getFiles().map((file) => [file.name, file.result?.state]);
      expect(states.sort(([a], [b]) => String(a).localeCompare(String(b)))).toEqual([
        ["dom.test.js", "pass"],
        ["worker.test.js", "pass"]
      ]);
      expect(vitest.state.getUnhandledErrors()).toEqual([]);
    } finally {
      await vitest.close();
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("warns once when files select native-dom only by a docblock", async () => {
    const root = mkdtempSync(
      join(fileURLToPath(new URL("../test/", import.meta.url)), "docblock-")
    );
    // A stand-in environment: the warning depends on the name Vitest resolves, not on a window.
    standInEnvironment(root);
    const body = 'import { test } from "vitest"; test("t", () => {});';
    // Split, or Vitest would read this file's own docblock as native-dom.
    writeFileSync(join(root, "dom.test.js"), `// @vitest-${"environment"} native-dom\n${body}`);
    writeFileSync(join(root, "node.test.js"), body);
    const warn = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
    const run = async (test: object, suppressRealmWarnings?: boolean) => {
      const vitest = await createVitest(
        "test",
        { root, config: false, watch: false, reporters: [] },
        { plugins: [nativeDom({ suppressRealmWarnings })], test }
      );
      try {
        await vitest.start();
        return vitest.projects.map(({ config }) => config.pool);
      } finally {
        await vitest.close();
      }
    };
    try {
      // A pool the user sets stays without a warning.
      expect(await run({ pool: "threads" })).toEqual(["threads"]);
      expect(warn).not.toHaveBeenCalled();
      // And with suppressRealmWarnings.
      expect(await run({ environment: "node" }, true)).toEqual(["forks"]);
      expect(warn).not.toHaveBeenCalled();
      expect(await run({ environment: "node" })).toEqual(["forks"]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]![1]).toMatchObject({ code: "NATIVE_DOM_REALM_DOCBLOCK" });
      expect(warn.mock.calls[0]![0]).toMatch(
        /^1 test file selects native-dom .*:\n {2}dom\.test\.js$/s
      );
      // Once per process.
      await run({ environment: "node" });
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      warn.mockRestore();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
