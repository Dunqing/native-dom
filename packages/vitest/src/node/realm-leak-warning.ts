// Finds a finished realm that is still alive well after its teardown. Each live realm keeps
// its whole module graph (tens of MB on a large app), so a suite that leaks one per file
// slows down as every major GC marks more, and can run out of memory. Under realmPool() the
// workers report each such file to the main process, which prints one NATIVE_DOM_REALM_LEAK
// warning at the end of the run (realm-hints.ts); under vmThreads and vmForks each worker
// warns for at most three. A report names the likely retainer kind when the leftover detector
// knows it (realm-leftovers.ts); NATIVE_DOM_VITEST_RETENTION or a heap snapshot finds what
// holds the realm. docs/design/realm-mode.md "Leak warning" has the thresholds' measurements.

import { relative } from "node:path";
import { leftoverDocs } from "./realm-leftovers.js";

export interface RealmLeakHost {
  /** The GC observer's clock (`performance.now()`). */
  now(): number;
  /** Major GCs whose marking started after `time`. */
  majorGcsSince(time: number): number;
  /** A finished realm still alive at its check. `file` is what `released` got. */
  leaked(file: string | undefined, retainer: string | undefined): void;
  /** A realm `leaked` reported was collected after all. */
  collected?(file: string | undefined): void;
  /** What likely keeps a finished realm alive, such as "a process "exit" listener added by
   * signal-exit", when it's cheap to tell. */
  retainer?(global: object): string | undefined;
}

/** Files a realm has to be outlived by, and major GCs marked after its teardown it has to
 * survive, to count. A realm nothing holds survived up to two such GCs (V8 keeps a context's
 * maps for two mark-compacts, `--retain-maps-for-n-gc`), so three leave one GC of margin. */
export const leakFiles = 3;
export const leakMajorGcs = 3;
/** The code of the process warning, for `process.on("warning")` and --disable-warning. */
export const realmLeakCode = "NATIVE_DOM_REALM_LEAK";
/** Warnings per vmThreads or vmForks worker before the rest are only counted. */
export const leakWarnings = 3;
/** Files the end-of-run summary lists. */
export const leakListed = 10;
export const retentionDocs =
  "https://github.com/Dunqing/native-dom/blob/main/packages/vitest/README.md#finding-references-to-finished-realms";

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
  #reported: FinalizationRegistry<string | undefined> | undefined;

  constructor(host: RealmLeakHost) {
    this.#host = host;
  }

  /** After a realm's teardown: `global` is its global object, `file` its test file. */
  released(global: object, file: string | undefined) {
    try {
      this.#files++;
      this.check();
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
    if (host.collected) {
      this.#reported ??= new FinalizationRegistry((file) => {
        try {
          host.collected?.(file);
        } catch {}
      });
      this.#reported.register(global, file);
    }
    host.leaked(file, retainer);
  }
}

/** The per-worker warning of vmThreads and vmForks, which have no main-process hook. */
export class LeakWarnings {
  #warn: (message: string) => void;
  #warned = 0;
  #suppressed = 0;

  constructor(warn: (message: string) => void) {
    this.#warn = warn;
  }

  leaked(file: string | undefined, retainer: string | undefined) {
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
        ? " Further retained realms in this worker aren't reported."
        : "";
    this.#warn(
      `${name} is still in memory ${leakFiles}+ files and ${leakMajorGcs}+ major GCs after ` +
        "teardown." +
        held +
        " If memory keeps growing, run with NATIVE_DOM_VITEST_RETENTION=1 under realmPool() or " +
        "take a heap snapshot to investigate." +
        more
    );
  }

  /** Reports still counted after the limit, for tests. */
  get suppressed() {
    return this.#suppressed;
  }
}

export interface Leak {
  /** Relative to the working directory. */
  file: string;
  retainer: string | undefined;
}

/** realmPool()'s end-of-run warning: the files, sorted, and how many there were. */
export function leakSummary(leaks: readonly Leak[], total = leaks.length): string {
  const count =
    total === 1
      ? "1 finished test file's realm stayed"
      : `${total} finished test files' realms stayed`;
  const lines = leaks
    .slice(0, leakListed)
    .map(({ file, retainer }) => `\n  ${file}${retainer ? ` (likely held by ${retainer})` : ""}`);
  if (total > lines.length) lines.push(`\n  and ${total - lines.length} more`);
  return (
    `${count} in memory through ${leakFiles} later files and ${leakMajorGcs} major GCs, and ` +
    "their workers didn't free them. Each one keeps its module graph until the worker " +
    "retires. To find what holds one, run that file with NATIVE_DOM_VITEST_RETENTION=1 " +
    `(${retentionDocs}):${lines.join("")}`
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
  send?: (message: { file: string | undefined; retainer?: string; collected?: true }) => void
): RealmLeaks | undefined {
  // Each major GC's marking start, oldest first. The observer delivers entries a task after
  // the GC, so a check can miss the latest GCs but never counts one that started before a
  // teardown: the original count, by delivery, counted the teardown's own full GC and a GC
  // whose incremental marking began before the teardown, and so warned for realms the next
  // GC collected (6 warnings in 120 files of releasable realms, all collected later; t709).
  const marks: number[] = [];
  let marking: number | undefined;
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
  return new RealmLeaks({
    now: () => perf.performance.now(),
    majorGcsSince(time) {
      let count = 0;
      for (let i = marks.length - 1; i >= 0 && marks[i]! > time; i--) count++;
      return count;
    },
    leaked(file, retainer) {
      if (send) send({ file, retainer });
      else warnings!.leaked(file, retainer);
    },
    collected: send ? (file) => send({ file, collected: true }) : undefined,
    retainer
  });
}

function warnLeak(message: string) {
  process.emitWarning(message, { code: realmLeakCode });
}
