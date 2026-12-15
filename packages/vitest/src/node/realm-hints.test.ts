import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { startVitest } from "vitest/node";
import { esmSyntaxError, requireEsmCode, requireEsmWarning, vmRequiresEsm } from "./realm-hints.js";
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
