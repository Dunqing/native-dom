// NATIVE_DOM_REALM_PLUGIN: realmPool() without a plugin, under Vitest's implicit isolate: true,
// starts a process per file and warns once per process. The warning is module state, so the
// cases that mustn't warn run first and the one that warns runs last.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, vi } from "vitest";
import { startVitest } from "vitest/node";
import { nativeDom } from "../config.js";
import { pluginCode, pluginWarning, realmPool } from "./realm-pool.js";

const fixtures = fileURLToPath(new URL("../../test/", import.meta.url));
const environment = fileURLToPath(new URL("../index.ts", import.meta.url));

const spyWarnings = () => vi.spyOn(process, "emitWarning").mockImplementation(() => {});

interface Run {
  cli?: object;
  test?: object;
  plugin?: boolean;
  quiet?: boolean;
  files?: number;
  node?: boolean;
}

async function pluginWarnings(run: Run, warn: ReturnType<typeof spyWarnings>): Promise<string[]> {
  const root = mkdtempSync(join(fixtures, "realm-plugin-"));
  const exitCode = process.exitCode;
  try {
    for (let i = 0; i < (run.files ?? 3); i++)
      writeFileSync(
        join(root, `f-${i}.test.js`),
        `import { it } from 'vitest';\nit('runs', () => {});`
      );
    const vitest = await startVitest(
      "test",
      [],
      { root, config: false, watch: false, reporters: [], ...run.cli },
      {
        plugins: run.plugin ? [nativeDom()] : [],
        test: {
          name: "app",
          environment: run.node ? "node" : environment,
          pool: realmPool({ suppressRealmWarnings: run.quiet }),
          maxWorkers: 1,
          ...run.test
        }
      }
    );
    await vitest.close();
    expect(vitest.state.getFiles().map((file) => file.result?.state)).toEqual(
      Array(run.files ?? 3).fill("pass")
    );
    return warn.mock.calls
      .filter(([, options]) => (options as { code?: string } | undefined)?.code === pluginCode)
      .map(([message]) => String(message));
  } finally {
    process.exitCode = exitCode;
    rmSync(root, { recursive: true, force: true });
  }
}

// Nine Vitest runs.
test("warns once without a plugin under implicit isolation", { timeout: 60_000 }, async () => {
  const warn = spyWarnings();
  try {
    const silent: [string, Run][] = [
      ["nativeDom()", { plugin: true }],
      ["isolate: false", { test: { isolate: false } }],
      ["isolate: true in the config", { test: { isolate: true } }],
      ["--isolate", { cli: { isolate: true } }],
      ["suppressRealmWarnings", { quiet: true }],
      ["a single file", { files: 1 }],
      ["node files", { node: true }]
    ];
    for (const [name, run] of silent) expect(await pluginWarnings(run, warn), name).toEqual([]);
    expect(await pluginWarnings({}, warn)).toEqual([pluginWarning("app")]);
    // Once per process.
    expect(await pluginWarnings({}, warn)).toHaveLength(1);
  } finally {
    warn.mockRestore();
  }
});

test("names the project", () => {
  expect(pluginWarning("app")).toContain('every test file of project "app"');
  expect(pluginWarning("")).toContain("every test file of the root project");
  expect(pluginWarning("")).toContain("isolate: false");
});
