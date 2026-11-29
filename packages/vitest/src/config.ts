import { setFlagsFromString } from "node:v8";
import type { Plugin } from "vitest/config";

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
}

const flagName = (arg: string) => arg.split("=", 1)[0]!.replace(/_/g, "-");

/** The young-generation flags `args` doesn't already set, so the user's own values win. */
export function missingYoungGenerationFlags(args: readonly string[]): string[] {
  const set = new Set(args.map(flagName));
  return youngGenerationFlags.filter((flag) => !set.has(flagName(flag)));
}

const isThreadPool = (pool: string | undefined) => pool === "threads" || pool === "vmThreads";

interface TestOptions {
  execArgv?: string[];
  pool?: string;
  projects?: unknown[];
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

/**
 * Applies native-dom's defaults to a Vitest config. Process pools (`forks`,
 * `vmForks`) get the flags through `test.execArgv`, after the user's own, at
 * the root and in each inline project (Vitest reads `execArgv` per project and
 * doesn't give projects the root's plugins or plugin-added config). Node
 * refuses V8 flags in a worker thread's `execArgv`, but a thread's isolate
 * reads the process's V8 flags when it starts, so thread pools get them set in
 * the main process instead, unless Node was started with its own values.
 */
export function nativeDom(options: NativeDomPluginOptions = {}): Plugin {
  const youngGeneration = options.youngGeneration ?? true;
  return {
    name: "native-dom",
    config(config) {
      if (!youngGeneration) return;
      // Edited in place: Vitest resolves projects from this object.
      const root = ((config as { test?: TestOptions }).test ??= {});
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
  };
}
