// Realm mode's memory hints to V8 (docs/design/realm-mode.md). A worker of Vitest's vm pools
// or of the managed pool runs one realm (a vm context) per test file and keeps going, so a
// finished file's realm is garbage that V8 must find: Node never tells V8 a vm context has
// gone, as Blink does when a frame goes, and V8 sizes its next collection from the heap left
// after the last one. These hints, sent at a realm's setup and teardown and from a GC
// observer, keep a worker's heap close to its live size. None is a V8 flag or a user option,
// and none can fail a test: each is skipped where the binding or the runtime lacks what it
// needs.
//
// 1. Teardown collection (managed forks): at a teardown, once the used heap is a margin over
//    the live heap, a synchronous, footprint-reducing full GC (v8CollectGarbage, public
//    N-API), below 256 MB of used heap; larger teardowns get the dispose notification (2).
//    The margin is 64 MB; a collection that frees no realm (the context count doesn't drop)
//    doubles it, up to three times in a row, and one that frees a realm resets it; a report
//    that only started marking (neither the count nor the used heap fell by 64 KB) counts as
//    neither. In a managed fork the incremental marking's steps run across the next file's
//    setup and free almost none of the finished realms; a full GC at the teardown frees them
//    before the next realm exists.
// 2. Dispose notification: at a large teardown, ContextDisposedNotification with the finished
//    realm's context entered (native-core's v8DisposeContext, as Blink does for a main
//    frame). V8 empties the context's retained-maps list, resets the old-generation limit and
//    wakes its memory reducer, so the next mark-compact comes soon and finds the realm dead.
// 3. Heap cap, the fallback where v8DisposeContext can't reach V8's API (Windows, or a Node
//    whose V8 lacks the symbols): at a large teardown, once the used heap is 1.25 times the
//    live heap, V8's regular incremental marking starts (v8StartMarking, public N-API).
// 4. Small-heap marking: below 256 MB, once the used heap is 48 MB over the live heap,
//    starts the same marking. Hints 2-4 are a vm pool's, and a managed fork's where the
//    binding lacks v8CollectGarbage (an older native-core); a managed fork with it also gets
//    2 and 3 at large teardowns.
// 5. Early marking: from the worker's first realm on, a GC observer starts the marking once
//    the used heap is 1.5 times the live heap and above 128 MB, inside a long file. Vitest's
//    vm pools only: a managed fork leaves it out, since it slowed a suite with one huge file
//    and saved nothing on the others.
// 6. Pool release: V8 keeps the pages a mark-compact frees resident in its page pool until a
//    memory-reducing GC; at a teardown, once the committed heap is 64 MB under its
//    high-water, moderate memory pressure (native-core's v8MemoryPressure) releases them.
//
// "Live heap": the used heap when the last major GC's observer entry arrived.

/**
 * The internal environment option nativeDom() sets on a Vitest vm-pool project whose user set
 * `vmMemoryLimit`. Such a worker runs none of these hints (docs/design/realm-mode.md, "The
 * memory hints").
 */
export const vmMemoryLimitOption = "@native-dom/vitest/vmMemoryLimit";

/** Whether a vm-pool worker's environment options (setupVM's argument) carry that option. */
export function userMemoryLimit(options: unknown): boolean {
  return (options as Record<string, unknown> | null | undefined)?.[vmMemoryLimitOption] === true;
}

/** The native-core functions these hints use; each may be missing. */
export interface RealmGcBinding {
  /** ContextDisposedNotification for `object`'s creation context; false: V8's API not found. */
  v8DisposeContext?: (object: object, dependant?: boolean) => boolean;
  /** Starts V8's incremental marking through an external-memory report of this many MB. */
  v8StartMarking?: (megabytes: number) => void;
  /** Runs a synchronous full GC through an external-memory report of this many MB. */
  v8CollectGarbage?: (megabytes: number) => void;
  /** Moderate MemoryPressureNotification; false: V8's API not found. */
  v8MemoryPressure?: () => boolean;
}

/** The heap statistics the hints read (a subset of `v8.getHeapStatistics()`). */
export interface RealmGcHeap {
  used_heap_size: number;
  total_heap_size: number;
  heap_size_limit: number;
  external_memory: number;
  /** Contexts V8 holds, the main one and every realm not yet collected. */
  number_of_native_contexts: number;
}

export interface RealmGcHost {
  /** The binding, loaded on first use; null when it can't be loaded. */
  binding(): RealmGcBinding | null;
  heap(): RealmGcHeap;
  /** Calls `onGc` after GCs, with whether one of them was a major GC. */
  observeGc(onGc: (major: boolean) => void): void;
}

const MB = 1024 * 1024;
/**
 * Above this used heap a vm pool's teardown sends the dispose notification (or the cap); a
 * managed fork collects at any heap size instead.
 */
export const releaseHeapBytes = 256 * MB;
/** The notification waits for this much growth over the live heap. */
export const releaseMarginBytes = 32 * MB;
/** The fallback cap: marking once the used heap is this times the live heap. */
export const capFactor = 1.25;
/** Below releaseHeapBytes: marking once the used heap is this much over the live heap. */
export const markMarginBytes = 48 * MB;
/**
 * A managed fork collects at a teardown once the used heap is this much over the live heap ...
 *
 * Reason: a managed fork's incremental marking ran across the next file's setup and freed almost
 * none of the finished realms (7 of 9 markings freed 0 contexts in a traced Umbraco.UI run); a
 * synchronous full GC at the teardown frees them (V8 14.6 `Heap::HandleExternalMemoryInterrupt`
 * and `external_memory_hard_limit`, src/heap/heap.cc). Measurement (6e686c6): at 12 and 4
 * workers, peak tree RSS fell 14.9%/17.7% and 29.9%/33.8% on Umbraco.UI/VueUse, for +3.0%/-0.1%
 * and +1.7%/+0.7% wall; 48 MB ran up to 18 times a run and 80 or 96 MB gave up part of the saving.
 * A collection that frees no realm doubles the margin (React Query: graceful-fs chains keep
 * every realm alive).
 *
 * Teardowns with releaseHeapBytes or more of used heap don't collect. A full GC's pause grows
 * with the live heap it marks, and on Linux V8's parallel marking helpers likely found no idle
 * core with 4 workers on 4 CPUs (unverified). Measurement (t702, research 7b1eb7b on
 * wip/perf-2-t702; 4-CPU Linux, Node 26.15.0, Element Web at 4 workers, 5 rounds): 195
 * large-teardown collections a run paused a median of 190 ms (max 434 ms, 39.7 s in all),
 * against 23-41 ms on an M4 Max; leaving them to the dispose notification changed wall by
 * -12.4% [-16.7, -1.8] and -7.5% [-12.3, -4.1] and CPU by -13.7% and -7.8% (vs the build and an
 * A/A copy), faster in 10/10 pairings, with peak PSS -1.4% [-9.8, +1.2] and +0.1%. On macOS it
 * gives up Element Web 12-worker peak RSS -2.4% (for +2.2% wall) and Directus 4-worker -7.6%.
 * Details: docs/design/realm-mode.md, "Effect of the hints".
 */
export const collectMarginBytes = 64 * MB;
/** A collection that frees no realm doubles that margin, up to this many times in a row. */
export const collectBackoffLimit = 3;
/**
 * A collection report that lowers the used heap by this much ran a full GC.
 *
 * Reason: starting a marking lowers the used heap too, by up to 984 bytes (155 of 200 starts
 * on Node 22.23.5, 21 of 200 on 24.22.3, 128 of 200 on 26.15.0), while 1,200 full GCs through
 * the report freed 475 KB or more each (Node 22.23.5, 24.22.3 and 26.15.0, Linux x64, t732).
 */
export const collectFreedBytes = 64 * 1024;
/** The early marking: once the used heap is this times the live heap ... */
export const earlyFactor = 1.5;
/** ... and above this. */
export const earlyFloorBytes = 128 * MB;
/** The pool release: once the committed heap is this much under its high-water. */
export const poolReleaseBytes = 64 * MB;
const markReportMegabytes = 128;
// A report past V8's external-memory hard limit (the external memory low since the last GC
// plus half the old generation's limit, which is at most the heap limit) runs a full GC
// synchronously, reducing the heap's footprint, instead of starting incremental marking. Half
// the heap limit plus this slack passes that limit while the external memory low is under the
// slack plus half the gap between the heap limit and the old generation's limit; past that,
// the report only starts incremental marking.
const collectReportSlackMegabytes = 256;
// Marking reports stay under V8's external-memory hard limit, as one past it runs a full GC at
// once. They are made only with a heap limit of at least 1 GiB (default worker limits are
// several GB; smaller ones weren't measured) and the external memory plus three marking reports
// under half the heap limit. The collection reports past the limit on purpose.
const markMinLimitBytes = 1024 * MB;

// The check for marking reports. A managed fork's collection reports past the hard limit on
// purpose, so it needs no such check.
function canReport(heap: RealmGcHeap): boolean {
  return (
    heap.heap_size_limit >= markMinLimitBytes &&
    heap.external_memory + 3 * markReportMegabytes * MB <= heap.heap_size_limit / 2
  );
}

/** One worker's hints. Every method swallows errors: a hint never fails a test. */
export class RealmGc {
  private readonly host: RealmGcHost;
  private loaded: RealmGcBinding | null | undefined;
  private observing = false;
  // Teardown state, from the worker's first teardown that needed the live heap.
  private teardownObserving = false;
  private releaseLive = 0;
  // The used heap when the small-heap marking or a managed fork's collection last ran (or at the
  // first teardown), until the next major GC, so the teardowns while it takes effect don't run
  // again.
  private markPending = 0;
  private markStarted = false;
  // Whether the small-heap marking, or a managed fork's collection report that may only have
  // started marking, started a marking no major GC has ended yet.
  private markRequested = false;
  // The used heap when the cap last started marking, until the next major GC.
  private capPending = 0;
  // Early marking state.
  private earlyLive = 0;
  private earlyPending = false;
  // Set once the worker has seen the user's vmMemoryLimit (stop()).
  private stopped = false;
  // Pool release state.
  private committedHigh = 0;
  // The managed fork's collections in a row that freed no realm.
  private fruitless = 0;
  // Whether the early marking runs (not in a managed fork). The same fork flag selects the
  // synchronous teardown collection in place of the incremental marking.
  private readonly earlyMarking: boolean;

  constructor(host: RealmGcHost, earlyMarking = true) {
    this.host = host;
    this.earlyMarking = earlyMarking;
  }

  private binding(): RealmGcBinding | null {
    if (this.loaded === undefined) this.loaded = this.host.binding();
    return this.loaded;
  }

  private observe(): void {
    if (this.observing) return;
    this.observing = true;
    this.host.observeGc((major) => this.onGc(major));
  }

  /** Ends the hints for the worker's life, early marking included: see vmMemoryLimitOption. */
  stop(): void {
    this.stopped = true;
  }

  private onGc(major: boolean): void {
    if (this.stopped) return;
    try {
      // Without the early marking only a major GC matters, so a scavenge reads no statistics.
      if (!major && !this.earlyMarking) return;
      const heap = this.host.heap();
      if (major) {
        this.earlyLive = heap.used_heap_size;
        this.earlyPending = false;
        if (this.teardownObserving) {
          this.releaseLive = heap.used_heap_size;
          this.markPending = 0;
          this.markRequested = false;
          this.capPending = 0;
        }
        return;
      }
      const used = heap.used_heap_size;
      const start = this.binding()?.v8StartMarking;
      if (
        !start ||
        this.earlyPending ||
        !this.earlyLive ||
        used < earlyFloorBytes ||
        used < earlyFactor * this.earlyLive ||
        !canReport(heap)
      )
        return;
      start(markReportMegabytes);
      this.earlyPending = true;
    } catch {
      // A hint: never fail a test over it.
    }
  }

  /** At a realm's setup: starts the early marking's observer once. */
  setup(): void {
    try {
      if (!this.earlyMarking || this.observing) return;
      if (!this.binding()?.v8StartMarking) return;
      this.observe();
    } catch {
      // A hint.
    }
  }

  /** After a realm's teardown; `global` is the finished realm's global object. */
  teardown(global: object): void {
    try {
      this.release(global);
    } catch {
      // A hint.
    }
    try {
      this.releasePool();
    } catch {
      // A hint.
    }
  }

  private watchTeardowns(): void {
    this.teardownObserving = true;
    this.observe();
  }

  private release(global: object): void {
    const heap = this.host.heap();
    const used = heap.used_heap_size;
    const collect = this.earlyMarking ? undefined : this.binding()?.v8CollectGarbage;
    // Under releaseHeapBytes only: see collectMarginBytes for the measurement.
    if (collect && used < releaseHeapBytes) {
      this.collect(collect, heap);
      return;
    }
    if (used < releaseHeapBytes) {
      const binding = this.binding();
      if (!binding?.v8StartMarking) return;
      this.watchTeardowns();
      if (!this.markStarted) {
        // The worker's first teardown: no live heap measured yet, so start from this one.
        this.markStarted = true;
        this.markPending = used;
        return;
      }
      if (!canReport(heap)) return;
      if (used < Math.max(this.releaseLive, this.markPending) + markMarginBytes) return;
      binding.v8StartMarking(markReportMegabytes);
      this.markPending = used;
      this.markRequested = true;
      return;
    }
    if (!this.markStarted && (collect || this.binding()?.v8StartMarking)) {
      // The worker's first teardown, but too large for the small-heap hints: it still sets the
      // baseline, or the next small teardown would take a first-teardown branch and skip its
      // collection (managed fork) or its marking.
      this.markStarted = true;
      this.markPending = used;
    }
    if (used < this.releaseLive + releaseMarginBytes) return;
    const binding = this.binding();
    if (!binding) return;
    // Before the call, so the margin over the live heap also limits the calls where the
    // binding can't reach V8's API.
    this.watchTeardowns();
    // false (or a throw): V8's API isn't reachable, so the cap stands in. Asked again at the
    // next large teardown: one odd global can't turn the notification off for the worker.
    let notified = false;
    if (binding.v8DisposeContext) {
      try {
        notified = binding.v8DisposeContext(global, false);
      } catch {
        // As false.
      }
    }
    if (!notified) this.cap(binding, heap);
  }

  // A managed fork's small-heap teardown: one synchronous full GC once the used heap is a margin
  // over the live heap.
  private collect(collect: (megabytes: number) => void, heap: RealmGcHeap): void {
    const used = heap.used_heap_size;
    this.watchTeardowns();
    if (!this.markStarted) {
      // The worker's first teardown: no live heap measured yet, and no finished realm to free.
      this.markStarted = true;
      this.markPending = used;
      return;
    }
    const live = Math.max(this.releaseLive, this.markPending);
    const margin = collectMarginBytes * 2 ** this.fruitless;
    if (used < live + margin) return;
    // The report passes V8's hard limit on purpose, so canReport doesn't apply.
    collect(Math.ceil(heap.heap_size_limit / (2 * MB)) + collectReportSlackMegabytes);
    this.markPending = used;
    const after = this.host.heap();
    // The finished realm's global is still the caller's, so a GC that frees a dead realm
    // lowers the count. One that doesn't suggests the suite keeps its realms alive.
    const freed = after.number_of_native_contexts < heap.number_of_native_contexts;
    // A full GC ran if the count dropped, if the report passed V8's hard limit for certain
    // (external memory under collectReportSlackMegabytes), or if the used heap fell by
    // collectFreedBytes. With the external memory past the slack the report may have stayed
    // under the hard limit (V8 14.6 Heap::HandleExternalMemoryInterrupt, src/heap/heap.cc:
    // under it, the report only starts incremental marking), which frees no object. Without the
    // used-heap check, a fork that keeps its realms alive and holds 256 MB or more of external
    // memory ran a synchronous full GC every 64 MB for the rest of its run (t704's review of
    // 11178ec).
    const fullGc =
      freed ||
      (heap.external_memory ?? 0) < collectReportSlackMegabytes * MB ||
      heap.used_heap_size - after.used_heap_size >= collectFreedBytes;
    if (fullGc) {
      // The GC already reduced the footprint and released the pages its pool held, so restart
      // the pool-release high-water from the heap it left, or releasePool would send memory
      // pressure for the same drop: a second full GC that releases nothing.
      this.committedHigh = after.total_heap_size;
      this.fruitless = freed ? 0 : Math.min(this.fruitless + 1, collectBackoffLimit);
    } else {
      // No full GC showed in the report: a marking started, or a full GC found every realm live
      // and freed under collectFreedBytes. Counting it as fruitless widened the margin on a
      // guess, so it counts as neither, and the pool release waits for the marking's major GC,
      // as V8 ignores memory pressure while it marks. Not timed: under 256 MB of external
      // memory nothing changes.
      this.markRequested = true;
      // A committed heap that shrank without a used-heap drop doesn't count as a full GC: the
      // sweep a marking start finishes may release empty pages (0 of the 600 starts measured
      // for collectFreedBytes shrank it). The high-water restarts there, or that drop would
      // send memory pressure after the marking.
      if (after.total_heap_size < heap.total_heap_size) this.committedHigh = after.total_heap_size;
    }
  }

  private cap(binding: RealmGcBinding, heap: RealmGcHeap): void {
    if (!binding.v8StartMarking || this.capPending) return;
    const used = heap.used_heap_size;
    if (used < capFactor * this.releaseLive || !canReport(heap)) return;
    binding.v8StartMarking(markReportMegabytes);
    this.capPending = used;
  }

  private releasePool(): void {
    const total = this.host.heap().total_heap_size;
    if (total > this.committedHigh) this.committedHigh = total;
    // V8 ignores the hint while it marks, so not while one of these markings is pending: the
    // high-water is kept and a later teardown asks again.
    if (
      this.committedHigh - total < poolReleaseBytes ||
      this.earlyPending ||
      this.markRequested ||
      this.capPending
    )
      return;
    if (!this.binding()?.v8MemoryPressure?.()) return;
    this.committedHigh = total;
  }
}

/**
 * The worker's hints, on Node's heap statistics and GC observer and native-core's binding.
 * A managed fork passes false for `earlyMarking` and collects synchronously at teardowns.
 */
export function nodeRealmGc(earlyMarking = true): RealmGc {
  const v8 = process.getBuiltinModule("node:v8") as typeof import("node:v8");
  const host: RealmGcHost = {
    binding: loadNativeCoreGc,
    heap: () => v8.getHeapStatistics(),
    observeGc(onGc) {
      const perf = process.getBuiltinModule("node:perf_hooks") as typeof import("node:perf_hooks");
      const major = perf.constants.NODE_PERFORMANCE_GC_MAJOR;
      new perf.PerformanceObserver((list) => {
        onGc(
          list
            .getEntries()
            .some((entry) => (entry as { detail?: { kind?: number } }).detail?.kind === major)
        );
      }).observe({ type: "gc" });
    }
  };
  return new RealmGc(host, earlyMarking);
}

function loadNativeCoreGc(): RealmGcBinding | null {
  try {
    const { createRequire } = process.getBuiltinModule(
      "node:module"
    ) as typeof import("node:module");
    // native-core is the runtime's dependency, not this package's.
    const runtimeRequire = createRequire(
      createRequire(import.meta.url).resolve("@native-dom/runtime")
    );
    const binding = runtimeRequire("@native-dom/native-core") as RealmGcBinding;
    return binding.v8DisposeContext || binding.v8StartMarking || binding.v8CollectGarbage
      ? binding
      : null;
  } catch {
    return null;
  }
}
