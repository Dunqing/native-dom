// t859: per-process memory attribution. Preload with NODE_OPTIONS=--require=<this>.
// Samples every 250 ms: smaps_rollup PSS, V8 heap, native-core live bytes (live-bytes
// measurement binding) and mimalloc commit; at each new PSS peak (+1%) splits PSS by mapping.
// Writes <T859_MEM_DIR>/<pid>.json at every detailed peak and at exit.
"use strict";
const fs = require("node:fs");
const v8 = require("node:v8");
const dir = process.env.T859_MEM_DIR;
const wt = require("node:worker_threads");
if (dir && !wt.isMainThread) {
  // A worker thread: record only its own isolate's heap at its largest physical size.
  const file = `${dir}/${process.pid}-t${wt.threadId}.json`;
  let max = 0, best = null, procMax = 0, bindingT = null;
  const tick = () => {
    const h = v8.getHeapStatistics();
    // Process-wide PSS and native-core live bytes as this thread sees them, at the process's
    // largest PSS this thread observed (the main thread can't reach a worker's binding).
    try {
      const m = /^Pss:\s+(\d+) kB/m.exec(fs.readFileSync("/proc/self/smaps_rollup", "utf8"));
      const pss = m ? Number(m[1]) * 1024 : 0;
      if (!bindingT) for (const key of Object.keys(require.cache)) if (key.endsWith(".node") && /native-core|native-dom/.test(key)) bindingT = require.cache[key].exports;
      if (pss > procMax && bindingT?.rustLiveBytes) {
        procMax = pss;
        const proc = { pss, rustLive: bindingT.rustLiveBytes()[0], rustPeak: bindingT.rustLiveBytes()[1], miCommit: bindingT.mimallocProcessInfo()[0], at: Math.round(process.uptime() * 1000) };
        try { fs.writeFileSync(`${file}.proc`, JSON.stringify(proc)); } catch {}
      }
    } catch {}
    if (h.total_physical_size > max) {
      max = h.total_physical_size;
      best = { v8Physical: h.total_physical_size, v8Used: h.used_heap_size, contexts: h.number_of_native_contexts, detached: h.number_of_detached_contexts, at: Math.round(process.uptime() * 1000) };
      try { fs.writeFileSync(file, JSON.stringify({ pid: process.pid, threadId: wt.threadId, thread: true, peak: best })); } catch {}
    }
  };
  setInterval(tick, 250).unref();
  process.on("exit", tick);
} else if (dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = `${dir}/${process.pid}.json`;
  let binding = null;
  let peak = { pss: 0 };
  let detailedPss = 0;
  let samples = 0;
  const kb = (text, key) => { const m = new RegExp(`^${key}:\\s+(\\d+) kB`, "m").exec(text); return m ? Number(m[1]) * 1024 : 0; };
  const findBinding = () => {
    for (const key of Object.keys(require.cache)) {
      if (key.endsWith(".node") && /native-core|native-dom/.test(key)) {
        const exp = require.cache[key].exports;
        if (exp && typeof exp.rustLiveBytes === "function") return exp;
        if (exp) return { noLive: true };
      }
    }
    return null;
  };
  const splitSmaps = () => {
    const text = fs.readFileSync("/proc/self/smaps", "utf8");
    const out = {};
    let name = "";
    for (const line of text.split("\n")) {
      const range = /^([0-9a-f]+)-([0-9a-f]+) /.exec(line);
      if (range) {
        const parts = line.split(/\s+/);
        const path = parts.slice(5).join(" ");
        const mib = (parseInt(range[2], 16) - parseInt(range[1], 16)) / 2 ** 20;
        // Calibrated on be9a13d (scripts/maps.mjs): mimalloc's arenas are unnamed 32 MiB and
        // 1 GiB mappings, glibc thread arenas 64 MiB, V8's pages smaller unnamed ones.
        if (!path) name = mib === 32 || mib >= 1000 ? "anon-mimalloc?" : mib === 64 ? "anon-glibc-arena?" : "anon";
        else if (path.endsWith(".node")) name = "binding:" + path.split("/").pop();
        else if (path === "[heap]") name = "brk-heap";
        else if (path.startsWith("[")) name = path;
        else if (/\/node$|\/bin\/node/.test(path)) name = "node-binary";
        else if (/\.so/.test(path)) name = "shared-libs";
        else name = "other-file";
      } else if (line.startsWith("Pss:")) {
        out[name] = (out[name] ?? 0) + Number(line.split(/\s+/)[1]) * 1024;
      }
    }
    return out;
  };
  const sample = () => {
    samples++;
    let rollup;
    try { rollup = fs.readFileSync("/proc/self/smaps_rollup", "utf8"); } catch { return; }
    const pss = kb(rollup, "Pss");
    if (pss <= peak.pss) return;
    if (!binding) binding = findBinding();
    const h = v8.getHeapStatistics();
    const mu = process.memoryUsage();
    peak = {
      pss, pssAnon: kb(rollup, "Pss_Anon"), pssFile: kb(rollup, "Pss_File"), rss: kb(rollup, "Rss"),
      v8Physical: h.total_physical_size, v8Used: h.used_heap_size, v8Total: h.total_heap_size,
      v8Malloced: h.malloced_memory, v8External: h.external_memory, arrayBuffers: mu.arrayBuffers,
      contexts: h.number_of_native_contexts, detached: h.number_of_detached_contexts,
      rustLive: binding?.rustLiveBytes ? binding.rustLiveBytes()[0] : null,
      rustPeak: binding?.rustLiveBytes ? binding.rustLiveBytes()[1] : null,
      miCommit: binding?.mimallocProcessInfo ? binding.mimallocProcessInfo()[0] : null,
      at: Math.round(process.uptime() * 1000),
    };
    if (pss > detailedPss * 1.01) {
      detailedPss = pss;
      try { peak.smaps = splitSmaps(); } catch {}
      write();
    }
  };
  const write = () => {
    try {
      fs.writeFileSync(file, JSON.stringify({ pid: process.pid, ppid: process.ppid, argv: process.argv.slice(1, 3),
        worker: Boolean(process.send) || Boolean(process.env.VITEST_POOL_ID) || Boolean(process.env.JEST_WORKER_ID), samples, peak }));
    } catch {}
  };
  setInterval(sample, 250).unref();
  process.on("exit", () => { sample(); write(); });
}
