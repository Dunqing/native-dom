import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { nativeDom } from "./config.js";
import { missingYoungGenerationFlags, youngGenerationFlags } from "./node/young-generation.js";

type Test = {
  execArgv?: string[];
  isolate?: boolean;
  pool?: string | { name: string };
  projects?: unknown[];
  setupFiles?: string | string[];
};

const youngGeneration = { youngGeneration: true };

function apply(test: Test, options: Parameters<typeof nativeDom>[0] = youngGeneration): Test {
  const config = { test };
  (nativeDom(options).config as (config: object) => void)(config);
  return config.test;
}

describe("nativeDom plugin", () => {
  test("fails with a TypeError for an unknown or misspelled option", () => {
    expect(() => nativeDom({ reuseworkers: true } as never)).toThrow(
      new TypeError(
        "nativeDom(options): reuseworkers is not an option; did you mean reuseWorkers? " +
          "Options: youngGeneration, reuseWorkers, isolatedFiles, maxFilesPerWorker. " +
          "https://github.com/Dunqing/native-dom/blob/main/docs/options.md#user-facing"
      )
    );
    expect(() => nativeDom({ layout: true } as never)).toThrow(/layout is not an option\. /);
    expect(() => nativeDom({ youngGeneration: "no" } as never)).toThrow(
      'nativeDom(options): youngGeneration must be true or false, not "no"'
    );
  });

  test("checks isolatedFiles, which needs reuseWorkers", () => {
    expect(() => nativeDom({ reuseWorkers: true, isolatedFiles: "a.test.ts" } as never)).toThrow(
      new TypeError(
        'nativeDom(options): isolatedFiles must be an array of strings, not "a.test.ts". ' +
          "https://github.com/Dunqing/native-dom/blob/main/docs/options.md#user-facing"
      )
    );
    expect(() => nativeDom({ isolatedFiles: ["a.test.ts"] })).toThrow(
      /isolatedFiles needs reuseWorkers: true/
    );
    expect(() => nativeDom({ isolatedFiles: [] })).not.toThrow();
    expect(() => nativeDom({ reuseWorkers: true, isolatedFiles: ["a.test.ts"] })).not.toThrow();
  });

  test("checks maxFilesPerWorker, which needs reuseWorkers", () => {
    expect(() => nativeDom({ maxFilesPerWorker: 4 })).toThrow(
      /maxFilesPerWorker needs reuseWorkers: true/
    );
    for (const limit of [1, 2.5, Infinity]) {
      expect(() => nativeDom({ reuseWorkers: true, maxFilesPerWorker: limit })).toThrow(
        /maxFilesPerWorker must be an integer of at least 2/
      );
    }
    expect(() => nativeDom({ reuseWorkers: true, maxFilesPerWorker: 4 })).not.toThrow();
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

  test("missingYoungGenerationFlags ignores unrelated flags", () => {
    expect(missingYoungGenerationFlags(["--expose-gc", "--max-old-space-size=4096"])).toEqual(
      youngGenerationFlags
    );
  });
});

async function applyReuse(test: Test, options = {}): Promise<Test> {
  const config = { test };
  await (nativeDom({ reuseWorkers: true, ...options }).config as (config: object) => Promise<void>)(
    config
  );
  return config.test;
}

const poolName = (test: Test) => (test.pool as { name: string }).name;
const setupNames = (test: Test) =>
  (test.setupFiles as string[]).map((file) => file.replace(/^.*\//, "").replace(/\.[jt]s$/, ""));

describe("nativeDom({ reuseWorkers: true })", () => {
  test("sets isolate, the pool and the setup files at the root", async () => {
    const test = await applyReuse({ pool: "threads", setupFiles: "./setup.ts" });
    expect(test.isolate).toBe(false);
    expect(poolName(test)).toBe("native-dom-threads");
    expect(setupNames(test)).toEqual(["reset", "setup", "testing-library-cleanup"]);
    expect(poolName(await applyReuse({}))).toBe("native-dom-forks");
  });

  test("sets each inline project up, following the pool it uses", async () => {
    const projects = (
      await applyReuse({
        pool: "threads",
        projects: [
          { test: { name: "inherits" } },
          { extends: false, test: { name: "own" } },
          { test: { pool: "forks", setupFiles: ["./a.ts"] } }
        ]
      })
    ).projects as { test: Test }[];
    expect(projects.map(({ test }) => poolName(test))).toEqual([
      "native-dom-threads",
      "native-dom-forks",
      "native-dom-forks"
    ]);
    expect(projects.every(({ test }) => test.isolate === false)).toBe(true);
    expect(setupNames(projects[2]!.test)).toEqual(["reset", "a", "testing-library-cleanup"]);
  });

  test("is idempotent, and drops a reset the user already listed", async () => {
    const once = await applyReuse({
      pool: "threads",
      setupFiles: ["vitest-environment-native-dom/reset", "./setup.ts"]
    });
    const twice = await applyReuse(once);
    expect(poolName(twice)).toBe("native-dom-threads");
    expect(setupNames(twice)).toEqual(["reset", "setup", "testing-library-cleanup"]);
  });

  test("keeps the young-generation flags off thread pools", async () => {
    const threads = await applyReuse({ pool: "threads" }, youngGeneration);
    expect(threads.execArgv).toBeUndefined();
    expect((await applyReuse(threads, youngGeneration)).execArgv).toBeUndefined();
    expect((await applyReuse({ pool: "forks" }, youngGeneration)).execArgv).toEqual(
      youngGenerationFlags
    );
    expect((await applyReuse({ pool: "forks" })).execArgv).toBeUndefined();
  });

  test("allows Vite to serve the setup files from wherever the package is", () => {
    const resolved = { server: { fs: { allow: ["/workspace"] } } };
    const hook = nativeDom({ reuseWorkers: true }).configResolved as (config: object) => void;
    hook(resolved);
    hook(resolved);
    expect(resolved.server.fs.allow).toHaveLength(2);
    expect(resolved.server.fs.allow[1]).toBe(
      fileURLToPath(new URL(".", import.meta.url)).replace(/\/$/, "")
    );
    const off = { server: { fs: { allow: ["/workspace"] } } };
    (nativeDom().configResolved as (config: object) => void)(off);
    expect(off.server.fs.allow).toEqual(resolved.server.fs.allow);
  });

  test("refuses the vm pools", async () => {
    await expect(applyReuse({ pool: "vmThreads" })).rejects.toThrow(/not "vmThreads"/);
    await expect(applyReuse({ projects: [{ test: { pool: "vmForks" } }] })).rejects.toThrow(
      /not "vmForks"/
    );
  });
});
