// Preload (NODE_OPTIONS=--require) that samples a Vitest fork worker's memory
// every 50 ms: RSS, V8 used/total heap and the number of native contexts
// (live realms plus the worker's own), and a timeline [ms, contexts, used MB]
// of every change in the context count. Writes one JSON line per worker to
// $T694_HEAP_DIR/fork-<pid>.json at exit or SIGTERM, with the maxima and the
// sample at peak RSS.
const dir = process.env.T694_HEAP_DIR;
if (dir && /vitest\/dist\/workers\//.test(process.argv[1] ?? "")) {
  const v8 = require("node:v8");
  const fs = require("node:fs");
  const start = Date.now();
  const max = { rss: 0, used: 0, total: 0, contexts: 0, detached: 0 };
  let atPeak = null;
  let samples = 0;
  const timeline = [];
  let lastContexts = -1;
  const sample = () => {
    const h = v8.getHeapStatistics();
    const s = {
      t: Date.now() - start,
      rss: process.memoryUsage.rss(),
      used: h.used_heap_size,
      total: h.total_heap_size,
      contexts: h.number_of_native_contexts,
      detached: h.number_of_detached_contexts,
      external: h.external_memory
    };
    samples++;
    if (s.contexts !== lastContexts) { lastContexts = s.contexts; timeline.push([s.t, s.contexts, Math.round(s.used / 1048576)]); }
    for (const k of Object.keys(max)) if (s[k] > max[k]) max[k] = s[k];
    if (!atPeak || s.rss > atPeak.rss) atPeak = s;
  };
  // T694_FORCE_GC=1 (with --expose-gc): a full GC every 500 ms, to tell finished realms
  // that are only waiting for a mark-compact from ones something keeps alive.
  if (process.env.T694_FORCE_GC === "1" && typeof globalThis.gc === "function")
    setInterval(() => { globalThis.gc(); sample(); }, 500).unref();
  const timer = setInterval(sample, 50);
  timer.unref();
  let written = false;
  const write = () => {
    if (written) return;
    written = true;
    sample();
    fs.writeFileSync(`${dir}/fork-${process.pid}.json`, JSON.stringify({ pid: process.pid, ms: Date.now() - start, samples, max, atPeak, timeline }) + "\n");
  };
  process.on("exit", write);
  process.on("SIGTERM", () => { write(); process.exit(0); });
}
