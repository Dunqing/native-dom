import { createRequire } from "node:module";
import v8 from "node:v8";
import vm from "node:vm";
import { describe, expect, it } from "vite-plus/test";
import {
  RealmGc,
  capFactor,
  collectFreedBytes,
  collectMarginBytes,
  earlyFactor,
  earlyFloorBytes,
  markMarginBytes,
  nodeRealmGc,
  poolReleaseBytes,
  releaseHeapBytes,
  releaseMarginBytes,
  type RealmGcBinding,
  type RealmGcHeap
} from "./realm-gc.js";

const MB = 1024 * 1024;

// A worker whose heap the test sets, and a binding that records the hints.
function worker(binding: RealmGcBinding | null = fullBinding(), earlyMarking = true) {
  const heap: RealmGcHeap = {
    used_heap_size: 0,
    total_heap_size: 0,
    heap_size_limit: 4096 * MB,
    external_memory: 0,
    number_of_native_contexts: 2
  };
  let onGc: ((major: boolean) => void) | undefined;
  const gc = new RealmGc(
    {
      binding: () => binding,
      heap: () => ({ ...heap }),
      observeGc(callback) {
        expect(onGc).toBeUndefined();
        onGc = callback;
      }
    },
    earlyMarking
  );
  return {
    gc,
    heap,
    /** A GC the observer reports at the current heap. */
    collect(major: boolean) {
      onGc?.(major);
    },
    get observing() {
      return onGc !== undefined;
    }
  };
}

function fullBinding(disposeFound = true) {
  const calls: string[] = [];
  const binding = {
    calls,
    v8DisposeContext(object: object, dependant?: boolean) {
      calls.push(`dispose:${typeof object}:${dependant}`);
      return disposeFound;
    },
    v8StartMarking(megabytes: number) {
      calls.push(`mark:${megabytes}`);
    },
    v8CollectGarbage(megabytes: number) {
      calls.push(`collect:${megabytes}`);
    },
    v8MemoryPressure() {
      calls.push("pressure");
      return disposeFound;
    }
  };
  return binding;
}

const realmGlobal = {};

describe("realm mode's GC hints", () => {
  it("sends the dispose notification at a large teardown, once per margin of growth", () => {
    const binding = fullBinding();
    const w = worker(binding);
    w.gc.setup();
    w.heap.used_heap_size = releaseHeapBytes + 10 * MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["dispose:object:false"]);

    // The major GC it brings sets the live heap; under the margin over it, nothing more.
    w.collect(true);
    w.heap.used_heap_size += releaseMarginBytes - MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toHaveLength(1);
    w.heap.used_heap_size += 2 * MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["dispose:object:false", "dispose:object:false"]);
  });

  it("falls back to the heap cap where V8's dispose API isn't found", () => {
    const binding = fullBinding(false);
    const w = worker(binding);
    w.heap.used_heap_size = 400 * MB;
    // No live heap measured yet: the cap's factor over 0 passes, so marking starts.
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["dispose:object:false", "mark:128"]);
    // Pending until the next major GC.
    w.heap.used_heap_size = 500 * MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls.filter((call) => call.startsWith("mark"))).toHaveLength(1);

    w.collect(true); // live: 500 MB
    binding.calls.length = 0;
    w.heap.used_heap_size = 500 * MB * capFactor - MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["dispose:object:false"]);
    w.heap.used_heap_size = 500 * MB * capFactor + MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["dispose:object:false", "dispose:object:false", "mark:128"]);
  });

  it("falls back to the cap when the binding has no dispose function or it throws", () => {
    for (const v8DisposeContext of [
      undefined,
      () => {
        throw new Error("no symbol");
      }
    ]) {
      const calls: string[] = [];
      const w = worker({
        v8DisposeContext,
        v8StartMarking: (megabytes) => calls.push(`mark:${megabytes}`)
      });
      w.heap.used_heap_size = 400 * MB;
      w.gc.teardown(realmGlobal);
      expect(calls).toEqual(["mark:128"]);
    }
  });

  it("starts marking on a small heap once it is a margin over the live heap", () => {
    const binding = fullBinding();
    const w = worker(binding);
    w.heap.used_heap_size = 100 * MB;
    // The first teardown only records the baseline.
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual([]);
    w.heap.used_heap_size = 100 * MB + markMarginBytes - MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual([]);
    w.heap.used_heap_size = 100 * MB + markMarginBytes + MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["mark:128"]);
    // Not again while that marking is pending.
    w.heap.used_heap_size += markMarginBytes - MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["mark:128"]);
  });

  it("doesn't report external memory near V8's hard limit or under a small heap limit", () => {
    for (const heap of [
      { heap_size_limit: 512 * MB, external_memory: 0 },
      { heap_size_limit: 2048 * MB, external_memory: 700 * MB }
    ]) {
      const binding = fullBinding(false);
      const w = worker(binding);
      Object.assign(w.heap, heap);
      w.heap.used_heap_size = 100 * MB;
      w.gc.teardown(realmGlobal);
      w.heap.used_heap_size = 200 * MB;
      w.gc.teardown(realmGlobal);
      w.heap.used_heap_size = 400 * MB;
      w.gc.teardown(realmGlobal);
      expect(binding.calls.filter((call) => call.startsWith("mark"))).toEqual([]);
    }
  });

  it("collects in a managed fork even where a marking report wouldn't be made", () => {
    const binding = fullBinding();
    const w = worker(binding, false);
    w.heap.heap_size_limit = 512 * MB;
    w.heap.used_heap_size = 100 * MB;
    w.gc.teardown(realmGlobal);
    w.heap.used_heap_size = 100 * MB + collectMarginBytes + MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["collect:512"]);
  });

  it("starts marking early from the GC observer once the heap is 1.5x the live heap", () => {
    const binding = fullBinding();
    const w = worker(binding);
    w.gc.setup();
    expect(w.observing).toBe(true);
    // No live heap yet.
    w.heap.used_heap_size = 500 * MB;
    w.collect(false);
    expect(binding.calls).toEqual([]);
    w.heap.used_heap_size = 200 * MB;
    w.collect(true);
    w.heap.used_heap_size = 200 * MB * earlyFactor - MB;
    w.collect(false);
    expect(binding.calls).toEqual([]);
    w.heap.used_heap_size = 200 * MB * earlyFactor + MB;
    w.collect(false);
    w.collect(false);
    expect(binding.calls).toEqual(["mark:128"]);
    // Below the floor, the factor alone doesn't start it.
    w.heap.used_heap_size = 50 * MB;
    w.collect(true);
    w.heap.used_heap_size = earlyFloorBytes - MB;
    w.collect(false);
    expect(binding.calls).toEqual(["mark:128"]);
  });

  it("starts no early marking once stopped, though its observer keeps running", () => {
    const binding = fullBinding();
    const w = worker(binding);
    w.gc.setup();
    w.heap.used_heap_size = 200 * MB;
    w.collect(true);
    w.gc.stop();
    w.heap.used_heap_size = 200 * MB * earlyFactor + MB;
    w.collect(false);
    expect(binding.calls).toEqual([]);
  });

  it("leaves out the early marking for a managed fork and collects synchronously on a small heap", () => {
    const binding = fullBinding();
    const w = worker(binding, false);
    // Only the early marking needs the observer before a teardown.
    w.gc.setup();
    expect(w.observing).toBe(false);
    w.heap.used_heap_size = 100 * MB;
    w.gc.teardown(realmGlobal);
    expect(w.observing).toBe(true);
    w.collect(true);
    // Past 1.5x the live heap and the floor, where the early marking would start.
    w.heap.used_heap_size = 100 * MB * earlyFactor + MB;
    expect(w.heap.used_heap_size).toBeGreaterThan(earlyFloorBytes);
    w.collect(false);
    expect(binding.calls).toEqual([]);
    // Under the collection margin over the live heap, nothing runs.
    w.heap.used_heap_size = 100 * MB + collectMarginBytes - MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual([]);
    // Over it, the teardown collects synchronously, reporting over half the heap limit.
    w.heap.used_heap_size = 100 * MB + collectMarginBytes + MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["collect:2304"]);
  });

  it("leaves a managed fork's large teardowns to the dispose notification", () => {
    const binding = fullBinding();
    const w = worker(binding, false);
    // No live heap measured yet: the margin over 0 passes.
    w.heap.used_heap_size = 400 * MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["dispose:object:false"]);
    w.collect(true); // live: 400 MB
    w.heap.used_heap_size = 400 * MB + releaseMarginBytes - MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toHaveLength(1);
    // Past the collection margin too, but 256 MB or more: no full collection.
    w.heap.used_heap_size = 400 * MB + collectMarginBytes + MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["dispose:object:false", "dispose:object:false"]);
  });

  it("starts a managed fork's collections after a large first teardown", () => {
    const binding = fullBinding();
    const w = worker(binding, false);
    w.heap.used_heap_size = 1300 * MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["dispose:object:false"]);
    w.heap.used_heap_size = 100 * MB;
    w.collect(true); // live: 100 MB
    // The first teardown counted as the baseline, so the next small one past the margin collects.
    w.heap.used_heap_size = 180 * MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["dispose:object:false", "collect:2304"]);
  });

  it("starts the small-heap marking after a large first teardown", () => {
    const binding = fullBinding();
    const w = worker(binding);
    w.heap.used_heap_size = 1300 * MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["dispose:object:false"]);
    w.heap.used_heap_size = 100 * MB;
    w.collect(true); // live: 100 MB
    w.heap.used_heap_size = 100 * MB + markMarginBytes + MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["dispose:object:false", "mark:128"]);
  });

  it("widens the collection margin after one that frees no realm, and resets after one that does", () => {
    const calls: string[] = [];
    let freed = 0;
    let w!: ReturnType<typeof worker>;
    w = worker(
      {
        v8CollectGarbage(megabytes: number) {
          calls.push(`collect:${megabytes}`);
          w.heap.used_heap_size = 20 * MB;
          w.heap.total_heap_size = 40 * MB;
          w.heap.number_of_native_contexts -= freed;
        }
      },
      false
    );
    const teardownAt = (usedMB: number) => {
      const before = calls.length;
      w.heap.used_heap_size = usedMB * MB;
      w.gc.teardown(realmGlobal);
      // The GC observer reports the collection's major GC at the heap it left.
      if (calls.length !== before) w.collect(true);
    };
    teardownAt(20); // the first teardown records the baseline
    w.heap.number_of_native_contexts = 4;
    // Freed nothing (the finished realm is still the caller's): the margin doubles from 64 MB
    // to 128.
    teardownAt(20 + 64 - 1);
    expect(calls).toHaveLength(0);
    teardownAt(20 + 64 + 1);
    expect(calls).toHaveLength(1);
    teardownAt(20 + 128 - 1);
    expect(calls).toHaveLength(1);
    // One that frees a realm resets the margin to 64 MB.
    freed = 1;
    teardownAt(20 + 128 + 1);
    expect(calls).toHaveLength(2);
    freed = 0;
    teardownAt(20 + 64 + 1);
    expect(calls).toHaveLength(3);
    teardownAt(20 + 128 + 1);
    expect(calls).toHaveLength(4);
    // Two in a row that free nothing make it 256 MB, which no teardown under 256 MB reaches.
    teardownAt(releaseHeapBytes / MB - 1);
    expect(calls).toHaveLength(4);
  });

  it("counts a collection report that may only have started marking as neither", () => {
    const calls: string[] = [];
    let freed = 0;
    // The committed heap (MB) a report leaves, when it shrinks it.
    let shrinkTo: number | undefined;
    let w!: ReturnType<typeof worker>;
    w = worker(
      {
        v8CollectGarbage(megabytes: number) {
          calls.push(`collect:${megabytes}`);
          w.heap.number_of_native_contexts -= freed;
          // Starting a marking lowers the used heap a little (up to 984 bytes measured).
          w.heap.used_heap_size -= collectFreedBytes - 1;
          if (shrinkTo !== undefined) w.heap.total_heap_size = shrinkTo * MB;
        },
        v8MemoryPressure() {
          calls.push("pressure");
          return true;
        }
      },
      false
    );
    const teardownAt = (usedMB: number, totalMB: number) => {
      w.heap.used_heap_size = usedMB * MB;
      w.heap.total_heap_size = totalMB * MB;
      w.gc.teardown(realmGlobal);
    };
    teardownAt(100, 900); // the baseline
    // External memory past the report's slack: the report may only start incremental marking.
    // Three reports that free nothing leave the margin at 64 MB, and the pool release waits
    // for the marking's major GC, though the committed heap is 100 MB under its high-water.
    w.heap.external_memory = 300 * MB;
    for (let i = 1; i <= 3; i++) {
      teardownAt(100 + 64 + 1, 800);
      expect(calls).toEqual(Array(i).fill("collect:2304"));
      w.heap.used_heap_size = 100 * MB;
      w.collect(true);
    }
    teardownAt(100, 800);
    expect(calls.at(-1)).toBe("pressure");
    // A report whose committed heap shrank released pages: the high-water restarts there, so
    // no pressure follows the marking's major GC. With the used heap unchanged it still counts
    // as neither.
    shrinkTo = 700;
    teardownAt(100 + 64 + 1, 800);
    shrinkTo = undefined;
    w.heap.used_heap_size = 100 * MB;
    w.collect(true);
    teardownAt(100, 700);
    expect(calls.at(-1)).toBe("collect:2304");
    // A count that drops shows a full GC ran, even past the slack: the pool release doesn't
    // wait for a major GC.
    freed = 1;
    teardownAt(100 + 64 + 1, 700);
    expect(calls.at(-1)).toBe("collect:2304");
    teardownAt(100, 700 - poolReleaseBytes);
    expect(calls.at(-1)).toBe("pressure");
    // Under the slack a report runs a full GC for certain, so one that frees nothing widens
    // the margin to 128 MB.
    freed = 0;
    w.heap.external_memory = 0;
    w.heap.used_heap_size = 100 * MB;
    w.collect(true);
    teardownAt(100 + 64 + 1, 636);
    const collections = calls.filter((call) => call.startsWith("collect")).length;
    w.heap.used_heap_size = 100 * MB;
    w.collect(true);
    teardownAt(100 + 64 + 1, 636);
    expect(calls.filter((call) => call.startsWith("collect"))).toHaveLength(collections);
    teardownAt(100 + 128 + 1, 636);
    expect(calls.filter((call) => call.startsWith("collect"))).toHaveLength(collections + 1);
  });

  it("backs off when full GCs past the slack free garbage but no realm", () => {
    // A suite that keeps every realm alive and holds 300 MB of external memory: each file adds
    // 65 MB of used heap, which a full GC frees but for 1 MB, and no context. On 11178ec this
    // ran a full GC at every teardown, and memory pressure after the first one.
    const calls: string[] = [];
    let files = 0;
    let w!: ReturnType<typeof worker>;
    w = worker(
      {
        v8CollectGarbage(megabytes: number) {
          calls.push(`collect:${megabytes}`);
          w.heap.used_heap_size = (20 + files) * MB;
        },
        v8MemoryPressure() {
          calls.push("pressure");
          return true;
        }
      },
      false
    );
    w.heap.external_memory = 300 * MB;
    w.heap.used_heap_size = 20 * MB;
    w.heap.total_heap_size = 900 * MB;
    w.gc.teardown(realmGlobal); // the baseline, with a 900 MB committed high-water
    // The committed heap stays 100 MB under the high-water: the full GCs leave it as it is.
    w.heap.total_heap_size = 800 * MB;
    const steps = 100;
    for (let i = 0; i < steps; i++) {
      files++;
      w.heap.number_of_native_contexts++;
      w.heap.used_heap_size += collectMarginBytes + MB;
      // Under 256 MB, as only small teardowns collect: the suite's GCs clear what is left.
      if (w.heap.used_heap_size >= releaseHeapBytes) w.heap.used_heap_size = (20 + files) * MB;
      const before = calls.length;
      w.gc.teardown(realmGlobal);
      if (calls.length !== before) w.collect(true);
    }
    // The margin doubles to 128 MB after file 1 and to 256 MB after file 3, which no teardown
    // under 256 MB reaches: 2 collections, against 100 before.
    expect(calls.filter((call) => call.startsWith("collect"))).toHaveLength(2);
    // Each GC restarted the high-water at the committed heap it left, so no memory pressure.
    expect(calls).not.toContain("pressure");
  });

  it("restarts the pool high-water from the heap a managed fork's collection left", () => {
    const calls: string[] = [];
    let w!: ReturnType<typeof worker>;
    w = worker(
      {
        v8StartMarking: (megabytes) => calls.push(`mark:${megabytes}`),
        v8CollectGarbage(megabytes) {
          calls.push(`collect:${megabytes}`);
          w.heap.used_heap_size = 40 * MB;
          w.heap.total_heap_size = 80 * MB;
          w.heap.number_of_native_contexts--;
        },
        v8MemoryPressure() {
          calls.push("pressure");
          return true;
        }
      },
      false
    );
    w.heap.used_heap_size = 100 * MB;
    w.heap.total_heap_size = 900 * MB;
    w.gc.teardown(realmGlobal);
    expect(calls).toEqual([]);
    // Well under the 900 MB high-water, but the full GC's footprint reduction replaces the
    // pool release that drop would have asked for.
    w.heap.used_heap_size = 100 * MB + collectMarginBytes + MB;
    w.heap.total_heap_size = 800 * MB;
    w.gc.teardown(realmGlobal);
    expect(calls).toEqual(["collect:2304"]);
    // The collection's observer entry sets the live heap; the next margin over it collects.
    w.collect(true);
    w.heap.used_heap_size = 40 * MB + collectMarginBytes - MB;
    w.gc.teardown(realmGlobal);
    expect(calls).toEqual(["collect:2304"]);
    w.heap.used_heap_size = 40 * MB + collectMarginBytes + MB;
    w.gc.teardown(realmGlobal);
    expect(calls).toEqual(["collect:2304", "collect:2304"]);
    // A drop under the high-water the collection left still sends memory pressure.
    w.heap.used_heap_size = 40 * MB;
    w.heap.total_heap_size = 80 * MB - poolReleaseBytes;
    w.gc.teardown(realmGlobal);
    expect(calls).toEqual(["collect:2304", "collect:2304", "pressure"]);
  });

  it("falls back to marking in a managed fork where the binding lacks the collection", () => {
    const calls: string[] = [];
    const w = worker({ v8StartMarking: (megabytes) => calls.push(`mark:${megabytes}`) }, false);
    w.heap.used_heap_size = 100 * MB;
    w.gc.teardown(realmGlobal);
    w.heap.used_heap_size = 100 * MB + markMarginBytes - MB;
    w.gc.teardown(realmGlobal);
    expect(calls).toEqual([]);
    w.heap.used_heap_size = 100 * MB + markMarginBytes + MB;
    w.gc.teardown(realmGlobal);
    expect(calls).toEqual(["mark:128"]);
  });

  it("releases V8's page pool once the committed heap drops under its high-water", () => {
    const binding = fullBinding();
    const w = worker(binding);
    w.heap.used_heap_size = 100 * MB;
    w.heap.total_heap_size = 900 * MB;
    w.gc.teardown(realmGlobal);
    w.heap.total_heap_size = 900 * MB - poolReleaseBytes + MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual([]);
    w.heap.total_heap_size = 900 * MB - poolReleaseBytes;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["pressure"]);
    // The high-water restarts from there.
    w.heap.total_heap_size -= poolReleaseBytes - MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["pressure"]);
  });

  it("keeps the high-water while a marking it started is pending, then releases", () => {
    const binding = fullBinding();
    const w = worker(binding);
    w.gc.setup();
    w.heap.used_heap_size = 100 * MB;
    w.heap.total_heap_size = 900 * MB;
    w.gc.teardown(realmGlobal);
    w.heap.used_heap_size = 100 * MB + markMarginBytes + MB;
    w.heap.total_heap_size = 800 * MB;
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["mark:128"]);
    w.collect(true);
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["mark:128", "pressure"]);
  });

  it("does nothing without a binding", () => {
    const w = worker(null);
    w.gc.setup();
    w.heap.used_heap_size = 600 * MB;
    w.heap.total_heap_size = 900 * MB;
    w.gc.teardown(realmGlobal);
    w.heap.total_heap_size = 100 * MB;
    w.gc.teardown(realmGlobal);
    expect(w.observing).toBe(false);
  });

  it("never throws from a hint", () => {
    const w = worker({
      v8DisposeContext: () => true,
      v8StartMarking() {
        throw new Error("marking");
      },
      v8MemoryPressure() {
        throw new Error("pressure");
      }
    });
    w.gc.setup();
    w.heap.used_heap_size = 100 * MB;
    w.heap.total_heap_size = 900 * MB;
    expect(() => w.gc.teardown(realmGlobal)).not.toThrow();
    w.heap.used_heap_size = 300 * MB;
    w.heap.total_heap_size = 100 * MB;
    expect(() => w.gc.teardown(realmGlobal)).not.toThrow();
    w.collect(true);
    w.heap.used_heap_size = 600 * MB;
    expect(() => w.collect(false)).not.toThrow();
    const managed = worker(
      {
        v8CollectGarbage() {
          throw new Error("collect");
        }
      },
      false
    );
    managed.heap.used_heap_size = 100 * MB;
    managed.gc.teardown(realmGlobal);
    managed.heap.used_heap_size = 100 * MB + collectMarginBytes + MB;
    expect(() => managed.gc.teardown(realmGlobal)).not.toThrow();
  });

  it("frees finished realm contexts synchronously through the built binding", async () => {
    // Runs in a worker vitest started without V8 flags; Node 26 turns off V8's 32 GiB report
    // size check unless the user passes --external-memory-max-reasonable-size.
    const require = createRequire(createRequire(import.meta.url).resolve("@native-dom/runtime"));
    const binding = require("@native-dom/native-core") as RealmGcBinding;
    // The used heap is set so the second teardown is a margin over the first: allocating that
    // much here would let V8's own GC free the realms before the collection does. Only a
    // teardown under 256 MB collects.
    let used = 100 * MB;
    const gc = new RealmGc(
      {
        binding: () => binding,
        heap: () => ({ ...v8.getHeapStatistics(), used_heap_size: used }),
        observeGc() {}
      },
      false
    );
    // In a function of its own, so no temporary of the test's frame keeps the last realm alive.
    function createFinishedRealms() {
      for (let i = 0; i < 4; i++) vm.createContext({});
    }
    // A full GC first, so no incremental marking V8 started earlier can end during the wait
    // below and free the realms before the collection does. With this worker's small
    // external memory the report runs one, as the collection's own report does.
    binding.v8CollectGarbage!(Math.ceil(v8.getHeapStatistics().heap_size_limit / (2 * MB)) + 256);
    createFinishedRealms();
    // A worker collects realms that finished in earlier tasks. On Node 24 and 26 a full GC
    // can keep a realm created in the current task until that task ends: collected in the
    // same task, one realm survived in 9 of 200 runs on Node 24 and 21 of 200 on Node 26;
    // collected in a later task, in none of 200 on each (t703).
    await new Promise((resolve) => setImmediate(resolve));
    const before = v8.getHeapStatistics().number_of_native_contexts;
    gc.teardown({});
    used += collectMarginBytes + MB;
    gc.teardown({});
    expect(v8.getHeapStatistics().number_of_native_contexts).toBe(before - 4);
  });

  it("reaches V8 through the built binding on this runtime", () => {
    const gc = nodeRealmGc();
    expect(() => gc.setup()).not.toThrow();
    expect(() => gc.teardown({})).not.toThrow();
    // Linux and macOS builds of Node export V8's API; the binding finds it there. Windows
    // builds don't (MSVC manglings), and the hints report false.
    const require = createRequire(createRequire(import.meta.url).resolve("@native-dom/runtime"));
    const binding = require("@native-dom/native-core") as Required<RealmGcBinding>;
    const found = process.platform !== "win32";
    expect(binding.v8MemoryPressure()).toBe(found);
    expect(binding.v8DisposeContext(vm.runInNewContext("({})"), true)).toBe(found);
    expect(() => binding.v8StartMarking(1)).not.toThrow();
    // The synchronous collection is public N-API, so every platform has it, and a small
    // report stays under V8's external-memory soft limit.
    expect(typeof binding.v8CollectGarbage).toBe("function");
    expect(() => binding.v8CollectGarbage(1)).not.toThrow();
  });
});
