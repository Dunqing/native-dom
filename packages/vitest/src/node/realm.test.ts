import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vite-plus/test";
import { BaseSequencer, createVitest, startVitest, type TestSpecification } from "vitest/node";
import { realmPool } from "./realm-pool.js";

const fixture = fileURLToPath(new URL("../../test/realm-fixture/", import.meta.url));
const collectFixture = fileURLToPath(new URL("../../test/realm-collect-fixture/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

describe("realm mode (Vitest's vm pools)", () => {
  for (const [first, maxWorkers, method] of [
    ["node", 1, "run"],
    ["dom", 1, "run"],
    ["node", 2, "run"],
    ["dom", 2, "run"],
    ["node", 1, "collect"]
  ] as const) {
    it(
      `${method}: isolates Node forks and reuses DOM forks (${first} first, ${maxWorkers} workers)`,
      { timeout: 60_000 },
      async () => {
        const root = mkdtempSync(join(fixture, "..", "mixed-"));
        const exitCode = process.exitCode;
        try {
          for (const name of ["node-a", "node-b"]) {
            writeFileSync(
              join(root, `${name}.test.js`),
              `// @vitest-environment node
              import { readFileSync } from 'node:fs';
              import { expect, it } from 'vitest';
              it(String(process.pid), () => {
                expect(typeof document).toBe('undefined');
                const read = () => readFileSync(import.meta.filename + '.missing');
                try { read(); } catch (error) { expect.soft(error instanceof Error).toBe(true); }
                expect(read).toThrow(Error);
                expect(process.execArgv).not.toContain('--experimental-vm-modules');
                expect(process.execArgv).toContain('--trace-warnings');
                const { config, ctx } = globalThis.__vitest_worker__;
                expect(config).toMatchObject({ pool: 'forks', isolate: true });
                expect(ctx.environment.options ?? {}).not.toHaveProperty('@native-dom/vitest/realmPool');
              });`
            );
          }
          for (const name of ["dom-a", "dom-b", "dom-c"]) {
            writeFileSync(
              join(root, `${name}.test.js`),
              `import { expect, it } from 'vitest';
              it(String(process.pid), () => {
                expect(globalThis).toBe(window);
                expect(document.body.childElementCount).toBe(0);
                document.body.append(document.createElement('p'));
                expect(globalThis.fromOtherFile).toBeUndefined();
                globalThis.fromOtherFile = true;
              });`
            );
          }
          class MixedSequencer extends BaseSequencer {
            override async sort(files: TestSpecification[]) {
              return files.sort((left, right) =>
                first === "dom"
                  ? left.moduleId.localeCompare(right.moduleId)
                  : right.moduleId.localeCompare(left.moduleId)
              );
            }
          }
          const run = await createVitest("test", {
            root,
            config: false,
            watch: false,
            reporters: [],
            environment: source("../index.ts"),
            pool: realmPool(),
            isolate: false,
            maxWorkers,
            execArgv: ["--trace-warnings"],
            sequence: { sequencer: MixedSequencer }
          });
          try {
            if (method === "collect") await run.collect([], { staticParse: false });
            else await run.start();
          } finally {
            await run.close();
          }
          expect(run.state.getUnhandledErrors()).toEqual([]);
          const files = run.state.getFiles();
          const tasks = files.flatMap((file) => file.tasks);
          expect([...files, ...tasks].flatMap((task) => task.result?.errors ?? [])).toEqual([]);
          expect(tasks).toHaveLength(5);
          if (method === "run")
            expect(tasks.every((task) => task.result?.state === "pass")).toBe(true);
          const pids = (prefix: string, pool: string) =>
            files
              .filter((file) => file.name.startsWith(prefix) && file.pool === pool)
              .map((file) => file.tasks[0]!.name);
          const node = pids("node", "forks");
          const dom = pids("dom", "vmForks");
          expect(node).toHaveLength(2);
          expect(dom).toHaveLength(3);
          expect(new Set(dom).size).toBeLessThanOrEqual(maxWorkers);
          expect(new Set([...node, ...dom]).size).toBe(new Set(dom).size + 2);
        } finally {
          process.exitCode = exitCode;
          rmSync(root, { recursive: true, force: true });
        }
      }
    );
  }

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
      ).toHaveLength(13);
    });
  }

  it(
    "reports only the file leaving process listeners in a managed fork",
    { timeout: 60_000 },
    async () => {
      const root = mkdtempSync(join(fixture, "..", "retention-"));
      const exitCode = process.exitCode;
      try {
        const dependency = join(root, "node_modules", "hold-callback");
        mkdirSync(dependency, { recursive: true });
        writeFileSync(
          join(dependency, "package.json"),
          '{"name":"hold-callback","main":"index.cjs"}'
        );
        writeFileSync(
          join(dependency, "index.cjs"),
          `module.exports = () => process.on('nd-dep', () => 42);`
        );
        for (const name of ["first", "second"]) {
          writeFileSync(
            join(root, `${name}.test.js`),
            `
          import { expect, it } from 'vitest';
          import install from 'hold-callback';
          const before = process.listenerCount('nd-user');
          it([process.pid, before, process.listenerCount('newListener')].join(':'), () => {
            const temporary = () => {};
            process.on('nd-removed', temporary).off('nd-removed', temporary);
            if (${name === "first"}) {
              process.on('nd-user', () => 23);
              install();
            } else {
              // The first file's teardown removed its listeners after reporting them.
              expect(process.listenerCount('nd-dep')).toBe(0);
            }
          });
        `
          );
        }
        let baseline = 0;
        for (const enabled of [false, true]) {
          vi.stubEnv("NATIVE_DOM_VITEST_RETENTION", enabled ? "1" : undefined);
          const stderr = new PassThrough();
          let output = "";
          stderr.setEncoding("utf8").on("data", (chunk) => {
            output += chunk;
          });
          const run = await startVitest(
            [],
            {
              root,
              config: false,
              watch: false,
              reporters: [],
              pool: realmPool(),
              isolate: false,
              maxWorkers: 1,
              environment: source("../index.ts")
            },
            {},
            { stderr }
          );
          await run.close();
          expect(run.state.getUnhandledErrors()).toEqual([]);
          const files = run.state.getFiles();
          const tasks = files.flatMap((file) => file.tasks);
          expect(tasks.map((task) => task.result?.state)).toEqual(["pass", "pass"]);
          const names = tasks.map((task) => task.name.split(":"));
          expect(names[0]![0]).toBe(names[1]![0]);
          expect(names.map((parts) => parts[1])).toEqual(["0", "0"]);
          const reports = output
            .split("\n")
            .filter((line) => line.startsWith("[native-dom:realm-retention] "));
          if (!enabled) {
            baseline = Number(names[0]![2]);
            expect(reports).toEqual([]);
            continue;
          }
          expect(names.map((parts) => Number(parts[2]))).toEqual([baseline + 1, baseline + 1]);
          expect(reports).toHaveLength(1);
          const file = files.find((entry) => entry.name.includes("first"))!.name;
          expect(JSON.parse(reports[0]!.split("] ")[1]!)).toEqual({
            file,
            listeners: [
              { source: "project", site: expect.stringContaining(file), events: { "nd-user": 1 } },
              {
                source: "dependency",
                site: expect.stringContaining("hold-callback/index.cjs:"),
                packages: ["hold-callback"],
                projectFrame: expect.stringContaining(file),
                events: { "nd-dep": 1 }
              }
            ],
            properties: []
          });
        }
      } finally {
        vi.unstubAllEnvs();
        process.exitCode = exitCode;
        rmSync(root, { recursive: true, force: true });
      }
    }
  );

  for (const pool of ["realmPool", "vmThreads"] as const) {
    it(
      `${pool}: undoes a finished file's process listeners and process and fs patches`,
      { timeout: 60_000 },
      async () => {
        const root = mkdtempSync(join(fixture, "..", "undo-"));
        const exitCode = process.exitCode;
        try {
          const dependency = join(root, "node_modules", "host-hooks");
          mkdirSync(dependency, { recursive: true });
          writeFileSync(
            join(dependency, "package.json"),
            '{"name":"host-hooks","main":"index.cjs"}'
          );
          // What graceful-fs, signal-exit 3 and 4, Emscripten's Node glue and n8n do, from a
          // dependency the VM evaluates.
          writeFileSync(
            join(dependency, "index.cjs"),
            `const fs = require('fs');
            const EventEmitter = require('events');
            const mark = (fn) => Object.assign(fn, { ndPatched: true });
            module.exports = () => {
              const queue = Symbol.for('graceful-fs.queue');
              if (!fs[queue]) {
                const items = [];
                Object.defineProperty(fs, queue, { get: () => items, configurable: true });
                const { close, closeSync } = fs;
                fs.close = mark(function (fd, cb) { return close.call(fs, fd, cb); });
                fs.closeSync = mark(function (fd) { return closeSync.call(fs, fd); });
                const { cwd, chdir } = process;
                process.cwd = mark(function () { return cwd.call(process); });
                process.chdir = mark(function (dir) { return chdir.call(process, dir); });
              }
              const emitter = (process.__nd_signal_exit__ ??= new EventEmitter());
              emitter.on('exit', () => {});
              const { emit, reallyExit } = process;
              process.emit = mark(function (...args) { return emit.apply(this, args); });
              process.reallyExit = mark(function (code) { return reallyExit.call(this, code); });
              process.on('SIGHUP', () => {});
              process[Symbol.for('nd signal-exit 4')] = new (class Emitter {})();
              process.on('uncaughtException', (error) => { throw error; });
              process.on('unhandledRejection', (reason) => { throw reason; });
              process.once('uncaughtExceptionMonitor', () => {});
              process.on('rejectionHandled', () => {});
              process.on('exit', () => {});
              process.once('beforeExit', () => {});
              process.on('warning', () => {});
              process.on(Symbol.for('nd-event'), () => {});
            };`
          );
          for (const name of ["first", "second"]) {
            writeFileSync(
              join(root, `${name}.test.js`),
              `
            import { expect, it } from 'vitest';
            import fs from 'node:fs';
            import install from 'host-hooks';
            import { threadId } from 'node:worker_threads';
            const state = () => [
              ...process.eventNames().map((event) => String(event) + '=' + process.listenerCount(event)),
              process.__nd_signal_exit__?.listenerCount('exit') ?? 0,
              fs[Symbol.for('graceful-fs.queue')] !== undefined,
              process[Symbol.for('nd signal-exit 4')] !== undefined,
              ...[fs.close, fs.closeSync, process.cwd, process.chdir, process.emit, process.reallyExit]
                .map((fn) => fn.ndPatched === true)
            ].join(',');
            const before = state();
            it([process.pid + '.' + threadId, before].join(':'), async () => {
              // A returned promise's rejection reaches the window through native-dom's
              // process.emit wrapper, which the undo keeps under signal-exit's.
              document.addEventListener('x', () => Promise.reject(new Error('returned')));
              const rejected = () => new Promise((resolve) => {
                const timer = setTimeout(() => resolve('not reported'), 5000);
                addEventListener('unhandledrejection', (event) => {
                  clearTimeout(timer);
                  event.preventDefault();
                  resolve(event.reason.message);
                }, { once: true });
                document.dispatchEvent(new Event('x'));
              });
              expect(await rejected()).toBe('returned');
              install();
              expect(await rejected()).toBe('returned');
              expect(state()).not.toBe(before);
              expect(fs.close.ndPatched).toBe(true);
            });
          `
            );
          }
          const run = await startVitest([], {
            root,
            config: false,
            watch: false,
            reporters: [],
            pool: pool === "realmPool" ? realmPool() : pool,
            isolate: false,
            maxWorkers: 1,
            environment: source("../index.ts")
          });
          await run.close();
          expect(run.state.getUnhandledErrors()).toEqual([]);
          const tasks = run.state.getFiles().flatMap((file) => file.tasks);
          expect(tasks.map((task) => task.result?.state)).toEqual(["pass", "pass"]);
          const names = tasks.map((task) => task.name.split(":"));
          expect(names[0]![0]).toBe(names[1]![0]);
          // The second file starts where the first did; signal-exit 3's emitter stays, empty.
          expect(names[1]![1]).toBe(names[0]![1]);
        } finally {
          process.exitCode = exitCode;
          rmSync(root, { recursive: true, force: true });
        }
      }
    );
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
      expect(tasks).toHaveLength(8);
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
