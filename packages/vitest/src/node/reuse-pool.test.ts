import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test, vi } from "vitest";
import type { PoolOptions, PoolTask, PoolWorker, WorkerRequest } from "vitest/node";
import { isListedFile, reusePool, reuseWarning, type VitestNode } from "./reuse-pool.js";
import { loadedCleanups } from "../testing-library-cleanup.js";

const fixture = fileURLToPath(new URL("../fixtures/reuse/", import.meta.url));
const vitestBin = join(
  dirname(createRequire(import.meta.url).resolve("vitest/package.json")),
  "vitest.mjs"
);

/**
 * Runs the fixture's four files in a child Vitest and returns `file:worker` for each one. `cli`
 * puts them in an inline project and passes the pool as `--pool`.
 */
function runFixture(pool: "threads" | "forks", isolated: string[] = [], cli = false): string[] {
  const dir = mkdtempSync(join(tmpdir(), "native-dom-reuse-"));
  const out = join(dir, "workers.txt");
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("VITEST")) env[key] = value;
  }
  try {
    const args = [vitestBin, "run", "--root", fixture, ...(cli ? [`--pool=${pool}`] : [])];
    const result = spawnSync(process.execPath, args, {
      env: {
        ...env,
        ...(cli ? { NATIVE_DOM_FIXTURE_INLINE: "1" } : { NATIVE_DOM_FIXTURE_POOL: pool }),
        NATIVE_DOM_FIXTURE_OUT: out,
        NATIVE_DOM_FIXTURE_ISOLATED: isolated.join(",")
      },
      encoding: "utf8",
      timeout: 60_000
    });
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    return readFileSync(out, "utf8").trim().split("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe.each(["threads", "forks"] as const)("reuseWorkers with %s", (pool) => {
  test("files share workers, and each file evaluates the project's modules again", () => {
    // Every file asserts that the counter in `state.js` starts at 0 for it.
    const workers = runFixture(pool).map((line) => line.slice(line.indexOf(":") + 1));
    expect(workers).toHaveLength(4);
    expect(new Set(workers).size).toBeLessThan(workers.length);
  });

  test("an inline project keeps the module reset under --pool", () => {
    const workers = runFixture(pool, [], true).map((line) => line.slice(line.indexOf(":") + 1));
    expect(workers).toHaveLength(4);
    expect(new Set(workers).size).toBeLessThan(workers.length);
  });

  test("isolatedFiles run on workers no other file uses", () => {
    const lines = runFixture(pool, ["./b.check.js", "**/d.check.js"]);
    const workerOf = new Map(lines.map((line) => line.split(/:(.*)/s) as [string, string]));
    expect([...workerOf.keys()].sort()).toEqual(["a", "b", "c", "d"]);
    // The unlisted files a and c may share a worker or not, depending on the queue order.
    for (const file of ["b", "d"]) {
      const others = lines.filter((line) => !line.startsWith(`${file}:`));
      expect(others.map((line) => line.slice(line.indexOf(":") + 1))).not.toContain(
        workerOf.get(file)
      );
    }
  });
});

class FakeWorker {
  name = "threads";
  sent: WorkerRequest[] = [];
  send(message: WorkerRequest) {
    this.sent.push(message);
  }
}

function fakeVitest(maxWorkers: number) {
  const hooks: (() => void)[] = [];
  return {
    config: { maxWorkers },
    logger: { warn: vi.fn() },
    onClose: (fn: () => void) => hooks.push(fn),
    onTestsRerun: (fn: () => void) => hooks.push(fn),
    end: () => hooks.forEach((fn) => fn())
  };
}

const fakeNode = {
  ThreadsPoolWorker: FakeWorker,
  ForksPoolWorker: FakeWorker,
  version: "5.9.9"
} as unknown as VitestNode;

function runFiles(vitest: ReturnType<typeof fakeVitest>, workers: number, filesPerWorker: number) {
  const pool = reusePool("threads", fakeNode);
  const created: FakeWorker[] = [];
  for (let i = 0; i < workers; i++) {
    const options = { method: "run", project: { vitest } } as unknown as PoolOptions;
    const worker = pool.createPoolWorker(options) as unknown as FakeWorker & PoolWorker;
    worker.send({ type: "start", context: { config: { isolate: false } } } as WorkerRequest);
    for (let file = 0; file < filesPerWorker; file++) {
      worker.send({ type: "run", context: { files: [{}] } } as unknown as WorkerRequest);
    }
    created.push(worker);
  }
  return created;
}

describe("reusePool", () => {
  test("names the worker after the pool and starts it with isolate: true", () => {
    const [worker] = runFiles(fakeVitest(1), 1, 1);
    expect(worker!.name).toBe("native-dom-threads");
    const start = worker!.sent[0] as Extract<WorkerRequest, { type: "start" }>;
    expect(start.context.config.isolate).toBe(true);
  });

  test("warns at the end of a run that started a worker for every file", () => {
    const vitest = fakeVitest(2);
    runFiles(vitest, 3, 1);
    vitest.end();
    expect(vitest.logger.warn).toHaveBeenCalledOnce();
    expect(vitest.logger.warn.mock.calls[0]![0]).toContain("Vitest 5.9.9");
  });

  test("doesn't warn when workers were reused or there were too few files to tell", () => {
    const reused = fakeVitest(2);
    runFiles(reused, 2, 3);
    reused.end();
    const few = fakeVitest(4);
    runFiles(few, 3, 1);
    few.end();
    expect(reused.logger.warn).not.toHaveBeenCalled();
    expect(few.logger.warn).not.toHaveBeenCalled();
  });

  test("reuseWarning compares workers, files and maxWorkers", () => {
    expect(reuseWarning({ workers: 5, files: 5 }, 4, "5.1.1")).toContain("5 test files");
    // Listed files always get a worker of their own: 4 other files on 2 workers were reused.
    expect(reuseWarning({ workers: 4, files: 6, isolated: 2 }, 2, "5.1.1")).toBeUndefined();
    expect(reuseWarning({ workers: 7, files: 7, isolated: 2 }, 2, "5.1.1")).toContain(
      "5 test files"
    );
    expect(reuseWarning({ workers: 4, files: 5 }, 4, "5.1.1")).toBeUndefined();
    expect(reuseWarning({ workers: 4, files: 4 }, 4, "5.1.1")).toBeUndefined();
  });
});

describe("reusePool's isolatedFiles", () => {
  const environment: { name: string; options: object } = {
    name: "native-dom",
    options: { nativeDom: { url: "http://a/" } }
  };
  const project = (vitest: object) => ({ vitest, config: { root: "/p" } });
  const task = (file: string, env = environment) =>
    ({
      project: project(fakeVitest(2)),
      context: { files: [{ filepath: file }], environment: env }
    }) as unknown as PoolTask;

  function worker(vitest = fakeVitest(2), maxFilesPerWorker?: number) {
    const pool = reusePool("threads", fakeNode, ["src/leaky.test.ts"], maxFilesPerWorker);
    const options = { method: "run", project: project(vitest), environment };
    const created = pool.createPoolWorker(options as unknown as PoolOptions);
    created.send({ type: "start", context: { config: {} } } as WorkerRequest);
    return created as PoolWorker & { canReuse(task: PoolTask): boolean };
  }

  const run = (worker: PoolWorker, ...files: string[]) =>
    worker.send({
      type: "run",
      context: { files: files.map((filepath) => ({ filepath })), environment }
    } as unknown as WorkerRequest);

  test("a worker takes other files in the same environment, and refuses listed ones", () => {
    const shared = worker();
    run(shared, "/p/src/a.test.ts");
    expect(shared.canReuse(task("/p/src/b.test.ts"))).toBe(true);
    expect(shared.canReuse(task("/p/src/leaky.test.ts"))).toBe(false);
    expect(shared.canReuse(task("/p/src/b.test.ts", { ...environment, options: {} }))).toBe(false);
  });

  test("a worker that ran a listed file takes nothing else", () => {
    const own = worker();
    run(own, "/p/src/leaky.test.ts");
    expect(own.canReuse(task("/p/src/b.test.ts"))).toBe(false);
  });

  test("a worker takes the remaining files and refuses work after reaching the cap", () => {
    const shared = worker(fakeVitest(2), 2);
    run(shared, "/p/src/a.test.ts");
    const next = task("/p/src/b.test.ts");
    expect(shared.canReuse(next)).toBe(true);
    const batch = task("/p/src/b.test.ts");
    batch.context.files.push(...task("/p/src/c.test.ts").context.files);
    expect(shared.canReuse(batch)).toBe(false);
    run(shared, "/p/src/b.test.ts");
    expect(shared.canReuse(task("/p/src/c.test.ts"))).toBe(false);
  });

  test("warns once when Vitest batches a listed file with others (maxWorkers 1)", () => {
    const vitest = fakeVitest(1);
    run(worker(vitest), "/p/src/a.test.ts", "/p/src/leaky.test.ts");
    run(worker(vitest), "/p/src/leaky.test.ts", "/p/src/c.test.ts");
    expect(vitest.logger.warn).toHaveBeenCalledOnce();
    expect(vitest.logger.warn.mock.calls[0]![0]).toContain("maxWorkers 1");
  });

  test("leaves canReuse to Vitest without isolatedFiles", () => {
    const pool = reusePool("threads", fakeNode);
    const options = { method: "run", project: project(fakeVitest(2)), environment };
    expect(pool.createPoolWorker(options as unknown as PoolOptions).canReuse).toBeUndefined();
  });

  test("isListedFile matches globs relative to the root, and absolute paths", () => {
    expect(isListedFile("/p/src/a.test.ts", "/p", ["src/a.test.ts"])).toBe(true);
    expect(isListedFile("/p/src/deep/a.test.ts", "/p", ["src/**/a.test.ts"])).toBe(true);
    expect(isListedFile("/p/src/a.test.ts", "/p", ["/p/src/*.test.ts"])).toBe(true);
    expect(isListedFile("/p/src/a.test.ts", "/p", ["./src/a.test.ts"])).toBe(true);
    expect(isListedFile("/p/src/a.test.ts", "/p", ["./src/*.test.ts"])).toBe(true);
    expect(isListedFile("/p/src/a.test.ts", "/p", ["a.test.ts"])).toBe(false);
    expect(isListedFile("/p/src/b.test.ts", "/p", ["src/a.test.ts"])).toBe(false);
  });
});

describe("loadedCleanups", () => {
  const cleanup = () => {};
  const vueCleanup = () => {};
  const modules = new Map([
    ["/p/node_modules/@testing-library/react/dist/index.js", { exports: { cleanup } }],
    ["/p/node_modules/@testing-library/react/dist/pure.js", { exports: { cleanup } }],
    ["/p/node_modules/@testing-library/vue/dist/index.js", { exports: { cleanup: vueCleanup } }],
    ["/p/node_modules/@testing-library/preact/dist/esm/pure.mjs", { exports: { cleanup() {} } }],
    ["/p/node_modules/@testing-library/svelte/src/index.js", {}],
    ["/p/src/helpers.js", { exports: { cleanup() {} } }]
  ]);

  test("finds the adapters' entry modules this file loaded", () => {
    expect(loadedCleanups(modules, {})).toEqual(new Set([cleanup, vueCleanup]));
  });

  test("respects the adapters' switches for turning auto cleanup off", () => {
    expect(loadedCleanups(modules, { RTL_SKIP_AUTO_CLEANUP: "1" })).toEqual(new Set([vueCleanup]));
  });

  test("doesn't read the exports of other modules, which a mock may make throw", () => {
    const mocked = new Proxy(
      {},
      {
        get() {
          throw new Error('No "cleanup" export is defined on the mock');
        }
      }
    );
    const withMocks = new Map<string, { exports?: { cleanup?: unknown } }>([
      ["/p/src/breakpoints.ts", { exports: mocked }],
      ["/p/node_modules/@testing-library/react/dist/index.js", { exports: mocked }],
      ...modules
    ]);
    expect(loadedCleanups(withMocks, {})).toEqual(new Set([cleanup, vueCleanup]));
  });

  test("skips a `pure` entry when it is the only one loaded", () => {
    const pure = new Map([
      ["/p/node_modules/@testing-library/react/dist/pure.js", { exports: { cleanup } }]
    ]);
    expect(loadedCleanups(pure, {}).size).toBe(0);
  });

  test("scans the module graph again only when it grew", () => {
    const entries = vi.fn();
    class CountingMap<K, V> extends Map<K, V> {
      override [Symbol.iterator]() {
        entries();
        return super[Symbol.iterator]();
      }
    }
    const node: { exports?: { cleanup?: unknown } } = { exports: { cleanup } };
    const graph = new CountingMap<string, { exports?: { cleanup?: unknown } }>([
      ["/p/node_modules/@testing-library/react/dist/index.js", node],
      ["/p/src/a.test.ts", {}]
    ]);
    expect(loadedCleanups(graph, {})).toEqual(new Set([cleanup]));
    expect(loadedCleanups(graph, {})).toEqual(new Set([cleanup]));
    expect(entries).toHaveBeenCalledTimes(1);
    // Invalidated in place, then evaluated again with new exports.
    const reloaded = () => {};
    node.exports = { cleanup: reloaded };
    expect(loadedCleanups(graph, {})).toEqual(new Set([reloaded]));
    expect(entries).toHaveBeenCalledTimes(1);
    graph.set("/p/node_modules/@testing-library/vue/dist/index.js", {
      exports: { cleanup: vueCleanup }
    });
    expect(loadedCleanups(graph, {})).toEqual(new Set([reloaded, vueCleanup]));
    expect(entries).toHaveBeenCalledTimes(2);
  });
});
