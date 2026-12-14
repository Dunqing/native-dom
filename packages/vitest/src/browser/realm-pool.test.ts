import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { createVitest, startVitest } from "vitest/node";
import { nativeDomBrowser, realmPool } from "./index.js";
import { heapLimit, RealmBudget } from "../node/realm-pool.js";

const testDir = fileURLToPath(new URL("../../test/", import.meta.url));
const MiB = 1024 ** 2;

describe("managed realm workers", () => {
  it("retires a lone fork at either threshold, not before", () => {
    const budget = new RealmBudget();
    const worker = {};
    expect(budget.shouldRecycle(worker, 600 * MiB - 1, 400 * MiB - 1)).toBe(false);
    expect(budget.shouldRecycle(worker, 600 * MiB, 300 * MiB)).toBe(true);
    expect(budget.shouldRecycle(worker, 500 * MiB, 400 * MiB)).toBe(true);
  });

  it("shares only the unused portion of live workers' memory budgets", () => {
    const budget = new RealmBudget();
    const small = {};
    const busy = {};
    // The first fork uses half its share. The second can use 1.25 shares.
    expect(budget.shouldRecycle(small, 300 * MiB, 150 * MiB)).toBe(false);
    expect(budget.shouldRecycle(busy, 750 * MiB, 350 * MiB)).toBe(false);
    expect(budget.shouldRecycle(busy, 540 * MiB, 500 * MiB)).toBe(false);
    // Now the first fork's heap uses three quarters, leaving exactly 1.25.
    expect(budget.shouldRecycle(small, 300 * MiB, 300 * MiB)).toBe(false);
    expect(budget.shouldRecycle(busy, 750 * MiB, 350 * MiB)).toBe(true);
    budget.release(small);
    expect(budget.shouldRecycle(busy, 650 * MiB, 100 * MiB)).toBe(true);
  });

  it("bounds borrowing even with spare capacity", () => {
    const budget = new RealmBudget();
    const busy = {};
    budget.shouldRecycle({}, 100 * MiB, 50 * MiB);
    expect(budget.shouldRecycle(busy, 900 * MiB - 1, 600 * MiB - 1)).toBe(false);
    expect(budget.shouldRecycle(busy, 900 * MiB, 200 * MiB)).toBe(true);
    expect(budget.shouldRecycle(busy, 750 * MiB, 600 * MiB)).toBe(true);
  });

  it("does not borrow with a configured heap limit or an incomplete report", () => {
    const budget = new RealmBudget();
    budget.shouldRecycle({}, 100 * MiB, 50 * MiB);
    expect(budget.shouldRecycle({}, 400 * MiB, 250 * MiB, 250 * MiB)).toBe(true);
    expect(budget.shouldRecycle({}, 550 * MiB, 450 * MiB, 700 * MiB)).toBe(false);
    expect(budget.shouldRecycle({}, 600 * MiB, 200 * MiB, 700 * MiB)).toBe(true);
    expect(budget.shouldRecycle({}, undefined, 400 * MiB)).toBe(true);
    expect(budget.shouldRecycle({}, 600 * MiB, undefined)).toBe(true);
  });

  it("uses Vitest's memory units and watch percentage reference", () => {
    expect(heapLimit(undefined, false)).toBe(400 * MiB);
    expect(heapLimit("1MB", false)).toBe(1_000_000);
    expect(heapLimit("2MiB", false)).toBe(2 * 1024 ** 2);
    expect(heapLimit("25%", false)).toBe(heapLimit(0.5, true));
  });

  it("keeps explicit worker, isolation and CLI pool choices", async () => {
    for (const override of [undefined, "threads"] as const) {
      const run = await createVitest(
        "test",
        {
          root: testDir,
          config: false,
          watch: false,
          reporters: [],
          ...(override ? { pool: override } : { isolate: true }),
          maxWorkers: 7
        },
        {
          plugins: [nativeDomBrowser()],
          test: { pool: realmPool() }
        }
      );
      try {
        const { config } = run.projects[0]!;
        expect(config.pool).toBe(override ?? realmPool().name);
        expect(config.isolate).toBe(true);
        expect(config.maxWorkers).toBe(7);
      } finally {
        await run.close();
      }
    }
  });

  it("reports a dead worker and completes the other files", { timeout: 60_000 }, async () => {
    const root = mkdtempSync(join(testDir, "managed-"));
    const exitCode = process.exitCode;
    try {
      writeFileSync(
        join(root, "a.test.js"),
        `
        import { it } from "vitest";
        it("exits by signal", () => {
          if (process.pid === ${process.pid} || !process.send) throw new Error("expected a fork");
          process.kill(process.pid, "SIGKILL");
        });
      `
      );
      for (const name of ["b", "c"]) {
        writeFileSync(
          join(root, name + ".test.js"),
          'import { it } from "vitest"; it("survives", () => {});'
        );
      }
      const run = await startVitest([], {
        root,
        config: false,
        watch: false,
        reporters: [],
        pool: realmPool(),
        maxWorkers: 2,
        isolate: false,
        environment: fileURLToPath(new URL("../index.ts", import.meta.url))
      });
      await run.close();
      const errors = run.state.getUnhandledErrors() as Error[];
      expect(errors.length).toBeGreaterThan(0);
      const tasks = run.state.getFiles().flatMap((file) => file.tasks);
      expect(tasks.filter((task) => task.result?.state === "pass")).toHaveLength(2);
    } finally {
      process.exitCode = exitCode;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reports setup errors from every file in a batch", { timeout: 60_000 }, async () => {
    const exitCode = process.exitCode;
    try {
      const run = await startVitest([], {
        root: join(testDir, "realm-fixture"),
        config: false,
        include: ["a.test.js", "b.test.js"],
        watch: false,
        reporters: [],
        pool: realmPool(),
        maxWorkers: 1,
        isolate: false,
        environment: fileURLToPath(new URL("../index.ts", import.meta.url)),
        environmentOptions: { nativeDom: { browser: "firefox" } }
      });
      await run.close();
      const errors = run.state.getUnhandledErrors() as Error[];
      expect(errors).toHaveLength(2);
      for (const error of errors) expect(error.message).toMatch(/not supported yet/);
    } finally {
      process.exitCode = exitCode;
    }
  });

  it("tears down worker fixtures before the next realm starts", { timeout: 60_000 }, async () => {
    const root = mkdtempSync(join(testDir, "managed-"));
    const log = join(root, "fixtures.log");
    const exitCode = process.exitCode;
    try {
      for (const name of ["first", "second"]) {
        writeFileSync(
          join(root, name + ".test.js"),
          `
          import { appendFileSync } from "node:fs";
          import { test } from "vitest";
          const check = test.extend({
            resource: [async ({}, use) => {
              appendFileSync(${JSON.stringify(log)}, "open ");
              await use(process.pid);
              appendFileSync(${JSON.stringify(log)}, "close ");
            }, { scope: "worker" }]
          });
          check(String(process.pid), ({ resource }) => {});
        `
        );
      }
      const run = await startVitest([], {
        root,
        config: false,
        watch: false,
        reporters: [],
        pool: realmPool(),
        maxWorkers: 1,
        isolate: false,
        environment: fileURLToPath(new URL("../index.ts", import.meta.url))
      });
      await run.close();
      expect(run.state.getUnhandledErrors()).toEqual([]);
      const tasks = run.state.getFiles().flatMap((file) => file.tasks);
      expect(tasks.map((task) => task.result?.state)).toEqual(["pass", "pass"]);
      expect(tasks[0]!.name).toBe(tasks[1]!.name);
      expect(readFileSync(log, "utf8")).toBe("open close open close ");
    } finally {
      process.exitCode = exitCode;
      rmSync(root, { recursive: true, force: true });
    }
  });

  for (const mode of ["reuse", "heap", "rss"] as const) {
    it(`isolates batched files with ${mode} policy`, { timeout: 60_000 }, async () => {
      const root = mkdtempSync(join(testDir, "managed-"));
      try {
        for (let i = 0; i < 3; i++) {
          writeFileSync(
            join(root, i + ".test.js"),
            `
            import { expect, it, vi } from "vitest";
            it(String(process.pid), () => {
              expect(globalThis).toBe(window);
              expect(HTMLElement.prototype.fromOtherFile).toBeUndefined();
              HTMLElement.prototype.fromOtherFile = true;
              expect(document.body.hasChildNodes()).toBe(false);
              document.body.append(document.createElement('p'));
              vi.stubEnv('TZ', 'Asia/Tokyo');
              expect(new Date(0).getTimezoneOffset()).toBe(-540);
              vi.stubEnv('TZ', 'UTC');
              expect(new Date(0).getTimezoneOffset()).toBe(0);
              vi.unstubAllEnvs();
              // Simulate high RSS without allocating hundreds of MiB.
              process.memoryUsage.rss = () => ${mode === "rss" ? 600 * MiB : 600 * MiB - 1};
            });
          `
          );
        }
        const run = await startVitest(
          [],
          {
            root,
            config: false,
            watch: false,
            reporters: [],
            maxWorkers: 1,
            vmMemoryLimit: mode === "heap" ? "1MiB" : undefined
          },
          {
            plugins: [nativeDomBrowser()],
            test: { pool: realmPool() }
          }
        );
        await run.close();
        expect(run.state.getUnhandledErrors()).toEqual([]);
        const tasks = run.state.getFiles().flatMap((file) => file.tasks);
        expect(tasks.map((task) => task.result?.errors ?? []).flat()).toEqual([]);
        expect(tasks.map((task) => task.result?.state)).toEqual(["pass", "pass", "pass"]);
        expect(new Set(tasks.map((task) => task.name)).size).toBe(mode === "reuse" ? 1 : 3);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  }
});
