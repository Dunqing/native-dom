// Preload for monitor-native-dom's harness (node --import). Keeps the harness's
// arguments, configs, exclusions and result checks, and runs the final Vitest
// command directly (same Node on every suite) under the tree sampler and
// /usr/bin/time -l. Only realm (realmPool()) runs are wrapped, or RW_DOM's runs.
//   RW_OUT   output prefix          RW_MAX   --maxWorkers value (unset: suite default)
//   RW_MODE  time | probe | prof | reads    RW_EXTRA extra Vitest flags, space separated
import cp from "node:child_process";
import { syncBuiltinESMExports, createRequire } from "node:module";
import { join } from "node:path";
import { rmSync, writeFileSync } from "node:fs";

const spawn = cp.spawnSync;
const here = import.meta.dirname;
cp.spawnSync = function (command, args, options) {
  const { RW_OUT: out, RW_MAX: workers, RW_MODE: mode = "time", RW_EXTRA: extra } = process.env;
  // RW_DOM (happy-dom, jsdom) wraps that environment's run on a built-in pool instead.
  const wanted = process.env.RW_DOM
    ? options?.env?.NATIVE_DOM_REALWORLD_DOM === process.env.RW_DOM
    : options?.env?.ND_COMPARE_POOL === "realm";
  if (!wanted || !args?.includes("run")) return spawn(command, args, options);
  const resolve = createRequire(join(options.cwd, "package.json")).resolve;
  const cli = resolve("vitest/package.json").replace(/package\.json$/, "vitest.mjs");
  const flags = args.slice(args.indexOf("run"));
  if (workers) flags.push("--maxWorkers=" + workers);
  if (extra) flags.push(...extra.split(" ").filter(Boolean));
  if (!options.env.ND_BROWSER_PACKAGE)
    flags.push("--reporter=" + join(process.cwd(), "src/benchmark-reporter.mjs"));
  flags.push("--reporter=" + join(here, "files-reporter.mjs"));
  const env = (options.env = { ...options.env, RW_OUT: out, RW_SAMPLES: out + ".samples" });
  delete env.NODE_OPTIONS;
  if (process.env.RW_SNAPSHOT_AT) env.RW_SNAPSHOT_AT = process.env.RW_SNAPSHOT_AT;
  if (process.env.RW_SNAPSHOT_START) env.RW_SNAPSHOT_START = process.env.RW_SNAPSHOT_START;
  if (mode === "probe") rmSync(out + ".probe", { recursive: true, force: true });
  if (process.env.RW_TEXT_CACHE) env.RW_TEXT_CACHE = process.env.RW_TEXT_CACHE;
  if (mode === "reads") {
    rmSync(out + ".reads", { recursive: true, force: true });
    env.NODE_OPTIONS = "--require=" + join(here, "readprobe.cjs");
  }
  if (mode === "probe" || mode === "prof") {
    if (mode === "probe") env.NODE_OPTIONS = "--require=" + join(here, "probe.cjs");
    if (mode === "prof")
      env.NODE_OPTIONS =
        (env.NODE_OPTIONS || "") +
        ` --cpu-prof --cpu-prof-dir=${out}.prof --cpu-prof-interval=500 --require=${join(process.cwd(), "src", "realworld-cpu-prof-exit.cjs")}`;
    rmSync(out + ".prof", { recursive: true, force: true });
  }
  writeFileSync(out + ".cmd", JSON.stringify({ cwd: options.cwd, cli, flags, mode }, null, 1));
  const result = spawn(
    join(here, "..", "bin", "rwobs"),
    ["/usr/bin/time", "-l", "-o", out + ".time", process.execPath, cli, ...flags],
    options
  );
  writeFileSync(out + ".stdout", result.stdout || "");
  writeFileSync(out + ".stderr", result.stderr || "");
  return result;
};
syncBuiltinESMExports();
