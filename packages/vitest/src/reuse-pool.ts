// The worker pool behind `nativeDom({ reuseWorkers: true })`. See the README, "Reused workers".
import type { PoolOptions, PoolRunnerInitializer, PoolWorker, WorkerRequest } from "vitest/node";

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
 */
export function reusePool(base: ReuseBase, vitestNode: VitestNode): PoolRunnerInitializer {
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
      const send = worker.send.bind(worker);
      worker.send = (message: WorkerRequest) => {
        if (message.type === "start") {
          const config = { ...message.context.config, isolate: true };
          message = { ...message, context: { ...message.context, config } };
        } else if (count && message.type === "run") {
          count.files += message.context.files.length;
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
  if (count.files <= maxWorkers || count.workers < count.files) return undefined;
  return (
    `[native-dom] nativeDom({ reuseWorkers: true }) didn't reuse workers: Vitest ${version} ` +
    `started a new worker for each of the ${count.files} test files. The pool relies on ` +
    `Vitest internals that this version may have changed; see @native-dom/vitest's README, ` +
    `"Reused workers".`
  );
}

function runCount(vitest: VitestInstance, version: string): RunCount {
  let count = runCounts.get(vitest);
  if (count) return count;
  const run: RunCount = { workers: 0, files: 0 };
  runCounts.set(vitest, run);
  const report = () => {
    const warning = reuseWarning(run, vitest.config.maxWorkers, version);
    if (warning) vitest.logger.warn(warning);
    run.workers = 0;
    run.files = 0;
  };
  vitest.onTestsRerun(report);
  vitest.onClose(report);
  return run;
}
