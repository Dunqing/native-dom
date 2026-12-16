// suppressRealmWarnings: the plugins' option and realmPool()'s turn off the realm warnings in
// realmPool() and in Vitest's vmForks pool; without it, the same files warn.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { BaseSequencer, startVitest, type TestSpecification } from "vitest/node";
import { nativeDom } from "../config.js";
import { leakFiles, leakMajorGcs, realmLeakCode } from "./realm-leak-warning.js";
import { leftoverCode } from "./realm-leftovers.js";
import { realmPool } from "./realm-pool.js";

const fixtures = fileURLToPath(new URL("../../test/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

class ByName extends BaseSequencer {
  override async sort(files: TestSpecification[]) {
    return files.sort((left, right) => left.moduleId.localeCompare(right.moduleId));
  }
}

// A dependency's process listener keeps its file's realm (LEAK) and stays on the worker's
// process (LEFTOVER). A happy-dom file under realmPool() warns ENVIRONMENT.
function writeFixture(root: string, otherDom: boolean) {
  const dependency = join(root, "node_modules", "hold-listener");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(join(dependency, "package.json"), '{"name":"hold-listener","main":"index.cjs"}');
  writeFileSync(
    join(dependency, "index.cjs"),
    `module.exports = () => process.on('nd-held', () => {});`
  );
  writeFileSync(
    join(root, "a-hold.test.js"),
    `import { it } from 'vitest';
    import hold from 'hold-listener';
    it('holds', () => { hold(); });`
  );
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
  // The leak check reports a realm after leakFiles later files.
  for (let i = 0; i < leakFiles; i++)
    writeFileSync(
      join(root, `c-after-${i}.test.js`),
      `import { it } from 'vitest';\nit('runs', () => {});`
    );
  if (otherDom)
    writeFileSync(
      join(root, "d-happy.test.js"),
      `// @vitest-${"environment"} happy-dom\nimport { it } from 'vitest';\nit('runs', () => {});`
    );
}

const allCodes = [realmLeakCode, leftoverCode, "NATIVE_DOM_REALM_ENVIRONMENT"];

describe("suppressRealmWarnings", () => {
  for (const { name, pool, plugin, expected } of [
    { name: "realmPool() warns by default", pool: "realm", plugin: false, expected: allCodes },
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
      const root = mkdtempSync(join(fixtures, "realm-warnings-"));
      const exitCode = process.exitCode;
      const warnings: { code?: string; message: string }[] = [];
      const onWarning = (warning: Error) => warnings.push(warning);
      process.on("warning", onWarning);
      try {
        writeFixture(root, pool !== "vmForks");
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
        expect(allCodes.filter((code) => codes.has(code))).toEqual(expected);
      } finally {
        process.off("warning", onWarning);
        process.exitCode = exitCode;
        rmSync(root, { recursive: true, force: true });
      }
    });
  }
});
