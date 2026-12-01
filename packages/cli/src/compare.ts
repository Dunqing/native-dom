// `native-dom compare`: runs a project's Vitest suite under its current
// environment and under native-dom, reruns the files that differ with the
// measurement passes, and prints the differing tests grouped by cause.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CAUSES,
  compareReports,
  groupByCause,
  guideLink,
  type Comparison,
  type Passes
} from "./classify.js";
import { readReport, type Report } from "./report.js";
import { splitConfig } from "./split.js";
import type { Kind, WrapInfo, WrapOptions } from "./wrap.js";

export interface CompareOptions {
  root: string;
  config?: string;
  layout: boolean;
  passes: boolean;
  /** Path of the split config to write, relative to the config's directory. */
  split?: string;
  json?: string;
  outDir?: string;
  environment?: string;
  /** Setup files for the native-dom runs only, such as in-process browser commands. */
  setup?: string[];
  /** Tests shown per cause; Infinity for all. */
  limit: number;
  vitestArgs: string[];
  log: (line: string) => void;
}

const CONFIG_NAMES = ["vitest.config", "vite.config"].flatMap((name) =>
  ["ts", "mts", "cts", "js", "mjs", "cjs"].map((ext) => `${name}.${ext}`)
);

const here = dirname(fileURLToPath(import.meta.url));

function findConfig(root: string, given?: string): string | undefined {
  if (given) return resolve(root, given);
  return CONFIG_NAMES.map((name) => join(root, name)).find((p) => existsSync(p));
}

/** Resolves a package's file from the project first, then from this package. */
function resolveFrom(root: string, specifier: string): string | undefined {
  for (const base of [join(root, "package.json"), join(here, "package.json")]) {
    try {
      return createRequire(base).resolve(specifier);
    } catch {
      // try the next base
    }
  }
  return undefined;
}

function nativeEnvironment(root: string, given?: string): string {
  if (given) return resolve(root, given);
  const pkg = resolveFrom(root, "@native-dom/vitest/package.json");
  if (!pkg)
    throw new Error(
      "native-dom compare: cannot find @native-dom/vitest; install it in the project"
    );
  return join(dirname(pkg), "dist", "index.js");
}

function vitestCli(root: string): string {
  const pkg = resolveFrom(root, "vitest/package.json");
  if (!pkg) throw new Error("native-dom compare: cannot find vitest in the project");
  return join(dirname(pkg), "vitest.mjs");
}

/** Whether the binding the environment loads has the layout feature (unknown: true). */
function bindingHasLayout(environment: string): boolean {
  try {
    const require = createRequire(environment);
    const runtime = require.resolve("@native-dom/runtime/package.json");
    const binding = createRequire(runtime)("@native-dom/native-core") as {
      NativeDocument?: { prototype: Record<string, unknown> };
    };
    return typeof binding.NativeDocument?.prototype.layoutBox === "function";
  } catch {
    return true;
  }
}

/** A module in this package's dist, or its source when run from the workspace. */
function ownModule(name: string): string {
  const js = join(here, `${name}.js`);
  return existsSync(js) ? js : join(here, `${name}.ts`);
}

interface RunResult {
  report: Report;
  seconds: number;
}

interface Run {
  label: string;
  variant: WrapOptions["variant"];
  env?: Record<string, string>;
  setupFiles?: string[];
  files?: string[];
}

export async function compare(options: CompareOptions): Promise<Comparison & { kind: Kind }> {
  const { log } = options;
  const root = resolve(options.root);
  const config = findConfig(root, options.config);
  const configDir = config ? dirname(config) : root;
  const outDir = resolve(root, options.outDir ?? "node_modules/.native-dom-compare");
  mkdirSync(outDir, { recursive: true });
  const environment = nativeEnvironment(root, options.environment);
  const vitestPkg = resolveFrom(root, "@native-dom/vitest/package.json");
  const nativeBrowser = vitestPkg
    ? join(dirname(vitestPkg), "dist", "browser", "index.js")
    : undefined;
  const cli = vitestCli(root);
  const hasLayout = bindingHasLayout(environment);
  if (options.layout && !hasLayout) {
    throw new Error("native-dom compare: --layout needs a native-dom binding built with layout");
  }

  const wrapper = join(configDir, `vitest.config.native-dom-compare-${process.pid}.mjs`);
  const importPath = config ? "./" + relative(configDir, config).split("\\").join("/") : undefined;
  writeFileSync(
    wrapper,
    [
      "// Written by `native-dom compare` for its runs; it removes this file when done.",
      importPath
        ? `import * as user from ${JSON.stringify(importPath)};`
        : "const user = { default: {} };",
      `import { wrapConfig } from ${JSON.stringify(ownModule("wrap"))};`,
      "export default wrapConfig(user.default);",
      ""
    ].join("\n")
  );
  // Setup files outside the project are refused by Vite's fs.allow, so the
  // passes' modules (which import nothing) are copied next to the config.
  const copies: string[] = [wrapper];
  const passModule = (name: string) => {
    const source = ownModule(`passes/${name}`);
    const copy = join(configDir, `native-dom-compare-${name}-${process.pid}${extname(source)}`);
    // Without its map, which isn't copied: Vite warns about a missing one.
    writeFileSync(
      copy,
      readFileSync(source, "utf8").replace(/\n\/\/# sourceMappingURL=\S+\s*$/, "\n")
    );
    copies.push(copy);
    return copy;
  };
  const cleanup = () => {
    for (const file of copies) rmSync(file, { force: true });
  };
  process.once("exit", cleanup);

  const runVitest = async (run: Run): Promise<RunResult> => {
    const name = run.label.replace(/[^\w-]+/g, "-");
    const reportFile = join(outDir, `${name}.json`);
    const logFile = join(outDir, `${name}.log`);
    rmSync(reportFile, { force: true });
    const wrapOptions: WrapOptions = {
      variant: run.variant,
      infoFile: join(outDir, `${name}.info.json`),
      nativeEnvironment: environment,
      nativeBrowser,
      setupFiles: run.setupFiles,
      nativeSetupFiles: options.setup?.map((file) => resolve(root, file)),
      fsModuleCachePath: join(outDir, "cache", name)
    };
    const args = [
      cli,
      "run",
      "--config",
      wrapper,
      "--reporter=json",
      `--outputFile.json=${reportFile}`,
      "--passWithNoTests",
      ...options.vitestArgs,
      ...(run.files ?? [])
    ];
    const started = Date.now();
    const output: Buffer[] = [];
    const code = await new Promise<number | null>((done, fail) => {
      const child = spawn(process.execPath, args, {
        cwd: configDir,
        env: {
          ...process.env,
          ...run.env,
          NATIVE_DOM_COMPARE_OPTIONS: JSON.stringify(wrapOptions)
        },
        stdio: ["ignore", "pipe", "pipe"]
      });
      child.stdout.on("data", (b: Buffer) => output.push(b));
      child.stderr.on("data", (b: Buffer) => output.push(b));
      child.on("error", fail);
      child.on("close", done);
    });
    writeFileSync(logFile, Buffer.concat(output));
    if (!existsSync(reportFile)) {
      const tail = Buffer.concat(output).toString().trim().split("\n").slice(-15).join("\n");
      throw new Error(
        `native-dom compare: the ${run.label} run wrote no report (exit ${code}); see ${logFile}\n${tail}`
      );
    }
    return { report: readReport(reportFile, configDir), seconds: (Date.now() - started) / 1000 };
  };

  const counts = (report: Report) => {
    const by: Record<string, number> = {};
    for (const t of report.tests.values()) by[t.status] = (by[t.status] ?? 0) + 1;
    return ["passed", "failed", "skipped"]
      .filter((s) => by[s])
      .map((s) => `${by[s]} ${s}`)
      .join(", ");
  };

  try {
    log(
      `native-dom compare: ${config ? relative(process.cwd(), config) || basename(config) : root}`
    );
    const baseline = await runVitest({ label: "baseline", variant: "baseline" });
    const info = JSON.parse(readFileSync(join(outDir, "baseline.info.json"), "utf8")) as WrapInfo;
    const selected = selectedScopes(info, options.vitestArgs);
    const swappable = selected.filter((s) => ["jsdom", "happy-dom", "browser"].includes(s.kind));
    if (!swappable.length) {
      throw new Error(
        `native-dom compare: no project runs on jsdom, happy-dom or browser mode (found: ${info.scopes
          .map((s) => `${s.scope}: ${s.kind}`)
          .join(", ")})`
      );
    }
    const kind = swappable[0]!.kind;
    if (kind === "browser" && !hasLayout) {
      // Browser mode lays out; without the feature every box is empty and
      // most tests would fail for that reason alone.
      throw new Error(
        "native-dom compare: browser mode needs a native-dom binding built with layout (napi build --features layout)"
      );
    }
    for (const s of info.scopes) {
      const swaps = ["jsdom", "happy-dom", "browser"].includes(s.kind);
      const off = swaps && !selected.includes(s) ? " (not selected)" : "";
      log(`  ${s.scope}: ${s.kind}${swaps ? " -> native-dom" : ""}${off}`);
      if (s.commands?.length && selected.includes(s)) {
        log(
          `    custom browser commands, which need in-process versions on native-dom (--setup): ${s.commands.join(", ")}`
        );
      }
    }
    for (const p of info.unhandledProjects)
      log(`  not compared: project ${p} (given as a path; compare its config directly)`);
    const pinned = pinnedFiles(configDir, baseline.report);
    if (pinned.length) {
      log(
        `  ${pinned.length} files pin their environment in a docblock and keep it on native-dom runs:`
      );
      for (const p of pinned.slice(0, 10)) log(`    ${p}`);
    }
    log(`  baseline (${kind}): ${counts(baseline.report)} [${baseline.seconds.toFixed(1)} s]`);

    const layoutEnv = options.layout ? { NATIVE_DOM_LAYOUT: "1" } : undefined;
    const native = await runVitest({ label: "native-dom", variant: "native", env: layoutEnv });
    log(
      `  native-dom${options.layout || kind === "browser" ? " (layout on)" : ""}: ${counts(native.report)} [${native.seconds.toFixed(1)} s]`
    );

    let result = compareReports(configDir, kind, baseline.report, native.report);
    const passes: Passes = {};
    const files = [
      ...new Set(result.differences.filter((d) => d.evidence !== "did not run").map((d) => d.file))
    ];
    if (options.passes && files.length) {
      const runs: [keyof Passes, Run][] = [];
      if (kind !== "browser" && !options.layout && hasLayout) {
        runs.push([
          "layout",
          { label: "pass-layout", variant: "native", env: { NATIVE_DOM_LAYOUT: "1" }, files }
        ]);
      }
      runs.push([
        "box",
        {
          label: "pass-box",
          variant: "native",
          env: layoutEnv,
          setupFiles: [passModule("box")],
          files
        }
      ]);
      if (kind === "browser") {
        runs.push([
          "hit",
          { label: "pass-hit", variant: "native", setupFiles: [passModule("hit")], files }
        ]);
      }
      for (const [pass, run] of runs) {
        try {
          const r = await runVitest(run);
          passes[pass] = r.report;
          log(
            `  ${pass} pass on ${plural(files.length, "file")}: ${counts(r.report)} [${r.seconds.toFixed(1)} s]`
          );
        } catch (error) {
          log(`  ${pass} pass failed to run, left out: ${(error as Error).message.split("\n")[0]}`);
        }
      }
      result = compareReports(configDir, kind, baseline.report, native.report, passes);
    }

    printComparison(result, kind, options);
    if (options.json) {
      writeFileSync(resolve(root, options.json), JSON.stringify({ kind, ...result }, null, 1));
    }
    if (options.split) {
      const target = resolve(configDir, options.split);
      const hasProjects = info.scopes.length > 1 || info.unhandledProjects.length > 0;
      if (hasProjects) {
        log(
          `\nNo split written: the config already defines projects; add the files above to them by hand.`
        );
      } else {
        let baseImport = importPath && relative(dirname(target), config!).split("\\").join("/");
        if (baseImport && !baseImport.startsWith(".")) baseImport = "./" + baseImport;
        baseImport = baseImport?.replace(/\.(ts|mts|cts|js|mjs|cjs)$/, "");
        writeFileSync(
          target,
          splitConfig({
            kind,
            baseImport,
            layout: options.layout,
            differences: result.differences,
            date: new Date().toISOString().slice(0, 10)
          })
        );
        log(
          `\nWrote ${relative(process.cwd(), target)}: run it with vitest --config ${relative(configDir, target)}`
        );
        if (kind !== "browser")
          log('It uses environment "native-dom": install vitest-environment-native-dom.');
      }
    }
    return { kind, ...result };
  } finally {
    cleanup();
  }
}

/** The scopes the run's --project filters select (all without filters). */
export function selectedScopes(info: WrapInfo, vitestArgs: string[]): WrapInfo["scopes"] {
  const patterns: string[] = [];
  vitestArgs.forEach((arg, i) => {
    if (arg === "--project" && vitestArgs[i + 1]) patterns.push(vitestArgs[i + 1]!);
    else if (arg.startsWith("--project=")) patterns.push(arg.slice("--project=".length));
  });
  if (!patterns.length) return info.scopes;
  const matchers = patterns.map(
    (p) => new RegExp("^" + p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$")
  );
  return info.scopes.filter((s) => s.scope !== "root" && matchers.some((m) => m.test(s.scope)));
}

function pinnedFiles(root: string, report: Report): string[] {
  const out: string[] = [];
  for (const file of report.files.keys()) {
    const path = isAbsolute(file) ? file : join(root, file);
    if (!existsSync(path)) continue;
    const head = readFileSync(path, "utf8").slice(0, 2000);
    if (/@vitest-environment\s+\S+/.test(head)) out.push(file);
  }
  return out;
}

export function printComparison(
  result: Comparison,
  kind: Kind,
  options: Pick<CompareOptions, "log" | "limit">
) {
  const { log } = options;
  const old = kind === "browser" ? "Chromium" : kind;
  log("");
  if (!result.differences.length) {
    log(`Every test that passes on ${old} passes on native-dom (${result.compared} compared).`);
  } else {
    log(
      `${plural(result.differences.length, "test")} pass on ${old} and fail on native-dom (${result.compared} compared; ${result.failingOnBoth} fail on both, left out):`
    );
  }
  for (const [cause, list] of groupByCause(result.differences)) {
    const files = new Set(list.map((d) => d.file));
    log("");
    log(`${cause.title}: ${plural(list.length, "test")} in ${plural(files.size, "file")}`);
    log(`  fix: ${cause.fix}`);
    log(`  guide: ${guideLink(cause)}`);
    if (cause.id === "snapshot" && list.length > options.limit) {
      // One update fixes them all: list files, not tests.
      const counts = [...files].map((f) => [f, list.filter((d) => d.file === f).length] as const);
      for (const [f, n] of counts.slice(0, options.limit)) log(`  ${f}: ${plural(n, "test")}`);
      if (counts.length > options.limit)
        log(`  ... ${plural(counts.length - options.limit, "more file")} (--all lists the tests)`);
      continue;
    }
    const shown = list.slice(0, options.limit);
    let file = "";
    for (const d of shown) {
      if (d.file !== file) log(`  ${(file = d.file)}`);
      log(`    ${d.name}${d.evidence === "rules" ? "" : ` [${d.evidence}]`}`);
      if (d.message) log(`      ${d.message.slice(0, 160)}`);
    }
    if (list.length > shown.length)
      log(`  ... ${list.length - shown.length} more (--all shows them)`);
  }
  if (result.fixedOnNative)
    log(`\n${plural(result.fixedOnNative, "test")} fail on ${old} and pass on native-dom.`);
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

export { CAUSES };
