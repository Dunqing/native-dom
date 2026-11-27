// Runs the real oxlint CLI with a `jsPlugins` config, so the plugin's
// loading path is covered and not just the RuleTester.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

const require = createRequire(import.meta.url);
const oxlintBin = join(dirname(require.resolve("oxlint/package.json")), "bin", "oxlint");
const pluginEntry = fileURLToPath(new URL("./index.ts", import.meta.url));

const files: Record<string, string> = {
  "ct.spec.ts": [
    `import { test, expect } from "@playwright/experimental-ct-react";`,
    `test("plain", async ({ mount }) => { await mount("x"); });`,
    `test("layout", async ({ mount }) => { await expect(await mount("x")).toBeInViewport(); });`,
    `// browser-required: x`,
    `test("short", async ({ mount }) => { await mount("x"); });`,
    `// browser-required: real focus order across shadow roots`,
    `test("reasoned", async ({ mount }) => { await mount("x"); });`
  ].join("\n"),
  // End-to-end files are checked only with `e2e: true`.
  "pw.spec.ts": [
    `import { test } from "@playwright/test";`,
    `test("plain", async ({ page }) => { await page.goto("/"); });`
  ].join("\n"),
  "e2e/app.spec.ts": [
    `import { test } from "@playwright/test";`,
    `test("plain", async ({ page }) => { await page.goto("/"); });`
  ].join("\n"),
  "unit.test.ts": [`import { test } from "vitest";`, `test("plain", () => {});`].join("\n")
};

interface Diagnostic {
  code: string;
  message: string;
  filename: string;
  labels: { span: { line: number } }[];
}

describe("oxlint CLI", () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "native-dom-oxlint-"));
    for (const [name, code] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), code);
    }
    writeFileSync(
      join(dir, ".oxlintrc.json"),
      JSON.stringify({
        jsPlugins: [pluginEntry],
        rules: { "native-dom/require-browser-reason": "error" },
        overrides: [
          {
            files: ["e2e/**"],
            rules: { "native-dom/require-browser-reason": ["error", { e2e: true }] }
          }
        ]
      })
    );
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("loads the plugin and reports browser tests without a reason", () => {
    const result = spawnSync(process.execPath, [oxlintBin, "--format", "json", "."], {
      cwd: dir,
      encoding: "utf8"
    });
    expect(result.stderr).toBe("");
    const { diagnostics } = JSON.parse(result.stdout) as { diagnostics: Diagnostic[] };
    const reports = diagnostics
      .filter((diagnostic) => diagnostic.code === "native-dom(require-browser-reason)")
      .map((diagnostic) => ({
        file: diagnostic.filename,
        line: diagnostic.labels[0]?.span.line,
        kind: diagnostic.message.startsWith("`browser-required:`") ? "short" : "missing"
      }))
      .sort((a, b) => `${a.file}:${a.line}`.localeCompare(`${b.file}:${b.line}`));

    expect(reports).toEqual([
      { file: "ct.spec.ts", line: 2, kind: "missing" },
      { file: "ct.spec.ts", line: 4, kind: "short" },
      { file: "e2e/app.spec.ts", line: 2, kind: "missing" }
    ]);
    expect(result.status).toBe(1);
  });
});
