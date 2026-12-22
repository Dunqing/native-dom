// Preload: in a Vitest worker, writes one heap snapshot when heapUsed first
// passes $T915_SNAP_MB, if $T915_SNAP_DIR/lock can be created (one per run).
"use strict";
const dir = process.env.T915_SNAP_DIR;
const limit = Number(process.env.T915_SNAP_MB || 500) * 1048576;
if (dir && /vitest/.test(process.argv[1] || "") && !/vitest\.mjs$/.test(process.argv[1] || "")) {
  const fs = require("node:fs");
  const v8 = require("node:v8");
  const t = setInterval(() => {
    if (process.memoryUsage().heapUsed < limit) return;
    clearInterval(t);
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(`${dir}/lock`, String(process.pid), { flag: "wx" });
    } catch {
      return;
    }
    const file = v8.writeHeapSnapshot(`${dir}/worker-${process.pid}.heapsnapshot`);
    fs.writeFileSync(`${dir}/done`, file);
  }, 250);
  t.unref();
}
