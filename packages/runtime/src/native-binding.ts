// The native-core binding, loaded once for the whole runtime.
import { createRequire } from "node:module";
import { realmSharedValue } from "./realm-shared.js";

type NativeCore = typeof import("@native-dom/native-core");

// A CommonJS require, so that Node, not Vite, loads the addon when Vite evaluates a linked
// runtime.
const require = createRequire(import.meta.url);

export const nativeCore = (platformBinary() ?? require("@native-dom/native-core")) as NativeCore;

/**
 * The platform's `.node` file, required without native-core's index.js. That loader, which
 * napi-rs generates, took about 1.2 ms per worker to compile and run, of a 3.2 ms load
 * (t539). This tries the files it would, in its order (a local build next to index.js, then
 * the platform package), and returns undefined, so that the loader runs, whenever its choice
 * could differ: an override in the environment, a platform not listed below, an unknown
 * libc, or no binary found. Both paths load the same file, which Node loads once per thread.
 */
export function platformBinary(): NativeCore | undefined {
  const env = process.env;
  if (
    env.NAPI_RS_NATIVE_LIBRARY_PATH ||
    env.NAPI_RS_FORCE_WASI ||
    env.NAPI_RS_WASI_FLAVOR ||
    env.NAPI_RS_ENFORCE_VERSION_CHECK
  ) {
    return undefined;
  }
  // A realm takes the path its worker's first realm found. Resolving it again (a resolve, a
  // stat, a read of /usr/bin/ldd and a second createRequire) took 0.33 ms of each realm's
  // setup (t778, Node 22.23.5, 50 µs CPU profile of setupVM).
  const path = realmSharedValue("nativeCoreBinary", platformBinaryPath);
  if (path === null) return undefined;
  try {
    return require(path) as NativeCore;
  } catch {
    // The loader tries again and reports the failure in its own words.
    return undefined;
  }
}

/** The absolute path of the `.node` file platformBinary loads, or null to run the loader. */
function platformBinaryPath(): string | null {
  const targets = platformTargets();
  if (targets === undefined) return null;
  try {
    const { dirname, join } = require("node:path") as typeof import("node:path");
    const { existsSync } = require("node:fs") as typeof import("node:fs");
    const entry = require.resolve("@native-dom/native-core");
    const coreRequire = createRequire(entry);
    for (const target of targets) {
      const local = join(dirname(entry), `native_dom_native_core.${target}.node`);
      if (existsSync(local)) return local;
      try {
        return coreRequire.resolve(`@native-dom/native-core-${target}`);
      } catch (error) {
        if ((error as { code?: unknown }).code === "MODULE_NOT_FOUND") continue;
        return null;
      }
    }
  } catch {
    // The loader tries again and reports the failure in its own words.
  }
  return null;
}

/** The targets native-core's loader tries on this platform, in its order. */
function platformTargets(): string[] | undefined {
  const { platform, arch } = process;
  if (arch !== "x64" && arch !== "arm64") return undefined;
  if (platform === "darwin") return ["darwin-universal", `darwin-${arch}`];
  if (platform === "win32") {
    const variables = (process.config as { variables?: Record<string, unknown> }).variables;
    // The loader picks a MinGW build for these on x64.
    if (
      arch === "x64" &&
      (variables?.shlib_suffix === "dll.a" || variables?.node_target_type === "shared_library")
    ) {
      return undefined;
    }
    return [`win32-${arch}-msvc`];
  }
  if (platform === "linux") {
    // The loader's first musl check; it asks process.report when this file can't be read.
    let ldd: string;
    try {
      const { readFileSync } = require("node:fs") as typeof import("node:fs");
      ldd = readFileSync("/usr/bin/ldd", "utf8");
    } catch {
      return undefined;
    }
    return [`linux-${arch}-${ldd.includes("musl") ? "musl" : "gnu"}`];
  }
  return undefined;
}
