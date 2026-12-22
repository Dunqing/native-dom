// Preloaded into every Node process of a run (NODE_OPTIONS=--require=...).
// Every 500 ms it appends one line to $T915_MEM_DIR/mem-<pid>.jsonl:
// [ms, rssMB, heapUsedMB, heapPhysicalMB, externalMB, arrayBuffersMB, v8MallocMB].
// (No v8.getHeapCodeStatistics(): it walks the heap and slowed Vite's
// transforms in Vitest's main process 4x when sampled every 500 ms.)
// The first line names the process (argv). It adds no signal listeners, so it
// doesn't change how Vitest's workers exit.
"use strict";
const dir = process.env.T915_MEM_DIR;
if (dir) {
  const fs = require("node:fs");
  const v8 = require("node:v8");
  const path = require("node:path");
  const file = path.join(dir, `mem-${process.pid}.jsonl`);
  const t0 = Date.now();
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(file, JSON.stringify({ pid: process.pid, ppid: process.ppid, argv: process.argv.slice(1, 3), node: process.version, start: t0 }) + "\n");
  } catch {}
  const mb = (n) => Math.round(n / 1048576);
  const timer = setInterval(() => {
    const m = process.memoryUsage();
    const h = v8.getHeapStatistics();
    try {
      fs.appendFileSync(file, JSON.stringify([Date.now() - t0, mb(m.rss), mb(m.heapUsed), mb(h.total_physical_size), mb(m.external), mb(m.arrayBuffers), mb(h.malloced_memory)]) + "\n");
    } catch {}
  }, 500);
  timer.unref();
}
