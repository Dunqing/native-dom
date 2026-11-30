import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test, vi } from "vitest";
import type { PoolOptions, PoolWorker, WorkerRequest } from "vitest/node";
import { reusePool, reuseWarning, type VitestNode } from "./reuse-pool.js";
import { loadedCleanups } from "./testing-library-cleanup.js";

const fixture = fileURLToPath(new URL("./fixtures/reuse/", import.meta.url));
const vitestBin = join(
  dirname(createRequire(import.meta.url).resolve("vitest/package.json")),
  "vitest.mjs"
);

/** Runs the fixture's four files in a child Vitest and returns the worker each one ran on. */
function runFixture(pool: "threads" | "forks"): string[] {
  const dir = mkdtempSync(join(tmpdir(), "native-dom-reuse-"));
  const out = join(dir, "workers.txt");
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("VITEST")) env[key] = value;
  }
  try {
    const result = spawnSync(process.execPath, [vitestBin, "run", "--root", fixture], {
      env: { ...env, NATIVE_DOM_FIXTURE_POOL: pool, NATIVE_DOM_FIXTURE_OUT: out },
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
    const workers = runFixture(pool);
    expect(workers).toHaveLength(4);
    expect(new Set(workers).size).toBeLessThan(workers.length);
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
    expect(reuseWarning({ workers: 4, files: 5 }, 4, "5.1.1")).toBeUndefined();
    expect(reuseWarning({ workers: 4, files: 4 }, 4, "5.1.1")).toBeUndefined();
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
});
