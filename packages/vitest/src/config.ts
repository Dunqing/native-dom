import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { setFlagsFromString } from "node:v8";
import type { Plugin } from "vitest/config";
import { type ReuseBase, reusePool, reusePoolNames, type VitestNode } from "./node/reuse-pool.js";
import { missingYoungGenerationFlags, youngGenerationFlags } from "./node/young-generation.js";

export interface NativeDomPluginOptions {
  /**
   * Size the workers' young generation (32 MB to 64 MB semi-spaces), an opt-in for suites whose
   * profiles show heavy startup GC. Default `false`.
   */
  youngGeneration?: boolean;
  /**
   * Reuse workers and reset the project's modules before each file: a per-file module
   * reset. Modules Node loads, globals and the window stay shared, as under
   * `isolate: false` (see the README, "Reused workers"). Default `false`.
   */
  reuseWorkers?: boolean;
  /**
   * With `reuseWorkers`, retire a worker before the next batch would exceed this
   * many files. Omit for unlimited reuse. A single batch is never split.
   */
  maxFilesPerWorker?: number;
  /**
   * With `reuseWorkers`, test files that each run on a worker of their own, shared with no
   * other file: globs relative to the project's root, as `include` takes, or absolute paths.
   * For files that leak state other files see, or that see what others leave. Default `[]`.
   */
  isolatedFiles?: string[];
}

const pluginOptionNames = [
  "youngGeneration",
  "reuseWorkers",
  "isolatedFiles",
  "maxFilesPerWorker"
] as const;
const optionsDocs = "https://github.com/Dunqing/native-dom/blob/main/docs/options.md#user-facing";

/**
 * Throws a TypeError for an invalid options object, an unknown name or a value of the
 * wrong type. The environment validates its `nativeDom` options through the runtime's
 * checkOptionNames. This module runs in Vitest's main process, where the runtime isn't loaded.
 */
function checkPluginOptions(options: unknown): void {
  if (typeof options !== "object" || options === null || Array.isArray(options)) {
    throw new TypeError(`nativeDom(options): options must be an object. ${optionsDocs}`);
  }
  for (const [name, value] of Object.entries(options)) {
    const known = pluginOptionNames.find((option) => option.toLowerCase() === name.toLowerCase());
    if (known !== name) {
      throw new TypeError(
        `nativeDom(options): ${name} is not an option` +
          (known ? `; did you mean ${known}?` : ".") +
          ` Options: ${pluginOptionNames.join(", ")}. ${optionsDocs}`
      );
    }
    if (value === undefined) continue;
    if (name === "isolatedFiles") {
      if (!Array.isArray(value) || !value.every((file) => typeof file === "string")) {
        throw new TypeError(
          `nativeDom(options): isolatedFiles must be an array of strings, not ${JSON.stringify(value)}. ${optionsDocs}`
        );
      }
      if (value.length > 0 && (options as NativeDomPluginOptions).reuseWorkers !== true) {
        throw new TypeError(
          `nativeDom(options): isolatedFiles needs reuseWorkers: true; without it, every file ` +
            `already runs on a worker of its own. ${optionsDocs}`
        );
      }
    } else if (name === "maxFilesPerWorker") {
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 2) {
        throw new TypeError(
          `nativeDom(options): maxFilesPerWorker must be an integer of at least 2. ${optionsDocs}`
        );
      }
      if ((options as NativeDomPluginOptions).reuseWorkers !== true) {
        throw new TypeError(
          `nativeDom(options): maxFilesPerWorker needs reuseWorkers: true. ${optionsDocs}`
        );
      }
    } else if (typeof value !== "boolean") {
      throw new TypeError(
        `nativeDom(options): ${name} must be true or false, not ${JSON.stringify(value)}. ${optionsDocs}`
      );
    }
  }
}

type PoolOption = string | { name: string };

/** The pool's name, with the reuse pool standing for the Vitest pool it wraps. */
function poolName(pool: PoolOption | undefined): string | undefined {
  if (pool === undefined || typeof pool === "string") return pool;
  for (const [base, name] of Object.entries(reusePoolNames)) if (pool.name === name) return base;
  return pool.name;
}

const isReusePool = (name: string) =>
  Object.values(reusePoolNames).includes(name as (typeof reusePoolNames)[ReuseBase]);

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
  // Removed in 0.0.11; still recognized, so `reuseWorkers` drops it from setupFiles
  // instead of Vitest failing to load it.
  "vitest-environment-native-dom/reset"
]);

/**
 * Sets `test` up to reuse workers: `isolate: false`, the reuse pool around the `threads` or
 * `forks` pool it would use (keeping `isolatedFiles` on workers of their own), the reset first in `setupFiles` and the Testing Library cleanup
 * last. Idempotent, as Vitest runs this hook again for a project that extends the config file.
 */
function reuseWorkers(
  test: TestOptions,
  inheritedPool: PoolOption | undefined,
  vitestNode: VitestNode,
  isolatedFiles: readonly string[],
  maxFilesPerWorker: number | undefined
) {
  if (test.browser?.enabled) return;
  const base = poolName(test.pool ?? inheritedPool) ?? "forks";
  if (base !== "threads" && base !== "forks") throw unsupportedPool(base, "");
  test.isolate = false;
  test.pool = reusePool(base as ReuseBase, vitestNode, isolatedFiles, maxFilesPerWorker);
  const own = typeof test.setupFiles === "string" ? [test.setupFiles] : (test.setupFiles ?? []);
  test.setupFiles = [resetFile, ...own.filter((file) => !resetSpecifiers.has(file)), cleanupFile];
}

/**
 * Applies native-dom's settings to a Vitest config. With `youngGeneration`, process pools
 * (`forks`, `vmForks`) get the flags through `test.execArgv`, after the user's own, at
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
  checkPluginOptions(options);
  const youngGeneration = options.youngGeneration ?? false;
  const reuse = options.reuseWorkers ?? false;
  const isolatedFiles = [...(options.isolatedFiles ?? [])];
  const maxFilesPerWorker = options.maxFilesPerWorker;
  return {
    name: "native-dom",
    // Vite serves files outside `server.fs.allow` to no one, the module runner included, and
    // the setup files sit wherever the package really is: in pnpm's global virtual store, or
    // a harness's install outside the project. Appended to the resolved list, so Vite's
    // default (the workspace root) or the user's own list still applies. Also without
    // `reuseWorkers`, for a project that lists `@native-dom/vitest/reset` itself.
    configResolved(config) {
      const allow = config.server.fs.allow;
      if (!allow.includes(setupDir)) allow.push(setupDir);
    },
    // Vitest applies a CLI --pool to inline projects after their config is resolved: the pool's
    // name replaces the reuse pool's, and Vitest's own pool then runs the project with
    // `isolate: false` and without the per-file module reset, so module state crossed files.
    // Wrap the pool the flag names again. (The root project gets the flag before `config`.)
    //
    // A CLI --pool that turns a project the config hook gave process flags (`forks`) into a
    // thread pool would also keep them in `execArgv`, which Node refuses for worker threads:
    // they move to the main process, whose flags threads start with.
    async configureVitest({ project }) {
      const test = project.config as unknown as {
        browser?: { enabled?: boolean };
        execArgv: string[];
        isolate?: boolean;
        pool: string;
        poolRunner?: { name: string };
        setupFiles: string[];
      };
      if (youngGeneration && isThreadPool(test.pool)) moveFlagsToProcess(test);
      if (!reuse) return;
      if (test.browser?.enabled || !test.setupFiles.includes(resetFile)) return;
      if (isReusePool(test.pool) && test.poolRunner?.name === test.pool) return;
      if (test.pool !== "threads" && test.pool !== "forks") {
        throw unsupportedPool(test.pool, " (set with --pool?)");
      }
      const vitestNode: VitestNode = await import("vitest/node");
      const pool = reusePool(test.pool, vitestNode, isolatedFiles, maxFilesPerWorker);
      test.pool = pool.name;
      test.poolRunner = pool;
      test.isolate = false;
    },
    async config(config) {
      // Edited in place: Vitest resolves projects from this object.
      const root = ((config as { test?: TestOptions }).test ??= {});
      const rootPool = root.pool;
      if (youngGeneration) addYoungGenerationFlags(root);
      if (!reuse) return;
      const vitestNode: VitestNode = await import("vitest/node");
      reuseWorkers(root, undefined, vitestNode, isolatedFiles, maxFilesPerWorker);
      for (const { test, inherits } of inlineProjects(root)) {
        // A project inheriting the root's `setupFiles` gets them before its own, so the reset
        // comes after the root's setup files there.
        reuseWorkers(
          test,
          inherits ? rootPool : undefined,
          vitestNode,
          isolatedFiles,
          maxFilesPerWorker
        );
      }
    }
  };
}

function unsupportedPool(pool: string, hint: string): Error {
  return new Error(
    `nativeDom({ reuseWorkers: true }) supports the "threads" and "forks" pools, ` +
      `not "${pool}"${hint}.`
  );
}

/**
 * Each inline project of the root config, with its `test` options (created if missing) and
 * whether it inherits the root's: `extends` true or unset does; a string names another file.
 */
function* inlineProjects(root: TestOptions): Generator<{ test: TestOptions; inherits: boolean }> {
  for (const project of root.projects ?? []) {
    if (typeof project !== "object" || project === null) continue;
    const inline = project as InlineProject;
    yield {
      test: (inline.test ??= {}),
      inherits: inline.extends === undefined || inline.extends === true
    };
  }
}

/** Sets the young-generation flags Node wasn't started with on this process, for thread pools. */
function setProcessFlags(): void {
  for (const flag of missingYoungGenerationFlags(process.execArgv)) setFlagsFromString(flag);
}

/** Moves the young-generation flags out of a thread pool's `execArgv` into the process's. */
function moveFlagsToProcess(test: { execArgv: string[] }): void {
  const ours = new Set(youngGenerationFlags);
  if (!test.execArgv.some((flag) => ours.has(flag))) return;
  test.execArgv = test.execArgv.filter((flag) => !ours.has(flag));
  setProcessFlags();
}

/** The young-generation half of {@link nativeDom}'s config hook. */
function addYoungGenerationFlags(root: TestOptions): void {
  // An extending project starts from the root options as written, without
  // what this hook adds to them.
  const rootExecArgv = [...(root.execArgv ?? [])];
  let threads = isThreadPool(root.pool);
  if (!threads) addFlags(root, []);
  for (const { test, inherits } of inlineProjects(root)) {
    const pool = test.pool ?? (inherits ? root.pool : undefined);
    if (isThreadPool(pool)) {
      threads = true;
      continue;
    }
    addFlags(test, inherits ? rootExecArgv : []);
  }
  if (threads) setProcessFlags();
}
