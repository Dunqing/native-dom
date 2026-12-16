// Finds a finished realm that is still alive well after its teardown. Each live realm keeps
// its whole module graph (tens of MB on a large app), so a suite that leaks one per file
// slows down as every major GC marks more, and can run out of memory. Under realmPool() the
// workers report each such file to the main process, which prints one NATIVE_DOM_REALM_LEAK
// warning at the end of the run (realm-hints.ts); under vmThreads and vmForks each worker
// warns for at most three, and without Vitest's reporter list realmPool() warns for at most
// three in all. Either prints only once retention costs memory (leakWarningRealms) or with
// NATIVE_DOM_VITEST_LEAKS=1. A report
// names the likely retainer kind when the leftover detector knows it (realm-leftovers.ts);
// NATIVE_DOM_VITEST_RETENTION or a heap snapshot finds what holds the realm.
// docs/design/realm-mode.md "Leak warning" has the thresholds' measurements.

import { relative } from "node:path";
import { leftoverDocs } from "./realm-leftovers.js";

export interface RealmLeakHost {
  /** The GC observer's clock (`performance.now()`). */
  now(): number;
  /** Major GCs whose marking started after `time`. */
  majorGcsSince(time: number): number;
  /** A finished realm still alive at its check. `file` is what `released` got; `id` numbers
   * the worker's reports. */
  leaked(file: string | undefined, retainer: string | undefined, id: number): void;
  /** The realm of report `id` was collected after all. */
  collected?(id: number): void;
  /** What likely keeps a finished realm alive, such as "a process "exit" listener added by
   * signal-exit", when it's cheap to tell. */
  retainer?(global: object): string | undefined;
  /** After each check. */
  checked?(): void;
}

/** Files a realm has to be outlived by, and major GCs marked after its teardown it has to
 * survive, to count. A realm nothing holds survived up to two such GCs, likely V8's map
 * retention (two mark-compacts by default), so three leave one GC of margin. */
export const leakFiles = 3;
export const leakMajorGcs = 3;
/** The code of the process warning, for `process.on("warning")` and --disable-warning. */
export const realmLeakCode = "NATIVE_DOM_REALM_LEAK";

/**
 * The internal environment option that `suppressRealmWarnings` sets on a project. Vitest sends
 * environment options to the workers, so vmThreads and vmForks workers read it in setupVM;
 * realmPool() reads it from the project config in the main process. It turns off the LEAK,
 * LEFTOVER, ENVIRONMENT and DOCBLOCK warnings.
 */
export const realmWarningsOffOption = "@native-dom/vitest/suppressRealmWarnings";

/** Whether a project's environment options carry realmWarningsOffOption. */
export function realmWarningsOff(options: unknown): boolean {
  return (options as Record<string, unknown> | null | undefined)?.[realmWarningsOffOption] === true;
}
/**
 * When retention costs enough for the leak warning to print, without NATIVE_DOM_VITEST_LEAKS:
 * a worker keeps at least leakWarningRealms reported realms, and its live heap (the used heap
 * after a major GC) has grown leakWarningHeap since it last kept none, or
 * leakWarningPressureHeap when realmPool() replaces it for memory. Measured under realmPool()
 * with Directus, Element Web and Lexical; the runs and numbers are in docs/design/realm-mode.md
 * "Leak warning". Every warning given for a single kept realm was noise: an Element Web
 * worker's heap grew 713 MB beside one, and Lexical's forks reach the 600 MiB RSS limit with or
 * without one. Directus workers that kept 3-16 realms grew 153-361 MB (a median 42 MB per
 * realm); 192 MiB, about half a realm fork's 400 MiB heap share, leaves out growth from realms
 * kept for a while and collected later (Element Web, up to 153 MB in one run).
 */
export const leakWarningRealms = 2;
export const leakWarningHeap = 192 * 2 ** 20;
/**
 * What the kept realms must have added to the live heap when realmPool() replaces a fork for
 * memory: a quarter of its 400 MiB heap share. At replacements, Lexical's forks kept 2 realms
 * that had added 20 MB; Element Web's kept 2-8 that had added 63-295 MB (all but one 120 MB or
 * more), Directus's 4-13 that had added 143-396 MB.
 */
export const leakWarningPressureHeap = 96 * 2 ** 20;
/** NATIVE_DOM_VITEST_LEAKS=1 prints the leak warning for every retained realm, as before t822. */
export const leaksEnv = "NATIVE_DOM_VITEST_LEAKS";

/** Whether the user asked for every leak report (leaksEnv). */
export function leaksOptIn(): boolean {
  return process.env[leaksEnv] === "1";
}

/** Warnings per worker without the end-of-run summary before the rest are only counted. */
export const leakWarnings = 3;
/** Files the end-of-run summary lists. */
export const leakListed = 10;
export const retentionDocs =
  "https://github.com/Dunqing/native-dom/blob/main/packages/vitest/README.md#finding-references-to-finished-realms";
export const snapshotDocs =
  "https://github.com/Dunqing/native-dom/blob/main/docs/diagnostics.md#finding-what-holds-a-realm-in-a-heap-snapshot";

interface Finished {
  global: WeakRef<object>;
  file: string | undefined;
  files: number;
  time: number;
}

export class RealmLeaks {
  #host: RealmLeakHost;
  #finished: Finished[] = [];
  #files = 0;
  #reports = 0;
  #reported: FinalizationRegistry<number> | undefined;

  constructor(host: RealmLeakHost) {
    this.#host = host;
  }

  /** After a realm's teardown: `global` is its global object, `file` its test file. */
  released(global: object, file: string | undefined) {
    try {
      this.#files++;
      this.check();
      this.#host.checked?.();
      this.#finished.push({
        global: new WeakRef(global),
        file,
        files: this.#files,
        // After the teardown's own collection (realm-gc.ts), which ran with the realm alive.
        time: this.#host.now()
      });
    } catch {}
  }

  /** Reports each finished realm old enough to have been collected that is still alive. */
  check() {
    const kept: Finished[] = [];
    for (const realm of this.#finished) {
      if (
        this.#files - realm.files < leakFiles ||
        this.#host.majorGcsSince(realm.time) < leakMajorGcs
      ) {
        kept.push(realm);
        continue;
      }
      // Check once. A later collection retracts the report where the host takes retractions.
      const global = realm.global.deref();
      if (global !== undefined) this.#report(realm.file, global);
    }
    this.#finished = kept;
  }

  #report(file: string | undefined, global: object) {
    let retainer: string | undefined;
    try {
      retainer = this.#host.retainer?.(global);
    } catch {}
    const host = this.#host;
    const id = ++this.#reports;
    if (host.collected) {
      this.#reported ??= new FinalizationRegistry((id) => {
        try {
          host.collected?.(id);
        } catch {}
      });
      this.#reported.register(global, id);
    }
    host.leaked(file, retainer, id);
  }
}

/** The warning of vmThreads and vmForks, which have no main-process hook, capped per worker,
 * and of realmPool() without Vitest's reporter list, capped per realmPool(). `scope` names
 * what the cap covers. */
export class LeakWarnings {
  #warn: (message: string) => void;
  #scope: string;
  #warned = 0;
  #suppressed = 0;

  constructor(warn: (message: string) => void, scope = "in this worker") {
    this.#warn = warn;
    this.#scope = scope;
  }

  /** `why`, on the first warning, says what made the worker report: see leakWarningRealms. */
  leaked(file: string | undefined, retainer: string | undefined, why = "") {
    if (this.#warned >= leakWarnings) {
      this.#suppressed++;
      return;
    }
    this.#warned++;
    const name = file ? `${file}'s realm` : "A finished test file's realm";
    const held = retainer
      ? ` It's likely held by ${retainer}; ${leftoverDocs} explains what to change.`
      : "";
    const more =
      this.#warned === leakWarnings
        ? ` Further retained realms ${this.#scope} aren't reported.`
        : "";
    this.#warn(
      `${name} is still in memory ${leakFiles}+ files and ${leakMajorGcs}+ major GCs after ` +
        "teardown." +
        why +
        held +
        " If memory keeps growing, run with NATIVE_DOM_VITEST_RETENTION=1 under realmPool(), " +
        `which finds process and fs references only, or take a heap snapshot (${snapshotDocs}).` +
        more
    );
  }

  /** Starts the count again, for a watch-mode rerun. */
  reset() {
    this.#warned = 0;
    this.#suppressed = 0;
  }

  /** Reports still counted after the limit, for tests. */
  get suppressed() {
    return this.#suppressed;
  }
}

/** A realmPool() worker's report to the main process, or with `collected` its retraction.
 * `id` is unique among the run's workers. */
export interface LeakMessage {
  id: string;
  /** The test file's absolute path. */
  file?: string;
  retainer?: string;
  collected?: true;
  /** In place of a report: what the realms the worker keeps have added to its live heap, in
   * bytes, sent after each check while it keeps leakWarningRealms. */
  grown?: number;
}

export interface Leak {
  /** Relative to the working directory, or undefined where the worker couldn't read it. */
  file: string | undefined;
  retainer: string | undefined;
}

/** realmPool()'s end-of-run warning: the files, sorted, and how many there were. */
export function leakSummary(leaks: readonly Leak[], total = leaks.length, why = ""): string {
  const count =
    total === 1
      ? "1 finished test file's realm stayed"
      : `${total} finished test files' realms stayed`;
  const lines = leaks
    .slice(0, leakListed)
    .map(
      ({ file, retainer }) =>
        `\n  ${file ?? "a file whose path the worker couldn't read"}` +
        (retainer ? ` (likely held by ${retainer})` : "")
    );
  if (total > lines.length) lines.push(`\n  and ${total - lines.length} more`);
  // The retention diagnostic records process and fs references only, so it prints nothing for
  // a realm held elsewhere, as a pending AbortSignal.any() source held LobeChat's on 0.0.12
  // (released at teardown since 698bddd).
  const snapshot = leaks.some((leak) => !leak.retainer)
    ? `, which finds process and fs references only; where it prints nothing, take a heap ` +
      `snapshot (${snapshotDocs})`
    : "";
  return (
    `${count} in memory through ${leakFiles} later files and ${leakMajorGcs} major GCs, and ` +
    "their workers didn't free them." +
    why +
    " Each one keeps its module graph until the worker retires. To find what holds one, run that file with NATIVE_DOM_VITEST_RETENTION=1 " +
    `(${retentionDocs})${snapshot}:${lines.join("")}`
  );
}

/** The absolute path of the test file a vm-pool realm ran. */
export function realmFilePath(global: object): string | undefined {
  try {
    const file = (global as { __vitest_worker__?: { filepath?: unknown } }).__vitest_worker__
      ?.filepath;
    return typeof file === "string" ? file : undefined;
  } catch {
    return undefined;
  }
}

/** The test file a vm-pool realm ran, from Vitest's worker state in the realm. */
export function realmFile(global: object): string | undefined {
  try {
    const state = (
      global as { __vitest_worker__?: { filepath?: string; config?: { root?: string } } }
    ).__vitest_worker__;
    const file = state?.filepath;
    if (typeof file !== "string") return undefined;
    const root = state?.config?.root;
    return typeof root === "string" ? relative(root, file) : file;
  } catch {
    return undefined;
  }
}

// Major GC marking starts the worker keeps, at least leakMajorGcs.
const keptMarks = 8;

/**
 * The worker's leak check, on Node's GC observer. Under realmPool(), `send` reports to the
 * main process; otherwise the worker warns itself.
 */
export function nodeRealmLeaks(
  retainer?: RealmLeakHost["retainer"],
  send?: (message: LeakMessage) => void
): RealmLeaks | undefined {
  // Each major GC's marking start, oldest first. The observer delivers entries a task after
  // the GC, so a check can miss the latest GCs but never counts one marked before a teardown.
  // A count by delivery included the teardown's own full GC and GCs whose incremental marking
  // began before it, and warned for 6 of 120 releasable realms, all collected later.
  const marks: number[] = [];
  let marking: number | undefined;
  // The used heap when the last major GC's entry arrived, and that value at the last check that
  // found no reported realm alive: their difference is what the realms kept since then cost
  // (leakWarningHeap). Before the observer's first entry, the used heap stands in for both; it
  // is no lower than the live heap, so the growth errs low.
  const v8Stats = process.getBuiltinModule("node:v8") as typeof import("node:v8");
  let live = 0;
  let base = v8Stats.getHeapStatistics().used_heap_size;
  let perf: typeof import("node:perf_hooks");
  try {
    perf = process.getBuiltinModule("node:perf_hooks") as typeof import("node:perf_hooks");
    const { NODE_PERFORMANCE_GC_MAJOR: major, NODE_PERFORMANCE_GC_INCREMENTAL: incremental } =
      perf.constants;
    const observer = new perf.PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const kind = (entry as { detail?: { kind?: number } }).detail?.kind;
        if (kind === incremental) marking ??= entry.startTime;
        else if (kind === major) {
          live = v8Stats.getHeapStatistics().used_heap_size;
          marks.push(marking ?? entry.startTime);
          marking = undefined;
          if (marks.length > keptMarks) marks.shift();
        }
      }
    });
    observer.observe({ type: "gc" });
  } catch {
    return undefined;
  }
  const warnings = send ? undefined : new LeakWarnings(warnLeak);
  // vmThreads and vmForks hold the reports until the worker's retention passes leakWarningHeap
  // (or always with leaksEnv), then warn for those and the later ones. Vitest doesn't tell a
  // worker it is being replaced for memory, so the heap is the only trigger there. A realmPool()
  // worker sends the growth to the main process, which also knows the replacements.
  const pending = new Map<number, Leak>();
  let open = leaksOptIn();
  let alive = 0;
  const leaks = new RealmLeaks({
    now: () => perf.performance.now(),
    majorGcsSince(time) {
      let count = 0;
      for (let i = marks.length - 1; i >= 0 && marks[i]! > time; i--) count++;
      return count;
    },
    leaked(file, retainer, id) {
      alive++;
      if (send) return send({ id: `${process.pid}:${id}`, file, retainer });
      if (open) return warnings!.leaked(file, retainer);
      pending.set(id, { file, retainer });
    },
    collected: (id) => {
      alive--;
      if (send) send({ id: `${process.pid}:${id}`, collected: true });
      else pending.delete(id);
    },
    checked() {
      if (!alive) base = live || v8Stats.getHeapStatistics().used_heap_size;
      const grown = live - base;
      if (alive < leakWarningRealms) return;
      // realmPool()'s main process applies the thresholds: it also knows the replacements.
      if (send) return send({ id: `${process.pid}:grown`, grown });
      if (open || grown < leakWarningHeap) return;
      open = true;
      const why =
        ` A worker's heap grew ${Math.round(grown / 2 ** 20)} MB while it kept ${alive} ` +
        "finished realms.";
      let note = why;
      for (const leak of pending.values()) {
        warnings!.leaked(leak.file, leak.retainer, note);
        note = "";
      }
      pending.clear();
    },
    retainer
  });
  return leaks;
}

function warnLeak(message: string) {
  process.emitWarning(message, { code: realmLeakCode });
}
