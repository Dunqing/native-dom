// The worker pool behind `nativeDom({ reuseWorkers: true })`. See the README, "Reused workers".
import { isAbsolute, matchesGlob, relative, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type {
  PoolOptions,
  PoolRunnerInitializer,
  PoolTask,
  PoolWorker,
  WorkerRequest
} from "vitest/node";

/** The parts of `vitest/node` the pool uses, passed in so `@native-dom/vitest/config` loads it only when asked to. */
export interface VitestNode {
  ThreadsPoolWorker: new (options: PoolOptions) => PoolWorker;
  ForksPoolWorker: new (options: PoolOptions) => PoolWorker;
  version: string;
}

/** The parts of the `Vitest` instance the pool uses. */
interface VitestInstance {
  config: { maxWorkers: number };
  logger: { warn(message: string): void };
  onClose(fn: () => void): void;
  onTestsRerun(fn: () => void): void;
}

export const reusePoolNames = { threads: "native-dom-threads", forks: "native-dom-forks" } as const;

export type ReuseBase = keyof typeof reusePoolNames;

interface RunCount {
  workers: number;
  files: number;
  /** Runs of a listed (`isolatedFiles`) file, each on a worker of its own. */
  isolated?: number;
}

interface Environment {
  name: string;
  options: unknown;
}

const slashes = (path: string) => path.split(sep).join("/");

/**
 * Whether `file` matches one of `patterns`: globs relative to the project's root, as Vitest's
 * `include` is (a leading `./` too, which matchesGlob never matches), or absolute paths.
 */
export function isListedFile(file: string, root: string, patterns: readonly string[]): boolean {
  const path = slashes(relative(root, file));
  return patterns.some((pattern) =>
    isAbsolute(pattern)
      ? matchesGlob(slashes(file), slashes(pattern))
      : matchesGlob(path, pattern.replace(/^(\.\/)+/, ""))
  );
}

const runCounts = new WeakMap<object, RunCount>();

/**
 * A pool of Vitest's own thread or fork workers that a project with `isolate: false` reuses
 * from file to file, while each worker still evaluates the project's modules again for every
 * file. It relies on two Vitest 5 internals:
 *
 * - Vitest reuses a worker only when its `name` equals the pool's (`isEqualRunner`), and its
 *   worker classes call themselves `threads` and `forks`, so the worker takes the pool's name.
 * - `isolate: true` in the worker's `start` message makes the worker reset the mocker and every
 *   module its module runner evaluated before each file. Node keeps externalized dependencies.
 *
 * If a Vitest release changes either, every file gets a new worker again: no error, just the
 * default's speed. The pool counts workers and files to warn about that at the end of a run.
 *
 * Files matching `isolatedFiles` each run on a worker of their own: a worker that ran one
 * refuses every later task, and the others refuse it, through `canReuse`, which Vitest's pool
 * asks before it reuses a worker. Vitest sends every file of a project in one batch when
 * `maxWorkers` is 1, so the pool can't keep them apart there and warns instead.
 */
export function reusePool(
  base: ReuseBase,
  vitestNode: VitestNode,
  isolatedFiles: readonly string[] = [],
  maxFilesPerWorker = Infinity
): PoolRunnerInitializer {
  const Worker = base === "threads" ? vitestNode.ThreadsPoolWorker : vitestNode.ForksPoolWorker;
  const name = reusePoolNames[base];
  return {
    name,
    createPoolWorker(options) {
      const worker = new Worker(options);
      Object.defineProperty(worker, "name", { value: name });
      const count =
        options.method === "run"
          ? runCount(options.project.vitest as unknown as VitestInstance, vitestNode.version)
          : undefined;
      if (count) count.workers++;
      const listed = (task: { project: PoolOptions["project"] }, file: string) =>
        isListedFile(file, task.project.config.root, isolatedFiles);
      let environment: Environment = options.environment;
      let ranListed = false;
      let remainingFiles = maxFilesPerWorker;
      if (isolatedFiles.length > 0 || Number.isFinite(maxFilesPerWorker)) {
        // What Vitest checks when a worker has no `canReuse`: the same environment and options.
        worker.canReuse = (task: PoolTask) =>
          !ranListed &&
          task.context.files.length <= remainingFiles &&
          !task.context.files.some(({ filepath }) => listed(task, filepath)) &&
          task.context.environment.name === environment.name &&
          isDeepStrictEqual(task.context.environment.options, environment.options);
      }
      const send = worker.send.bind(worker);
      worker.send = (message: WorkerRequest) => {
        if (message.type === "start") {
          const config = { ...message.context.config, isolate: true };
          message = { ...message, context: { ...message.context, config } };
        } else if (message.type === "run" || message.type === "collect") {
          const { files } = message.context;
          remainingFiles -= files.length;
          environment = message.context.environment;
          const listedFiles = isolatedFiles.length
            ? files.filter(({ filepath }) => listed(options, filepath))
            : [];
          if (listedFiles.length > 0) {
            ranListed = true;
            if (files.length > 1) warnBatched(options.project.vitest as unknown as VitestInstance);
          }
          if (count && message.type === "run") {
            count.files += files.length;
            if (listedFiles.length > 0) count.isolated = (count.isolated ?? 0) + 1;
          }
        }
        send(message);
      };
      return worker;
    }
  };
}

/** The warning for a run that started a worker for every file, or `undefined`. */
export function reuseWarning(
  count: RunCount,
  maxWorkers: number,
  version: string
): string | undefined {
  // A listed file always gets a worker of its own; the check is about the others.
  const isolated = count.isolated ?? 0;
  const files = count.files - isolated;
  const workers = count.workers - isolated;
  if (files <= maxWorkers || workers < files) return undefined;
  return (
    `[native-dom] nativeDom({ reuseWorkers: true }) didn't reuse workers: Vitest ${version} ` +
    `started a new worker for each of the ${files} test files. The pool relies on ` +
    `Vitest internals that this version may have changed; see @native-dom/vitest's README, ` +
    `"Reused workers".`
  );
}

function runCount(vitest: VitestInstance, version: string): RunCount {
  let count = runCounts.get(vitest);
  if (count) return count;
  const run: RunCount = { workers: 0, files: 0, isolated: 0 };
  runCounts.set(vitest, run);
  const report = () => {
    const warning = reuseWarning(run, vitest.config.maxWorkers, version);
    if (warning) vitest.logger.warn(warning);
    run.workers = 0;
    run.files = 0;
    run.isolated = 0;
  };
  vitest.onTestsRerun(report);
  vitest.onClose(report);
  return run;
}

const batchWarned = new WeakSet<object>();

function warnBatched(vitest: VitestInstance): void {
  if (batchWarned.has(vitest)) return;
  batchWarned.add(vitest);
  vitest.logger.warn(
    "[native-dom] nativeDom({ isolatedFiles }) couldn't give a listed file a worker of its " +
      "own: with maxWorkers 1, Vitest sends all of a project's files to one worker in a " +
      "batch. Run with more than one worker, or put the listed files in a project of their own."
  );
}
