import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { availableParallelism, totalmem } from "node:os";
import { relative, resolve } from "node:path";
import type {
  ForksPoolWorker,
  PoolOptions,
  PoolRunnerInitializer,
  PoolTask,
  PoolWorker,
  TestProject,
  Vitest,
  WorkerRequest,
  WorkerResponse
} from "vitest/node";
import { realmHints, warnSparkplug, type RealmHints } from "./realm-hints.js";
import {
  LeakWarnings,
  leakWarningHeap,
  leakWarningPressureHeap,
  leakWarningRealms,
  leaksOptIn,
  realmLeakCode,
  realmWarningsOff,
  type Leak,
  type LeakMessage
} from "./realm-leak-warning.js";
import { reportRoot, type Leftover } from "./realm-leftovers.js";
import type { PackageCounts } from "./realm-modules.js";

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
  return Math.floor(((number / (unit ? 100 : 1)) * availableMemory()) / (watch ? 2 : 1));
}

// A cgroup's memory limit when one is set (Node 22), since containers report
// the host's totalmem(). Some cgroup v1 hosts report an unlimited limit as a
// value above the machine's memory.
function availableMemory(): number {
  return Math.min(process.constrainedMemory() || Infinity, totalmem());
}

export interface RealmPoolOptions {
  /**
   * Turns off the realm warnings this pool prints: NATIVE_DOM_REALM_LEAK,
   * NATIVE_DOM_REALM_LEFTOVER, NATIVE_DOM_REALM_ENVIRONMENT and NATIVE_DOM_REALM_PLUGIN.
   * nativeDom() and nativeDomBrowser() take the same option for all of their projects' pools.
   */
  suppressRealmWarnings?: boolean;
}

/**
 * Reads suppressRealmWarnings from the options of `name` (realmPool(), nativeDom() or
 * nativeDomBrowser()), the only option each takes. Throws a TypeError for another key, as the
 * environments do for unknown environment options.
 */
export function warningsOption(name: string, options: RealmPoolOptions): boolean {
  for (const key of Object.keys(options ?? {}))
    if (key !== "suppressRealmWarnings")
      throw new TypeError(
        `Unknown ${name}() option "${key}". The only option is "suppressRealmWarnings".`
      );
  return options?.suppressRealmWarnings === true;
}

/**
 * Use as test.pool with nativeDom() or nativeDomBrowser(). Each file runs in a
 * fresh realm. Vitest owns scheduling, cancellation, error reporting and
 * process teardown. Without a plugin, set `isolate: false` to reuse workers;
 * otherwise it warns once (NATIVE_DOM_REALM_PLUGIN).
 */
export function realmPool(options: RealmPoolOptions = {}): PoolRunnerInitializer {
  const quiet = warningsOption("realmPool", options);
  // Vitest starts a replacement before awaiting the old worker's stop(). Hold
  // new starts until those children exit, without blocking surviving workers.
  const retiring = new Set<Promise<void>>();
  const budget = new RealmBudget();
  // Shared by the pool's workers: Vitest creates a new worker whenever one recycles (LobeChat's
  // runs started about 165), so a cap per worker didn't bound a run's warnings.
  const leakWarnings = new LeakWarnings(
    (message) => process.emitWarning(message, { code: realmLeakCode }),
    "under this realmPool()"
  );
  // Per project config, this run's non-node files that started a worker under implicit
  // isolation (warnWithoutPlugin()).
  let isolatedStarts = new WeakMap<object, number>();
  let rerunHooked = false;
  return {
    name: realmPoolName,
    createPoolWorker: (options) => {
      // A watch-mode rerun warns again, up to the same cap, and counts its own worker starts.
      if (!rerunHooked) {
        rerunHooked = true;
        options.project.vitest.onTestsRerun(() => {
          leakWarnings.reset();
          isolatedStarts = new WeakMap();
        });
      }
      // The plugins' option reaches a pool the user set through the project's environment
      // options.
      const off = quiet || realmWarningsOff(options.project.config.environmentOptions);
      if (!off) warnWithoutPlugin(options, isolatedStarts);
      return new RealmWorker(options, retiring, budget, leakWarnings, off);
    }
  };
}

/**
 * Performance cores where the platform reports them: macOS's perflevel0
 * (physical cores), or on Linux the logical CPUs this process may use (its
 * affinity or cpuset, online) in the top tier of cpu_capacity (hybrid ARM and
 * Intel parts). Logical on Linux, the unit of
 * availableParallelism() and of the worker count. Undefined elsewhere, or
 * where every core is alike.
 */
function performanceCores(): number | undefined {
  try {
    if (process.platform === "darwin") {
      // No os or Node API reports core types, so this spawns sysctl (once per
      // process, see implicitWorkerLimit). By path: /usr/sbin is often
      // missing from a restricted PATH.
      const output = execFileSync("/usr/sbin/sysctl", ["-n", "hw.perflevel0.physicalcpu"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 2000
      });
      const count = Number(output.trim());
      if (Number.isInteger(count) && count > 0) return count;
    } else if (process.platform === "linux") {
      const dir = "/sys/devices/system/cpu";
      const online = new Set(cpuList(readFileSync(`${dir}/online`, "utf8")));
      const status = readFileSync("/proc/self/status", "utf8");
      const allowed = /^Cpus_allowed_list:\s*(.*)$/m.exec(status)?.[1];
      const usable = allowed ? cpuList(allowed).filter((cpu) => online.has(cpu)) : [...online];
      const capacities: number[] = [];
      for (const cpu of usable) {
        try {
          capacities.push(Number(readFileSync(`${dir}/cpu${cpu}/cpu_capacity`, "utf8")));
        } catch {
          // No capacity for this CPU.
        }
      }
      // Without every CPU's capacity, the tiers can't be told apart.
      if (capacities.length === usable.length) return fasterCpus(capacities);
    }
  } catch {
    // No core types on this machine.
  }
  return undefined;
}

// Linux's CPU list format, such as "0-3,6".
export function cpuList(list: string): number[] {
  const cpus: number[] = [];
  for (const range of list.trim().split(",")) {
    if (!range) continue;
    const [first, last = first] = range.split("-").map(Number);
    if (!Number.isInteger(first) || !Number.isInteger(last)) continue;
    for (let cpu = first!; cpu <= last!; cpu++) cpus.push(cpu);
  }
  return cpus;
}

/**
 * The CPUs in the top tier, given each CPU's Linux cpu_capacity: at least 0.8
 * of the fastest, since Intel gives one or two favored performance cores a
 * slightly higher capacity. Capacity alone can't tell a three-tier ARM part's
 * prime and big cores from Intel's performance and efficiency cores, so the
 * count stays at least half the CPUs rather than one prime core. Undefined
 * when every CPU is in the top tier.
 */
export function fasterCpus(capacities: readonly number[]): number | undefined {
  const valid = capacities.filter((capacity) => Number.isFinite(capacity) && capacity > 0);
  if (valid.length < capacities.length || !valid.length) return undefined;
  const fastest = Math.max(...valid);
  const top = valid.filter((capacity) => capacity >= fastest * 0.8).length;
  if (top === valid.length) return undefined;
  return Math.max(top, Math.ceil(valid.length / 2));
}

let workerLimit: number | undefined;

/**
 * The most workers realmPool() runs when Vitest chose the count: one less
 * than the CPUs, no more than the performance cores, and a quarter of memory
 * at each fork's RSS share. See docs/design/realm-mode.md "Worker count".
 * Computed once per process.
 */
export function implicitWorkerLimit(): number {
  if (workerLimit !== undefined) return workerLimit;
  // Honors a cgroup CPU quota (libuv 1.49+ reads cpu.max and cfs_quota_us).
  const cpus = availableParallelism();
  const performance = performanceCores() ?? cpus;
  const byMemory = Math.floor(availableMemory() / 4 / rssLimit);
  return (workerLimit = Math.max(1, Math.min(cpus - 1, performance, byMemory)));
}

type ProvidedConfig = TestProject["config"] & {
  providedOptions?: { isolate?: boolean; maxWorkers?: boolean; pool?: boolean };
};

// Vitest's count when nothing sets one, as Vitest 5.0.0-5.0.3 compute it in
// the pool instead of the config.
function defaultWorkers(watch: boolean): number {
  const cpus = availableParallelism();
  return watch ? Math.max(Math.floor(cpus / 2), 1) : Math.max(cpus - 1, 1);
}

/** Whether Vitest chose this project's worker count, not the user. */
function implicitWorkers(project: TestProject): boolean {
  const config = project.config as ProvidedConfig;
  const root = project.vitest.config as ProvidedConfig;
  const provided = config.providedOptions?.maxWorkers;
  // Vitest 5.0.0-5.0.3 don't record maxWorkers, but leave it unset unless the
  // command line, VITEST_MAX_WORKERS or a config sets it.
  if (provided === undefined) return config.maxWorkers == null && root.maxWorkers == null;
  if (!provided) return true;
  // An inline project sharing its declaring config's Vite server reads that
  // config's resolved options as provided, so maxWorkers always is. It's
  // implicit if the root's is and no inline project sets one: a nested config
  // file's own count differs from the root's.
  return (
    project.sharedViteServer &&
    root.providedOptions?.maxWorkers === false &&
    config.maxWorkers === root.maxWorkers &&
    !inlineSets(root.projects, (test) => test.maxWorkers != null || test.fileParallelism === false)
  );
}

/**
 * Whether Vitest chose this project's isolate, not the user. An inline project
 * sharing the root's Vite server reads isolate as provided, like maxWorkers
 * (see implicitWorkers()): it's implicit if the root's is and no inline
 * project sets one. A project sharing a nested config file's server keeps
 * Vitest's: that file's isolate can't be seen.
 */
function implicitIsolate(project: TestProject): boolean {
  const provided = (project.config as ProvidedConfig).providedOptions?.isolate;
  if (!provided) return true;
  const root = project.vitest.config as ProvidedConfig;
  return (
    project.sharedViteServer &&
    project.vite === project.vitest.vite &&
    root.providedOptions?.isolate === false &&
    !inlineSets(root.projects, (test) => test.isolate != null || test.browser?.isolate != null)
  );
}

/**
 * Whether Vitest chose this project's pool, not the user, as implicitIsolate()
 * reads isolate. An inline project's realmPool() doesn't count as setting one:
 * that project runs in realm mode either way. Reads the resolved config's
 * providedOptions, which isn't public (Vitest 5.1.2 records the pool there):
 * without it, the pool counts as the user's.
 */
export function implicitPool(project: TestProject): boolean {
  const provided = (project.config as ProvidedConfig).providedOptions?.pool;
  if (provided === undefined) return false;
  if (!provided) return true;
  const root = project.vitest.config as ProvidedConfig;
  return (
    project.sharedViteServer &&
    project.vite === project.vitest.vite &&
    root.providedOptions?.pool === false &&
    !inlineSets(root.projects, (test) => test.pool != null && poolName(test.pool) !== realmPoolName)
  );
}

const poolName = (pool: unknown) =>
  typeof pool === "string" ? pool : (pool as { name?: unknown } | null)?.name;

/**
 * Whether the user turned this project's isolate off: on the command line, in
 * the root config or in the project's own. A resolved isolate that Vitest
 * filled in isn't the user's, so it doesn't count.
 */
export function explicitIsolateOff(project: TestProject): boolean {
  return project.config.isolate === false && !implicitIsolate(project);
}

type InlineTest = {
  pool?: unknown;
  maxWorkers?: unknown;
  fileParallelism?: unknown;
  isolate?: unknown;
  browser?: { isolate?: unknown } | null;
};

// Whether any inline project definition may set an option, as `sets` checks
// its test options. Those can't be matched to their resolved project. A
// function or promise entry can't be read, so it counts as setting it.
function inlineSets(projects: unknown, sets: (test: InlineTest) => boolean): boolean {
  if (!Array.isArray(projects)) return false;
  return projects.some((entry: unknown) => {
    if (
      typeof entry === "function" ||
      typeof (entry as { then?: unknown } | null)?.then === "function"
    )
      return true;
    const test = (entry as { test?: InlineTest } | null)?.test;
    return test != null && sets(test);
  });
}

const limited = new WeakSet<object>();
// Project configs that a plugin passed to configureRealmPool().
const configured = new WeakSet<object>();
let pluginWarned = false;
export const pluginCode = "NATIVE_DOM_REALM_PLUGIN";

/**
 * Warns once per process when realmPool() starts a new worker for a second non-node file of a
 * project that no plugin configured and whose isolate Vitest chose: Vitest's default
 * `isolate: true` then stops each worker after one file, so every file starts a new process
 * (t982: 319 forks on Dify's 319 files). A run of a single file, and node files, which get a
 * fork each by design, don't warn. Runs in the main process, from createPoolWorker. See
 * docs/design/realm-mode.md "Without a plugin".
 */
function warnWithoutPlugin(options: PoolOptions, isolatedStarts: WeakMap<object, number>): void {
  if (pluginWarned || options.environment.name === "node") return;
  const { project } = options;
  const { config } = project;
  if (configured.has(config) || !config.isolate) return;
  // Without providedOptions, an isolate the user set can't be told from Vitest's.
  if (!(config as ProvidedConfig).providedOptions || !implicitIsolate(project)) return;
  const starts = (isolatedStarts.get(config) ?? 0) + 1;
  isolatedStarts.set(config, starts);
  if (starts < 2) return;
  pluginWarned = true;
  process.emitWarning(pluginWarning(project.name), { code: pluginCode });
}

export function pluginWarning(name: string): string {
  const project = name ? `project "${name}"` : "the root project";
  return (
    `realmPool() starts a new process for every test file of ${project}: without nativeDom(), ` +
    "Vitest's default `isolate: true` stays on, so realmPool() can't reuse its workers. Add " +
    "nativeDom() to `plugins`, or set `isolate: false` (each file still runs in a fresh " +
    "realm). To keep a process per file, set `isolate: true`."
  );
}

/**
 * Reuse workers unless the project sets isolate, and limit a worker count
 * Vitest chose to implicitWorkerLimit(). Called by both plugins from
 * configureVitest, after Vitest resolves CLI overrides and every project.
 * Reads the resolved config's providedOptions, which isn't public: without
 * it, Vitest's values stay.
 */
export function configureRealmPool(project: TestProject): void {
  const { config, vitest } = project;
  configured.add(config);
  const { providedOptions } = config as ProvidedConfig;
  if (!providedOptions) return;
  if (implicitIsolate(project)) config.isolate = false;
  // Vitest requires projects in one sequence group to agree on maxWorkers, so
  // limit them together, and only when every one is a realmPool() project
  // whose count Vitest chose. Vitest browser-mode projects keep their own.
  // Each project's hook gets here; the first one limits the group.
  const order = config.sequence.groupOrder;
  const group = vitest.projects.filter((other) => other.config.sequence.groupOrder === order);
  if (!group.includes(project)) group.push(project);
  const eligible = group.every(
    (other) =>
      limited.has(other.config) ||
      ((other.config.pool as string) === realmPoolName &&
        !other.config.browser?.enabled &&
        implicitWorkers(other))
  );
  if (!eligible) return;
  const limit = implicitWorkerLimit();
  for (const other of group) {
    if (limited.has(other.config)) continue;
    limited.add(other.config);
    const count = other.config.maxWorkers ?? defaultWorkers(vitest.config.watch);
    other.config.maxWorkers = Math.min(count, limit);
  }
}

// Other DOM environments run in a VM realm with Vitest's VM-pool caveats. See
// docs/design/realm-mode.md "Other DOM environments".
const otherDomEnvironments = new Set(["happy-dom", "jsdom"]);
// Vitest's built-in environments, which its loadEnvironment takes without a resolve.
const builtinEnvironments = new Set(["node", "jsdom", "happy-dom", "edge-runtime"]);
const environmentIds = new WeakMap<TestProject, Map<string, Promise<string | undefined>>>();

/**
 * The module id that Vitest's loadEnvironment resolves for a named environment
 * such as "native-dom", resolved once per project here instead of once per file
 * in the child. Vitest 5.1.2's loadEnvironment (vm pools) sends
 * rpc.resolve("vitest-environment-<name>") to the main process for every file,
 * unless the name starts with "." or "/", and then imports the resolved id. The
 * child gets the id as the name, so it skips that round trip and imports the
 * same module. The resolve uses the plugin container that Vitest's resolve RPC
 * uses, so aliases and plugins resolve it the same way. undefined keeps the
 * name: Vitest then resolves it per file as before, and reports its errors.
 *
 * Measured (t779, against ac583a7, packed installs, Node 22.23.5, 4 CPUs, 3
 * workers, interleaved rounds with an A/A side, environment: "native-dom"):
 * - 120 one-test files, 8 rounds: the round trip took 0.95 ms median per
 *   file; environmentLoad fell from 15.7 and 16.3 ms (A/A) to 14.1 ms median.
 * - Element Plus and Reka UI core, 5 rounds each: the round trip took
 *   0.97-1.10 ms median and 2.27-2.37 ms mean per file; environmentLoad fell
 *   from 17.6 to 15.6 and from 15.8 to 13.4 ms median.
 * Wall time stayed within run-to-run noise (docs/design/realm-mode.md).
 */
function environmentId(project: TestProject, name: string): Promise<string | undefined> {
  if (builtinEnvironments.has(name) || name[0] === "." || name[0] === "/")
    return Promise.resolve(undefined);
  let ids = environmentIds.get(project);
  if (!ids) environmentIds.set(project, (ids = new Map()));
  let id = ids.get(name);
  if (!id) ids.set(name, (id = resolveEnvironmentId(project, name)));
  return id;
}

async function resolveEnvironmentId(project: TestProject, name: string) {
  try {
    const container = project.vite.environments.__vitest__?.pluginContainer;
    const id = (await container?.resolveId(`vitest-environment-${name}`))?.id;
    // The child imports resolve(root, name). Keep only ids that resolve()
    // returns unchanged, so it imports the module Vitest would. Windows ids
    // (C:/...) don't start with "/" and keep the per-file resolve.
    return id?.[0] === "/" && resolve(id) === id ? id : undefined;
  } catch {
    return undefined;
  }
}
const otherDomRuns = new WeakMap<object, Set<string>>();
const otherDomListed = 10;

/**
 * The set collecting this run's files that select happy-dom or jsdom. The
 * first call per reporter list appends a reporter that warns once at the end
 * of each run. Reads Vitest's reporter list, which isn't public: without it,
 * nothing warns.
 */
function otherDomFiles(vitest: Vitest): Set<string> | undefined {
  const reporters = (vitest as { reporters?: unknown }).reporters;
  if (!Array.isArray(reporters)) return undefined;
  const known = otherDomRuns.get(reporters);
  if (known) return known;
  const collected = new Set<string>();
  otherDomRuns.set(reporters, collected);
  reporters.push({
    // A run that never reached its end must not carry files into the next.
    onTestRunStart() {
      collected.clear();
    },
    onTestRunEnd() {
      if (!collected.size) return;
      const paths = [...collected].sort();
      collected.clear();
      process.emitWarning(otherDomWarning(paths, vitest.config.root), {
        code: "NATIVE_DOM_REALM_ENVIRONMENT"
      });
    }
  });
  return collected;
}

export function otherDomWarning(paths: readonly string[], root: string): string {
  const count =
    paths.length === 1 ? "1 test file that selects" : `${paths.length} test files that select`;
  const listed = paths.slice(0, otherDomListed).map((path) => `\n  ${relative(root, path)}`);
  if (paths.length > otherDomListed) listed.push(`\n  and ${paths.length - otherDomListed} more`);
  return (
    `realmPool() ran ${count} the happy-dom or jsdom environment in a VM realm, ` +
    "where values such as ArrayBuffers and structuredClone copies can fail instanceof and " +
    "constructor checks, as on Vitest's vmThreads and vmForks. If one fails, give it native-dom's " +
    "environment (remove its @vitest-environment comment, or change the project's environment), " +
    `or run it in a project with a non-realm pool such as "forks":${listed.join("")}`
  );
}

type Job = Extract<WorkerRequest, { type: "run" | "collect" }>;
type Start = Extract<WorkerRequest, { type: "start" }>;

// A realm worker's fork, kept while a node file runs in a fork of its own.
interface Parked {
  child?: ForksPoolWorker;
  start: Start;
  // Ids of the RPC calls it made, such as from a file's leftover callbacks.
  // Vitest answers through send(), which would reach the node fork.
  calls: Set<string>;
  finished?: unknown;
}

// birpc's messages: a call is { t: "q", i }, its reply { t: "s", i }. An
// event (a call without a reply) has no id.
function rpcId(message: unknown, type: "q" | "s"): string | undefined {
  const { t, i } = (message ?? {}) as { t?: unknown; i?: unknown };
  return t === type && typeof i === "string" ? i : undefined;
}

class RealmWorker extends EventEmitter implements PoolWorker {
  readonly name = realmPoolName;
  readonly cacheFs = true;
  // Whether the current child is a Node fork, not a realm.
  private node: boolean;
  private parked?: Parked;
  private finished?: unknown;
  // Whether Vitest waits for a stopped reply.
  private stopPending = false;
  private readonly otherDom?: Set<string>;
  private readonly hints?: RealmHints;
  // Without the reporter hook: the reports not yet retracted, by id (see warnLeaks()).
  private leaks?: Map<string, Leak>;
  // The current realm fork's reports not yet retracted, by id: how many realms it keeps.
  private readonly childLeaks = new Set<string>();
  // What the realms the current realm fork keeps have added to its live heap, in bytes.
  private childGrown = 0;
  // Without the reporter hook: why the leak warning prints (see markCostly()).
  private costly?: string;
  private readonly explicitHeapLimit?: number;
  // The realm environment's module id, sent to the child as its name (see environmentId()).
  private readonly environmentId?: Promise<string | undefined>;
  private environmentPath?: string;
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
    private readonly budget: RealmBudget,
    private readonly leakWarnings: LeakWarnings,
    // suppressRealmWarnings: the worker drops the children's leak and leftover reports.
    private readonly quiet: boolean
  ) {
    super();
    this.node = options.environment.name === "node";
    const { config, vitest } = options.project;
    if (!quiet && otherDomEnvironments.has(options.environment.name))
      this.otherDom = otherDomFiles(vitest);
    if (!this.node) {
      this.environmentId = environmentId(options.project, options.environment.name);
      this.hints = realmHints(vitest);
      warnSparkplug(options.execArgv);
    }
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

  // A realm worker also takes a node file, which runs in a fork of its own
  // while the realm fork waits (see park()).
  canReuse(task: PoolTask) {
    const { name } = task.context.environment;
    return (
      !this.recycle &&
      !this.cancelled &&
      (name === this.options.environment.name || (name === "node" && !this.node))
    );
  }

  deserialize(data: unknown) {
    return data;
  }

  async start() {
    if (this.retiring.size) await Promise.all(this.retiring);
    if (this.cancelled) return;
    // Before the child exists, so no exit or error goes unheard while it resolves.
    this.environmentPath ??= await this.environmentId;
    // Loaded here so importing nativeDom()'s entry doesn't load vitest/node.
    const { ForksPoolWorker, VmForksPoolWorker } = await import("vitest/node");
    if (this.cancelled) return;
    const Worker = this.node ? ForksPoolWorker : VmForksPoolWorker;
    // A new realm fork keeps none of the old one's realms. A node fork leaves the parked realm
    // fork's count alone.
    if (!this.node) {
      this.childLeaks.clear();
      this.childGrown = 0;
      this.costly = undefined;
    }
    this.child = new Worker(this.options);
    this.stopping = undefined;
    await this.child.start();
    this.child.on("message", this.onMessage);
    this.child.on("error", this.onError);
    this.child.on("exit", this.onExit);
  }

  /**
   * Run a node file in a fresh Node fork while the realm fork waits, then
   * resume the realm fork (see replace()). Vitest keeps a finished worker only
   * if the next queued file can reuse it, so without this every node file
   * between two realm files cost a new realm fork. On Lexical b753a6ad (190
   * of 506 files select node; Node 26, 4 CPUs, three interleaved runs
   * against 86e5f474) realm forks fell from 118-124 to 12-13 and wall time
   * from 131-142 s to 121-132 s, about 10 s per run. The waiting fork keeps
   * its memory meanwhile: peak PSS stayed within run-to-run noise (2.4-2.8 GB
   * against 2.5-2.6 GB).
   */
  private async park(environment: Job["context"]["environment"]) {
    const { child, startRequest } = this;
    child.off("message", this.onMessage);
    child.off("error", this.onError);
    child.off("exit", this.onExit);
    child.on("message", this.onParkedMessage);
    child.on("error", this.onParkedError);
    child.on("exit", this.onParkedExit);
    this.parked = { child, start: startRequest, calls: new Set() };
    this.node = true;
    this.replacement = "starting";
    this.timer = setTimeout(
      () => this.onError(new Error("Timed out replacing a realm worker")),
      90_000
    );
    await this.start();
    if (this.cancelled) return;
    const pool = this.child.name;
    const { context } = startRequest;
    const config = { ...context.config, pool, isolate: true };
    this.startRequest = { ...startRequest, context: { ...context, environment, pool, config } };
    this.child.send(this.startRequest);
  }

  private onParkedMessage = (data: unknown) => {
    const { parked } = this;
    if (!parked) return;
    const id = rpcId(data, "q");
    if (id) parked.calls.add(id);
    // Until the node fork exists, the realm fork answers Vitest's requests,
    // such as a stop. After that, the node fork's handshake owns them.
    if (parked.child === this.child || !(data as WorkerResponse)?.__vitest_worker_response__)
      this.onMessage(data);
  };

  private onParkedError = (error: unknown) => this.dropParked(error, false);

  private onParkedExit = (code: number | null, signal: string | null) =>
    this.dropParked(
      new Error(`Realm worker exited while a node file ran (${signal ?? code})`),
      true
    );

  // A parked fork that fails is reported and stopped. replace() starts
  // another realm fork when the node file ends.
  private dropParked(error: unknown, exited: boolean) {
    const child = this.parked?.child;
    if (!child) return;
    this.parked!.child = undefined;
    this.warnLeaks();
    this.options.project.vitest.state.catchError(error, "Worker Error");
    // Vitest's stop() waits for an exit event, which a fork killed by a
    // signal has already sent (see onExit).
    if (exited) {
      // Cancelled before the node fork started, it's still the child, and
      // won't answer a stop sent to it.
      if (child === this.child) {
        this.stopping = Promise.resolve();
        this.answerStop();
      }
      child.off("message", this.onParkedMessage);
      child.off("error", this.onParkedError);
      child.off("exit", this.onParkedExit);
    } else void this.stopParked(child).catch(this.onError);
  }

  private stopParked(child: ForksPoolWorker) {
    child.off("message", this.onParkedMessage);
    child.off("error", this.onParkedError);
    child.off("exit", this.onParkedExit);
    return child.stop();
  }

  send(message: WorkerRequest) {
    // Vitest also forwards RPC messages through send, including replies to
    // the waiting realm fork's calls.
    const reply = rpcId(message, "s");
    const parked = this.parked?.child;
    if (reply && parked && this.parked!.calls.delete(reply)) return parked.send(message);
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
          this.stopPending = true;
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
    // A stop reaches no child while one is being replaced: answer it once that
    // child has stopped.
    else if (message.__vitest_worker_request__ && message.type === "stop")
      void (this.stopping ?? Promise.resolve()).then(this.answerStop, this.answerStop);
  }

  private answerStop = () => {
    if (!this.stopPending) return;
    clearTimeout(this.timer);
    this.stopPending = false;
    this.emit("message", { __vitest_worker_response__: true, type: "stopped" });
  };

  private sendNext() {
    const job = this.batch!;
    const { environment, files } = job.context;
    if (!this.node && environment.name === "node")
      return void this.park(environment).catch(this.onError);
    const file = files[this.next++]!;
    if (this.node) return this.child.send({ ...job, context: { ...job.context, files: [file] } });
    if (this.otherDom && job.type === "run") this.otherDom.add(file.filepath);
    if (job.type === "run") this.hints?.ran(file.filepath);
    // A file's docblock options (environment.options, under the environment's name) go
    // beside the config's, which Vitest's own pools drop: the environment merges them, so
    // `{"layout": true}` keeps the config's url, html and browser-mode flags.
    const options: Record<string, unknown> = {
      ...this.options.project.serializedConfig.environmentOptions,
      ...environment.options,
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
        environment: {
          ...environment,
          name:
            environment.name === this.options.environment.name
              ? (this.environmentPath ?? environment.name)
              : environment.name,
          options
        }
      }
    });
  }

  private onMessage = (data: unknown) => {
    if (typeof data === "object" && data && "nativeDomRealmRss" in data) {
      if (typeof data.nativeDomRealmRss === "number") this.rss = data.nativeDomRealmRss;
      return;
    }
    if (typeof data === "object" && data && "nativeDomRealmModules" in data) {
      this.hints?.modules(data.nativeDomRealmModules as PackageCounts);
      return;
    }
    if (typeof data === "object" && data && "nativeDomRealmLeftovers" in data) {
      if (this.quiet) return;
      const { file, leftovers } = data.nativeDomRealmLeftovers as {
        file: string;
        leftovers: Leftover[];
      };
      this.hints?.leftovers(file, leftovers);
      return;
    }
    if (typeof data === "object" && data && "nativeDomRealmLeak" in data) {
      if (this.quiet) return;
      const { id, file, retainer, collected, grown } = data.nativeDomRealmLeak as LeakMessage;
      if (grown !== undefined) {
        this.childGrown = grown;
        if (this.childLeaks.size >= leakWarningRealms && grown >= leakWarningHeap)
          this.markCostly(
            `A worker's heap grew ${Math.round(grown / 2 ** 20)} MB while it kept ` +
              `${this.childLeaks.size} finished realms.`
          );
        return;
      }
      if (collected) this.childLeaks.delete(id);
      else this.childLeaks.add(id);
      if (this.hints) {
        if (collected) this.hints.collected(id);
        else this.hints.leaked(id, file, retainer);
      } else if (collected) this.leaks?.delete(id);
      else {
        this.leaks ??= new Map();
        this.leaks.set(id, { file: file && relative(reportRoot, file), retainer });
      }
      return;
    }
    const response = data as WorkerResponse;
    if (response?.__vitest_worker_response__) {
      if (response.type === "stopped" && !this.replacement) clearTimeout(this.timer);
      if (response.type === "testfileFinished") {
        if (!this.recycle) {
          const memory =
            !this.node &&
            !response.error &&
            this.budget.shouldRecycle(this, this.rss, response.usedMemory, this.explicitHeapLimit);
          this.recycle = this.node || !!response.error || memory;
          // The realms it kept count toward the memory that retires it (leakWarningPressureHeap).
          if (
            memory &&
            this.childLeaks.size >= leakWarningRealms &&
            this.childGrown >= leakWarningPressureHeap
          )
            this.markCostly(
              `A worker was replaced for memory while ${this.childLeaks.size} finished realms ` +
                `it kept had added ${Math.round(this.childGrown / 2 ** 20)} MB to its heap.`
            );
        }
        this.rss = undefined;
        if (this.batch && this.next < this.batch.context.files.length) {
          if (response.error)
            this.options.project.vitest.state.catchError(response.error, "Test Run Error");
          if (!this.recycle) return this.sendNext();
          // The outer Vitest task still has files. Do the same stop/start
          // handshake between them that Vitest does between single-file tasks.
          return this.retireChild();
        }
        this.batch = undefined;
        // Stop a node file's fork and resume the realm fork before Vitest sees
        // the file finish: until then, Vitest's RPC replies go to this child.
        if (this.parked) {
          this.parked.finished = response;
          return this.retireChild();
        }
      } else if (response.type === "stopped" && this.replacement === "stopping") {
        if (response.error)
          this.options.project.vitest.state.catchError(response.error, "Teardown Error");
        void this.replace().catch(this.onError);
        return;
      } else if (response.type === "started" && this.replacement === "starting") {
        clearTimeout(this.timer);
        this.replacement = undefined;
        if (response.error) return this.onError(response.error);
        const finished = this.finished;
        this.finished = undefined;
        const done = finished ?? { __vitest_worker_response__: true, type: "testfileFinished" };
        if (this.batch) this.sendNext();
        // Cancelled while a node fork started: resume the realm fork.
        else if (this.parked) {
          this.parked.finished = done;
          this.retireChild();
        } else this.emit("message", done);
        return;
      }
    }
    if (response?.__vitest_worker_response__ && response.type === "stopped")
      this.stopPending = false;
    this.emit("message", data);
  };

  private retireChild() {
    this.replacement = "stopping";
    this.timer = setTimeout(
      () => this.onError(new Error("Timed out replacing a realm worker")),
      90_000
    );
    this.child.send({ __vitest_worker_request__: true, type: "stop" });
  }

  private async replace() {
    await this.stopChild();
    const parked = this.batch ? undefined : this.parked;
    if (this.cancelled) {
      // A node file's result still reaches Vitest. stop() stops the parked fork.
      if (parked?.finished) this.emit("message", parked.finished);
      // A stop Vitest sent to the child replace() stopped lost its reply
      // with the child's listeners.
      this.answerStop();
      return;
    }
    this.recycle = false;
    if (parked) {
      this.parked = undefined;
      this.node = false;
      this.startRequest = parked.start;
      const { child } = parked;
      if (child) {
        child.off("message", this.onParkedMessage);
        child.off("error", this.onParkedError);
        child.off("exit", this.onParkedExit);
        clearTimeout(this.timer);
        this.replacement = undefined;
        this.child = child;
        this.stopping = undefined;
        child.on("message", this.onMessage);
        child.on("error", this.onError);
        child.on("exit", this.onExit);
        this.emit("message", parked.finished);
        return;
      }
      // The realm fork exited while it waited: start another.
      this.finished = parked.finished;
    }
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
    // Vitest drops a worker whose child exited without calling stop().
    void this.releaseParked()?.catch(() => {});
    this.warnLeaks();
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
    this.stopPending = false;
    this.emit("message", {
      __vitest_worker_response__: true,
      type: "stopped",
      error: new Error(reason)
    });
  }

  private stopChild() {
    // A node fork has no share of the budget; a parked realm fork keeps its own.
    if (!this.parked) this.budget.release(this);
    if (!this.child) return Promise.resolve();
    if (!this.stopping) {
      this.child.off("exit", this.onExit);
      this.child.off("message", this.onMessage);
      this.stopping = this.child.stop();
    }
    this.warnLeaks();
    return this.stopping;
  }

  // Without the reporter hook, warn for the reports no retraction took back once the realm
  // fork that sent them has stopped, at most leakWarnings times for all of realmPool()'s
  // workers. A parked realm fork still sends retractions after the node fork stops.
  private warnLeaks() {
    if (this.parked?.child || !this.leaks?.size) return;
    if (this.costly !== undefined || leaksOptIn()) {
      let why = this.costly ? ` ${this.costly}` : "";
      for (const { file, retainer } of this.leaks.values()) {
        this.leakWarnings.leaked(file, retainer, why);
        why = "";
      }
    }
    this.leaks.clear();
    this.costly = undefined;
  }

  // The current realm fork's retention cost something: its reports print (leakWarningHeap).
  private markCostly(why: string) {
    // Report ids start with the fork's pid.
    const fork = this.childLeaks.values().next().value?.split(":")[0];
    if (this.hints && fork !== undefined) this.hints.costly(why, fork);
    else this.costly ??= why;
  }

  // Cancelled before the node fork started, the parked fork is the child.
  private releaseParked() {
    const child = this.parked?.child;
    this.parked = undefined;
    if (child && child !== this.child) return this.stopParked(child);
    if (child) {
      child.off("message", this.onParkedMessage);
      child.off("error", this.onParkedError);
      child.off("exit", this.onParkedExit);
      child.on("error", this.onError);
    }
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
    const parked = this.releaseParked();
    try {
      await Promise.all([this.stopChild(), parked]);
    } finally {
      this.warnLeaks();
      this.exited!();
    }
  }
}
