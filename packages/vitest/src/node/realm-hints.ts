// End-of-run hints from realmPool()'s main process for problems in the project's code or its
// Node version, not in native-dom: what files left on the workers' shared process and fs
// (reported by each worker, docs/design/realm-mode.md "Leftover detector"), and test files
// that failed to load because Node can't require() an ES module in a realm.

import { relative } from "node:path";
import type { TestModule, Vitest } from "vitest/node";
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
  /** A file the pool ran in a realm. */
  ran(file: string): void;
}

/** Whether Vitest's vm loader can run a CommonJS require() of an ES module: Node 24.9+. */
export function vmRequiresEsm(version = process.versions.node): boolean {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  return major > 24 || (major === 24 && minor >= 9);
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
  const clear = () => {
    sources.clear();
    ran.clear();
  };
  const hints: RealmHints = {
    leftovers(file, leftovers) {
      for (const leftover of leftovers) {
        const source = sources.get(leftover.key);
        if (source) source.files++;
        else {
          // The working directory, as the workers' sources are.
          const example = relative(reportRoot, file);
          sources.set(leftover.key, { line: leftoverLine(leftover), files: 1, example });
        }
      }
    },
    ran(file) {
      ran.add(file);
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
      } catch {
      } finally {
        clear();
      }
    }
  });
  return hints;
}
