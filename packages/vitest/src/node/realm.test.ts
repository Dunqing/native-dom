import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { startVitest } from "vitest/node";

const fixture = fileURLToPath(new URL("../../test/realm-fixture/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

describe("realm mode (Vitest's vm pools)", () => {
  for (const pool of ["vmThreads", "vmForks"] as const) {
    it(`gives each file its own realm in one ${pool} worker`, { timeout: 60_000 }, async () => {
      const vitest = await startVitest("test", [], {
        root: fixture,
        config: false,
        watch: false,
        reporters: [],
        pool,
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
      expect(files).toHaveLength(7);
      expect(
        tasks.filter((task) => task.type === "test" && task.result?.state === "pass")
      ).toHaveLength(10);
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
    expect(errors).toHaveLength(7);
    for (const error of errors) expect(error.message).toMatch(/not supported yet/);
  });
});
