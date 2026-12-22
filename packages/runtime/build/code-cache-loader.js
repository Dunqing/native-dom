// Compiles the bundled runtime (index.script.js) with vm.Script and a V8 code cache, so a fresh
// process or worker skips most of V8's parse and compile of the 1 MB bundle. Copied into dist by
// build/script-bundle.mjs; the ESM module it leaves in the bundle's place imports it. docs/design/performance.md ("Code caching")
// explains the choices.
//
// Only the runtime's own code is compiled with cached data: unlike Node's process-wide compile
// cache, users' modules never are.
//
// Builtins through process.getBuiltinModule: an ESM import of one builds a namespace of all its
// exports, and node:fs's reads its lazy `promises` (performance.md, "Runtime load").
const {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync
} = process.getBuiltinModule("node:fs");
const { createRequire } = process.getBuiltinModule("node:module");
const { tmpdir } = process.getBuiltinModule("node:os");
const { dirname, join, sep } = process.getBuiltinModule("node:path");
const { fileURLToPath, pathToFileURL } = process.getBuiltinModule("node:url");
const { Script } = process.getBuiltinModule("node:vm");

const magic = "native-dom code cache 3\n";
const digestLength = 64;
// The cache is about 1 MB. A larger file than this is bad data, rewritten without being read: one
// over 4 GiB doesn't fit a WebAssembly memory, and the digest catches every 2-bit error below it.
const maxCacheSize = 2 ** 28;
const firstWindowHook = Symbol.for("native-dom.codeCache.firstWindow");
const windowClosedHook = Symbol.for("native-dom.codeCache.windowClosed");

// File realms reuse compiled code. Host-only processes can let it go.
let compiled;

export function getRealmScript(hash) {
  if (!compiled || compiled.hash !== hash) return;
  const script = compiled.script.deref();
  if (!script) return;
  // Realm windows close in a different global. Save on first teardown.
  const cache = compiled.pending;
  compiled.pending = undefined;
  return { script, save: cache && (() => saveCache(script, cache)) };
}

/**
 * @param {string} entryUrl import.meta.url of the module in dist that loads the runtime
 * @param {{ hash: string, hazard: boolean, exports: number }} bundle the script's hash, whether it
 *   has a class shape that V8 before 13.7 miscompiles from a code cache, and its export count
 * @returns {unknown[]} the runtime's exports, in the order of the bundle's export list
 */
export function loadRuntime(entryUrl, bundle) {
  // Realm mode: a file realm (a vm context) that already runs its own runtime, which
  // @native-dom/vitest evaluated in it, shares that instance with the realm's imports of the
  // same build. Another build gets its own instance, as outside realm mode.
  const realm = globalThis[Symbol.for("native-dom.realmRuntime")];
  if (realm !== undefined && realm.hash === bundle.hash) return realm.runtime;
  const directory = dirname(fileURLToPath(entryUrl));
  const filename = join(directory, "index.script.js");
  // The bundle is ASCII (vite.config.ts), so latin1 decodes it to the same one-byte string.
  const source = readFileSync(filename, "latin1");
  const cache = codeCacheEnabled(bundle.hazard) ? findCache(directory, bundle.hash) : undefined;
  let script;
  try {
    script = new Script(source, { filename, cachedData: cache?.data });
  } catch (error) {
    if (!cache?.data) throw error;
    // V8 rejects bad data itself; this only guards a throwing check. Compile without it.
    cache.bad = true;
    cache.data = undefined;
    script = new Script(source, { filename });
  }
  compiled = { hash: bundle.hash, script: new WeakRef(script) };
  if (cache && (!cache.data || script.cachedDataRejected)) {
    cache.data = undefined;
    cache.replace = Boolean(cache.bad || script.cachedDataRejected);
    compiled.pending = cache;
    scheduleWrite(script, cache);
  }
  const factory = script.runInThisContext();
  const runtime = factory(createRequire, pathToFileURL(filename).href);
  // The module that called this destructures the array by position.
  if (runtime.length !== bundle.exports) {
    throw new Error(`@native-dom/runtime: ${filename} is from another build than ${entryUrl}`);
  }
  return runtime;
}

function codeCacheEnabled(hazard) {
  if (hazard) {
    // V8 aac159d7de4a (13.7) fixed the miscompile; Node 22 and 24 ship older V8s.
    const [major, minor] = process.versions.v8.split(".").map(Number);
    if (major < 13 || (major === 13 && minor < 7)) return false;
  }
  // The digest needs WebAssembly: --jitless and --no-expose-wasm remove it, and an embedder can
  // refuse to compile it (a vm context's codeGeneration.wasm). Then neither read nor write a cache.
  try {
    digestModule ??= new WebAssembly.Module(Buffer.from(digestWasm, "base64"));
    return true;
  } catch {
    return false;
  }
}

/** Cache directories, most preferred first. */
function cacheDirectories(directory) {
  const index = directory.indexOf(`${sep}node_modules${sep}`);
  const root = index < 0 ? dirname(directory) : directory.slice(0, index);
  const uid = process.getuid?.();
  return [
    join(root, "node_modules", ".cache", "native-dom"),
    join(tmpdir(), uid === undefined ? "native-dom" : `native-dom-${uid}`)
  ];
}

function findCache(directory, hash) {
  // V8 also checks its version, flags and the source length, but the file name keys on what
  // can change them so that differently configured processes don't overwrite each other.
  const material = JSON.stringify([
    hash,
    process.version,
    process.versions.v8,
    process.arch,
    process.platform,
    process.execArgv.join(" "),
    process.env.NODE_OPTIONS ?? ""
  ]);
  // The header holds the key's material itself, compared in full, so a file name shared by two
  // configurations (an FNV-1a collision) only makes them overwrite each other's cache.
  const key = `${hash.slice(0, 24)}${fnv1a(material)}`;
  // UTF-8: execArgv can hold paths with any character.
  const header = Buffer.from(`${magic}${material}\n`, "utf8");
  // Then the digest of the data: V8 checks the data's length but not its contents, and a
  // damaged cache crashes the process.
  const directories = cacheDirectories(directory);
  let bad = false;
  for (const candidate of directories) {
    if (!trustedDirectory(candidate, false)) continue;
    let fd;
    try {
      fd = openSync(join(candidate, `runtime-${key}.cache`), "r");
    } catch {
      continue;
    }
    let memory;
    let size;
    try {
      // Read straight into the digest's memory, which V8 then reads the data from.
      size = fstatSync(fd).size;
      if (size > maxCacheSize) {
        bad = true;
        continue;
      }
      memory = digestMemory(size);
      const file = new Uint8Array(memory.buffer, 0, size);
      for (let read = 0, n; read < size; read += n) {
        n = readSync(fd, file, read, size - read, read);
        if (n === 0) size = read;
      }
    } catch (error) {
      // No address space for the memory: compile without a cache this time.
      if (error instanceof RangeError) return;
      bad = true;
      continue;
    } finally {
      closeSync(fd);
    }
    const dataStart = header.length + digestLength + 1;
    const file = Buffer.from(memory.buffer, 0, size);
    if (size > dataStart && file.subarray(0, header.length).equals(header)) {
      let expected;
      try {
        expected = digestOf(memory, dataStart, size - dataStart);
      } catch {
        // The embedder can refuse to compile WebAssembly (a vm context's codeGeneration.wasm).
        return;
      }
      if (file.toString("latin1", header.length, dataStart - 1) === expected) {
        return { directories, key, header, data: file.subarray(dataStart) };
      }
    }
    bad = true;
  }
  return { directories, key, header, data: undefined, bad };
}

// The data's digest runs in WebAssembly, which V8 has built in, so no module loads for it. With
// node:zlib's CRC-32, loading node:zlib and checking the 1.1 MB cache took 3.2 ms per test file in
// Vitest's workers; with this module, 2.3 ms (t873: medians of 96 loads each, Node 22.24, 8 files
// on 4 vCPUs). node:crypto cost 1.6 ms more than node:zlib.
// The module is this text format, assembled:
//
//   (module (import "m" "m" (memory 0))
//     (func (export "h") (param $p i32) (param $end i32) (param $length i32)
//       (local $a i64) (local $b i64) (local $c i64) (local $d i64)
//       (local.set $a (i64.xor (i64.extend_i32_u (local.get $length)) (i64.const 0x243f6a8885a308d3)))
//       (local.set $b (i64.const 0x13198a2e03707344))
//       (local.set $c (i64.const 0xa4093822299f31d0))
//       (local.set $d (i64.const 0x082efa98ec4e6c89))
//       (loop $step
//         (local.set $a (i64.xor (local.get $a) (i64.load offset=0 align=1 (local.get $p))))
//         (local.set $a (i64.xor (local.get $a) (i64.shl (local.get $a) (i64.const 13))))
//         (local.set $a (i64.xor (local.get $a) (i64.shr_u (local.get $a) (i64.const 7))))
//         (local.set $a (i64.xor (local.get $a) (i64.shl (local.get $a) (i64.const 17))))
//         ;; $b, $c and $d likewise at offsets 8, 16 and 24
//         (br_if $step (i32.lt_u (local.tee $p (i32.add (local.get $p) (i32.const 32)))
//           (local.get $end))))
//       (i64.store offset=0 align=1 (local.get $end) (local.get $a))
//       ;; $b, $c and $d at offsets 8, 16 and 24
//     ))
//
// Each step xors a word into its lane and applies xorshift64 (13, 7, 17), an invertible linear map
// whose powers M^1 to M^(2^24) take no one-bit value to a one-bit value (t874 checked them all). So
// a change confined to one 8-byte word always changes the digest, and so does any 2-bit error in a
// file under 512 MiB, as with the CRC-32 it replaced. Multiply lanes, `(a ^ word) * odd`, missed
// 2-bit errors: a flipped top bit stays the top bit through the multiply, and the lane's next word
// cancels it (t874: 6 of 16,384 same-lane bit pairs). Reading and checking 1.1 MB in a fresh process
// took 1.71 ms with xorshift and 1.56 ms with multiply lanes, of which the digest took 0.55 and
// 0.40 ms (t889: medians of 60 interleaved runs, an A/A pair within 0.02 ms, Node 22.24, 4 vCPUs).
const digestWasm =
  "AGFzbQEAAAABBwFgA39/fwACCAEBbQFtAgAAAwIBAAcFAQFoAAAK7wEB7AEBBH4gAq1C05GMrYjR2p8khSEDQsTmwZvgxeKMEyEEQtDj/MyihM6EpH8hBUKJ2bnijtO+lwghBgNAIAMgACkAAIUiAyADQg2GhSIDIANCB4iFIgMgA0IRhoUhAyAEIAApAAiFIgQgBEINhoUiBCAEQgeIhSIEIARCEYaFIQQgBSAAKQAQhSIFIAVCDYaFIgUgBUIHiIUiBSAFQhGGhSEFIAYgACkAGIUiBiAGQg2GhSIGIAZCB4iFIgYgBkIRhoUhBiAAQSBqIgAgAUkNAAsgASADNwAAIAEgBDcACCABIAU3ABAgASAGNwAYCw==";
let digestModule;

/** Zeroed memory for `size` bytes, the zero padding to a 32-byte step and the 32-byte digest. */
function digestMemory(size) {
  return new WebAssembly.Memory({ initial: Math.ceil((size + 64) / 65536) });
}

function digestOf(memory, start, length) {
  const { h } = new WebAssembly.Instance(digestModule, { m: { m: memory } }).exports;
  const end = start + Math.max(32, (length + 31) & ~31);
  h(start, end, length);
  return Buffer.from(memory.buffer, end, 32).toString("hex");
}

/** FNV-1a over the UTF-16 code units, for the file name only. */
function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Whether cached code may be read from (or written to) this directory: it is executable code,
 * so in a shared temporary directory it must be the user's own and writable by no one else.
 */
function trustedDirectory(directory, create) {
  if (create) {
    try {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
    } catch {
      return false;
    }
  }
  let stats;
  try {
    stats = lstatSync(directory);
  } catch {
    return false;
  }
  if (!stats.isDirectory()) return false;
  if (typeof process.getuid !== "function" || !directory.startsWith(tmpdir())) return true;
  return stats.uid === process.getuid() && (stats.mode & 0o022) === 0;
}

const STALE_LOCK_MS = 60_000;

function claimCache(cache) {
  for (const dir of cache.directories) {
    if (!trustedDirectory(dir, true)) continue;
    const file = join(dir, `runtime-${cache.key}.cache`);
    try {
      if (lstatSync(file).isFile()) return null;
    } catch {}
    const lock = `${file}.lock`;
    try {
      closeSync(openSync(lock, "wx", 0o600));
      return lock;
    } catch (error) {
      if (error && error.code === "EEXIST") {
        // Recover a lock abandoned by a crashed writer before giving up.
        let stale = false;
        try {
          stale = Date.now() - lstatSync(lock).mtimeMs > STALE_LOCK_MS;
        } catch {}
        if (stale) {
          try {
            rmSync(lock, { force: true });
            closeSync(openSync(lock, "wx", 0o600));
            return lock;
          } catch {}
        }
        return null;
      }
      // Directory wasn't writable or failed for another reason: try the next directory.
    }
  }
  return null;
}

function releaseLock(lock) {
  if (!lock) return;
  try {
    rmSync(lock, { force: true });
  } catch {}
}

// The host and file realms share the worker's cache key. A cold writer must
// claim it first. Only that writer can enrich the entry on close, unless
// the existing entry was corrupt or V8 rejected it.
function saveCache(script, cache, enrichOnClose = false) {
  const lock = cache.replace ? null : claimCache(cache);
  if (!cache.replace && !lock) return;
  if (enrichOnClose) cache.replace = true;
  try {
    writeCache(script, cache);
  } finally {
    releaseLock(lock);
  }
}

function scheduleWrite(script, cache) {
  // The first Window compiles more functions. Save off its call stack.
  Object.defineProperty(globalThis, firstWindowHook, {
    configurable: true,
    value() {
      setTimeout(() => saveCache(script, cache, true), 0).unref?.();
    }
  });
  // Vitest closes the window as the worker stops. Save synchronously so
  // the next worker can reuse functions compiled during the test file.
  Object.defineProperty(globalThis, windowClosedHook, {
    configurable: true,
    value: () => saveCache(script, cache)
  });
}

function writeCache(script, cache) {
  let data;
  try {
    data = script.createCachedData();
  } catch {
    return;
  }
  for (const directory of cache.directories) {
    if (!trustedDirectory(directory, true)) continue;
    const file = join(directory, `runtime-${cache.key}.cache`);
    // A temporary file renamed into place: concurrent workers read a whole file or none.
    const temporary = `${file}.${process.pid}-${Math.random().toString(36).slice(2)}.tmp`;
    try {
      const memory = digestMemory(data.length);
      new Uint8Array(memory.buffer).set(data);
      const digest = Buffer.from(`${digestOf(memory, 0, data.length)}\n`, "latin1");
      writeFileSync(temporary, Buffer.concat([cache.header, digest, data]), { mode: 0o600 });
      renameSync(temporary, file);
      return;
    } catch {
      rmSync(temporary, { force: true });
    }
  }
}
