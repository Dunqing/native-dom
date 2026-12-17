// Hints from realmPool()'s main process for problems in the project's code or its Node
// version, not in native-dom: what files left on the workers' shared process and fs (reported
// by each worker, docs/design/realm-mode.md "Leftover detector"), files whose realms stayed in
// memory ("Leak warning"), test files that failed to load because Node can't require() an ES
// module in a realm, and a Node 24 whose V8 crashes in realm mode.

import { relative } from "node:path";
import type { TestModule, Vitest } from "vitest/node";
import { leakSummary, leaksOptIn, realmLeakCode, type Leak } from "./realm-leak-warning.js";
import { modulesReport, type PackageCounts } from "./realm-modules.js";
import {
  leftoverCode,
  leftoverLine,
  leftoverWarning,
  reportRoot,
  type Leftover
} from "./realm-leftovers.js";

export const requireEsmCode = "NATIVE_DOM_REALM_REQUIRE_ESM";
export const requireEsmDocs =
  "https://github.com/Dunqing/native-dom/blob/main/docs/migration.md#commonjs-packages-that-require-an-es-module";
const listed = 10;

export interface RealmHints {
  /** A worker's report of what one file (an absolute path) left behind. */
  leftovers(file: string, leftovers: readonly Leftover[]): void;
  /** A worker's module counts for one file's realm (NATIVE_DOM_VITEST_MODULES=1). */
  modules(packages: PackageCounts): void;
  /** A file the pool ran in a realm. */
  ran(file: string): void;
  /** A worker's report of a realm that outlived the leak check: its id, its file (an absolute
   * path) and likely retainer. */
  leaked(id: string, file: string | undefined, retainer: string | undefined): void;
  /** A later report that the realm of report `id` was collected. */
  collected(id: string): void;
  /** The retention of realm fork `fork` (the pid its report ids start with) cost something
   * (`why`, a sentence). The leak summary lists only such forks' realms, or every one with
   * NATIVE_DOM_VITEST_LEAKS=1 (realm-leak-warning.ts, leakWarningHeap). */
  costly(why: string, fork: string): void;
}

/** Whether Vitest's vm loader can run a CommonJS require() of an ES module: Node 24.9+. */
export function vmRequiresEsm(version = process.versions.node): boolean {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  return major > 24 || (major === 24 && minor >= 9);
}

export const sparkplugCode = "NATIVE_DOM_REALM_NODE";

/**
 * Whether this Node has the V8 baseline-compiler (Sparkplug) GC crash of nodejs/node#62393:
 * Node 24 before 24.22.0, which backports V8 0b94a9fd23ba (nodejs/node#65753). In the issue,
 * Node 22.23.1 and 20.20.2 crashed in 0 of 40 and 0 of 50 runs. V8 14.1 (Node 25) has the fix
 * (GHSA-j3v4-xfqw-7r96), and so does Node 26's V8 14.6: 26.7.0's BaselineOutOfLinePrologue
 * matches 24.22.0's. A Jest suite crashed in 3 of 4 runs on 26.7.0 (0 of 4 with --no-sparkplug),
 * but no V8 change in 26.8.0-26.10.0 touches baseline code, so no Node 26 version bounds it.
 */
export function sparkplugCrash(version = process.versions.node): boolean {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  return major === 24 && minor < 22;
}

/** Whether the worker flags turn Sparkplug off. V8 takes the last occurrence of a flag. */
export function sparkplugOff(execArgv: readonly string[]): boolean {
  for (let i = execArgv.length - 1; i >= 0; i--) {
    const flag = execArgv[i]!.replaceAll("_", "-");
    if (flag === "--no-sparkplug" || flag === "--sparkplug=false") return true;
    if (flag === "--sparkplug" || flag === "--sparkplug=true") return false;
  }
  return false;
}

export function sparkplugWarning(node: string): string {
  return (
    `Node ${node} can crash realmPool() workers with SIGSEGV: a V8 bug in the Sparkplug ` +
    "baseline compiler (https://github.com/nodejs/node/issues/62393), which realm mode hits " +
    "more often because each file runs the same compiled code in a new vm context. Node " +
    '24.22.0 has the fix. Until you upgrade, set `test.execArgv: ["--no-sparkplug"]` (Node ' +
    "rejects the flag in NODE_OPTIONS)."
  );
}

let sparkplugWarned = false;

/** Warns once per process when realm workers start without the fix or the workaround. */
export function warnSparkplug(execArgv: readonly string[], node = process.versions.node): void {
  if (sparkplugWarned || !sparkplugCrash(node) || sparkplugOff(execArgv)) return;
  sparkplugWarned = true;
  process.emitWarning(sparkplugWarning(node), { code: sparkplugCode });
}

/** A load error that looks like ES module syntax evaluated as CommonJS. */
export function esmSyntaxError(error: { name?: string; message?: string }): boolean {
  return (
    error.name === "SyntaxError" &&
    /Unexpected token '?export'?|Cannot use import statement outside a module/.test(
      error.message ?? ""
    )
  );
}

export function requireEsmWarning(paths: readonly string[], root: string, node: string): string {
  const count = paths.length === 1 ? "1 test file" : `${paths.length} test files`;
  const files = paths.slice(0, listed).map((path) => `\n  ${relative(root, path)}`);
  if (paths.length > listed) files.push(`\n  and ${paths.length - listed} more`);
  return (
    `${count} failed to load with a SyntaxError on ES module syntax. If they load on forks, ` +
    `a CommonJS package they import likely require()s an ES module: on Node ${node}, ` +
    "Vitest's vm loader, which realmPool() uses, can't run that (Node 24.9 and later can), as " +
    "with sanitize-html. Run the suite on Node 24.9 or later, or run these files in a project " +
    `with pool "forks" (${requireEsmDocs}):${files.join("")}`
  );
}

interface Source {
  line: string;
  files: number;
  example: string;
}

const runs = new WeakMap<object, RealmHints>();

/**
 * The run's hints. The first call per reporter list appends a reporter that warns at the end
 * of each run. Reads Vitest's reporter list, which isn't public: without it, nothing warns.
 */
export function realmHints(vitest: Vitest): RealmHints | undefined {
  const reporters = (vitest as { reporters?: unknown }).reporters;
  if (!Array.isArray(reporters)) return undefined;
  const known = runs.get(reporters);
  if (known) return known;
  const sources = new Map<string, Source>();
  const ran = new Set<string>();
  // The run's reports not retracted, by id: a retraction from a realm an earlier run reported
  // finds nothing.
  const leaks = new Map<string, Leak>();
  // The first reason this run's retention cost something, and the forks it did so in.
  let costly: string | undefined;
  const costlyForks = new Set<string>();
  // Modules by package over the run's counted files.
  const moduleCounts = new Map<string, number>();
  let counted = 0;
  const clear = () => {
    moduleCounts.clear();
    counted = 0;
    sources.clear();
    ran.clear();
    leaks.clear();
    costly = undefined;
    costlyForks.clear();
  };
  const hints: RealmHints = {
    leftovers(file, leftovers) {
      for (const leftover of leftovers) {
        const source = sources.get(leftover.key);
        if (source) source.files++;
        else {
          // The working directory, as the workers' sources are.
          const example = relative(reportRoot, file);
          sources.set(leftover.key, {
            line: leftoverLine(leftover, true),
            files: 1,
            example
          });
        }
      }
    },
    modules(packages) {
      counted++;
      for (const [name, n] of packages) moduleCounts.set(name, (moduleCounts.get(name) ?? 0) + n);
    },
    ran(file) {
      ran.add(file);
    },
    leaked(id, file, retainer) {
      leaks.set(id, { file: file && relative(reportRoot, file), retainer });
    },
    collected(id) {
      leaks.delete(id);
    },
    costly(why, fork) {
      costly ??= why;
      costlyForks.add(fork);
    }
  };
  runs.set(reporters, hints);
  reporters.push({
    // A run that never reached its end must not carry reports into the next.
    onTestRunStart: clear,
    onTestRunEnd(modules: ReadonlyArray<TestModule>) {
      try {
        if (sources.size) {
          const all = [...sources.values()].sort((a, b) => b.files - a.files);
          process.emitWarning(leftoverWarning(all.slice(0, listed), all.length), {
            code: leftoverCode
          });
        }
        const every = leaksOptIn();
        const kept = [...leaks].filter(([id]) => every || costlyForks.has(id.split(":")[0]!));
        if (kept.length) {
          // One line per file: a file can run in several projects' workers.
          const files = new Map<string | undefined, Leak>();
          for (const [, leak] of kept) {
            const known = files.get(leak.file);
            if (!known) files.set(leak.file, { ...leak });
            else known.retainer ??= leak.retainer;
          }
          // By code point, unnamed last.
          const name = (leak: Leak) => leak.file ?? "\uffff";
          const sorted = [...files.values()].sort((a, b) =>
            name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0
          );
          process.emitWarning(leakSummary(sorted, sorted.length, costly ? ` ${costly}` : ""), {
            code: realmLeakCode
          });
        }
        if (ran.size && !vmRequiresEsm()) {
          const failed = modules
            .filter((module) => ran.has(module.moduleId) && module.errors().some(esmSyntaxError))
            .map((module) => module.moduleId)
            .sort();
          if (failed.length) {
            process.emitWarning(
              requireEsmWarning(failed, vitest.config.root, process.versions.node),
              { code: requireEsmCode }
            );
          }
        }
        if (counted) process.stderr.write(modulesReport(counted, moduleCounts));
      } catch {
      } finally {
        clear();
      }
    }
  });
  return hints;
}
