import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { readdirSync, readFileSync } from "node:fs";
import { availableParallelism, totalmem } from "node:os";
import type {
  ForksPoolWorker,
  PoolOptions,
  PoolRunnerInitializer,
  PoolTask,
  PoolWorker,
  TestProject,
  WorkerRequest,
  WorkerResponse
} from "vitest/node";

const MiB = 1024 * 1024;
const rssLimit = 600 * MiB;
const defaultHeapLimit = 400 * MiB;
export const realmPoolName = "native-dom-vm-forks";

// Each live fork gets one share. Count the larger of its RSS and heap
// fractions so spare RSS can't hide a full heap, or vice versa. Only a
// worker over its own share needs to check how much its peers are using.
export class RealmBudget {
  private readonly usage = new Map<object, number>();

  shouldRecycle(
    worker: object,
    rss: number | undefined,
    heap: number | undefined,
    limit?: number
  ): boolean {
    // An explicit vmMemoryLimit keeps the original per-fork thresholds.
    if (limit !== undefined || rss === undefined || heap === undefined) {
      // Other VM environments only report the heap.
      this.usage.delete(worker);
      return (heap ?? 0) >= (limit ?? defaultHeapLimit) || (rss ?? 0) >= rssLimit;
    }
    const share = Math.max(rss / rssLimit, heap / defaultHeapLimit);
    this.usage.set(worker, share);
    if (share < 1) return false;
    if (share >= 1.5) return true;
    let total = 0;
    for (const used of this.usage.values()) total += used;
    return total >= this.usage.size;
  }

  release(worker: object) {
    this.usage.delete(worker);
  }
}

// Vitest 5 only interprets vmMemoryLimit for pools named vmThreads or vmForks.
// Honor the same units, fractions and watch-mode percentage reference here.
export function heapLimit(value: string | number | undefined, watch: boolean): number {
  if (value === undefined) return defaultHeapLimit;
  const match = /^([0-9]*\.?[0-9]+)(%|[kmg](?:i?b)?)?$/i.exec(String(value).trim());
  if (!match || Number(match[1]) <= 0) throw new Error(`Invalid vmMemoryLimit: ${value}`);
  const unit = match[2]?.toLowerCase();
  const number = Number(match[1]);
  if (unit && unit !== "%") {
    const base = unit.includes("i") ? 1024 : 1000;
    return number * base ** ("kmg".indexOf(unit[0]!) + 1);
  }
  if (!unit && number > 1) return Math.floor(number);
  const memory = process.constrainedMemory() || totalmem();
  return Math.floor(((number / (unit ? 100 : 1)) * memory) / (watch ? 2 : 1));
}

/**
 * Use as test.pool with nativeDom() or nativeDomBrowser(). Each file runs in a
 * fresh realm. Vitest owns scheduling, cancellation, error reporting and
 * process teardown.
 */
export function realmPool(): PoolRunnerInitializer {
  // Vitest starts a replacement before awaiting the old worker's stop(). Hold
  // new starts until those children exit, without blocking surviving workers.
  const retiring = new Set<Promise<void>>();
  const budget = new RealmBudget();
  return {
    name: realmPoolName,
    createPoolWorker: (options) => new RealmWorker(options, retiring, budget)
  };
}

/** Performance-core count where the platform reports it, else undefined. */
function performanceCores(): number | undefined {
  try {
    if (process.platform === "darwin") {
      const count = Number(
        execFileSync("sysctl", ["-n", "hw.perflevel0.physicalcpu"], { encoding: "utf8" }).trim()
      );
      if (Number.isInteger(count) && count > 0) return count;
    } else if (process.platform === "linux") {
      let fastest = 0;
      let count = 0;
      for (const entry of readdirSync("/sys/devices/system/cpu")) {
        if (!/^cpu\d+$/.test(entry)) continue;
        let capacity: number;
        try {
          capacity = Number(
            readFileSync(`/sys/devices/system/cpu/${entry}/cpu_capacity`, "utf8").trim()
          );
        } catch {
          continue;
        }
        if (!Number.isFinite(capacity)) continue;
        if (capacity > fastest) {
          fastest = capacity;
          count = 1;
        } else if (capacity === fastest) {
          count++;
        }
      }
      if (count > 0) return count;
    }
  } catch {
    // No performance levels on this platform.
  }
  return undefined;
}

/**
 * Implicit worker count for realmPool(): Vitest's count limited to performance
 * cores and to a quarter of the machine's memory at each fork's RSS share.
 */
export function implicitWorkerLimit(): number {
  const cpus = availableParallelism();
  const performance = Math.min(cpus, performanceCores() ?? cpus);
  const memory = process.constrainedMemory() || totalmem();
  const byMemory = Math.floor(memory / 4 / rssLimit);
  return Math.max(1, Math.min(cpus - 1, performance, byMemory));
}

/**
 * Reuse workers unless the project sets isolate, and limit the worker count
 * Vitest chose to implicitWorkerLimit(). Called by both plugins from
 * configureVitest, after Vitest resolves CLI overrides. Reads the resolved
 * config's providedOptions, which isn't public: without it, Vitest's values
 * stay.
 */
export function configureRealmPool(project: TestProject): void {
  const { config } = project;
  const provided = config as typeof config & {
    providedOptions?: { isolate?: boolean; maxWorkers?: boolean };
  };
  const { providedOptions } = provided;
  if (!providedOptions) return;
  if (!providedOptions.isolate) config.isolate = false;
  // Vitest 5.0 doesn't distinguish an explicit worker count here, so leave it.
  if (providedOptions.maxWorkers !== false) return;
  const limit = implicitWorkerLimit();
  // Projects in a sequence group must share maxWorkers; only change all of
  // them together when every one has an implicit count.
  const projects = project.vitest.projects;
  if (projects?.length) {
    const implicit = projects.every((other) => {
      const options = (
        other.config as typeof config & {
          providedOptions?: { maxWorkers?: boolean };
        }
      ).providedOptions;
      return options?.maxWorkers === false;
    });
    if (!implicit) return;
    for (const other of projects)
      other.config.maxWorkers = Math.min(other.config.maxWorkers, limit);
    return;
  }
  config.maxWorkers = Math.min(config.maxWorkers, limit);
}

type Job = Extract<WorkerRequest, { type: "run" | "collect" }>;
type Start = Extract<WorkerRequest, { type: "start" }>;

class RealmWorker extends EventEmitter implements PoolWorker {
  readonly name = realmPoolName;
  readonly cacheFs = true;
  private readonly node: boolean;
  private readonly explicitHeapLimit?: number;
  private rss?: number;
  private child!: ForksPoolWorker;
  private startRequest!: Start;
  private batch?: Job;
  private next = 0;
  private recycle = false;
  private cancelled = false;
  private stopping?: Promise<void>;
  private exited?: () => void;
  private replacement?: "stopping" | "starting";
  private timer?: NodeJS.Timeout;
  private readonly offCancel: () => void;

  constructor(
    private readonly options: PoolOptions,
    private readonly retiring: Set<Promise<void>>,
    private readonly budget: RealmBudget
  ) {
    super();
    this.node = options.environment.name === "node";
    const { config, vitest } = options.project;
    // Vitest cancels running tasks by RPC. Finish the current file, but
    // don't dispatch any remaining files from its batch.
    this.offCancel = vitest.onCancel(() => {
      this.batch = undefined;
    });
    const limit = config.vmMemoryLimit ?? vitest.config.vmMemoryLimit;
    if (!this.node && limit !== undefined)
      this.explicitHeapLimit = heapLimit(limit, vitest.config.watch);
  }

  get reportMemory() {
    return !this.node;
  }

  canReuse(task: PoolTask) {
    return (
      !this.recycle &&
      !this.cancelled &&
      task.context.environment.name === this.options.environment.name
    );
  }

  deserialize(data: unknown) {
    return data;
  }

  async start() {
    if (this.retiring.size) await Promise.all(this.retiring);
    if (this.cancelled) return;
    // Loaded here so importing nativeDom()'s entry doesn't load vitest/node.
    const { ForksPoolWorker, VmForksPoolWorker } = await import("vitest/node");
    if (this.cancelled) return;
    const Worker = this.node ? ForksPoolWorker : VmForksPoolWorker;
    this.child = new Worker(this.options);
    this.stopping = undefined;
    await this.child.start();
    this.child.on("message", this.onMessage);
    this.child.on("error", this.onError);
    this.child.on("exit", this.onExit);
  }

  send(message: WorkerRequest) {
    // Vitest also forwards RPC messages through send.
    if (message.__vitest_worker_request__) {
      switch (message.type) {
        case "start": {
          if (this.cancelled) return;
          const { context } = message;
          const pool = this.child.name;
          const config = this.node ? { ...context.config, pool, isolate: true } : context.config;
          message = { ...message, context: { ...context, pool, config } };
          this.startRequest = message;
          break;
        }
        case "run":
        case "collect":
          // Vitest batches a custom pool's files when maxWorkers is one. The
          // vm worker creates a context per request, so never send a batch.
          this.batch = message;
          this.next = 0;
          return this.sendNext();
        case "stop":
          // stop() itself runs only after the stopped reply. Vitest can
          // already be starting another worker while this child handles it.
          this.beginRetirement();
          // Vitest waits for a stopped reply before it calls stop(). A dead
          // IPC channel must not hold every later start behind the barrier.
          this.timer = setTimeout(
            () => this.stopFailed("Timed out stopping a realm worker"),
            Math.min(this.options.project.vitest.config.teardownTimeout || 30_000, 55_000)
          );
          this.cancelled = true;
          this.batch = undefined;
          break;
        case "cancel":
          this.cancelled = true;
          this.batch = undefined;
          break;
      }
    }
    // Vitest can forward cancellation RPCs during the exit handshake.
    if (!this.stopping && this.child) this.child.send(message);
  }

  private sendNext() {
    const job = this.batch!;
    const { environment, files } = job.context;
    const file = files[this.next++]!;
    if (this.node) return this.child.send({ ...job, context: { ...job.context, files: [file] } });
    const options: Record<string, unknown> = {
      ...(environment.options ?? this.options.project.serializedConfig.environmentOptions),
      "@native-dom/vitest/realmPool": true
    };
    if (process.env.NATIVE_DOM_VITEST_RETENTION === "1") {
      options["@native-dom/vitest/retention"] = {
        file: file.filepath,
        root: this.options.project.config.root
      };
    }
    this.child.send({
      ...job,
      context: {
        ...job.context,
        files: [file],
        environment: { ...environment, options }
      }
    });
  }

  private onMessage = (data: unknown) => {
    if (typeof data === "object" && data && "nativeDomRealmRss" in data) {
      if (typeof data.nativeDomRealmRss === "number") this.rss = data.nativeDomRealmRss;
      return;
    }
    const response = data as WorkerResponse;
    if (response?.__vitest_worker_response__) {
      if (response.type === "stopped" && !this.replacement) clearTimeout(this.timer);
      if (response.type === "testfileFinished") {
        this.recycle ||=
          this.node ||
          !!response.error ||
          this.budget.shouldRecycle(this, this.rss, response.usedMemory, this.explicitHeapLimit);
        this.rss = undefined;
        if (this.batch && this.next < this.batch.context.files.length) {
          if (response.error)
            this.options.project.vitest.state.catchError(response.error, "Test Run Error");
          if (!this.recycle) return this.sendNext();
          // The outer Vitest task still has files. Do the same stop/start
          // handshake between them that Vitest does between single-file tasks.
          this.replacement = "stopping";
          this.timer = setTimeout(
            () => this.onError(new Error("Timed out replacing a realm worker")),
            90_000
          );
          this.child.send({ __vitest_worker_request__: true, type: "stop" });
          return;
        }
        this.batch = undefined;
      } else if (response.type === "stopped" && this.replacement === "stopping") {
        if (response.error)
          this.options.project.vitest.state.catchError(response.error, "Teardown Error");
        void this.replace().catch(this.onError);
        return;
      } else if (response.type === "started" && this.replacement === "starting") {
        clearTimeout(this.timer);
        this.replacement = undefined;
        if (response.error) return this.onError(response.error);
        if (this.batch) this.sendNext();
        else this.emit("message", { __vitest_worker_response__: true, type: "testfileFinished" });
        return;
      }
    }
    this.emit("message", data);
  };

  private async replace() {
    await this.stopChild();
    if (this.cancelled) return;
    this.recycle = false;
    this.replacement = "starting";
    await this.start();
    if (!this.cancelled) this.child.send(this.startRequest);
  }

  private onError = (error: unknown) => {
    if (this.exited) return;
    clearTimeout(this.timer);
    this.recycle = true;
    // Vitest detaches its error listener before sending stop.
    if (this.listenerCount("error")) this.emit("error", error);
    else if (!this.cancelled) this.options.project.vitest.state.catchError(error, "Worker Error");
  };

  private onExit = (code: number | null, signal: string | null) => {
    this.budget.release(this);
    clearTimeout(this.timer);
    this.recycle = true;
    this.offCancel();
    // A process killed by a signal leaves exitCode null. Calling Vitest's
    // stop() now could wait forever for the exit event we just received.
    this.stopping = Promise.resolve();
    if (this.exited) {
      this.exited();
      this.stopFailed(`Realm worker exited during teardown (${signal ?? code})`);
    } else {
      this.emit("exit", code, signal);
    }
  };

  private stopFailed(reason: string) {
    this.emit("message", {
      __vitest_worker_response__: true,
      type: "stopped",
      error: new Error(reason)
    });
  }

  private stopChild() {
    this.budget.release(this);
    if (!this.child) return Promise.resolve();
    if (!this.stopping) {
      this.child.off("exit", this.onExit);
      this.child.off("message", this.onMessage);
      this.stopping = this.child.stop();
    }
    return this.stopping;
  }

  private beginRetirement() {
    if (this.exited) return;
    let resolve!: () => void;
    const promise = new Promise<void>((done) => {
      resolve = done;
    });
    this.retiring.add(promise);
    this.exited = () => {
      this.retiring.delete(promise);
      resolve();
    };
  }

  async stop() {
    this.cancelled = true;
    this.offCancel();
    clearTimeout(this.timer);
    this.beginRetirement();
    try {
      await this.stopChild();
    } finally {
      this.exited!();
    }
  }
}
