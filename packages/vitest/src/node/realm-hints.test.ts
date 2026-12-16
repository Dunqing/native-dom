import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { startVitest, type Vitest } from "vitest/node";
import {
  esmSyntaxError,
  realmHints,
  requireEsmCode,
  requireEsmWarning,
  sparkplugCode,
  sparkplugCrash,
  sparkplugOff,
  vmRequiresEsm,
  warnSparkplug
} from "./realm-hints.js";
import { realmLeakCode } from "./realm-leak-warning.js";
import { reportRoot } from "./realm-leftovers.js";
import { realmPool } from "./realm-pool.js";

const fixtures = fileURLToPath(new URL("../../test/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

describe("realm hints", () => {
  it("knows which Node versions run a require() of an ES module in a realm", () => {
    expect(vmRequiresEsm("22.23.5")).toBe(false);
    expect(vmRequiresEsm("24.8.0")).toBe(false);
    expect(vmRequiresEsm("24.9.0")).toBe(true);
    expect(vmRequiresEsm("26.0.0")).toBe(true);
    expect(esmSyntaxError({ name: "SyntaxError", message: "Unexpected token 'export'" })).toBe(
      true
    );
    expect(esmSyntaxError({ name: "SyntaxError", message: "Unexpected token '}'" })).toBe(false);
    expect(esmSyntaxError({ name: "Error", message: "Unexpected token 'export'" })).toBe(false);
    const text = requireEsmWarning(["/r/a.test.ts", "/r/b.test.ts"], "/r", "22.23.5");
    expect(text).toMatch(/^2 test files failed to load .* on Node 22\.23\.5,/);
    expect(text).toContain("docs/migration.md#commonjs-packages-that-require-an-es-module");
    expect(text).toMatch(/:\n {2}a\.test\.ts\n {2}b\.test\.ts$/);
  });

  it("sums up the run's leak reports at its end, without retracted ones", async () => {
    const reporters: { onTestRunStart(): void; onTestRunEnd(modules: []): void }[] = [];
    const hints = realmHints({ reporters } as unknown as Vitest)!;
    const file = (name: string) => join(reportRoot, name);
    const warnings: (Error & { code?: string })[] = [];
    const onWarning = (warning: Error) => warnings.push(warning);
    process.on("warning", onWarning);
    try {
      // A report from before the run, and the run's own reports from two workers.
      hints.leaked("1:1", file("old.test.ts"), undefined);
      reporters[0]!.onTestRunStart();
      hints.leaked("1:2", file("b.test.ts"), undefined);
      hints.leaked("2:1", file("b.test.ts"), 'a process "exit" listener');
      hints.leaked("1:3", file("a.test.ts"), undefined);
      hints.leaked("2:2", undefined, undefined);
      hints.leaked("2:3", file("collected.test.ts"), undefined);
      hints.collected("2:3");
      // The earlier run's realm, collected now, retracts nothing of this run's.
      hints.collected("1:1");
      hints.costly("A worker's heap grew 200 MB while it kept 2 finished realms.", "1");
      hints.costly("A worker was replaced for memory.", "2");
      reporters[0]!.onTestRunEnd([]);
      // The next run starts clean, and its report alone costs nothing: no warning.
      reporters[0]!.onTestRunStart();
      hints.leaked("3:1", file("c.test.ts"), undefined);
      reporters[0]!.onTestRunEnd([]);
      // Only the forks whose retention cost something are listed.
      reporters[0]!.onTestRunStart();
      hints.leaked("4:1", file("d.test.ts"), undefined);
      hints.leaked("5:1", file("e.test.ts"), undefined);
      hints.costly("A worker was replaced for memory.", "4");
      reporters[0]!.onTestRunEnd([]);
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      process.off("warning", onWarning);
    }
    expect(warnings.map((warning) => warning.code)).toEqual([realmLeakCode, realmLeakCode]);
    expect(warnings[1]!.message).toMatch(
      /^1 finished test file's realm stayed .*\n {2}d\.test\.ts$/s
    );
    expect(warnings[0]!.message.split("\n")).toEqual([
      expect.stringMatching(
        /^3 finished test files' realms stayed in memory .* didn't free them\. A worker's heap grew 200 MB while it kept 2 finished realms\. Each one/
      ),
      "  a.test.ts",
      '  b.test.ts (likely held by a process "exit" listener)',
      "  a file whose path the worker couldn't read"
    ]);
  });

  it("warns once on a Node 24 with the Sparkplug crash, unless the workers turn it off", async () => {
    expect(sparkplugCrash("22.23.5")).toBe(false);
    expect(sparkplugCrash("24.0.0")).toBe(true);
    expect(sparkplugCrash("24.21.0")).toBe(true);
    expect(sparkplugCrash("24.22.0")).toBe(false);
    expect(sparkplugCrash("26.0.0")).toBe(false);
    expect(sparkplugOff(["--no-sparkplug"])).toBe(true);
    expect(sparkplugOff(["--no_sparkplug", "--expose-gc"])).toBe(true);
    expect(sparkplugOff(["--sparkplug=false"])).toBe(true);
    expect(sparkplugOff(["--no-sparkplug", "--sparkplug"])).toBe(false);
    expect(sparkplugOff([])).toBe(false);
    const warnings: Error[] = [];
    const onWarning = (warning: Error) => warnings.push(warning);
    process.on("warning", onWarning);
    try {
      warnSparkplug([], "24.22.0");
      warnSparkplug(["--no-sparkplug"], "24.14.1");
      warnSparkplug([], "24.14.1");
      warnSparkplug([], "24.14.1");
      // Node emits process warnings on the next tick.
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      process.off("warning", onWarning);
    }
    expect(warnings).toHaveLength(1);
    expect((warnings[0] as Error & { code?: string }).code).toBe(sparkplugCode);
    expect(warnings[0]!.message).toMatch(/^Node 24\.14\.1 can crash realmPool\(\) workers/);
    expect(warnings[0]!.message).toContain("nodejs/node/issues/62393");
    expect(warnings[0]!.message).toContain('`test.execArgv: ["--no-sparkplug"]`');
  });

  it(
    "tells a file that requires an ES module from CommonJS what to change",
    { timeout: 60_000 },
    async () => {
      const root = mkdtempSync(join(fixtures, "require-esm-"));
      const warnings: Error[] = [];
      const onWarning = (warning: Error) => warnings.push(warning);
      const exitCode = process.exitCode;
      process.on("warning", onWarning);
      try {
        const write = (path: string, text: string) => {
          mkdirSync(join(root, path, ".."), { recursive: true });
          writeFileSync(join(root, path), text);
        };
        write(
          "node_modules/esm-only/package.json",
          '{"name":"esm-only","type":"module","exports":"./index.js"}'
        );
        write("node_modules/esm-only/index.js", "export const value = 1;");
        write("node_modules/cjs-wrap/package.json", '{"name":"cjs-wrap","main":"index.js"}');
        write("node_modules/cjs-wrap/index.js", "module.exports = require('esm-only').value;");
        write(
          "a.test.js",
          "import { expect, it } from 'vitest'; import value from 'cjs-wrap';\n" +
            "it('loads', () => expect(value).toBe(1));"
        );
        const run = await startVitest([], {
          root,
          config: false,
          watch: false,
          reporters: [],
          pool: realmPool(),
          maxWorkers: 1,
          environment: source("../index.ts")
        });
        await run.close();
        await new Promise((resolve) => setImmediate(resolve));
        const hints = warnings.filter(
          (warning) => (warning as { code?: string }).code === requireEsmCode
        );
        const failed = run.state.getFiles().some((file) => file.result?.state === "fail");
        if (vmRequiresEsm()) {
          expect(failed).toBe(false);
          expect(hints).toEqual([]);
        } else {
          expect(failed).toBe(true);
          expect(hints.map((warning) => warning.message)).toEqual([
            expect.stringMatching(/^1 test file failed to load .*:\n {2}a\.test\.js$/s)
          ]);
        }
      } finally {
        process.off("warning", onWarning);
        process.exitCode = exitCode;
        rmSync(root, { recursive: true, force: true });
      }
    }
  );
});
