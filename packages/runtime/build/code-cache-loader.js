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
    cache.data = undefined;
    script = new Script(source, { filename });
  }
  if (cache && (!cache.data || script.cachedDataRejected)) {
    scheduleWrite(script, cache, Boolean(cache.bad || script.cachedDataRejected));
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
  const directories = [];
  const nodeModules = directory.indexOf(`${sep}node_modules${sep}`);
  if (nodeModules !== -1) {
    directories.push(join(directory.slice(0, nodeModules), "node_modules", ".cache", "native-dom"));
  } else {
    // A workspace checkout: the package's own node_modules.
    directories.push(join(directory, "..", "node_modules", ".cache", "native-dom"));
  }
  const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
  directories.push(join(tmpdir(), uid === undefined ? "native-dom" : `native-dom-${uid}`));
  return directories;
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

function scheduleWrite(script, cache, force) {
  let claimed = force;
  // Written once the first Window exists (code-cache-hook.ts), so that the cache also holds the
  // functions building a window compiles, and off that call's stack.
  Object.defineProperty(globalThis, firstWindowHook, {
    configurable: true,
    value() {
      const timer = setTimeout(() => {
        const lock = force ? null : claimCache(cache);
        if (!force && !lock) return;
        claimed = true;
        try {
          writeCache(script, cache);
        } finally {
          releaseLock(lock);
        }
      }, 0);
      timer.unref?.();
    }
  });
  // Written again, replacing it, when a window closes: by then the cache also holds the DOM
  // functions a test file compiled lazily, which every later process would otherwise compile
  // again. Vitest closes the window as the worker stops, so this write can't wait for a timer.
  Object.defineProperty(globalThis, windowClosedHook, {
    configurable: true,
    value() {
      if (!claimed) {
        const lock = claimCache(cache);
        if (!lock) return;
        try {
          writeCache(script, cache);
        } finally {
          releaseLock(lock);
        }
        return;
      }
      writeCache(script, cache);
    }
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
