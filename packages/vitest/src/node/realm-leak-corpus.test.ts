// Runs each way real suites kept a finished realm alive through realm pool files, then checks
// with forced GCs which of those realms were collected. native-dom releases what its own
// window and teardown hold (channels, abort signals, host subclasses) and a finished file's
// process error listeners. It doesn't undo what a dependency leaves on the worker's process,
// fs or global: that realm stays until the worker retires, the NATIVE_DOM_REALM_LEAK warning
// names its file, and the pool's NATIVE_DOM_REALM_LEFTOVER warning names what was left and
// what to change (docs/design/realm-mode.md).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import {
  BaseSequencer,
  startVitest,
  type PoolRunnerInitializer,
  type TestSpecification
} from "vitest/node";
import {
  leakFiles,
  leakMajorGcs,
  leakWarnings,
  leaksEnv,
  realmLeakCode
} from "./realm-leak-warning.js";
import { leftoverCode } from "./realm-leftovers.js";
import { realmPool } from "./realm-pool.js";

const fixtures = fileURLToPath(new URL("../../test/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Each runs in a file's realm, from a dependency the VM evaluates, and leaves its hooks behind.
// Hooks that outlive the realm do nothing: any function the realm made keeps it, and one that
// read the finished window would throw into later files.
const patterns: Record<string, string> = {
  // A control: a file that leaves nothing behind.
  none: ``,
  "graceful-fs": `
    const queue = Symbol.for('graceful-fs.queue');
    if (!fs[queue]) {
      const items = [];
      Object.defineProperty(fs, queue, { get: () => items, configurable: true });
      const { close, closeSync } = fs;
      fs.close = function (fd, cb) { return close.call(fs, fd, cb); };
      fs.closeSync = function (fd) { return closeSync.call(fs, fd); };
      const { cwd, chdir } = process;
      process.cwd = function () { return cwd.call(process); };
      process.chdir = function (dir) { return chdir.call(process, dir); };
    }`,
  "signal-exit-3": `
    const emitter = (process.__signal_exit_emitter__ ??= new EventEmitter());
    emitter.on('exit', () => {});
    const { emit, reallyExit } = process;
    process.emit = function (...args) { return emit.apply(this, args); };
    process.reallyExit = function (code) { return reallyExit.call(this, code); };
    process.on('SIGHUP', () => {});`,
  "signal-exit-4": `
    class Emitter { listeners = { exit: [() => {}] }; }
    process[Symbol.for('signal-exit emitter')] = new Emitter();
    process.on('SIGHUP', () => {});`,
  emscripten: `
    process.on('uncaughtException', (error) => { throw error; });
    process.on('unhandledRejection', (reason) => { throw reason; });`,
  "process-events": `
    for (const event of ['exit', 'beforeExit', 'warning', 'message', 'rejectionHandled',
      'uncaughtExceptionMonitor', 'removeListener', 'nd-custom', Symbol.for('nd-custom')]) {
      process.on(event, () => {});
      process.once(event, () => {});
    }`,
  "worker-global": `
    vm.runInThisContext('globalThis').ndLeakHook = () => {};`,
  "message-port": `
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => document;
    port2.addEventListener('message', () => document);
    port2.start();`,
  "abort-timeout": `
    const signal = AbortSignal.timeout(60_000);
    signal.addEventListener('abort', () => document);
    document.addEventListener('click', () => document, { signal });`,
  // An aborted composite signal: Node's AbortSignal.any() keeps it while a source can still abort.
  "abort-any-timeout": `
    const controller = new AbortController();
    AbortSignal.any([AbortSignal.timeout(5_000), controller.signal]);
    controller.abort();`,
  "abort-any-listener": `
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal]);
    signal.addEventListener('abort', () => document);
    controller.abort();`,
  // The host's any(), reached through a signal.
  "abort-any-constructor": `
    const controller = new AbortController();
    controller.signal.constructor.any([AbortSignal.timeout(5_000), controller.signal]);
    controller.abort();`,
  "host-subclasses": `
    class LocalURL extends URL {}
    class LocalBlob extends Blob {}
    class LocalFile extends File {}
    class LocalRequest extends Request {}
    globalThis.kept = [new LocalURL('http://localhost/'), new LocalBlob(['a']),
      new LocalFile(['a'], 'a.txt'), new URL('http://localhost/'), new Blob(['b'])];
    class LocalAbortController extends AbortController {}
    const controller = new LocalAbortController();
    const request = new LocalRequest('http://localhost/', { signal: controller.signal });
    request.signal.addEventListener('abort', () => document);
    controller.signal.addEventListener('abort', () => document);
    kept.push(request);`
};

// Realms that stay in memory until the worker retires, by pattern: the rounds whose hooks stay
// reachable from the worker's process, fs or global.
const retained: Record<string, number[]> = {
  // fs.close and process.cwd keep the first round's wrappers; the second sees the queue and
  // leaves fs alone.
  "graceful-fs": [0],
  // process.emit and reallyExit wrap the previous file's, and the listeners stay.
  "signal-exit-3": [0, 1],
  "signal-exit-4": [0, 1],
  // Teardown removes the error listeners only, so exit, beforeExit and the others stay.
  "process-events": [0, 1],
  // The second round replaces the first one's hook.
  "worker-global": [1]
};

// The leftover warning's lines, by what each pattern leaves on process and fs. The worker-global
// hook isn't listed: only the leak warning finds it. Sorted.
const dependency = "leak-patterns";
// What a dependency's line asks for under realmPool(), which runs a file pinned to the node
// environment in a fork of its own.
const pin =
  "Pin the tests that import it and use no DOM to // @vitest-environment node, which run in a " +
  `fork of their own; in the others, mock ${dependency} (vi.mock) where they don't use it, or ` +
  'run them in a project with pool "forks".';
const expectedLeftovers = [
  `  ${dependency} adds a process "SIGHUP" listener when imported; it stays until the worker ` +
    `retires. ${pin} (4 files, such as a-signal-exit-3-0.test.js)`,
  `  ${dependency} adds process "exit", "beforeExit", "warning", "message", ` +
    '"removeListener", "nd-custom", Symbol(nd-custom), "rejectionHandled" and ' +
    '"uncaughtExceptionMonitor" listeners when imported; native-dom removed the "rejectionHandled", ' +
    `"uncaughtExceptionMonitor" ones, the rest stay. ${pin} ` +
    "(2 files, such as a-process-events-0.test.js)",
  `  ${dependency} adds process "uncaughtException" and "unhandledRejection" listeners when ` +
    `imported; native-dom removed them at teardown. ${pin} ` +
    "(2 files, such as a-emscripten-0.test.js)",
  "  a file replaces process.cwd, process.chdir, fs.close, fs.closeSync with its own " +
    "functions, which stay until the worker retires. Restore the originals in afterAll, or " +
    "replace them once for the run. (a-graceful-fs-0.test.js)",
  "  a file replaces process.emit, process.reallyExit with its own functions, which stay " +
    "until the worker retires. Restore the originals in afterAll, or replace them once for " +
    "the run. (2 files, such as a-signal-exit-3-0.test.js)"
].sort();

// The leak warning's lines: each retained realm's file and what likely holds it. Sorted.
const listeners =
  'process "exit", "beforeExit", "warning", "message", "removeListener", "nd-custom" and ' +
  `Symbol(nd-custom) listeners added by ${dependency}`;
const sighup = `a process "SIGHUP" listener added by ${dependency}`;
const expectedLeaks = [
  "  a-graceful-fs-0.test.js (likely held by a replaced process.cwd)",
  `  a-process-events-0.test.js (likely held by ${listeners})`,
  `  a-process-events-1.test.js (likely held by ${listeners})`,
  `  a-signal-exit-3-0.test.js (likely held by ${sighup})`,
  `  a-signal-exit-3-1.test.js (likely held by ${sighup})`,
  `  a-signal-exit-4-0.test.js (likely held by ${sighup})`,
  `  a-signal-exit-4-1.test.js (likely held by ${sighup})`,
  `  a-worker-global-1.test.js (likely held by a function on the worker's global ("ndLeakHook"))`
];

// Registers the realm's global with a registry of the worker's realm. A WeakRef would keep it
// until V8 clears the objects kept during the job, which needn't happen between files.
const register = `
  const host = vm.runInThisContext('globalThis');
  host.ndRealms ??= new host.Array();
  host.ndCollected ??= new host.Array();
  host.ndRegistry ??= new host.FinalizationRegistry(
    host.Array.prototype.push.bind(host.ndCollected)
  );
  host.ndRealms.push(name);
  host.ndRegistry.register(globalThis, name);`;

class ByName extends BaseSequencer {
  override async sort(files: TestSpecification[]) {
    return files.sort((left, right) => left.moduleId.localeCompare(right.moduleId));
  }
}

// Runs root's files in one realmPool() worker with Vitest's private reporter list hidden from
// the workers, as a Vitest without it would. realmHints() reads that list. With `projects`,
// each runs its directory's files on the same realmPool().
async function runUnhinted(root: string, projects?: string[]) {
  const pool = realmPool();
  const unhinted: PoolRunnerInitializer = {
    name: pool.name,
    createPoolWorker(options) {
      const vitest = options.project.vitest as { reporters?: unknown };
      const reporters = vitest.reporters;
      vitest.reporters = undefined;
      try {
        return pool.createPoolWorker(options);
      } finally {
        vitest.reporters = reporters;
      }
    }
  };
  const test = {
    pool: unhinted,
    isolate: false,
    execArgv: ["--expose-gc"],
    environment: source("../index.ts")
  };
  const run = await startVitest([], {
    root,
    config: false,
    watch: false,
    reporters: [],
    maxWorkers: 1,
    sequence: { sequencer: ByName },
    ...test,
    projects: projects?.map((name) => ({
      test: { ...test, name, root: join(root, name) }
    }))
  });
  await run.close();
  expect(run.state.getUnhandledErrors()).toEqual([]);
  const tasks = run.state.getFiles().flatMap((file) => file.tasks);
  expect(tasks.filter((task) => task.result?.state !== "pass")).toEqual([]);
  await new Promise((resolve) => setImmediate(resolve));
  return tasks.length;
}

describe("realm leak corpus", () => {
  // These check which realms the warning names, not when it prints: every report prints.
  beforeAll(() => {
    vi.stubEnv(leaksEnv, "1");
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it(
    "collects each realm native-dom can release and keeps those hooked into the worker",
    { timeout: 120_000 },
    async () => {
      const root = mkdtempSync(join(fixtures, "leak-corpus-"));
      const exitCode = process.exitCode;
      const warnings: { code?: string; message: string }[] = [];
      const onWarning = (warning: Error) => warnings.push(warning);
      process.on("warning", onWarning);
      // Each pattern in two files, so its second file runs over what the first one left.
      const rounds = 2;
      const names = Object.keys(patterns);
      try {
        const dependency = join(root, "node_modules", "leak-patterns");
        mkdirSync(dependency, { recursive: true });
        writeFileSync(
          join(dependency, "package.json"),
          '{"name":"leak-patterns","main":"index.cjs"}'
        );
        writeFileSync(
          join(dependency, "index.cjs"),
          `const fs = require('fs');
        const vm = require('vm');
        const EventEmitter = require('events');
        ${Object.entries(patterns)
          .map(([name, body]) => `exports[${JSON.stringify(name)}] = () => {${body}\n};`)
          .join("\n")}`
        );
        for (const name of names) {
          for (let round = 0; round < rounds; round++) {
            writeFileSync(
              join(root, `a-${name}-${round}.test.js`),
              `import { it } from 'vitest';
            import vm from 'node:vm';
            import patterns from 'leak-patterns';
            const name = ${JSON.stringify(`${name}-${round}`)};
            it(name, () => {
              patterns[${JSON.stringify(name)}]();
              ${register}
            });`
            );
          }
        }
        // A file pinned to the node environment runs in a fork of its own under realmPool(), so
        // the SIGHUP listener it adds stays out of both warnings (LobeChat's xlsx test, which
        // imports tmp).
        writeFileSync(
          join(root, "a-signal-exit-3-node.test.js"),
          `// @vitest-environment node
          import { it } from 'vitest';
          import patterns from 'leak-patterns';
          it('runs outside the realm worker', () => {
            patterns['signal-exit-3']();
          });`
        );
        writeFileSync(
          join(root, "z-check.test.js"),
          `import { expect, it } from 'vitest';
        import vm from 'node:vm';
        it('collects the finished realms', async () => {
          const host = vm.runInThisContext('globalThis');
          const realms = host.ndRealms ?? [];
          const alive = () => realms.filter((name) => !host.ndCollected.includes(name));
          const expected = ${JSON.stringify(
            Object.entries(retained).flatMap(([name, rounds]) =>
              rounds.map((round) => `${name}-${round}`)
            )
          )};
          // At least leakMajorGcs, so the files after this one check every realm.
          for (let i = 0; i < 20 && (i < ${leakMajorGcs} || alive().length > expected.length); i++) {
            await new Promise((resolve) => setTimeout(resolve, 10));
            host.gc();
          }
          expect(realms.length).toBe(${names.length * rounds});
          expect(alive().sort()).toEqual(expected.sort());
        });`
        );
        // The leak check reports a realm after leakFiles later files.
        for (let i = 0; i < leakFiles; i++) {
          writeFileSync(
            join(root, `zz-after-${i}.test.js`),
            `import { it } from 'vitest';\nit('runs', () => {});`
          );
        }
        const run = await startVitest([], {
          root,
          config: false,
          watch: false,
          reporters: [],
          pool: realmPool(),
          isolate: false,
          maxWorkers: 1,
          execArgv: ["--expose-gc"],
          environment: source("../index.ts"),
          sequence: { sequencer: ByName }
        });
        await run.close();
        expect(run.state.getUnhandledErrors()).toEqual([]);
        const tasks = run.state.getFiles().flatMap((file) => file.tasks);
        const failures = tasks
          .filter((task) => task.result?.state !== "pass")
          .map((task) => `${task.name}: ${task.result?.errors?.map((e) => e.message).join("; ")}`);
        expect(failures).toEqual([]);
        expect(tasks).toHaveLength(names.length * rounds + 2 + leakFiles);
        // The pool's end-of-run warning names what each pattern left and what to change.
        await new Promise((resolve) => setImmediate(resolve));
        const leftovers = warnings.filter((warning) => warning.code === leftoverCode);
        expect(leftovers).toHaveLength(1);
        // Example files are relative to the working directory.
        const dir = `${relative(process.cwd(), root)}/`;
        const lines = leftovers[0]!.message.split("\n").slice(1);
        expect(lines.map((line) => line.replaceAll(dir, "")).sort()).toEqual(expectedLeftovers);
        // One end-of-run leak warning, naming the realms that stay and none that were collected.
        const leaks = warnings.filter((warning) => warning.code === realmLeakCode);
        expect(leaks).toHaveLength(1);
        expect(
          leaks[0]!.message
            .split("\n")
            .slice(1)
            .map((line) => line.replaceAll(dir, ""))
        ).toEqual(expectedLeaks);
      } finally {
        process.off("warning", onWarning);
        process.exitCode = exitCode;
        rmSync(root, { recursive: true, force: true });
      }
    }
  );

  it(
    "warns at most leakWarnings times per realmPool() without Vitest's reporter list",
    { timeout: 60_000 },
    async () => {
      const root = mkdtempSync(join(fixtures, "leak-unhinted-"));
      const exitCode = process.exitCode;
      const warnings: { code?: string; message: string }[] = [];
      const onWarning = (warning: Error) => warnings.push(warning);
      process.on("warning", onWarning);
      // Two projects, each run by a worker of its own, as Vitest starts a new worker when one
      // recycles. Each file leaves a function on the worker's global, which keeps its realm.
      const projects = ["a", "b"];
      const hooked = leakWarnings;
      try {
        for (const project of projects) {
          const dir = join(root, project);
          mkdirSync(dir);
          for (let i = 0; i < hooked; i++) {
            writeFileSync(
              join(dir, `a-hook-${i}.test.js`),
              `import { it } from 'vitest';
              import vm from 'node:vm';
              it('hooks', () => {
                vm.runInThisContext('globalThis').ndLeakHook${project}${i} = () => {};
              });`
            );
          }
          writeFileSync(
            join(dir, "b-gc.test.js"),
            `import { it } from 'vitest';
            import vm from 'node:vm';
            it('collects', async () => {
              const host = vm.runInThisContext('globalThis');
              for (let i = 0; i < ${leakMajorGcs}; i++) {
                await new Promise((resolve) => setTimeout(resolve, 10));
                host.gc();
              }
            });`
          );
          for (let i = 0; i < leakFiles; i++) {
            writeFileSync(
              join(dir, `c-after-${i}.test.js`),
              `import { it } from 'vitest';\nit('runs', () => {});`
            );
          }
        }
        const tasks = await runUnhinted(root, projects);
        expect(tasks).toBe(projects.length * (hooked + 1 + leakFiles));
        // Both workers' realms are reported; the pool warns for the first leakWarnings of them.
        const leaks = warnings.filter((warning) => warning.code === realmLeakCode);
        expect(leaks).toHaveLength(leakWarnings);
        expect(leaks.at(-1)!.message).toContain(
          "Further retained realms under this realmPool() aren't reported"
        );
      } finally {
        process.off("warning", onWarning);
        process.exitCode = exitCode;
        rmSync(root, { recursive: true, force: true });
      }
    }
  );

  it(
    "takes back a report whose realm is collected before the worker stops, without Vitest's reporter list",
    { timeout: 60_000 },
    async () => {
      const root = mkdtempSync(join(fixtures, "leak-retracted-"));
      const exitCode = process.exitCode;
      const warnings: { code?: string; message: string }[] = [];
      const onWarning = (warning: Error) => warnings.push(warning);
      process.on("warning", onWarning);
      try {
        // A 2.5 s host timer holds each realm past its check; the last file outlives the timers.
        for (let i = 0; i < 2; i++) {
          writeFileSync(
            join(root, `a-timer-${i}.test.js`),
            `import { it } from 'vitest';
            import vm from 'node:vm';
            it('holds', () => {
              vm.runInThisContext('globalThis').setTimeout(() => {}, 2500);
            });`
          );
        }
        writeFileSync(
          join(root, "b-gc.test.js"),
          `import { it } from 'vitest';
          import vm from 'node:vm';
          it('collects', async () => {
            const host = vm.runInThisContext('globalThis');
            for (let i = 0; i < ${leakMajorGcs}; i++) {
              await new Promise((resolve) => setTimeout(resolve, 10));
              host.gc();
            }
          });`
        );
        for (let i = 0; i < leakFiles; i++) {
          writeFileSync(
            join(root, `c-after-${i}.test.js`),
            `import { it } from 'vitest';\nit('runs', () => {});`
          );
        }
        writeFileSync(
          join(root, "d-wait.test.js"),
          `import { it } from 'vitest';
          import vm from 'node:vm';
          it('outlives the timers', async () => {
            const host = vm.runInThisContext('globalThis');
            await new Promise((resolve) => setTimeout(resolve, 3500));
            host.gc();
            // The FinalizationRegistry callbacks that send the retractions run a task later.
            await new Promise((resolve) => setTimeout(resolve, 50));
          });`
        );
        await runUnhinted(root);
        expect(warnings.filter((warning) => warning.code === realmLeakCode)).toEqual([]);
      } finally {
        process.off("warning", onWarning);
        process.exitCode = exitCode;
        rmSync(root, { recursive: true, force: true });
      }
    }
  );
});
