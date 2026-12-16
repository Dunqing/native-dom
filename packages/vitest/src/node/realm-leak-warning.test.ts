import { describe, expect, it } from "vite-plus/test";
import {
  LeakWarnings,
  RealmLeaks,
  leakFiles,
  leakListed,
  leakMajorGcs,
  leakSummary,
  leakWarnings,
  realmFile,
  snapshotDocs
} from "./realm-leak-warning.js";

// A worker whose clock and major GC marking starts the test sets, and the reports it gets.
function worker() {
  const host = { now: 0, marks: [] as number[], leaks: [] as [string | undefined, string?][] };
  const leaks = new RealmLeaks({
    now: () => host.now,
    majorGcsSince: (time) => host.marks.filter((mark) => mark > time).length,
    leaked: (file, retainer) => host.leaks.push([file, retainer]),
    retainer: (global) => (global as { held?: string }).held
  });
  // Major GCs marked after now.
  const gc = (count = 1) => {
    for (let i = 0; i < count; i++) host.marks.push(++host.now);
  };
  return { host, leaks, gc };
}

describe("RealmLeaks", () => {
  it("reports once a realm still alive enough files and major GCs later", () => {
    const { host, leaks, gc } = worker();
    const kept = { held: 'a process "exit" listener' };
    leaks.released(kept, "a.test.ts");
    for (let i = 1; i < leakFiles; i++) leaks.released({}, `${i}.test.ts`);
    gc(leakMajorGcs);
    expect(host.leaks).toEqual([]);
    leaks.released({}, "late.test.ts");
    expect(host.leaks).toEqual([["a.test.ts", 'a process "exit" listener']]);
    // Checked once: later files don't report it again.
    for (let i = 0; i < leakFiles; i++) leaks.released({}, "more.test.ts");
    gc(leakMajorGcs);
    leaks.check();
    expect(host.leaks.filter(([file]) => file === "a.test.ts")).toHaveLength(1);
    expect(kept).toBeDefined();
  });

  it("counts only major GCs marked after the teardown", () => {
    const { host, leaks, gc } = worker();
    const kept = {};
    // The teardown's own collection, and a marking that started before the teardown, ran
    // with the realm alive; the observer can deliver them after it.
    host.marks.push(host.now - 1, host.now);
    leaks.released(kept, "a.test.ts");
    for (let i = 0; i < leakFiles; i++) leaks.released({}, "b.test.ts");
    gc(leakMajorGcs - 1);
    leaks.check();
    expect(host.leaks).toEqual([]);
    gc();
    leaks.check();
    expect(host.leaks).toHaveLength(1);
    expect(kept).toBeDefined();
  });
});

describe("LeakWarnings", () => {
  it("names no file when it doesn't know it, and stops after its limit", () => {
    const warnings: string[] = [];
    const warner = new LeakWarnings((message) => warnings.push(message));
    for (let i = 0; i < leakWarnings + 2; i++) warner.leaked(undefined, undefined);
    expect(warnings).toHaveLength(leakWarnings);
    expect(warnings[0]).toMatch(/^A finished test file's realm is still in memory/);
    expect(warnings[0]).toContain("NATIVE_DOM_VITEST_RETENTION=1");
    expect(warnings.at(-1)).toContain("Further retained realms in this worker aren't reported");
    expect(warner.suppressed).toBe(2);
  });

  it("names its limit's scope and the heap snapshot recipe, and counts again after reset()", () => {
    const warnings: string[] = [];
    const warner = new LeakWarnings((message) => warnings.push(message), "under this pool");
    for (let i = 0; i < leakWarnings; i++) warner.leaked("a.test.ts", undefined);
    expect(warnings[0]).toContain(snapshotDocs);
    expect(warnings.at(-1)).toContain("Further retained realms under this pool aren't reported");
    warner.reset();
    warner.leaked("b.test.ts", undefined);
    expect(warnings).toHaveLength(leakWarnings + 1);
  });
});

describe("leakSummary", () => {
  it("lists the files with their retainers, then how many more", () => {
    const leaks = Array.from({ length: leakListed + 2 }, (_, i) => ({
      file: `src/${String(i).padStart(2, "0")}.test.ts`,
      retainer: i === 0 ? 'a process "exit" listener added by signal-exit' : undefined
    }));
    const lines = leakSummary(leaks).split("\n");
    expect(lines[0]).toMatch(/^12 finished test files' realms stayed in memory through 3 later/);
    expect(lines[0]).toContain("NATIVE_DOM_VITEST_RETENTION=1");
    expect(lines.slice(1, 3)).toEqual([
      '  src/00.test.ts (likely held by a process "exit" listener added by signal-exit)',
      "  src/01.test.ts"
    ]);
    expect(lines).toHaveLength(leakListed + 2);
    expect(lines.at(-1)).toBe("  and 2 more");
    expect(leakSummary(leaks.slice(1, 2))).toMatch(/^1 finished test file's realm stayed/);
  });

  it("points to the heap snapshot recipe only when a realm has no likely retainer", () => {
    const held = { file: "a.test.ts", retainer: 'a process "exit" listener' };
    const unheld = { file: "b.test.ts", retainer: undefined };
    expect(leakSummary([held])).not.toContain(snapshotDocs);
    expect(leakSummary([held, unheld]).split("\n")[0]).toContain(
      `where it prints nothing, take a heap snapshot (${snapshotDocs}):`
    );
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
