import { EventEmitter } from "node:events";
import { resolve } from "node:path";
import { constants, createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vite-plus/test";
import { watchRealmRetention } from "./realm-retention.js";

function fixture() {
  const root = resolve("fixture");
  const lines: string[] = [];
  const host = { process: new EventEmitter(), fs: {}, write: (line: string) => lines.push(line) };
  function realm() {
    const context = createContext(constants.DONT_CONTEXTIFY);
    Object.assign(context, { process: host.process, fs: host.fs });
    return {
      watch: () =>
        watchRealmRetention(
          context as typeof globalThis,
          { file: resolve(root, "example.test.js"), root },
          host
        )!,
      run: (code: string, path = "test.js") =>
        runInContext(code, context, { filename: resolve(root, path) })
    };
  }
  return { host, lines, realm };
}

describe("realm retention at teardown", () => {
  it("separates dependency registrations from project callers and groups surviving slots", () => {
    const { host, lines, realm } = fixture();
    const guest = realm();
    const finish = guest.watch();
    guest.run(
      `function listen() { for (const key of ['one', 'one', 'two']) process.once(key, async () => {}) }`,
      "node_modules/.pnpm/outer/node_modules/@scope/inner/lib.js"
    );
    guest.run("function install() { listen() }", "node_modules/outer/index.js");
    guest.run("install()", "app.js");
    finish();
    expect(host.process.listenerCount("newListener")).toBe(0);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!.split("] ")[1]!)).toEqual({
      file: "example.test.js",
      listeners: [
        {
          source: "dependency",
          site: expect.stringMatching(/^@scope\/inner\/lib.js:1/),
          packages: ["@scope/inner", "outer"],
          projectFrame: expect.stringMatching(/^app.js:1/),
          events: { one: 2, two: 1 }
        }
      ],
      properties: []
    });
    expect(host.process.emit("one")).toBe(true);
    expect(host.process.emit("one")).toBe(false);
  });

  it("ignores pre-existing, removed and worker callbacks and doesn't repeat earlier realms", () => {
    const { host, lines, realm } = fixture();
    const guest = realm();
    guest.run(`process.on('prior', () => {})`);
    const finish = guest.watch();
    host.process.on("same", () => {});
    guest.run(`
      const temporary = () => {};
      process.on('same', temporary).off('same', temporary);
      process.once('done', temporary).emit('done');
      process.on('keep', () => {});
      process.cwd = () => '';
    `);
    finish();
    realm().watch()();
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!.split("] ")[1]!)).toMatchObject({
      listeners: [
        { source: "project", site: expect.stringMatching(/^test.js:/), events: { keep: 1 } }
      ],
      properties: ["process.cwd"]
    });
    expect(lines[0]).not.toMatch(/prior|same|done/);
  });

  it("doesn't guess which registration survived or read accessors and proxy traps", () => {
    const { lines, realm } = fixture();
    const guest = realm();
    const finish = guest.watch();
    guest.run(`
      let reads = 0;
      const callback = () => {};
      process.on('mixed', callback);
      Object.defineProperty(fs, 'close', { get() { reads++ } });
      fs.closeSync = new Proxy(callback, { getPrototypeOf() { reads++; return null } });
    `);
    guest.run(`process.on('mixed', callback).off('mixed', callback)`, "node_modules/dep/index.js");
    guest.run(`Object.defineProperty(callback, 'listener', { get() { reads++ } })`);
    finish();
    expect(guest.run("reads")).toBe(0);
    expect(JSON.parse(lines[0]!.split("] ")[1]!)).toEqual({
      file: "example.test.js",
      listeners: [{ source: "unknown", events: { mixed: 1 } }],
      properties: ["fs.close.get"]
    });
  });

  it("doesn't attribute an opaque optimized bundle to the calling project", () => {
    const { lines, realm } = fixture();
    const guest = realm();
    const finish = guest.watch();
    guest.run(
      `function install() { process.on('opaque', () => {}) }`,
      "node_modules/.vite/deps/chunk.js"
    );
    guest.run("install()", "app.js");
    finish();
    expect(JSON.parse(lines[0]!.split("] ")[1]!).listeners).toEqual([
      { source: "unknown", events: { opaque: 1 } }
    ]);
  });

  it("bounds registration metadata and tolerates a failed diagnostic write", () => {
    const { host, lines, realm } = fixture();
    host.write = (line) => {
      lines.push(line);
      throw new Error("closed output");
    };
    const guest = realm();
    const finish = guest.watch();
    guest.run(`for (let index = 0; index < 300; index++) process.on('event' + index, () => {})`);
    finish();
    expect(lines[0]).toContain('"truncated":true');
    expect(lines[0]).not.toContain('"event299"');
    expect(host.process.listenerCount("newListener")).toBe(0);
    expect(host.process.listenerCount("event299")).toBe(1);
  });
});
