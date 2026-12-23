import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

// The runtime ships as index.script.js, which a module in dist compiles with vm.Script and a V8 code
// cache (build/code-cache-loader.js). V8 before 13.7 (Node 22 and 24) can miscompile, or segfault
// on, a class with more than 75 context locals and a static private method when its code comes
// from a code cache (docs/design/performance.md, "Code caching"). The build reports such classes
// and the loader then turns the cache off on those V8s; these tests keep the runtime clear of them
// and load it from a warm cache, as Vitest's workers do.
const packageDir = fileURLToPath(new URL("..", import.meta.url));
const nativeCoreDir = join(packageDir, "..", "native-core");
const scriptBundle = join(packageDir, "build", "script-bundle.mjs");
let root: string;
let distDir: string;
let cacheDir: string;

const script = (dist: string) => `
  const { Window } = await import(${JSON.stringify(join(dist, "index.js"))});
  const window = new Window();
  window.document.body.innerHTML = '<p id="named">x</p>';
  console.log(window.named.id);
`;

function run(env: Record<string, string> = {}, execArgv: string[] = []) {
  return spawnSync(process.execPath, [...execArgv, "--input-type=module", "-e", script(distDir)], {
    encoding: "utf8",
    env: { ...process.env, ...env }
  });
}

function expectRuns(result: ReturnType<typeof run>, label: string): void {
  expect(result.signal, label).toBeNull();
  expect(result.stderr, label).toBe("");
  expect(result.stdout.trim(), label).toBe("named");
}

function cacheFiles(): string[] {
  return existsSync(cacheDir) ? readdirSync(cacheDir).sort() : [];
}

describe("runtime code cache", () => {
  beforeAll(() => {
    // A package under node_modules, as installed, so the cache goes to node_modules/.cache.
    root = mkdtempSync(join(tmpdir(), "native-dom-code-cache-test-"));
    distDir = join(root, "node_modules", "@native-dom", "runtime", "dist");
    cacheDir = join(root, "node_modules", ".cache", "native-dom");
    mkdirSync(distDir, { recursive: true });
    symlinkSync(nativeCoreDir, join(root, "node_modules", "@native-dom", "native-core"), "dir");
    const entries = ["src/index.ts", "src/register.ts", "src/internal.ts"];
    execFileSync("vp", ["pack", ...entries, "--out-dir", distDir, "--no-dts"], {
      cwd: packageDir,
      stdio: "pipe"
    });
    execFileSync(process.execPath, [scriptBundle, distDir], { stdio: "pipe" });
  }, 120_000);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("builds an ASCII script with no class V8 miscompiles from a cache", () => {
    // One non-ASCII character makes Node decode the whole bundle into a two-byte string, which
    // costs every worker about 1.5 ms and 1 MB; vite.config.ts sets the ASCII charset, which
    // escapes strings but keeps comments as they are.
    const bundle = readFileSync(join(distDir, "index.script.js"), "latin1");
    expect(bundle.match(/[\u0080-ÿ].*/)?.[0]).toBeUndefined();
    // A class listed here needs fewer private names or no static private method (Document keeps
    // its factory in a static private field); until then Node 22 and 24 run without the cache.
    expect(JSON.parse(readFileSync(join(distDir, "code-cache-hazards.json"), "utf8"))).toEqual([]);
    const loader = readdirSync(distDir)
      .filter((name) => name.endsWith(".js"))
      .map((name) => readFileSync(join(distDir, name), "utf8"))
      .filter((source) => source.includes("import { loadRuntime }"));
    expect(loader).toHaveLength(1);
    expect(loader[0]).toContain('"hazard":false');
  });

  it("shares only the matching script with file realms and saves once without a host window", () => {
    rmSync(cacheDir, { recursive: true, force: true });
    const url = (file: string) => JSON.stringify(pathToFileURL(join(distDir, file)).href);
    const source = `
      import assert from "node:assert/strict";
      import { createContext } from "node:vm";
      import { readFileSync, readdirSync } from "node:fs";
      import { getRealmScript } from ${url("code-cache-loader.js")};
      import ${url("index.js")};
      const dir = new URL(".", ${url("index.js")});
      const wrapper = readdirSync(dir).find(name => name.startsWith("src-") && name.endsWith(".js"));
      const [, hash] = /"hash":"([^"]+)"/.exec(readFileSync(new URL(wrapper, dir), "utf8"));
      assert.equal(getRealmScript("wrong-hash"), undefined);
      const { script, save } = getRealmScript(hash);
      assert.equal(typeof save, process.argv[1]);
      const next = getRealmScript(hash);
      assert.equal(next.script, script);
      assert.equal(next.save, undefined);
      assert.notEqual(script.runInContext(createContext()), script.runInContext(createContext()));
      save?.();
    `;
    const runRealm = (expected: string) =>
      execFileSync(process.execPath, ["--input-type=module", "-e", source, expected]);
    runRealm("function");
    expect(cacheFiles()).toHaveLength(1);
    runRealm("undefined");
    const [file] = cacheFiles();
    // A second worker already holds the writer lock when this realm closes.
    rmSync(join(cacheDir, file));
    const lock = file + ".lock";
    writeFileSync(join(cacheDir, lock), "");
    runRealm("function");
    expect(cacheFiles()).toEqual([lock]);
    rmSync(join(cacheDir, lock));
    runRealm("function");
    expect(cacheFiles()).toEqual([file]);
  });

  it("writes the cache after the first window and reads it back", () => {
    rmSync(cacheDir, { recursive: true, force: true });
    expectRuns(run(), "cold");
    const [file, ...others] = cacheFiles();
    expect(others).toEqual([]);
    expect(file).toMatch(/^runtime-[0-9a-f]{32}\.cache$/);
    const written = statSync(join(cacheDir, file)).mtimeMs;
    // The crash came in about nine of ten runs that read a cache. Node's own compile cache,
    // which users can set, covers the entry and the loader.
    for (let index = 0; index < 5; index++) {
      expectRuns(run({ NODE_COMPILE_CACHE: join(root, "node-compile-cache") }), `warm ${index}`);
    }
    // Accepted, so not rewritten.
    expect(statSync(join(cacheDir, file)).mtimeMs).toBe(written);
  }, 60_000);

  it("rewrites the cache when a window closes, so it holds what the DOM calls compiled", () => {
    // Exits before the first window's timer can write, so only the close writes.
    const closing = (dist: string) => `
      const { Window } = await import(${JSON.stringify(join(dist, "index.js"))});
      const window = new Window();
      window.document.body.innerHTML = '<p id="named">x</p>';
      console.log(window.named.id);
      window.close();
      process.exit(0);
    `;
    const runClosing = () =>
      spawnSync(process.execPath, ["--input-type=module", "-e", closing(distDir)], {
        encoding: "utf8"
      });
    rmSync(cacheDir, { recursive: true, force: true });
    expectRuns(runClosing(), "cold");
    const [file, ...others] = cacheFiles();
    expect(others).toEqual([]);
    const written = statSync(join(cacheDir, file)).mtimeMs;
    expectRuns(runClosing(), "warm");
    // A process that read a usable cache doesn't write one.
    expect(statSync(join(cacheDir, file)).mtimeMs).toBe(written);
  }, 60_000);

  it("rebuilds a damaged or rejected cache", () => {
    rmSync(cacheDir, { recursive: true, force: true });
    expectRuns(run(), "cold");
    const [file] = cacheFiles();
    const path = join(cacheDir, file);
    const good = readFileSync(path);

    // V8 checks the data's length but not its contents; the loader checks a digest.
    const damaged = Buffer.from(good);
    for (let index = good.length - 4000; index < good.length - 3000; index++) {
      damaged[index] ^= 0x5a;
    }
    writeFileSync(path, damaged);
    expectRuns(run(), "damaged");
    expect(readFileSync(path).equals(damaged)).toBe(false);

    // The header is two lines (magic, the key's material), then the digest line and the data.
    const headerEnd = (buffer: Buffer) => buffer.indexOf(10, buffer.indexOf(10) + 1) + 1;
    // The top bits of two words 32 bytes apart. A multiply-xor digest (t873) missed this pair and
    // loaded the damaged data; CRC-32 catches every 2-bit error at this size.
    const dataStart = headerEnd(good) + 9;
    const twoBits = Buffer.from(good);
    twoBits[dataStart + 32_007] ^= 0x80;
    twoBits[dataStart + 32_039] ^= 0x80;
    writeFileSync(path, twoBits);
    expectRuns(run(), "two bits");
    expect(readFileSync(path).equals(twoBits)).toBe(false);

    // A truncated file, cut in the data and in the digest line: bad data, rewritten.
    for (const [length, label] of [
      [good.length - 1000, "truncated data"],
      [dataStart - 4, "truncated digest"]
    ] as const) {
      writeFileSync(path, good.subarray(0, length));
      expectRuns(run(), label);
      expect(readFileSync(path).length).toBeGreaterThan(length);
    }

    // A file in the previous format (version 3), with a digest valid for this one: ignored.
    const oldFormat = Buffer.from(good);
    oldFormat.write("native-dom code cache 3\n", 0, "latin1");
    writeFileSync(path, oldFormat);
    expectRuns(run(), "old format");
    expect(readFileSync(path).equals(oldFormat)).toBe(false);

    // Far larger than a cache: bad data, rewritten without being read. Sparse, so cheap.
    truncateSync(path, 5 * 2 ** 30);
    expectRuns(run(), "too large");
    expect(statSync(path).size).toBeLessThan(2 ** 30);

    // A cache made under other V8 flags, under this key and with a valid digest: V8 rejects it.
    expectRuns(run({}, ["--no-lazy"]), "other flags");
    const otherFlags = cacheFiles().find((name) => name !== file)!;
    const foreign = readFileSync(join(cacheDir, otherFlags));
    writeFileSync(
      path,
      Buffer.concat([good.subarray(0, headerEnd(good)), foreign.subarray(headerEnd(foreign))])
    );
    const swapped = readFileSync(path);
    expectRuns(run(), "rejected");
    expect(readFileSync(path).equals(swapped)).toBe(false);
    expectRuns(run(), "rewritten");
  }, 60_000);

  it("keeps the cache without WebAssembly", () => {
    rmSync(cacheDir, { recursive: true, force: true });
    // As --jitless does; Node 24 dropped --no-expose-wasm, and Node 22 warns under --jitless. The
    // digest is node:zlib's CRC-32, so the cache doesn't depend on WebAssembly.
    const noWasm = "--import=data:text/javascript,delete globalThis.WebAssembly";
    expectRuns(run({}, [noWasm]), "no WebAssembly");
    expect(cacheFiles()).toHaveLength(1);
  });

  it("lets concurrent workers share one cache file", async () => {
    rmSync(cacheDir, { recursive: true, force: true });
    const results = await Promise.all(
      Array.from(
        { length: 6 },
        () =>
          new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
            const child = spawn(process.execPath, ["--input-type=module", "-e", script(distDir)]);
            let stdout = "";
            let stderr = "";
            child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
            child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
            child.on("close", (code) => resolve({ code, stdout, stderr }));
          })
      )
    );
    for (const result of results) {
      expect(result).toEqual({ code: 0, stdout: "named\n", stderr: "" });
    }
    // Renamed into place, so no temporary files are left and the one file is whole.
    expect(cacheFiles()).toHaveLength(1);
    expectRuns(run(), "after");
  }, 60_000);

  it("recovers from a stale writer lock left by a crashed process", () => {
    rmSync(cacheDir, { recursive: true, force: true });
    expectRuns(run(), "seed");
    const [file] = cacheFiles();
    const cachePath = join(cacheDir, file);
    const lockPath = `${cachePath}.lock`;
    rmSync(cachePath, { force: true });
    writeFileSync(lockPath, "");
    const staleDate = new Date(Date.now() - 120_000);
    utimesSync(lockPath, staleDate, staleDate);

    expectRuns(run(), "recover");
    expect(cacheFiles()).toEqual([file]);
  }, 60_000);

  it("reports a class V8 before 13.7 miscompiles from a cache", () => {
    const dist = join(root, "hazard");
    mkdirSync(dist);
    // The V8 repro's shape: 73 private fields and a static private method.
    const fields = Array.from({ length: 73 }, (_, index) => `#f${index};`).join(" ");
    writeFileSync(
      join(dist, "index.js"),
      [
        'import { createRequire } from "node:module";',
        `var C = class C { ${fields} static #s() { return 1; } m() { return C.#s(); } };`,
        "export { C };",
        ""
      ].join("\n")
    );
    writeFileSync(join(dist, "index.js.map"), JSON.stringify({ version: 3, mappings: "" }));
    execFileSync(process.execPath, [scriptBundle, dist], { stdio: "pipe" });
    expect(JSON.parse(readFileSync(join(dist, "code-cache-hazards.json"), "utf8"))).toHaveLength(1);
    expect(readFileSync(join(dist, "index.js"), "utf8")).toContain('"hazard":true');
  });
});
