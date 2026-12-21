// suppressRealmWarnings: the plugins' option and realmPool()'s turn off the realm warnings in
// realmPool() and in Vitest's vmForks pool; without it, the same files warn.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vite-plus/test";
import { BaseSequencer, startVitest, type TestSpecification } from "vitest/node";
import { nativeDom } from "../config.js";
import {
  leakFiles,
  leakMajorGcs,
  leakWarningHeap,
  leaksEnv,
  realmLeakCode
} from "./realm-leak-warning.js";
import { leftoverCode } from "./realm-leftovers.js";
import { realmPool } from "./realm-pool.js";

const fixtures = fileURLToPath(new URL("../../test/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

class ByName extends BaseSequencer {
  override async sort(files: TestSpecification[]) {
    return files.sort((left, right) => left.moduleId.localeCompare(right.moduleId));
  }
}

// A dependency's process listener is reported as a leftover (LEFTOVER; teardown removes it),
// and a function it leaves on the worker's global keeps its file's realm. The first held realm
// is reported 3 files later; then `holds` realms of `mb` MB each make the worker's heap grow
// (LEAK once it passes leakWarningHeap). A happy-dom file under realmPool() warns ENVIRONMENT.
function writeFixture(root: string, otherDom: boolean, holds = 3, mb = 80) {
  const dependency = join(root, "node_modules", "hold-listener");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(join(dependency, "package.json"), '{"name":"hold-listener","main":"index.cjs"}');
  writeFileSync(
    join(dependency, "index.cjs"),
    `module.exports = (mb) => {
      const kept = new Array(mb * 125_000).fill(0.5);
      process.on('nd-held', () => kept);
      const host = require('node:vm').runInThisContext('globalThis');
      (host.ndHeld ??= new host.Array()).push(() => kept);
    };`
  );
  const held = (mb: number) =>
    `import { it } from 'vitest';
    import hold from 'hold-listener';
    it('holds', () => { hold(${mb}); });`;
  const collect = `import { it } from 'vitest';
    import vm from 'node:vm';
    it('collects', () => vm.runInThisContext('globalThis').gc());`;
  writeFileSync(join(root, "a-0.test.js"), held(1));
  for (let i = 1; i <= leakFiles; i++) writeFileSync(join(root, `a-${i}.test.js`), collect);
  for (let i = 0; i < holds; i++) writeFileSync(join(root, `b-hold-${i}.test.js`), held(mb));
  writeFileSync(
    join(root, "c-gc.test.js"),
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
  // The leak check reports a realm after leakFiles later files.
  for (let i = 0; i < leakFiles; i++)
    writeFileSync(
      join(root, `d-after-${i}.test.js`),
      `import { it } from 'vitest';\nit('runs', () => {});`
    );
  if (otherDom)
    writeFileSync(
      join(root, "e-happy.test.js"),
      `// @vitest-${"environment"} happy-dom\nimport { it } from 'vitest';\nit('runs', () => {});`
    );
}

const allCodes = [realmLeakCode, leftoverCode, "NATIVE_DOM_REALM_ENVIRONMENT"];

async function warningCodes(
  pool: "realm" | "realm-quiet" | "vmForks",
  plugin: boolean,
  holds?: number,
  mb?: number,
  reportLeaks = false
): Promise<string[]> {
  const root = mkdtempSync(join(fixtures, "realm-warnings-"));
  const exitCode = process.exitCode;
  const warnings: { code?: string; message: string }[] = [];
  const onWarning = (warning: Error) => warnings.push(warning);
  process.on("warning", onWarning);
  try {
    if (reportLeaks) vi.stubEnv(leaksEnv, "1");
    writeFixture(root, pool !== "vmForks", holds, mb);
    // A vmForks worker warns on its own stderr, which Vitest pipes to this stream.
    const stderr = new PassThrough();
    let output = "";
    stderr.setEncoding("utf8").on("data", (chunk) => {
      output += chunk;
    });
    const run = await startVitest(
      "test",
      [],
      { root, config: false, watch: false, reporters: [] },
      {
        plugins: plugin ? [nativeDom({ suppressRealmWarnings: true })] : [],
        test: {
          environment: source("../index.ts"),
          pool:
            pool === "vmForks"
              ? "vmForks"
              : realmPool({ suppressRealmWarnings: pool === "realm-quiet" }),
          isolate: false,
          maxWorkers: 1,
          execArgv: ["--expose-gc"],
          sequence: { sequencer: ByName }
        }
      },
      { stderr }
    );
    await run.close();
    expect(run.state.getUnhandledErrors()).toEqual([]);
    const failed = run.state.getFiles().filter((file) => file.result?.state !== "pass");
    expect(failed).toEqual([]);
    await new Promise((resolve) => setImmediate(resolve));
    const codes = new Set(warnings.map((warning) => warning.code));
    for (const [, code] of output.matchAll(/\[(NATIVE_DOM_REALM_[A-Z]+)\]/g)) codes.add(code);
    return allCodes.filter((code) => codes.has(code));
  } finally {
    vi.unstubAllEnvs();
    process.off("warning", onWarning);
    process.exitCode = exitCode;
    rmSync(root, { recursive: true, force: true });
  }
}

describe("suppressRealmWarnings", () => {
  for (const { name, pool, plugin, expected, reportLeaks } of [
    {
      name: "realmPool() warns by default",
      pool: "realm",
      plugin: false,
      expected: allCodes,
      reportLeaks: true
    },
    {
      name: "realmPool({ suppressRealmWarnings: true }) warns for none",
      pool: "realm-quiet",
      plugin: false,
      expected: []
    },
    {
      name: "nativeDom({ suppressRealmWarnings: true }) reaches a realmPool() the user set",
      pool: "realm",
      plugin: true,
      expected: []
    },
    {
      name: "vmForks workers warn by default",
      pool: "vmForks",
      plugin: false,
      expected: [realmLeakCode, leftoverCode]
    },
    {
      name: "nativeDom({ suppressRealmWarnings: true }) reaches vmForks workers",
      pool: "vmForks",
      plugin: true,
      expected: []
    }
  ] as const) {
    it(name, { timeout: 60_000 }, async () => {
      expect(await warningCodes(pool, plugin, undefined, undefined, reportLeaks)).toEqual(expected);
    });
  }
});

describe("NATIVE_DOM_REALM_LEAK", () => {
  for (const pool of ["realm", "vmForks"] as const) {
    it(
      `${pool}: stays silent while retention costs little, unless ${leaksEnv}=1`,
      { timeout: 60_000 },
      async () => {
        try {
          // 2 realms of 50 MB: under leakWarningHeap. The suppressRealmWarnings tests above
          // check that 3 of 80 MB warn.
          expect(leakWarningHeap).toBe(192 * 2 ** 20);
          expect(await warningCodes(pool, false, 2, 50)).not.toContain(realmLeakCode);
          vi.stubEnv(leaksEnv, "1");
          expect(await warningCodes(pool, false, 2, 50)).toContain(realmLeakCode);
        } finally {
          vi.unstubAllEnvs();
        }
      }
    );
  }
});

describe("NATIVE_DOM_REALM_LEAK under memory pressure", () => {
  // realmPool() replaces a realm fork whose heap reaches vmMemoryLimit. The heap grows under
  // leakWarningHeap, so the warning prints only when the fork is replaced.
  it(
    "warns when realmPool() replaces a fork for memory while it keeps a realm",
    { timeout: 90_000 },
    async () => {
      const root = mkdtempSync(join(fixtures, "realm-pressure-"));
      const exitCode = process.exitCode;
      const warnings: { code?: string; message: string }[] = [];
      const onWarning = (warning: Error) => warnings.push(warning);
      process.on("warning", onWarning);
      const run = async (files: Record<string, string>, vmMemoryLimit?: number) => {
        rmSync(join(root, "t"), { recursive: true, force: true });
        mkdirSync(join(root, "t"));
        for (const [name, body] of Object.entries(files))
          writeFileSync(
            join(root, "t", `${name}.test.js`),
            `import { it } from 'vitest';\nimport vm from 'node:vm';\n${body}`
          );
        warnings.length = 0;
        const vitest = await startVitest(
          "test",
          [],
          { root: join(root, "t"), config: false, watch: false, reporters: [] },
          {
            test: {
              environment: source("../index.ts"),
              pool: realmPool(),
              isolate: false,
              maxWorkers: 1,
              execArgv: ["--expose-gc"],
              vmMemoryLimit,
              sequence: { sequencer: ByName }
            }
          }
        );
        await vitest.close();
        expect(vitest.state.getUnhandledErrors()).toEqual([]);
        await new Promise((resolve) => setImmediate(resolve));
        const tasks = vitest.state.getFiles().map((file) => [file.name, file.tasks[0]!.name]);
        return {
          tasks: Object.fromEntries(tasks),
          leak: warnings.some((w) => w.code === realmLeakCode)
        };
      };
      // A held realm keeps `mb` MB of heap through a function on the worker's global. The
      // major GC it then runs lets the worker see its heap grow before the teardown's check.
      const hold = (name: string, mb: number) =>
        `it('holds', async () => {
        const kept = new Array(${mb * 125_000}).fill(0.5);
        const host = vm.runInThisContext('globalThis');
        host.${name} = () => kept;
        host.gc();
        await new Promise((resolve) => setTimeout(resolve, 20));
      });`;
      const gc = `it(String(process.pid), () => { vm.runInThisContext('globalThis').gc(); });`;
      const heap = `vm.runInThisContext('globalThis').gc();\nit(String(process.memoryUsage().heapUsed), () => {});`;
      try {
        // The fork's live heap after a few files that keep nothing.
        const calibration = await run({ a: gc, b: gc, c: gc, d: heap });
        const base = Number(calibration.tasks["d.test.js"]);
        // Two small realms are reported first; then two of 70 MB grow the heap 140 MB, between
        // leakWarningPressureHeap and leakWarningHeap.
        const files = {
          "0-base": gc,
          "a-hold-0": hold("ndHold0", 1),
          "a-hold-1": hold("ndHold1", 1),
          "b-gc-0": gc,
          "b-gc-1": gc,
          "b-gc-2": gc,
          "b-gc-3": gc,
          "c-hold-0": hold("ndHold2", 70),
          "c-hold-1": hold("ndHold3", 70),
          "d-after": gc
        };
        // Without a limit: no warning.
        const free = await run(files);
        expect(free.leak).toBe(false);
        expect(free.tasks["d-after.test.js"]).toBe(free.tasks["b-gc-0.test.js"]);
        // With the limit between the two 70 MB realms: the fork is replaced after c-hold-1.
        const pressed = await run(files, base + 110 * 2 ** 20);
        expect(pressed.tasks["d-after.test.js"]).not.toBe(pressed.tasks["b-gc-0.test.js"]);
        expect(pressed.leak).toBe(true);
        expect(warnings.find((w) => w.code === realmLeakCode)!.message).toContain(
          "A worker was replaced for memory while 2 finished realms it kept had added"
        );
      } finally {
        process.off("warning", onWarning);
        process.exitCode = exitCode;
        rmSync(root, { recursive: true, force: true });
      }
    }
  );
});
