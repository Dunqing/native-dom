import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { createVitest } from "vitest/node";
import { nativeDom, realmPool } from "./config.js";
import { missingYoungGenerationFlags, youngGenerationFlags } from "./node/young-generation.js";

type Test = {
  execArgv?: string[];
  pool?: string | { name: string };
  projects?: unknown[];
};

const youngGeneration = { youngGeneration: true };

function apply(test: Test, options: Parameters<typeof nativeDom>[0] = youngGeneration): Test {
  const config = { test };
  (nativeDom(options).config as (config: object) => void)(config);
  return config.test;
}

describe("nativeDom plugin", () => {
  test("fails with a TypeError for an unknown or misspelled option", () => {
    expect(() => nativeDom({ younggeneration: true } as never)).toThrow(
      new TypeError(
        "nativeDom(options): younggeneration is not an option; did you mean youngGeneration? " +
          "Options: youngGeneration. " +
          "https://github.com/Dunqing/native-dom/blob/main/docs/options.md#user-facing"
      )
    );
    expect(() => nativeDom({ layout: true } as never)).toThrow(/layout is not an option\. /);
    expect(() => nativeDom({ reuseWorkers: true } as never)).toThrow(
      /reuseWorkers is not an option\. /
    );
    expect(() => nativeDom({ youngGeneration: "no" } as never)).toThrow(
      'nativeDom(options): youngGeneration must be true or false, not "no"'
    );
  });

  test("adds the young-generation flags to process pools", () => {
    expect(apply({}).execArgv).toEqual(youngGenerationFlags);
    expect(apply({ pool: "vmForks" }).execArgv).toEqual(youngGenerationFlags);
  });

  test("moves the flags off a project that --pool makes a thread pool", async () => {
    // Resolved project config, after Vitest applied --pool=threads to a project the config hook
    // gave the flags as a forks project.
    const config = {
      pool: "threads",
      execArgv: ["--inspect", ...youngGenerationFlags],
      setupFiles: []
    };
    const hook = nativeDom(youngGeneration).configureVitest as (context: object) => Promise<void>;
    await hook({ project: { config } });
    expect(config.execArgv).toEqual(["--inspect"]);
    const forks = { pool: "forks", execArgv: [...youngGenerationFlags], setupFiles: [] };
    await hook({ project: { config: forks } });
    expect(forks.execArgv).toEqual(youngGenerationFlags);
  });

  test("keeps the user's own values", () => {
    expect(apply({ execArgv: ["--max-semi-space-size=16"] }).execArgv).toEqual([
      "--max-semi-space-size=16",
      "--min-semi-space-size=32"
    ]);
    expect(
      apply({ execArgv: ["--min_semi_space_size=8", "--max-semi-space-size=16"] }).execArgv
    ).toEqual(["--min_semi_space_size=8", "--max-semi-space-size=16"]);
  });

  test("leaves execArgv alone for thread pools, which refuse V8 flags there", () => {
    expect(apply({ pool: "threads" }).execArgv).toBeUndefined();
    expect(apply({ pool: "vmThreads" }).execArgv).toBeUndefined();
  });

  test("adds the flags to inline projects, counting what they inherit", () => {
    const projects = apply({
      execArgv: ["--max-semi-space-size=16"],
      projects: [
        { test: { name: "inherits" } },
        { extends: false, test: { name: "own" } },
        { extends: true, test: { pool: "threads" } },
        "packages/*"
      ]
    }).projects as { test: Test }[];
    expect(projects[0]!.test.execArgv).toEqual(["--min-semi-space-size=32"]);
    expect(projects[1]!.test.execArgv).toEqual(youngGenerationFlags);
    expect(projects[2]!.test.execArgv).toBeUndefined();
  });

  test("is off by default", async () => {
    expect(apply({}, {}).execArgv).toBeUndefined();
    expect(apply({}, { youngGeneration: false }).execArgv).toBeUndefined();
    expect(apply({ projects: [{ test: {} }] }, {}).projects).toEqual([{ test: {} }]);
    const threads = { pool: "threads", execArgv: [...youngGenerationFlags], setupFiles: [] };
    await (nativeDom().configureVitest as (context: object) => Promise<void>)({
      project: { config: threads }
    });
    expect(threads.execArgv).toEqual(youngGenerationFlags);
  });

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
      const pool = apply(test, {}).pool;
      return typeof pool === "object" ? pool.name : pool;
    };
    expect(poolOf({ environment: "native-dom" } as Test)).toBe(name);
    expect(poolOf({ environment: "@native-dom/vitest" } as Test)).toBe(name);
    expect(poolOf({ environment: "native-dom", pool: "forks" } as Test)).toBe("forks");
    expect(poolOf({ environment: "jsdom" } as Test)).toBeUndefined();
    expect(poolOf({})).toBeUndefined();
    const projects = apply(
      {
        environment: "node",
        projects: [
          { test: { environment: "native-dom" } },
          { extends: true, test: { environment: "native-dom", pool: "threads" } },
          { extends: "./other.config.ts", test: { environment: "native-dom" } },
          { extends: true, test: {} }
        ]
      } as Test,
      {}
    ).projects as { test: Test }[];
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
          expect(config.maxWorkers).toBeLessThanOrEqual(4);
        }
      } finally {
        await run.close();
      }
    }
  });

  test("missingYoungGenerationFlags ignores unrelated flags", () => {
    expect(missingYoungGenerationFlags(["--expose-gc", "--max-old-space-size=4096"])).toEqual(
      youngGenerationFlags
    );
  });
});
