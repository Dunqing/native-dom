import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { setFlagsFromString } from "node:v8";
import type { Plugin } from "vitest/config";
import { missingYoungGenerationFlags, youngGenerationFlags } from "./node/young-generation.js";
import { configureRealmPool, realmPool, realmPoolName } from "./node/realm-pool.js";

export { realmPool } from "./node/realm-pool.js";

export interface NativeDomPluginOptions {
  /**
   * Size the workers' young generation (32 MB to 64 MB semi-spaces), an opt-in for suites whose
   * profiles show heavy startup GC. Default `false`.
   */
  youngGeneration?: boolean;
}

const pluginOptionNames = ["youngGeneration"] as const;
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
    if (typeof value !== "boolean") {
      throw new TypeError(
        `nativeDom(options): ${name} must be true or false, not ${JSON.stringify(value)}. ${optionsDocs}`
      );
    }
  }
}

type PoolOption = string | { name: string };

const isThreadPool = (pool: PoolOption | undefined) => {
  const name = typeof pool === "object" ? pool.name : pool;
  return name === "threads" || name === "vmThreads";
};

interface TestOptions {
  environment?: string;
  execArgv?: string[];
  pool?: PoolOption;
  projects?: unknown[];
}

// `test.environment` values that name native-dom's environment.
const nativeDomEnvironments = new Set([
  "native-dom",
  "@native-dom/vitest",
  "vitest-environment-native-dom"
]);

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

// `@native-dom/vitest/reset`'s directory: `dist` in the package, `src` when its tests run the
// sources.
const setupDir = dirname(fileURLToPath(import.meta.url));

/**
 * Applies native-dom's settings to a Vitest config. With `youngGeneration`, process pools
 * (`forks`, `vmForks`) get the flags through `test.execArgv`, after the user's own, at
 * the root and in each inline project (Vitest reads `execArgv` per project and
 * doesn't give projects the root's plugins or plugin-added config). Node
 * refuses V8 flags in a worker thread's `execArgv`, but a thread's isolate
 * reads the process's V8 flags when it starts, so thread pools get them set in
 * the main process instead, unless Node was started with its own values.
 */
export function nativeDom(options: NativeDomPluginOptions = {}): Plugin {
  checkPluginOptions(options);
  const youngGeneration = options.youngGeneration ?? false;
  return {
    name: "native-dom",
    // Vite serves files outside `server.fs.allow` to no one, the module runner included, and
    // `@native-dom/vitest/reset`, which a project with `isolate: false` lists in its setup files,
    // sits wherever the package really is: in pnpm's global virtual store, or a harness's
    // install outside the project. Appended to the resolved list, so Vite's default (the
    // workspace root) or the user's own list still applies.
    configResolved(config) {
      const allow = config.server.fs.allow;
      if (!allow.includes(setupDir)) allow.push(setupDir);
    },
    // A CLI --pool that turns a project the config hook gave process flags (`forks`) into a
    // thread pool keeps them in `execArgv`, which Node refuses for worker threads: they move to
    // the main process, whose flags threads start with. (Vitest applies the flag to inline
    // projects after their config is resolved.)
    // realmPool()'s worker defaults also wait for Vitest to resolve CLI overrides.
    configureVitest({ project }) {
      const test = project.config as unknown as { execArgv: string[]; pool: string };
      if (youngGeneration && isThreadPool(test.pool)) moveFlagsToProcess(test);
      if (test.pool === realmPoolName) configureRealmPool(project);
    },
    config(config) {
      // Edited in place: Vitest resolves projects from this object.
      const root = ((config as { test?: TestOptions }).test ??= {});
      addDefaultPool(root);
      if (youngGeneration) addYoungGenerationFlags(root);
    }
  };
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

/**
 * Sets `realmPool()` as the pool of the root and of each extending inline project that runs
 * on native-dom's environment and sets no pool itself (user decision 2026-12-14). A pool the
 * config or the CLI names stays. A project that doesn't extend the root doesn't get this
 * plugin, so its workers wouldn't be reused: it keeps Vitest's default.
 */
function addDefaultPool(root: TestOptions): void {
  // An extending project starts from the root options as written.
  const { pool, environment } = root;
  if (pool === undefined && nativeDomEnvironments.has(environment ?? "")) root.pool = realmPool();
  for (const { test, inherits } of inlineProjects(root)) {
    if (!inherits || test.pool !== undefined || pool !== undefined) continue;
    if (nativeDomEnvironments.has(test.environment ?? environment ?? "")) test.pool = realmPool();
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
