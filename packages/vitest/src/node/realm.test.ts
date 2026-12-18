import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vite-plus/test";
import { BaseSequencer, createVitest, startVitest, type TestSpecification } from "vitest/node";
import { vmRequiresEsm } from "./realm-hints.js";
import { leaksEnv } from "./realm-leak-warning.js";
import { otherDomWarning, realmPool } from "./realm-pool.js";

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
      expect(files).toHaveLength(9);
      expect(
        tasks.filter((task) => task.type === "test" && task.result?.state === "pass")
      ).toHaveLength(20);
    });
  }

  it(
    "reports each file leaving process listeners in a managed fork",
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
            if (!before) {
              process.on('nd-user', () => 23);
              install();
            } else {
              expect(process.listeners('nd-user')[0]()).toBe(23);
              expect(process.listeners('nd-dep')[0]()).toBe(42);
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
          const parsed = reports.map(
            (line) => JSON.parse(line.split("] ")[1]!) as { file: string; listeners: unknown[] }
          );
          expect(parsed.map((report) => report.file).sort()).toEqual([
            "first.test.js",
            "second.test.js"
          ]);
          for (const report of parsed) {
            expect(report).toEqual({
              file: report.file,
              listeners: [
                {
                  source: "project",
                  site: expect.stringContaining(report.file),
                  events: { "nd-user": 1 }
                },
                {
                  source: "dependency",
                  site: expect.stringContaining("hold-callback/index.cjs:"),
                  packages: ["hold-callback"],
                  projectFrame: expect.stringContaining(report.file),
                  events: { "nd-dep": 1 }
                }
              ],
              properties: []
            });
          }
        }
      } finally {
        vi.unstubAllEnvs();
        process.exitCode = exitCode;
        rmSync(root, { recursive: true, force: true });
      }
    }
  );

  for (const pool of ["realmPool", "vmThreads"] as const) {
    it(`${pool}: removes a finished file's process listeners`, { timeout: 60_000 }, async () => {
      const root = mkdtempSync(join(fixture, "..", "error-listeners-"));
      const exitCode = process.exitCode;
      try {
        const dependency = join(root, "node_modules", "error-hooks");
        mkdirSync(dependency, { recursive: true });
        writeFileSync(
          join(dependency, "package.json"),
          '{"name":"error-hooks","main":"index.cjs"}'
        );
        // As Emscripten's Node glue does, from a dependency the VM evaluates.
        writeFileSync(
          join(dependency, "index.cjs"),
          `module.exports = () => {
              process.on('uncaughtException', (error) => { throw error; });
              process.on('unhandledRejection', (reason) => { throw reason; });
              process.once('uncaughtExceptionMonitor', () => {});
              process.on('rejectionHandled', () => {});
              process.on('nd-kept', () => 7);
            };`
        );
        const events = [
          "uncaughtException",
          "unhandledRejection",
          "uncaughtExceptionMonitor",
          "rejectionHandled"
        ];
        for (const name of ["first", "second"]) {
          writeFileSync(
            join(root, `${name}.test.js`),
            `
            import { expect, it } from 'vitest';
            import install from 'error-hooks';
            import { threadId } from 'node:worker_threads';
            const kept = process.listenerCount('nd-kept');
            const counts = ${JSON.stringify(events)}.map((event) => process.listenerCount(event));
            it([process.pid + '.' + threadId, kept, counts.join(',')].join(':'), () => {
              if (kept) throw new Error("a previous file's nd-kept listener stayed");
              install();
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
        expect(names.map((parts) => parts[1])).toEqual(["0", "0"]);
        expect(names[0]![2]).toBe(names[1]![2]);
      } finally {
        process.exitCode = exitCode;
        rmSync(root, { recursive: true, force: true });
      }
    });
  }

  for (const pool of ["realmPool", "vmThreads"] as const) {
    it(
      `${pool}: puts back process state, shared members and node:timers a file replaced`,
      { timeout: 60_000 },
      async () => {
        const root = mkdtempSync(join(fixture, "..", "state-restore-"));
        const exitCode = process.exitCode;
        vi.stubEnv("ND_KEEP", "kept");
        vi.stubEnv("ND_ORIGINAL_CWD", process.cwd());
        try {
          writeFileSync(
            join(root, "a-state.test.js"),
            `
            import { expect, it } from 'vitest';
            import fs from 'node:fs';
            import timers from 'node:timers';
            it('leaves state behind', () => {
              delete process.env.ND_KEEP;
              process.env = { ...process.env, ND_LEAK: '1' };
              process.cwd = () => '/patched';
              const original = fs.close;
              original.ndMarker = 'original';
              fs.close = function patched() { throw new Error('patched'); };
              const wrapped = timers.setTimeout;
              wrapped.ndMarker = 'wrapper';
              timers.setTimeout = function patched() { throw new Error('patched'); };
              const emit = process.emit;
              emit.ndMarker = 'wrapper';
              process.emit = function patched(...args) { return emit.apply(this, args); };
            });
          `
          );
          writeFileSync(
            join(root, "b-check.test.js"),
            `
            import { expect, it } from 'vitest';
            import fs from 'node:fs';
            import timers from 'node:timers';
            it('starts clean', async () => {
              expect(process.env.ND_KEEP).toBe('kept');
              expect(process.env.ND_LEAK).toBeUndefined();
              expect(process.cwd()).toBe(process.env.ND_ORIGINAL_CWD);
              expect(fs.close.ndMarker).toBe('original');
              expect(timers.setTimeout.ndMarker).toBe('wrapper');
              expect(process.emit.ndMarker).toBe('wrapper');
              await new Promise((resolve) => timers.setTimeout(resolve, 1));
              delete process.emit;
            });
          `
          );
          writeFileSync(
            join(root, "c-check.test.js"),
            `
            import { expect, it } from 'vitest';
            it('puts process.emit back after a file deletes it', () => {
              expect(Object.getOwnPropertyDescriptor(process, 'emit')?.value).toBeDefined();
              expect(process.emit.ndMarker).toBe('wrapper');
            });
          `
          );
          class Ordered extends BaseSequencer {
            override async sort(files: TestSpecification[]) {
              return files.sort((left, right) => left.moduleId.localeCompare(right.moduleId));
            }
          }
          const run = await startVitest([], {
            root,
            config: false,
            watch: false,
            reporters: [],
            pool: pool === "realmPool" ? realmPool() : pool,
            isolate: false,
            maxWorkers: 1,
            sequence: { sequencer: Ordered },
            environment: source("../index.ts")
          });
          await run.close();
          expect(run.state.getUnhandledErrors()).toEqual([]);
          const tasks = run.state.getFiles().flatMap((file) => file.tasks);
          expect(tasks.map((task) => task.result?.state)).toEqual(["pass", "pass", "pass"]);
        } finally {
          vi.unstubAllEnvs();
          process.exitCode = exitCode;
          rmSync(root, { recursive: true, force: true });
        }
      }
    );
  }

  for (const pool of ["realmPool", "vmThreads"] as const) {
    // Vitest's vm loader runs require(esm) from Node 24.9 (realm-hints.ts).
    it.skipIf(!vmRequiresEsm())(
      `${pool}: require() of an ES module with a default export returns Node's __esModule facade`,
      { timeout: 60_000 },
      async () => {
        const root = mkdtempSync(join(fixture, "..", "require-esm-"));
        const exitCode = process.exitCode;
        try {
          // As @ant-design/colors: ES module files in a package without "type": "module".
          const esm = join(root, "node_modules", "esm-files");
          mkdirSync(join(esm, "es"), { recursive: true });
          writeFileSync(join(esm, "package.json"), '{"name":"esm-files"}');
          writeFileSync(
            join(esm, "es", "generate.js"),
            "export let count = 0; export const bump = () => ++count; export default function generate() { return 'generated'; }"
          );
          writeFileSync(join(esm, "es", "named.js"), "export const named = 1;");
          writeFileSync(
            join(esm, "es", "own.js"),
            "export const __esModule = false; export default 'own';"
          );
          // Its require() result is generate.js's namespace, as is.
          writeFileSync(
            join(esm, "es", "result.js"),
            "import * as ns from './generate.js'; export { ns as 'module.exports' }; export default 1;"
          );
          // Its require() result is its own namespace, as is.
          writeFileSync(
            join(esm, "es", "self.js"),
            "import * as self from './self.js'; export { self as 'module.exports' }; export default 1;"
          );
          // As @ant-design/icons/lib: Babel's CommonJS output.
          const cjs = join(root, "node_modules", "babel-output");
          mkdirSync(cjs, { recursive: true });
          writeFileSync(join(cjs, "package.json"), '{"name":"babel-output","main":"index.js"}');
          writeFileSync(
            join(cjs, "index.js"),
            `"use strict";
            function _interopRequireDefault(obj) { return obj && obj.__esModule ? obj : { default: obj }; }
            var _generate = _interopRequireDefault(require("esm-files/es/generate"));
            exports.generated = (0, _generate.default)();
            exports.facade = require("esm-files/es/generate");
            exports.again = require("esm-files/es/generate");
            exports.named = require("esm-files/es/named");
            exports.own = require("esm-files/es/own");
            exports.result = require("esm-files/es/result");
            exports.self = require("esm-files/es/self");`
          );
          writeFileSync(
            join(root, "a.test.js"),
            `import { expect, it } from 'vitest';
            import { types } from 'node:util';
            import { generated, facade, again, named, own, result, self } from 'babel-output';
            it('matches Node', () => {
              expect(generated).toBe('generated');
              expect(types.isModuleNamespaceObject(facade)).toBe(true);
              expect(Object.keys(facade)).toEqual(['__esModule', 'bump', 'count', 'default']);
              expect(facade.__esModule).toBe(true);
              expect(again).toBe(facade);
              facade.bump();
              expect(facade.count).toBe(1);
              expect(Object.keys(named)).toEqual(['named']);
              expect(own.__esModule).toBe(false);
              expect(Object.keys(result)).toEqual(['bump', 'count', 'default']);
              expect(Object.keys(self)).toEqual(['default', 'module.exports']);
            });`
          );
          const run = await startVitest([], {
            root,
            config: false,
            watch: false,
            reporters: [],
            pool: pool === "realmPool" ? realmPool() : pool,
            maxWorkers: 1,
            environment: source("../index.ts")
          });
          await run.close();
          expect(run.state.getUnhandledErrors()).toEqual([]);
          const files = run.state.getFiles();
          const tasks = files.flatMap((file) => [file, ...file.tasks]);
          expect(tasks.flatMap((task) => task.result?.errors ?? [])).toEqual([]);
          expect(files[0]!.tasks.map((task) => task.result?.state)).toEqual(["pass"]);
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
    expect(errors).toHaveLength(9);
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
      // The fixture's leak test holds one realm, which warns only with every report on.
      vi.stubEnv(leaksEnv, "1");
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
        vi.unstubAllEnvs();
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

describe("realmPool() with other DOM environments", () => {
  it(
    "warns once per run about files that select happy-dom or jsdom",
    { timeout: 60_000 },
    async () => {
      const root = mkdtempSync(join(fixture, "..", "other-dom-"));
      const exitCode = process.exitCode;
      const warn = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
      try {
        const files = {
          "native.test.js": "",
          "node.test.js": "// @vitest-environment node\n",
          "happy.test.js": "// @vitest-environment happy-dom\n",
          "jsdom.test.js": "/** @vitest-environment jsdom */\n"
        };
        for (const [name, docblock] of Object.entries(files))
          writeFileSync(
            join(root, name),
            `${docblock}import { it } from 'vitest';\nit('runs', () => {});\n`
          );
        const run = await createVitest("test", {
          root,
          config: false,
          watch: false,
          reporters: [],
          environment: source("../index.ts"),
          pool: realmPool(),
          isolate: false,
          maxWorkers: 1
        });
        try {
          await run.start();
          await run.start();
        } finally {
          await run.close();
        }
        // happy-dom and jsdom aren't installed here, so those files fail to
        // load their environment; the warning names them all the same.
        const warnings = warn.mock.calls.filter(
          ([, options]) =>
            (options as { code?: string } | undefined)?.code === "NATIVE_DOM_REALM_ENVIRONMENT"
        );
        expect(warnings.map(([message]) => message)).toEqual([
          otherDomWarning([join(root, "happy.test.js"), join(root, "jsdom.test.js")], root),
          otherDomWarning([join(root, "happy.test.js"), join(root, "jsdom.test.js")], root)
        ]);
        expect(warnings[0]![0]).toContain("\n  happy.test.js\n  jsdom.test.js");
      } finally {
        warn.mockRestore();
        process.exitCode = exitCode;
        rmSync(root, { recursive: true, force: true });
      }
    }
  );

  it("lists at most ten files", () => {
    const paths = Array.from(
      { length: 12 },
      (_, i) => `/root/f${String(i).padStart(2, "0")}.test.js`
    );
    const message = otherDomWarning(paths, "/root");
    expect(message).toMatch(/^realmPool\(\) ran 12 test files that select the happy-dom or jsdom/);
    expect(message).toContain("\n  f09.test.js\n  and 2 more");
    expect(message).not.toContain("f10.test.js");
    expect(otherDomWarning(["/root/a.test.js"], "/root")).toMatch(/ran 1 test file that selects /);
  });
});
