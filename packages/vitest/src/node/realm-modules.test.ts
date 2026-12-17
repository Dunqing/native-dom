// NATIVE_DOM_VITEST_MODULES=1: realmPool() reports modules per file by package at the end of
// the run, and Vitest's vmForks workers print one line per file.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vite-plus/test";
import { startVitest } from "vitest/node";
import { modulesFlag, packageOf } from "./realm-modules.js";
import { realmPool } from "./realm-pool.js";

const fixtures = fileURLToPath(new URL("../../test/", import.meta.url));
const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

describe("packageOf", () => {
  it("names the package after the last node_modules", () => {
    expect(
      packageOf("file:///r/node_modules/.pnpm/lodash-es@4/node_modules/lodash-es/add.js")
    ).toBe("lodash-es");
    expect(packageOf("/r/node_modules/@scope/pkg/dist/index.cjs")).toBe("@scope/pkg");
    expect(packageOf("C:\\r\\node_modules\\pkg\\index.js")).toBe("pkg");
    expect(packageOf("/r/node_modules/.vite/vitest/abc/deps_ssr/lodash.js")).toBe(
      "(test.deps.optimizer bundles)"
    );
    expect(packageOf("/r/src/a.test.ts")).toBe("(project files)");
    expect(packageOf("node:fs")).toBeUndefined();
    expect(packageOf("")).toBeUndefined();
  });
});

// many-esm is an ES module package of 6 modules (an index and 5 parts); both files import it.
function writeFixture(root: string) {
  const dependency = join(root, "node_modules", "many-esm");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(
    join(dependency, "package.json"),
    '{"name":"many-esm","type":"module","exports":"./index.js"}'
  );
  const parts = [0, 1, 2, 3, 4];
  for (const i of parts) writeFileSync(join(dependency, `part${i}.js`), `export default ${i};`);
  writeFileSync(
    join(dependency, "index.js"),
    parts.map((i) => `export { default as p${i} } from './part${i}.js';`).join("\n")
  );
  for (const name of ["a", "b"])
    writeFileSync(
      join(root, `${name}.test.js`),
      `import { expect, it } from 'vitest';
      import { p4 } from 'many-esm';
      it('loads', () => expect(p4).toBe(4));`
    );
}

async function run(pool: "realm" | "vmForks", flag: boolean, bundled = false): Promise<string> {
  const root = mkdtempSync(join(fixtures, "realm-modules-"));
  const exitCode = process.exitCode;
  let output = "";
  // realmPool() writes its report from this process; a vmForks worker writes to its own stderr,
  // which Vitest pipes to `stderr`.
  const write = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    output += String(chunk);
    return true;
  });
  try {
    if (flag) vi.stubEnv(modulesFlag, "1");
    writeFixture(root);
    const stderr = new PassThrough();
    stderr.setEncoding("utf8").on("data", (chunk) => {
      output += chunk;
    });
    const vitest = await startVitest(
      "test",
      [],
      { root, config: false, watch: false, reporters: [] },
      {
        test: {
          environment: source("../index.ts"),
          pool: pool === "vmForks" ? "vmForks" : realmPool(),
          // native-dom's environment runs in Vite's client environment.
          ...(bundled
            ? { deps: { optimizer: { client: { enabled: true, include: ["many-esm"] } } } }
            : {}),
          maxWorkers: 1
        }
      },
      { stderr }
    );
    await vitest.close();
    expect(vitest.state.getUnhandledErrors()).toEqual([]);
    const failed = vitest.state.getFiles().filter((file) => file.result?.state !== "pass");
    expect(failed).toEqual([]);
    return output;
  } finally {
    write.mockRestore();
    vi.unstubAllEnvs();
    process.exitCode = exitCode;
    rmSync(root, { recursive: true, force: true });
  }
}

describe(modulesFlag, () => {
  it(
    "realmPool() reports modules per file by package at the end",
    { timeout: 60_000 },
    async () => {
      const output = await run("realm", true);
      expect(output).toMatch(/\[native-dom:modules\] 2 files evaluated \d+ modules each/);
      expect(output).toMatch(/\[native-dom:modules\] +6 {2}many-esm\n/);
      expect(output).toContain("docs/diagnostics.md#modules-each-realm-loads");
    }
  );

  it("counts a package pre-bundled for the client as one module", { timeout: 60_000 }, async () => {
    const output = await run("realm", true, true);
    expect(output).toMatch(/\[native-dom:modules\] +1 {2}\(test\.deps\.optimizer bundles\)\n/);
    expect(output).not.toContain("many-esm");
  });

  it("vmForks workers print a line per file", { timeout: 60_000 }, async () => {
    const lines = (await run("vmForks", true)).match(/\[native-dom:modules\] .*/g) ?? [];
    expect(lines.map((line) => line.replace(/: .*/, "")).sort()).toEqual([
      "[native-dom:modules] a.test.js",
      "[native-dom:modules] b.test.js"
    ]);
    for (const line of lines) expect(line).toContain("many-esm 6");
  });

  it("prints nothing when off", { timeout: 60_000 }, async () => {
    expect(await run("realm", false)).not.toContain("[native-dom:modules]");
  });
});
