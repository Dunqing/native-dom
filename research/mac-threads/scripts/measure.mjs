// Preload on monitor-native-dom only. Keep its arguments, configs, exclusions,
// links, cache and result checks. Time the local Vitest CLI itself on all sides.
import cp from "node:child_process";
import { syncBuiltinESMExports, createRequire } from "node:module";
import { join } from "node:path";
import { writeFileSync } from "node:fs";

const spawn = cp.spawnSync;
cp.spawnSync = function (command, args, options) {
  const { MAC_OUT: out, MAC_MAX: workers, MAC_DIAG: diag } = process.env;
  if (options?.env?.ND_COMPARE_POOL !== "realm" || !args?.includes("run"))
    return spawn(command, args, options);
  const resolve = createRequire(join(options.cwd, "package.json")).resolve;
  const cli = resolve("vitest/package.json").replace(/package\.json$/, "vitest.mjs");
  const flags = args.slice(args.indexOf("run"));
  if (workers) flags.push("--maxWorkers=" + workers);
  if (!options.env.ND_BROWSER_PACKAGE)
    flags.push("--reporter=" + join(process.cwd(), "src/benchmark-reporter.mjs"));
  if (diag) {
    if (diag === "diag-cold") flags.push("--fsModuleCachePath=" + out + ".cache");
    flags.push("--reporter=" + join(import.meta.dirname, "resolved.mjs"));
    options.env.MAC_THREADS = out + ".threads";
    options.env.NODE_OPTIONS = "--require=" + join(import.meta.dirname, "loads.cjs");
  }
  options.env.MAC_SAMPLES = out + ".samples";
  const result = spawn(
    "observe",
    ["/usr/bin/time", "-l", "-o", out + ".time", process.execPath, cli, ...flags],
    options
  );
  writeFileSync(out + ".stdout", result.stdout || "");
  writeFileSync(out + ".stderr", result.stderr || "");
  return result;
};
syncBuiltinESMExports();
