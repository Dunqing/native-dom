// Temporary measurement for t816 (not committed): false positives and detection of the leak
// check on one realmPool() worker.
import { mkdtempSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { it } from "vite-plus/test";
import { BaseSequencer, startVitest, type PoolRunnerInitializer, type TestSpecification } from "vitest/node";
import { realmLeakCode } from "./realm-leak-warning.js";
import { realmHints } from "./realm-hints.js";
import { realmPool } from "./realm-pool.js";

const fixtures = fileURLToPath(new URL("../../test/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const out = process.env.T816_OUT ?? "/tmp/t816.jsonl";
const files = Number(process.env.T816_FILES ?? 126);
const leakEvery = Number(process.env.T816_LEAK_EVERY ?? 0);
const garbage = Number(process.env.T816_GARBAGE_MB ?? 0);
const runs = Number(process.env.T816_RUNS ?? 1);

const bodies: Record<string, string> = {
  div: `document.createElement('div');`,
  url: `new URL('http://localhost/a?b=1');`,
  blob: `new Blob(['a']);`,
  file: `new File(['a'], 'a.txt');`,
  request: `new Request('http://localhost/');`,
  abort: `const c = new AbortController(); c.signal.addEventListener('abort', () => document); c.abort();`
};
const names = Object.keys(bodies);

class ByName extends BaseSequencer {
  override async sort(f: TestSpecification[]) {
    return f.sort((a, b) => a.moduleId.localeCompare(b.moduleId));
  }
}

const register = `
  const host = vm.runInThisContext('globalThis');
  host.ndRealms ??= new host.Array();
  host.ndCollected ??= new host.Array();
  host.ndRegistry ??= new host.FinalizationRegistry(host.Array.prototype.push.bind(host.ndCollected));
  host.ndRealms.push(name);
  host.ndRegistry.register(globalThis, name);`;

for (let run = 0; run < runs; run++) {
  it(`measure ${run}`, { timeout: 600_000 }, async () => {
    const root = mkdtempSync(join(fixtures, "t816-"));
    const warnings: { code?: string; message: string }[] = [];
    const onWarning = (w: Error) => warnings.push(w);
    process.on("warning", onWarning);
    const raw: string[] = [];
    const retracted: string[] = [];
    const ids = new Map<string, string>();
    const pool = realmPool();
    let wrapped = false;
    const wrap: PoolRunnerInitializer = {
      name: pool.name,
      createPoolWorker(options) {
        const hints = realmHints(options.project.vitest);
        if (hints && !wrapped) {
          wrapped = true;
          const { leaked, collected } = hints;
          hints.leaked = (id, file, retainer) => {
            const n = file?.split("/").pop() ?? "?";
            raw.push(n);
            ids.set(id, n);
            leaked(id, file, retainer);
          };
          hints.collected = (id) => {
            retracted.push(ids.get(id) ?? "?");
            collected(id);
          };
        }
        return pool.createPoolWorker(options);
      }
    };
    const leaking: string[] = [];
    try {
      for (let i = 0; i < files; i++) {
        const body = names[i % names.length]!;
        const name = `a-${String(i).padStart(3, "0")}-${body}`;
        const leak = leakEvery > 0 && i % leakEvery === leakEvery - 1;
        if (leak) leaking.push(`${name}.test.js`);
        writeFileSync(
          join(root, `${name}.test.js`),
          `import { it } from 'vitest';
          import vm from 'node:vm';
          const name = ${JSON.stringify(`${name}.test.js`)};
          it('runs', () => {
            ${bodies[body]}
            ${garbage ? `{ let a = []; for (let i = 0; i < ${garbage} * 16; i++) a.push(new Array(8192).fill(i)); a = null; }` : ""}
            ${leak ? `vm.runInThisContext('globalThis').ndLeakHook${i} = () => {};` : ""}
            ${register}
          });`
        );
      }
      writeFileSync(
        join(root, "z-check.test.js"),
        `import { it } from 'vitest';
        import vm from 'node:vm';
        import fs from 'node:fs';
        it('check', async () => {
          const host = vm.runInThisContext('globalThis');
          for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 20)); host.gc(); }
          const alive = host.ndRealms.filter((n) => !host.ndCollected.includes(n));
          fs.writeFileSync(${JSON.stringify(join(root, "alive.json"))}, JSON.stringify(alive));
        });`
      );
      for (let i = 0; i < 4; i++)
        writeFileSync(join(root, `zz-after-${i}.test.js`), `import { it } from 'vitest';\nit('runs', () => {});`);
      const start = Date.now();
      const vitest = await startVitest([], {
        root,
        config: false,
        watch: false,
        reporters: [],
        pool: wrap,
        isolate: false,
        maxWorkers: 1,
        execArgv: ["--expose-gc"],
        environment: source("../index.ts"),
        sequence: { sequencer: ByName }
      });
      await vitest.close();
      await new Promise((r) => setImmediate(r));
      const ms = Date.now() - start;
      const failed = vitest.state
        .getFiles()
        .flatMap((f) => f.tasks)
        .filter((t) => t.result?.state !== "pass").length;
      const { readFileSync } = await import("node:fs");
      const alive: string[] = JSON.parse(readFileSync(join(root, "alive.json"), "utf8"));
      const summary = warnings.filter((w) => w.code === realmLeakCode);
      const listed = summary[0]?.message.match(/^(\d+) finished/)?.[1] ?? "0";
      const falseRaw = raw.filter((f) => !leaking.includes(f));
      const falseFinal = raw.filter((f) => !leaking.includes(f) && !retracted.includes(f));
      const detected = leaking.filter((f) => raw.includes(f));
      appendFileSync(
        out,
        JSON.stringify({
          files,
          leakEvery,
          garbage,
          ms,
          failed,
          leaking: leaking.length,
          detected: detected.length,
          raw: raw.length,
          falseRaw: falseRaw.length,
          falseFinal: falseFinal.length,
          retracted: retracted.length,
          summaryWarnings: summary.length,
          summaryCount: Number(listed),
          aliveAtEnd: alive.length,
          aliveNotLeaking: alive.filter((n) => !leaking.includes(n)),
          falseFiles: falseRaw.slice(0, 20)
        }) + "\n"
      );
    } finally {
      process.off("warning", onWarning);
      rmSync(root, { recursive: true, force: true });
    }
  });
}
