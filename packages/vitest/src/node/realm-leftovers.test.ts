import { EventEmitter } from "node:events";
import { relative, resolve } from "node:path";
import { constants, createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vite-plus/test";
import {
  RealmLeftovers,
  describeRetainer,
  leftoverLine,
  leftoverWarning,
  type Leftover
} from "./realm-leftovers.js";

function fixture() {
  const root = resolve("fixture");
  const fs = { close() {}, closeSync() {} };
  const host = { process: new EventEmitter() as NodeJS.Process, fs };
  Object.assign(host.process, { cwd() {}, chdir() {}, reallyExit() {} });
  const detector = new RealmLeftovers(host);
  function realm() {
    const context = createContext(constants.DONT_CONTEXTIFY) as typeof globalThis;
    Object.assign(context, { process: host.process, fs });
    detector.start(context);
    return {
      global: context,
      run: (code: string, path = "test.js") =>
        runInContext(code, context, { filename: resolve(root, path) }),
      finish: () => detector.finish(context)
    };
  }
  return { host, detector, realm };
}

describe("realm leftovers", () => {
  it("attributes listeners to the dependency or project file that added them", () => {
    const { host, realm } = fixture();
    const guest = realm();
    guest.run(
      `function listen() { process.on('uncaughtException', () => {}); process.on('exit', () => {}) }`,
      "node_modules/opus-recorder/dist/encoderWorker.min.js"
    );
    guest.run("listen()", "src/a.test.js");
    guest.run("process.once('unhandledRejection', () => {})", "test/setup.js");
    // A monorepo package's setup file, outside the working directory.
    guest.run("process.on('warning', () => {})", "../../shared/setup.js");
    // Removed before teardown: not a leftover.
    guest.run(
      "const done = () => {}; process.on('beforeExit', done); process.off('beforeExit', done)"
    );
    // The worker's own listener isn't the realm's.
    host.process.on("exit", () => {});
    const found = guest.finish();
    expect(found.map(({ key: _, ...rest }) => rest)).toEqual([
      {
        kind: "dependency",
        source: "opus-recorder",
        removed: ['"uncaughtException"', '"exit"'],
        patched: []
      },
      {
        kind: "project",
        source: "fixture/test/setup.js:1:9",
        removed: ['"unhandledRejection"'],
        patched: []
      },
      {
        kind: "project",
        source: `${relative(process.cwd(), resolve("../shared/setup.js"))}:1:9`,
        removed: ['"warning"'],
        patched: []
      }
    ]);
    expect(leftoverLine(found[0]!)).toBe(
      'opus-recorder adds process "uncaughtException" and "exit" listeners when imported; ' +
        "native-dom removed them at teardown. Mock opus-recorder (vi.mock) in tests that don't " +
        'use it, or run the tests that import it in a project with pool "forks".'
    );
    // realmPool() runs a file pinned to the node environment in a fork of its own.
    expect(leftoverLine(found[0]!, true)).toBe(
      'opus-recorder adds process "uncaughtException" and "exit" listeners when imported; ' +
        "native-dom removed them at teardown. Pin the tests that import it and use no DOM to " +
        "// @vitest-environment node, which run in a fork of their own; in the others, mock " +
        "opus-recorder (vi.mock) where they don't use it, or run them in a project with pool " +
        '"forks".'
    );
    expect(leftoverLine(found[1]!)).toBe(
      'fixture/test/setup.js:1:9 adds a process "unhandledRejection" listener; native-dom removed ' +
        "it at teardown. Add it once for the run, or remove it in afterAll."
    );
  });

  it("reports members the file replaced, once per change", () => {
    const { host, realm } = fixture();
    const first = realm();
    first.run("const { cwd } = process; process.cwd = function () { return cwd.call(this) }");
    first.run("fs.close = function () {}");
    const found = first.finish();
    expect(found).toHaveLength(1);
    expect(found[0]!.patched).toEqual(["process.cwd", "fs.close"]);
    expect(leftoverLine(found[0]!)).toBe(
      "a file replaces process.cwd, fs.close with its own functions; native-dom restores the " +
        "shared members at teardown where it can. Restore the originals in afterAll, or " +
        "replace them once for the run."
    );
    expect(leftoverLine({ ...found[0]!, patched: ["process.emit", "process.reallyExit"] })).toBe(
      "a file replaces process.emit, process.reallyExit with its own functions; native-dom " +
        "restores the shared members at teardown where it can, except process.emit, which " +
        "stays until the worker retires. Restore the originals in afterAll, or replace them " +
        "once for the run."
    );
    // The next file finds the same functions and leaves nothing of its own.
    expect(realm().finish()).toEqual([]);
    // A worker-made replacement isn't a realm's.
    host.process.cwd = () => "/";
    expect(realm().finish()).toEqual([]);
    // An accessor is checked by its functions; its getter doesn't run.
    const accessor = realm();
    accessor.run(
      "globalThis.reads = 0; Object.defineProperty(process, 'chdir', " +
        "{ get() { reads++; return () => {}; }, configurable: true })"
    );
    expect(accessor.finish()[0]!.patched).toEqual(["process.chdir"]);
    expect(realm().finish()).toEqual([]);
    expect((accessor.global as unknown as { reads: number }).reads).toBe(0);
  });

  it("names what likely keeps a finished realm for the leak warning", () => {
    const { host, detector, realm } = fixture();
    const traced = realm();
    traced.run("process.on('SIGHUP', () => {})", "node_modules/signal-exit/index.js");
    traced.finish();
    expect(detector.retainer(traced.global)).toBe('a process "SIGHUP" listener');
    // Added after teardown: found by scanning.
    const late = realm();
    late.finish();
    late.run("process.once('message', () => {})");
    expect(detector.retainer(late.global)).toBe('a process "message" listener');
    host.process.removeAllListeners("message");
    const global = realm();
    global.finish();
    const key = "ndLeftoverHook";
    (globalThis as Record<string, unknown>)[key] = global.run("() => {}");
    try {
      expect(detector.retainer(global.global)).toBe(`a function on the worker's global ("${key}")`);
    } finally {
      delete (globalThis as Record<string, unknown>)[key];
    }
    const clean = realm();
    clean.finish();
    expect(detector.retainer(clean.global)).toBeUndefined();
  });

  it("formats one warning with a line per source", () => {
    const leftover: Leftover = {
      key: "k",
      kind: "unknown",
      removed: ['"warning"'],
      patched: []
    };
    expect(describeRetainer([leftover])).toBeUndefined();
    expect(describeRetainer([{ ...leftover, patched: ["process.cwd"] }])).toBeUndefined();
    expect(describeRetainer([{ ...leftover, patched: ["process.cwd", "process.emit"] }])).toBe(
      "a replaced process.emit"
    );
    expect(describeRetainer([{ ...leftover, patched: ["process.emit"] }])).toBe(
      "a replaced process.emit"
    );
    const text = leftoverWarning(
      [
        { line: leftoverLine(leftover), files: 3, example: "src/a.test.ts" },
        { line: "b.", files: 1, example: "src/b.test.ts" }
      ],
      4
    );
    expect(text).toContain("docs/diagnostics.md#listeners-and-patches-left-on-shared-objects");
    expect(text).toContain(
      '\n  a file adds a process "warning" listener; native-dom removed it at teardown. Run ' +
        "the file under realmPool() with NATIVE_DOM_VITEST_RETENTION=1 to find where it's added. (3 files, such as " +
        "src/a.test.ts)"
    );
    expect(text).toContain("\n  b. (src/b.test.ts)\n  and 2 more");
  });
});
