import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { setFlagsFromString } from "node:v8";
import type { Plugin } from "vitest/config";
import { type ReuseBase, reusePool, reusePoolNames, type VitestNode } from "./reuse-pool.js";

/**
 * V8 young-generation sizes for test workers. Vitest starts a worker per test
 * file with a 1 MB young generation, and scavenge time grows with what
 * survives, which in a test worker is mostly module loading. Starting at 32 MB
 * cut GC by 18-31% on Ariakit and Nuxt UI (docs/design/performance.md,
 * "Garbage collection"), for up to about 100 MB more peak heap per worker.
 */
export const youngGenerationFlags: readonly string[] = [
  "--min-semi-space-size=32",
  "--max-semi-space-size=64"
];

export interface NativeDomPluginOptions {
  /** Size the workers' young generation (`youngGenerationFlags`). Default `true`. */
  youngGeneration?: boolean;
  /**
   * Reuse workers and reset the project's modules before each file: a per-file module
   * reset. Modules Node loads, globals and the window stay shared, as under
   * `isolate: false` (see the README, "Reused workers"). Default `false`.
   */
  reuseWorkers?: boolean;
}

const flagName = (arg: string) => arg.split("=", 1)[0]!.replace(/_/g, "-");

/** The young-generation flags `args` doesn't already set, so the user's own values win. */
export function missingYoungGenerationFlags(args: readonly string[]): string[] {
  const set = new Set(args.map(flagName));
  return youngGenerationFlags.filter((flag) => !set.has(flagName(flag)));
}

type PoolOption = string | { name: string };

/** The pool's name, with the reuse pool standing for the Vitest pool it wraps. */
function poolName(pool: PoolOption | undefined): string | undefined {
  if (pool === undefined || typeof pool === "string") return pool;
  for (const [base, name] of Object.entries(reusePoolNames)) if (pool.name === name) return base;
  return pool.name;
}

const isThreadPool = (pool: PoolOption | undefined) => {
  const name = poolName(pool);
  return name === "threads" || name === "vmThreads";
};

interface TestOptions {
  browser?: { enabled?: boolean };
  execArgv?: string[];
  isolate?: boolean;
  pool?: PoolOption;
  projects?: unknown[];
  setupFiles?: string | string[];
}

interface InlineProject {
  extends?: unknown;
  test?: TestOptions;
}

/** Appends the missing flags to `test.execArgv`, counting flags it inherits. */
function addFlags(test: TestOptions, inherited: readonly string[]): void {
  const own = test.execArgv ?? [];
  const missing = missingYoungGenerationFlags([...inherited, ...own]);
  if (missing.length > 0) test.execArgv = [...own, ...missing];
}

// Setup files, next to this module: `.js` in the package, `.ts` when its tests run the sources.
const sibling = (name: string) =>
  fileURLToPath(
    new URL(`./${name}${import.meta.url.endsWith(".ts") ? ".ts" : ".js"}`, import.meta.url)
  );
const resetFile = sibling("reset");
const cleanupFile = sibling("testing-library-cleanup");
const setupDir = dirname(resetFile);
const resetSpecifiers = new Set([
  resetFile,
  cleanupFile,
  "@native-dom/vitest/reset",
  "vitest-environment-native-dom/reset"
]);

/**
 * Sets `test` up to reuse workers: `isolate: false`, the reuse pool around the `threads` or
 * `forks` pool it would use, the reset first in `setupFiles` and the Testing Library cleanup
 * last. Idempotent, as Vitest runs this hook again for a project that extends the config file.
 */
function reuseWorkers(
  test: TestOptions,
  inheritedPool: PoolOption | undefined,
  vitestNode: VitestNode
) {
  if (test.browser?.enabled) return;
  const base = poolName(test.pool ?? inheritedPool) ?? "forks";
  if (base !== "threads" && base !== "forks") {
    throw new Error(
      `nativeDom({ reuseWorkers: true }) supports the "threads" and "forks" pools, not "${base}".`
    );
  }
  test.isolate = false;
  test.pool = reusePool(base as ReuseBase, vitestNode);
  const own = typeof test.setupFiles === "string" ? [test.setupFiles] : (test.setupFiles ?? []);
  test.setupFiles = [resetFile, ...own.filter((file) => !resetSpecifiers.has(file)), cleanupFile];
}

/**
 * Applies native-dom's defaults to a Vitest config. Process pools (`forks`,
 * `vmForks`) get the flags through `test.execArgv`, after the user's own, at
 * the root and in each inline project (Vitest reads `execArgv` per project and
 * doesn't give projects the root's plugins or plugin-added config). Node
 * refuses V8 flags in a worker thread's `execArgv`, but a thread's isolate
 * reads the process's V8 flags when it starts, so thread pools get them set in
 * the main process instead, unless Node was started with its own values.
 *
 * With `reuseWorkers`, it also sets the root and each inline project up to reuse
 * workers ({@link reuseWorkers}).
 */
export function nativeDom(options: NativeDomPluginOptions = {}): Plugin {
  const youngGeneration = options.youngGeneration ?? true;
  const reuse = options.reuseWorkers ?? false;
  return {
    name: "native-dom",
    // Vite serves files outside `server.fs.allow` to no one, the module runner included, and
    // the setup files sit wherever the package really is: in pnpm's global virtual store, or
    // a harness's install outside the project. Appended to the resolved list, so Vite's
    // default (the workspace root) or the user's own list still applies.
    configResolved(config) {
      if (!reuse) return;
      const allow = config.server.fs.allow;
      if (!allow.includes(setupDir)) allow.push(setupDir);
    },
    async config(config) {
      // Edited in place: Vitest resolves projects from this object.
      const root = ((config as { test?: TestOptions }).test ??= {});
      const rootPool = root.pool;
      if (youngGeneration) addYoungGenerationFlags(root);
      if (!reuse) return;
      const vitestNode: VitestNode = await import("vitest/node");
      reuseWorkers(root, undefined, vitestNode);
      for (const project of root.projects ?? []) {
        if (typeof project !== "object" || project === null) continue;
        const inline = project as InlineProject;
        const inherits = inline.extends === undefined || inline.extends === true;
        // A project inheriting the root's `setupFiles` gets them before its own, so the reset
        // comes after the root's setup files there.
        reuseWorkers((inline.test ??= {}), inherits ? rootPool : undefined, vitestNode);
      }
    }
  };
}

/** The young-generation half of {@link nativeDom}'s config hook. */
function addYoungGenerationFlags(root: TestOptions): void {
  // An extending project starts from the root options as written, without
  // what this hook adds to them.
  const rootExecArgv = [...(root.execArgv ?? [])];
  let threads = isThreadPool(root.pool);
  if (!threads) addFlags(root, []);
  for (const project of root.projects ?? []) {
    if (typeof project !== "object" || project === null) continue;
    const inline = project as InlineProject;
    const test = (inline.test ??= {});
    // `extends` true or unset inherits the root config; a string names another file.
    const inherits = inline.extends === undefined || inline.extends === true;
    const pool = test.pool ?? (inherits ? root.pool : undefined);
    if (isThreadPool(pool)) {
      threads = true;
      continue;
    }
    addFlags(test, inherits ? rootExecArgv : []);
  }
  if (threads) {
    for (const flag of missingYoungGenerationFlags(process.execArgv)) {
      setFlagsFromString(flag);
    }
  }
}
