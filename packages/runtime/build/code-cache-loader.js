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
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} = process.getBuiltinModule("node:fs");
const { createRequire } = process.getBuiltinModule("node:module");
const { tmpdir } = process.getBuiltinModule("node:os");
const { dirname, join, sep } = process.getBuiltinModule("node:path");
const { fileURLToPath, pathToFileURL } = process.getBuiltinModule("node:url");
const { Script } = process.getBuiltinModule("node:vm");
// CRC-32, not node:crypto: Vitest's workers haven't loaded node:crypto when the runtime loads, and
// loading it and hashing the cache with SHA-1 took about 2.6 ms per worker, zlib about 1 ms.
const { crc32 } = process.getBuiltinModule("node:zlib");

const magic = "native-dom code cache 2\n";
const digestLength = 8;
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
  if (!hazard) return true;
  // V8 aac159d7de4a (13.7) fixed the miscompile; Node 22 and 24 ship older V8s.
  const [major, minor] = process.versions.v8.split(".").map(Number);
  return major > 13 || (major === 13 && minor >= 7);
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
  // configurations (a CRC-32 collision) only makes them overwrite each other's cache.
  const key = `${hash.slice(0, 24)}${hex32(crc32(material))}`;
  // UTF-8: execArgv can hold paths with any character.
  const header = Buffer.from(`${magic}${material}\n`, "utf8");
  // Then the CRC-32 of the data: V8 checks the data's length but not its contents, and a
  // damaged cache crashes the process.
  const directories = cacheDirectories(directory);
  let bad = false;
  for (const candidate of directories) {
    if (!trustedDirectory(candidate, false)) continue;
    let file;
    try {
      file = readFileSync(join(candidate, `runtime-${key}.cache`));
    } catch {
      continue;
    }
    const dataStart = header.length + digestLength + 1;
    if (file.length > dataStart && file.subarray(0, header.length).equals(header)) {
      const data = file.subarray(dataStart);
      const digest = file.toString("latin1", header.length, dataStart - 1);
      if (digest === hex32(crc32(data))) {
        return { directories, key, header, data };
      }
    }
    bad = true;
  }
  return { directories, key, header, data: undefined, bad };
}

function hex32(value) {
  return value.toString(16).padStart(8, "0");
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
      const digest = Buffer.from(`${hex32(crc32(data))}\n`, "latin1");
      writeFileSync(temporary, Buffer.concat([cache.header, digest, data]), { mode: 0o600 });
      renameSync(temporary, file);
      return;
    } catch {
      rmSync(temporary, { force: true });
    }
  }
}
