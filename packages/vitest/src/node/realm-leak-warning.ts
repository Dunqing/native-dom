// Warns when a finished realm is still alive well after its teardown. Each live realm keeps
// its whole module graph (tens of MB on a large app), so a suite that leaks one per file
// slows down as every major GC marks more, and can run out of memory. The warning (a
// process warning, so --disable-warning=NATIVE_DOM_REALM_LEAK hides it) names the file and,
// when the leftover detector knows it, the likely retainer kind (realm-leftovers.ts);
// NATIVE_DOM_VITEST_RETENTION or a heap snapshot finds what holds it.

import { relative } from "node:path";
import { leftoverDocs } from "./realm-leftovers.js";

export interface RealmLeakHost {
  /** Major GCs seen so far in this worker. */
  majorGcs(): number;
  warn(message: string): void;
  /** What likely keeps a finished realm alive, such as "a process "exit" listener added by
   * signal-exit", when it's cheap to tell. */
  retainer?(global: object): string | undefined;
}

/** Files a realm has to be outlived by, and major GCs it has to survive, to count. */
export const leakFiles = 3;
export const leakMajorGcs = 2;
/** The code of the process warning, for `process.on("warning")` and --disable-warning. */
export const realmLeakCode = "NATIVE_DOM_REALM_LEAK";
/** Warnings per worker before the rest are only counted. */
export const leakWarnings = 3;

interface Finished {
  global: WeakRef<object>;
  file: string | undefined;
  files: number;
  gcs: number;
}

export class RealmLeakWarning {
  #host: RealmLeakHost;
  #finished: Finished[] = [];
  #files = 0;
  #warned = 0;
  #suppressed = 0;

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
        gcs: this.#host.majorGcs()
      });
    } catch {}
  }

  /** Reports each finished realm old enough to have been collected that is still alive. */
  check() {
    const gcs = this.#host.majorGcs();
    const kept: Finished[] = [];
    for (const realm of this.#finished) {
      if (this.#files - realm.files < leakFiles || gcs - realm.gcs < leakMajorGcs) {
        kept.push(realm);
        continue;
      }
      // Check once. A later collection may still reclaim the realm.
      const global = realm.global.deref();
      if (global !== undefined) this.#report(realm.file, global);
    }
    this.#finished = kept;
  }

  #report(file: string | undefined, global: object) {
    if (this.#warned >= leakWarnings) {
      this.#suppressed++;
      return;
    }
    this.#warned++;
    const name = file ? `${file}'s realm` : "A finished test file's realm";
    let retainer: string | undefined;
    try {
      retainer = this.#host.retainer?.(global);
    } catch {}
    const held = retainer
      ? ` It's likely held by ${retainer}; ${leftoverDocs} explains what to change.`
      : "";
    const more =
      this.#warned === leakWarnings
        ? " Further retained realms in this worker aren't reported."
        : "";
    this.#host.warn(
      `${name} is still in memory ${leakFiles}+ files and ${leakMajorGcs}+ major GCs after ` +
        "teardown." +
        held +
        " A later GC may reclaim it. If memory keeps growing, run with " +
        "NATIVE_DOM_VITEST_RETENTION=1 under realmPool() or take a heap snapshot to investigate." +
        more
    );
  }

  /** Reports still counted after the limit, for tests. */
  get suppressed() {
    return this.#suppressed;
  }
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

/** The worker's warning, on Node's GC observer. */
export function nodeRealmLeakWarning(
  retainer?: RealmLeakHost["retainer"]
): RealmLeakWarning | undefined {
  let major = 0;
  try {
    const perf = process.getBuiltinModule("node:perf_hooks") as typeof import("node:perf_hooks");
    const kind = perf.constants.NODE_PERFORMANCE_GC_MAJOR;
    const observer = new perf.PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if ((entry as { detail?: { kind?: number } }).detail?.kind === kind) major++;
      }
    });
    observer.observe({ type: "gc" });
  } catch {
    return undefined;
  }
  return new RealmLeakWarning({
    majorGcs: () => major,
    warn: (message) => process.emitWarning(message, { code: realmLeakCode }),
    retainer
  });
}
