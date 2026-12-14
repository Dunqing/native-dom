import { describe, expect, it } from "vite-plus/test";
import {
  RealmLeakWarning,
  leakFiles,
  leakMajorGcs,
  leakWarnings,
  realmFile
} from "./realm-leak-warning.js";

// A worker whose major GC count the test sets, and the warnings it gets.
function worker() {
  const host = { gcs: 0, warnings: [] as string[] };
  const leaks = new RealmLeakWarning({
    majorGcs: () => host.gcs,
    warn: (message) => host.warnings.push(message)
  });
  return { host, leaks };
}

describe("RealmLeakWarning", () => {
  it("warns once for a realm still alive enough files and major GCs later", () => {
    const { host, leaks } = worker();
    const kept = {};
    leaks.released(kept, "a.test.ts");
    for (let i = 1; i < leakFiles; i++) leaks.released({}, `${i}.test.ts`);
    host.gcs = leakMajorGcs;
    expect(host.warnings).toEqual([]);
    leaks.released({}, "late.test.ts");
    expect(host.warnings).toHaveLength(1);
    expect(host.warnings[0]).toMatch(/^a\.test\.ts's realm is still in memory/);
    expect(host.warnings[0]).toContain("NATIVE_DOM_VITEST_RETENTION=1");
    // Checked once: later files don't report it again.
    for (let i = 0; i < leakFiles; i++) leaks.released({}, "more.test.ts");
    host.gcs += leakMajorGcs;
    leaks.check();
    expect(host.warnings.filter((line) => line.startsWith("a.test.ts"))).toHaveLength(1);
    expect(kept).toBeDefined();
  });

  it("waits for the major GCs however many files ran", () => {
    const { host, leaks } = worker();
    const kept = {};
    leaks.released(kept, "a.test.ts");
    for (let i = 0; i < leakFiles; i++) leaks.released({}, "b.test.ts");
    host.gcs = leakMajorGcs - 1;
    leaks.check();
    expect(host.warnings).toEqual([]);
    host.gcs = leakMajorGcs;
    leaks.check();
    expect(host.warnings).toHaveLength(1);
    expect(kept).toBeDefined();
  });

  it("names no file when it doesn't know it, and stops after its limit", () => {
    const { host, leaks } = worker();
    const kept = Array.from({ length: leakWarnings + 2 }, () => ({}));
    for (const global of kept) leaks.released(global, undefined);
    for (let i = 0; i < leakFiles; i++) leaks.released({}, "b.test.ts");
    host.gcs = leakMajorGcs;
    leaks.check();
    expect(host.warnings).toHaveLength(leakWarnings);
    expect(host.warnings[0]).toMatch(/^A finished test file's realm/);
    expect(host.warnings.at(-1)).toContain("aren't reported");
    expect(leaks.suppressed).toBe(2);
    expect(kept).toHaveLength(leakWarnings + 2);
  });
});

describe("realmFile", () => {
  it("reads the file from Vitest's worker state, relative to the root", () => {
    expect(
      realmFile({
        __vitest_worker__: { filepath: "/repo/src/a.test.ts", config: { root: "/repo" } }
      })
    ).toBe("src/a.test.ts");
    expect(realmFile({ __vitest_worker__: { filepath: "/repo/a.test.ts" } })).toBe(
      "/repo/a.test.ts"
    );
    expect(realmFile({})).toBeUndefined();
  });
});
