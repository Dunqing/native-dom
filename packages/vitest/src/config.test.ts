import { fileURLToPath } from "node:url";
import { describe, expect, test, vi } from "vitest";
import { createVitest } from "vitest/node";
import { nativeDom, realmPool } from "./config.js";
import { implicitWorkerLimit } from "./node/realm-pool.js";

type Test = {
  pool?: string | { name: string };
  projects?: unknown[];
};

function apply(test: Test): Test {
  const config = { test };
  (nativeDom().config as (config: object) => void)(config);
  return config.test;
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
    expect(poolOf({})).toBeUndefined();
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
    try {
      const realm = realmPool().name;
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
      expect(warn).not.toHaveBeenCalled();
      // An explicit realmPool() stays, with one warning.
      expect(await poolsOf({ isolate: false }, { pool: realmPool() })).toEqual([
        ["", realm, false]
      ]);
      await poolsOf({ isolate: false }, { pool: realmPool() });
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]![1]).toMatchObject({ code: "NATIVE_DOM_REALM_ISOLATE" });
    } finally {
      warn.mockRestore();
    }
  });
});
