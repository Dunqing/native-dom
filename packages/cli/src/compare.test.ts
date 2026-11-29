import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { compare } from "./compare.js";

const fixture = fileURLToPath(new URL("../fixtures/jsdom", import.meta.url));
const environment = fileURLToPath(new URL("../../vitest/src/index.ts", import.meta.url));

describe("compare", () => {
  it("compares a jsdom project with native-dom", { timeout: 120_000 }, async () => {
    const out = mkdtempSync(join(tmpdir(), "native-dom-compare-"));
    const lines: string[] = [];
    const result = await compare({
      root: fixture,
      environment,
      layout: false,
      passes: true,
      outDir: out,
      split: join(out, "vitest.native-dom.config.ts"),
      limit: Infinity,
      vitestArgs: [],
      log: (line) => lines.push(line)
    });
    expect(result.kind).toBe("jsdom");
    expect(result.failingOnBoth).toBe(1);
    const causes = Object.fromEntries(result.differences.map((d) => [d.name, d.cause]));
    expect(causes["reports the jsdom user agent"]).toBe("old-environment");
    // A layout binding makes it fail with layout too; the box pass makes it pass.
    expect(causes["measures a collapsed element"]).toBe("needs-box");
    expect(Object.keys(causes)).toHaveLength(2);
    expect(lines.join("\n")).toContain(
      "migration.md#fix-libraries-that-take-native-dom-for-a-browser"
    );
    const split = readFileSync(join(out, "vitest.native-dom.config.ts"), "utf8");
    expect(split).toContain('"differs.spec.ts":');
    expect(split).not.toContain("same.spec.ts");
    // The wrapper config next to the project's is gone.
    expect(readdirSync(fixture).filter((f) => f.includes("native-dom-compare"))).toEqual([]);
    expect(existsSync(join(out, "baseline.json"))).toBe(true);
  });
});

describe("selectedScopes", () => {
  it("follows --project filters", async () => {
    const { selectedScopes } = await import("./compare.js");
    const info = {
      unhandledProjects: [],
      scopes: [
        { scope: "root", kind: "node", swapped: false },
        { scope: "browser", kind: "browser", swapped: true },
        { scope: "unit", kind: "jsdom", swapped: true }
      ]
    } as const;
    const names = (args: string[]) =>
      selectedScopes({ unhandledProjects: [], scopes: [...info.scopes] }, args).map((s) => s.scope);
    expect(names([])).toEqual(["root", "browser", "unit"]);
    expect(names(["--project", "unit"])).toEqual(["unit"]);
    expect(names(["--project=u*"])).toEqual(["unit"]);
  });
});
