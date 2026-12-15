import { createRequire } from "node:module";
import vm from "node:vm";
import { describe, expect, it } from "vite-plus/test";
import {
  RealmGc,
  capFactor,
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
    external_memory: 0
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

  it("leaves out the early marking for a managed fork and keeps the teardown hints", () => {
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
    // The same heap is a margin over the live heap, so the teardown starts the marking.
    w.gc.teardown(realmGlobal);
    expect(binding.calls).toEqual(["mark:128"]);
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
  });
});
