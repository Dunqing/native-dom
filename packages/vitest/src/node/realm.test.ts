import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { startVitest } from "vitest/node";
import { realmPool } from "../browser/realm-pool.js";

const fixture = fileURLToPath(new URL("../../test/realm-fixture/", import.meta.url));
const collectFixture = fileURLToPath(new URL("../../test/realm-collect-fixture/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

describe("realm mode (Vitest's vm pools)", () => {
  for (const pool of ["vmThreads", "vmForks", "managed"] as const) {
    it(`gives each file its own realm in one ${pool} worker`, { timeout: 60_000 }, async () => {
      const vitest = await startVitest("test", [], {
        root: fixture,
        config: false,
        watch: false,
        reporters: [],
        pool: pool === "managed" ? realmPool() : pool,
        isolate: false,
        maxWorkers: 1,
        // Files in order, so b and c run after a in the same worker.
        sequence: { shuffle: false, concurrent: false },
        fileParallelism: false,
        environment: source("../index.ts")
      });
      const files = vitest.state.getFiles();
      await vitest.close();
      // After close: an error a worker throws once its last file is done arrives late.
      const errors = (vitest.state.getUnhandledErrors() as Error[]).map((e) => e.message);
      const tasks = files.flatMap((file) => [file, ...(file.tasks ?? [])]);
      const failures = tasks
        .filter((task) => task.result?.state === "fail")
        .map((task) => `${task.name}: ${task.result?.errors?.map((e) => e.message).join("; ")}`);
      expect(failures).toEqual([]);
      // e's setImmediate loop is still pending at teardown, which must cancel it.
      expect(errors).toEqual([]);
      expect(files).toHaveLength(8);
      expect(
        tasks.filter((task) => task.type === "test" && task.result?.state === "pass")
      ).toHaveLength(12);
    });
  }

  it("reports a setup that throws, and the worker keeps running", { timeout: 60_000 }, async () => {
    // startVitest sets the exit code for the failed run; this test's process keeps its own.
    const exitCode = process.exitCode;
    const vitest = await startVitest("test", [], {
      root: fixture,
      config: false,
      watch: false,
      reporters: [],
      pool: "vmThreads",
      maxWorkers: 1,
      fileParallelism: false,
      environment: source("../index.ts"),
      environmentOptions: { nativeDom: { browser: "firefox" } }
    });
    // Vitest reports an environment that throws as an error per file.
    await vitest.close();
    const errors = vitest.state.getUnhandledErrors() as Error[];
    process.exitCode = exitCode;
    expect(errors).toHaveLength(8);
    for (const error of errors) expect(error.message).toMatch(/not supported yet/);
  });

  it(
    "lets a disposed realm be collected once its rejection hook ran",
    { timeout: 60_000 },
    async () => {
      // The run's unhandled errors set the exit code; this test's process keeps its own.
      const exitCode = process.exitCode;
      let files: ReturnType<Awaited<ReturnType<typeof startVitest>>["state"]["getFiles"]>;
      let errors: string[];
      try {
        const vitest = await startVitest("test", [], {
          root: collectFixture,
          config: false,
          watch: false,
          reporters: [],
          pool: "forks",
          maxWorkers: 1,
          execArgv: ["--expose-gc", "--experimental-vm-modules"]
        });
        files = vitest.state.getFiles();
        await vitest.close();
        errors = (vitest.state.getUnhandledErrors() as Error[]).map((e) => e.message);
      } finally {
        process.exitCode = exitCode;
      }
      const tasks = files.flatMap((file) => file.tasks ?? []);
      const failures = tasks
        .filter((task) => task.result?.state !== "pass")
        .map((task) => `${task.name}: ${task.result?.errors?.map((e) => e.message).join("; ")}`);
      expect(failures).toEqual([]);
      expect(tasks).toHaveLength(1);
      // The returned promises no handler canceled: one at its window, and the four that
      // rejected after their realm's teardown.
      expect(errors.sort()).toEqual([
        "after teardown",
        "after teardown",
        "host after teardown",
        "host after teardown",
        "reaches host"
      ]);
    }
  );
});
