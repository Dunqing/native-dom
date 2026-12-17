// t835: counts modules Node's own loader loads in a process (ESM and CommonJS,
// through module.registerHooks), with bytes and the sync time of each load step.
// Preload with NODE_OPTIONS=--import=<this>; writes <T835_NODE_LOADS>/<pid>.json at exit.
// Trace runs only: hooks can change the loader's fast paths, so don't time with it.
import module from "node:module";
import fs from "node:fs";
const dir = process.env.T835_NODE_LOADS;
if (dir && module.registerHooks) {
  const loads = new Map(); // url -> [bytes, loadMs]
  let resolveMs = 0, resolveN = 0;
  module.registerHooks({
    resolve(spec, ctx, next) {
      const t = performance.now(); const r = next(spec, ctx); resolveMs += performance.now() - t; resolveN++; return r;
    },
    load(url, ctx, next) {
      const t = performance.now(); const r = next(url, ctx);
      const ms = performance.now() - t;
      if (!loads.has(url)) loads.set(url, [r.source ? (r.source.length ?? r.source.byteLength ?? 0) : 0, ms]);
      return r;
    },
  });
  // worker threads are terminated without 'exit': also write 200 ms after the last load
  const { threadId } = await import("node:worker_threads");
  const { setTimeout, clearTimeout } = await import("node:timers");
  const write = () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${dir}/${process.pid}-${threadId}.json`, JSON.stringify({ argv1: process.argv[1], resolveN, resolveMs, loads: [...loads] }));
  };
  let timer;
  const later = () => { clearTimeout(timer); timer = setTimeout(write, 200); timer.unref(); };
  const origLoad = loads.set.bind(loads);
  loads.set = (k, v) => { later(); return origLoad(k, v); };
  process.on("exit", write);
}
