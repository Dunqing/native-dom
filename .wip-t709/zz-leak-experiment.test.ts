// Throwaway experiment for t709 (not committed): which NATIVE_DOM_REALM_LEAK warnings name a
// realm that a later GC collects in the same worker.
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { it } from "vite-plus/test";
import { BaseSequencer, startVitest, type TestSpecification } from "vitest/node";
import { realmPool } from "./realm-pool.js";

const fixtures = fileURLToPath(new URL("../../test/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const files = Number(process.env.ND_FILES ?? 80);
const churnMb = Number(process.env.ND_CHURN ?? 30);

const patterns: Record<string, string> = {
  none: ``,
  "host-subclasses": `
    class LocalURL extends URL {}
    class LocalBlob extends Blob {}
    class LocalRequest extends Request {}
    globalThis.kept = [new LocalURL('http://localhost/'), new LocalBlob(['a']),
      new URL('http://localhost/'), new Blob(['b'])];
    class LocalAbortController extends AbortController {}
    const controller = new LocalAbortController();
    const request = new LocalRequest('http://localhost/', { signal: controller.signal });
    request.signal.addEventListener('abort', () => document);
    kept.push(request);`,
  "message-port": `
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => document;
    port2.start();`,
  "abort-timeout": `
    const signal = AbortSignal.timeout(60_000);
    signal.addEventListener('abort', () => document);`,
  dom: `
    for (let i = 0; i < 2000; i++) {
      const div = document.createElement('div');
      div.className = 'c' + i;
      div.addEventListener('click', () => div.remove());
      document.body.append(div);
    }`,
  timer: `
    setTimeout(() => document, 1500);`
};
if (process.env.ND_LEAK) patterns.leak = `vm.runInThisContext('globalThis')['ndLeak' + name] = () => document;`;
if (process.env.ND_TRANSIENT) patterns.transient = `vm.runInThisContext('globalThis').setTimeout(() => document, 2500);`;

it("experiment", { timeout: 600_000 }, async () => {
  const root = mkdtempSync(join(fixtures, "leak-exp-"));
  const log = join(root, "log.txt");
  writeFileSync(log, "");
  process.env.ND_EXP_LOG = log;
  const names = Object.keys(patterns);
  for (let i = 0; i < files; i++) {
    const pattern = names[i % names.length]!;
    const name = `${String(i).padStart(3, "0")}-${pattern}`;
    writeFileSync(
      join(root, `f${name}.test.js`),
      `import { it } from 'vitest';
      import vm from 'node:vm';
      import fs from 'node:fs';
      const name = ${JSON.stringify(name)};
      it(name, () => {
        const host = vm.runInThisContext('globalThis');
        if (!host.ndSetup) {
          host.ndSetup = true;
          const write = vm.runInThisContext('(fs, log) => (line) => fs.appendFileSync(log, line + "\\\\n")')(fs, ${JSON.stringify(log)});
          host.ndWrite = write;
          write('worker ' + process.pid);
          process.on('warning', vm.runInThisContext('(write) => (w) => { if (w.code === "NATIVE_DOM_REALM_LEAK") write("warn " + process.pid + " " + w.message.slice(0, 40)); }')(write));
          const perf = process.getBuiltinModule('node:perf_hooks');
          new perf.PerformanceObserver(vm.runInThisContext('(write) => (list) => { for (const e of list.getEntries()) write("gc " + e.detail.kind + " " + e.detail.flags + " t=" + e.startTime.toFixed(1) + " d=" + e.duration.toFixed(1)); }')(write)).observe({ type: 'gc' });
          host.ndRegistry = new host.FinalizationRegistry(vm.runInThisContext('(write) => (n) => write("collected " + process.pid + " " + n + " t=" + performance.now().toFixed(1))')(write));
        }
        host.ndWrite('start ' + process.pid + ' ' + name + ' t=' + Math.round(performance.now()));
        host.ndRegistry.register(globalThis, name);
        ${patterns[pattern]}
        let junk = [];
        for (let i = 0; i < ${churnMb}; i++) junk.push(new Array(128 * 1024).fill(i));
        junk = null;
      });`
    );
  }
  mkdirSync(join(root, "node_modules"), { recursive: true });
  class ByName extends BaseSequencer {
    override async sort(specs: TestSpecification[]) {
      return specs.sort((a, b) => a.moduleId.localeCompare(b.moduleId));
    }
  }
  const summaries: string[] = [];
  const onWarning = (w: Error & { code?: string }) => { if (w.code === "NATIVE_DOM_REALM_LEAK") summaries.push(w.message); };
  process.on("warning", onWarning);
  const run = await startVitest([], {
    root,
    config: false,
    watch: false,
    reporters: [],
    pool: realmPool(),
    isolate: false,
    maxWorkers: 1,
    environment: source("../index.ts"),
    sequence: { sequencer: ByName }
  });
  await run.close();
  await new Promise((r) => setImmediate(r));
  process.off("warning", onWarning);
  appendFileSync(log, "summary " + JSON.stringify(summaries) + "\n");
  const tasks = run.state.getFiles();
  appendFileSync("/tmp/claude-0/s/377747322969/scratchpad/dbg.txt", JSON.stringify({ n: tasks.length, u: run.state.getUnhandledErrors().map(String).slice(0, 3), f: tasks.slice(0, 2).map((f) => [f.name, f.result?.errors?.map((e) => e.message), f.tasks.map((t) => t.result?.errors?.map((e) => e.message))]) }) + "\n");
  for (const f of tasks.slice(0, 3)) console.log(f.name, f.result?.state, f.result?.errors?.map((e) => e.message));
  appendFileSync(
    process.env.ND_OUT ?? "/tmp/claude-0/s/377747322969/scratchpad/exp.txt",
    readFileSync(log, "utf8") + "----\n"
  );
  (await import("node:fs")).rmSync(root, { recursive: true, force: true });
});
