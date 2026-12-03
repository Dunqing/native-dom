// Runs the real oxlint CLI with a `jsPlugins` config, so the plugin's
// loading path is covered and not just the RuleTester. The plugin is built
// the way the package's `build` script builds it, into a temporary
// directory, so the test loads the bundle that users configure rather than
// the TypeScript source, and never a stale `dist/` (the gate runs the tests
// before `build`).
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

const require = createRequire(import.meta.url);
const oxlintBin = join(dirname(require.resolve("oxlint/package.json")), "bin", "oxlint");
const vpBin = join(dirname(require.resolve("vite-plus/package.json")), "bin", "vp");
const packageRoot = fileURLToPath(new URL("..", import.meta.url));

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
  "unit.test.ts": [
    `import { test, expect } from "vitest";`,
    `test("plain", () => {});`,
    `test("sleeps", async () => { await new Promise((r) => setTimeout(r, 500)); });`,
    `test("short", async () => { await new Promise((r) => setTimeout(r, 10)); });`,
    `test("weak", () => { expect(parse("x")).toBeDefined(); });`,
    `test("strong", () => { expect(parse("x")).toEqual({ name: "x" }); });`,
    // The helper is declared after the test that calls it.
    `test("helper", () => { const u = load(); expect(u).toBeDefined(); check(u); });`,
    `function check(u: { name: string }) { expect(u.name).toBe("x"); }`
  ].join("\n"),
  "mirror.test.ts": [
    `import { test, expect } from "vitest";`,
    `import { MAX_RETRIES } from "./config";`,
    `test("mirror", () => { expect(MAX_RETRIES).toBe(3); });`
  ].join("\n")
};

interface Diagnostic {
  code: string;
  message: string;
  filename: string;
  labels: { span: { line: number } }[];
}

describe("oxlint CLI", () => {
  let dir: string;
  let buildDir: string;
  let status: number | null;
  let diagnostics: Diagnostic[];

  beforeAll(() => {
    // `vp test` sets `VP_VERSION`, which makes oxlint read its config from
    // `vite.config.*` instead of `.oxlintrc.json`. Run both tools as
    // standalone CLIs.
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !name.startsWith("VP_"))
    );
    buildDir = mkdtempSync(join(tmpdir(), "native-dom-oxlint-build-"));
    const build = spawnSync(
      process.execPath,
      [vpBin, "pack", "src/index.ts", "--out-dir", buildDir],
      { cwd: packageRoot, encoding: "utf8", env }
    );
    expect(build.status, build.stdout + build.stderr).toBe(0);

    dir = mkdtempSync(join(tmpdir(), "native-dom-oxlint-"));
    for (const [name, code] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), code);
    }
    writeFileSync(
      join(dir, ".oxlintrc.json"),
      JSON.stringify({
        jsPlugins: [join(buildDir, "index.js")],
        rules: {
          "native-dom/require-browser-reason": "error",
          "native-dom/no-real-delay": "error",
          "native-dom/weak-assertions-only": "error",
          "native-dom/no-constant-mirror": "error"
        },
        overrides: [
          {
            files: ["e2e/**"],
            rules: { "native-dom/require-browser-reason": ["error", { e2e: true }] }
          }
        ]
      })
    );
    const result = spawnSync(process.execPath, [oxlintBin, "--format", "json", "."], {
      cwd: dir,
      encoding: "utf8",
      env
    });
    expect(result.stderr).toBe("");
    status = result.status;
    diagnostics = (JSON.parse(result.stdout) as { diagnostics: Diagnostic[] }).diagnostics;
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(buildDir, { recursive: true, force: true });
  });

  /** The rule's reports as `file:line`, sorted. */
  const reportsOf = (rule: string) =>
    diagnostics
      .filter((diagnostic) => diagnostic.code === `native-dom(${rule})`)
      .map((diagnostic) => `${diagnostic.filename}:${diagnostic.labels[0]?.span.line}`)
      .sort();

  it("loads the plugin and fails the run", () => {
    expect(status).toBe(1);
  });

  it("reports browser tests without a reason", () => {
    expect(reportsOf("require-browser-reason")).toEqual([
      "ct.spec.ts:2",
      "ct.spec.ts:4",
      "e2e/app.spec.ts:2"
    ]);
    const short = diagnostics.find(
      (diagnostic) => diagnostic.filename === "ct.spec.ts" && diagnostic.labels[0]?.span.line === 4
    );
    expect(short?.message).toMatch(/^`browser-required:` needs a reason/);
  });

  it("reports real delays", () => {
    expect(reportsOf("no-real-delay")).toEqual(["unit.test.ts:3"]);
  });

  it("reports tests with only weak assertions", () => {
    expect(reportsOf("weak-assertions-only")).toEqual(["unit.test.ts:5"]);
  });

  it("reports assertions that restate a constant", () => {
    expect(reportsOf("no-constant-mirror")).toEqual(["mirror.test.ts:3"]);
  });
});
