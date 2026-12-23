// t977 diagnostic jobs only (preloaded with NODE_OPTIONS=--require, which Node also runs in
// worker threads): every second, and when a thread exits, each Node thread appends its own
// isolate's heap figures to $T977_HEAPLOG_DIR/<pid>.jsonl as
// {t, pid, tid, main, used, total, ext, malloc, ab, end?} (sizes in kB, t in ms since epoch).
"use strict";
const dir = process.env.T977_HEAPLOG_DIR;
if (dir) {
  const fs = require("node:fs");
  const v8 = require("node:v8");
  const { isMainThread, threadId } = require("node:worker_threads");
  const file = `${dir}/${process.pid}.jsonl`;
  const kb = (n) => Math.round(n / 1024);
  const log = (end) => {
    try {
      const h = v8.getHeapStatistics();
      const m = process.memoryUsage();
      fs.appendFileSync(
        file,
        JSON.stringify({
          t: Date.now(),
          pid: process.pid,
          tid: threadId,
          main: isMainThread,
          used: kb(h.used_heap_size),
          total: kb(h.total_heap_size),
          ext: kb(h.external_memory),
          malloc: kb(h.malloced_memory),
          ab: kb(m.arrayBuffers),
          ...(end ? { end: true } : {})
        }) + "\n"
      );
    } catch {}
  };
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {}
  log(false);
  setInterval(() => log(false), 1000).unref();
  process.on("exit", () => log(true));
}
