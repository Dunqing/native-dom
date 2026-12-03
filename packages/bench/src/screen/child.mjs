// One screen probe in a fresh process: `node --expose-gc child.mjs <probe> <side root>`.
// Plain JavaScript, so no TypeScript loader runs inside the measured process.
// Prints one JSON line with the probe's counters. docs/design/performance.md,
// "Measurement screen", says what each counter catches.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { GCProfiler, getHeapStatistics } from "node:v8";
import { runInContext } from "node:vm";
import { probes } from "./probes.mjs";

const [probeName, sideRoot] = process.argv.slice(2);
const gc = globalThis.gc;
if (typeof gc !== "function") {
  throw new Error("screen: run the child with --expose-gc");
}
const probe = probes[probeName];
if (!probe) {
  throw new Error(`screen: unknown probe ${probeName}`);
}

/** Imports a workspace package of the side being measured, as its own packages resolve it. */
async function load(pkg, subpath = "") {
  const dir = join(sideRoot, "packages", pkg);
  const name = JSON.parse(
    (await import("node:fs")).readFileSync(join(dir, "package.json"), "utf8")
  ).name;
  const resolved = createRequire(join(dir, "package.json")).resolve(name + subpath);
  return import(pathToFileURL(resolved).href);
}

/** Resolves a dependency the way one of the side's packages would. */
function requireFrom(pkg, specifier) {
  return createRequire(join(sideRoot, "packages", pkg, "package.json"))(specifier);
}

function rustAllocatorCalls() {
  if (!process.env.NAPI_RS_NATIVE_LIBRARY_PATH) {
    return undefined;
  }
  try {
    const binding = requireFrom("runtime", "@native-dom/native-core");
    return typeof binding.rustAllocatorCalls === "function"
      ? binding.rustAllocatorCalls()
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Runs `body` and counts what it costs. JS bytes allocated = heap growth + bytes every GC
 * freed (from GCProfiler's before/after statistics), which doesn't depend on when GCs run.
 */
async function measure(body) {
  gc();
  gc();
  const profiler = new GCProfiler();
  const heap0 = getHeapStatistics();
  const rust0 = rustAllocatorCalls();
  profiler.start();
  const cpu0 = process.cpuUsage();
  const wall0 = performance.now();
  const extra = (await body()) ?? {};
  const wallMs = performance.now() - wall0;
  const cpu = process.cpuUsage(cpu0);
  const heap1 = getHeapStatistics();
  const rust1 = rustAllocatorCalls();
  const { statistics } = profiler.stop();
  let freed = 0;
  let gcMs = 0;
  let scavenges = 0;
  let majorGcs = 0;
  for (const entry of statistics) {
    freed += entry.beforeGC.heapStatistics.usedHeapSize - entry.afterGC.heapStatistics.usedHeapSize;
    gcMs += entry.cost / 1000;
    if (entry.gcType === "Scavenge" || entry.gcType === "MinorMarkSweep") {
      scavenges += 1;
    } else {
      majorGcs += 1;
    }
  }
  // Contexts and external memory are freed only after macrotask turns between GCs.
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    gc();
  }
  const heap2 = getHeapStatistics();
  const counters = {
    jsAllocatedBytes: heap1.used_heap_size - heap0.used_heap_size + freed,
    retainedBytes: heap2.used_heap_size - heap0.used_heap_size,
    externalBytes: heap2.external_memory - heap0.external_memory,
    nativeContexts: heap2.number_of_native_contexts,
    detachedContexts: heap2.number_of_detached_contexts,
    scavenges,
    majorGcs,
    gcMs,
    cpuMs: (cpu.user + cpu.system) / 1000,
    wallMs
  };
  if (rust0 !== undefined && rust1 !== undefined) {
    counters.rustAllocatorCalls = rust1 - rust0;
  }
  return { ...counters, ...extra };
}

/**
 * Calls `op` `ops` times per round: 2 warmup rounds, then 7 measured rounds. A fixed call
 * count keeps bytes per call exact; the fastest round is the time least disturbed by
 * other work on the machine.
 */
async function micro(op, { ops, rounds = 7 }) {
  for (let warm = 0; warm < 2; warm++) {
    for (let i = 0; i < ops; i++) op(i);
  }
  const times = [];
  const counted = await measure(() => {
    for (let round = 0; round < rounds; round++) {
      const start = process.hrtime.bigint();
      for (let i = 0; i < ops; i++) op(i);
      times.push(Number(process.hrtime.bigint() - start) / ops);
    }
  });
  times.sort((a, b) => a - b);
  const calls = ops * rounds;
  return {
    nsPerOp: times[0],
    nsPerOpMedian: times[times.length >> 1],
    jsBytesPerOp: counted.jsAllocatedBytes / calls,
    ...(counted.rustAllocatorCalls === undefined
      ? {}
      : { rustCallsPerOp: counted.rustAllocatorCalls / calls }),
    gcMsPerKop: (counted.gcMs / calls) * 1000
  };
}

const result = await probe({ load, requireFrom, measure, micro, runInContext, sideRoot });
process.stdout.write(JSON.stringify({ probe: probeName, ...result }) + "\n");
process.exit(0);
