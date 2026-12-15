// Runs each way real suites kept a finished realm alive through realm pool files, then checks
// with forced GCs that every one of those realms was collected.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { BaseSequencer, startVitest, type TestSpecification } from "vitest/node";
import { realmPool } from "./realm-pool.js";

const fixtures = fileURLToPath(new URL("../../test/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// Each runs in a file's realm, from a dependency the VM evaluates, and leaves its hooks behind.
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
    emitter.on('exit', () => document);
    const { emit, reallyExit } = process;
    process.emit = function (...args) { return emit.apply(this, args); };
    process.reallyExit = function (code) { return reallyExit.call(this, code); };
    process.on('SIGHUP', () => document);`,
  "signal-exit-4": `
    class Emitter { listeners = { exit: [() => document] }; }
    process[Symbol.for('signal-exit emitter')] = new Emitter();
    process.on('SIGHUP', () => document);`,
  emscripten: `
    process.on('uncaughtException', (error) => { throw error; });
    process.on('unhandledRejection', (reason) => { throw reason; });`,
  "process-events": `
    for (const event of ['exit', 'beforeExit', 'warning', 'message', 'rejectionHandled',
      'uncaughtExceptionMonitor', 'removeListener', 'nd-custom', Symbol.for('nd-custom')]) {
      process.on(event, () => document);
      process.once(event, () => document);
    }`,
  "worker-global": `
    vm.runInThisContext('globalThis').ndLeakHook = () => document;`,
  "message-port": `
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => document;
    port2.addEventListener('message', () => document);
    port2.start();`,
  "abort-timeout": `
    const signal = AbortSignal.timeout(60_000);
    signal.addEventListener('abort', () => document);
    document.addEventListener('click', () => document, { signal });`,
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

describe("realm leak corpus", () => {
  it("collects every realm that left a known host hook behind", { timeout: 120_000 }, async () => {
    const root = mkdtempSync(join(fixtures, "leak-corpus-"));
    const exitCode = process.exitCode;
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
      writeFileSync(
        join(root, "z-check.test.js"),
        `import { expect, it } from 'vitest';
        import vm from 'node:vm';
        it('collects the finished realms', async () => {
          const host = vm.runInThisContext('globalThis');
          const realms = host.ndRealms ?? [];
          const alive = () => realms.filter((name) => !host.ndCollected.includes(name));
          for (let i = 0; i < 20 && alive().length; i++) {
            await new Promise((resolve) => setTimeout(resolve, 10));
            host.gc();
          }
          expect(realms.length).toBe(${names.length * rounds});
          expect(alive()).toEqual([]);
        });`
      );
      class ByName extends BaseSequencer {
        override async sort(files: TestSpecification[]) {
          return files.sort((left, right) => left.moduleId.localeCompare(right.moduleId));
        }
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
      expect(tasks).toHaveLength(names.length * rounds + 1);
    } finally {
      process.exitCode = exitCode;
      rmSync(root, { recursive: true, force: true });
    }
  });
});
