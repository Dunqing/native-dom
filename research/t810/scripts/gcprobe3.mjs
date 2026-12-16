// node gcprobe.mjs rounds side=root ... : per worker, setup ms and GCs (kind, ms) inside setup
import { Worker } from "node:worker_threads";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
const require = createRequire("/home/user/native-dom/packages/bench/package.json");
const vr = dirname(require.resolve("vitest/package.json"));
const execArgv = ["--experimental-import-meta-resolve", "--require", join(vr, "suppress-warnings.cjs"), "--conditions", "node", "--conditions", "development"];
const body = `
const { workerData, parentPort } = require("node:worker_threads");
const { PerformanceObserver, performance } = require("node:perf_hooks");
const v8 = require("node:v8");
const gcs = [];
new PerformanceObserver((l) => { for (const e of l.getEntries()) gcs.push([e.startTime, e.duration, e.detail?.kind]); }).observe({ entryTypes: ["gc"] });
(async () => {
  const t0 = performance.now();
  const { environment } = await import(workerData.entry);
  const t1 = performance.now();
  const h1 = v8.getHeapStatistics().used_heap_size;
  await environment.setup(globalThis, { nativeDom: { browser: "chromium", layout: true }, "@native-dom/vitest/browser": { integerTimerIds: true, images: true } });
  const t2 = performance.now();
  const keep = []; for (let i = 0; i < 3000; i++) { const d = document.createElement("div"); d.className = "c" + i; d.textContent = "row " + i; document.body.append(d); keep.push(d.getBoundingClientRect ? d.className : 0); }
  for (let i = 0; i < 30000; i++) keep.push({ i, s: "x" + i });
  const t3 = performance.now();
  globalThis[Symbol.for("native-dom.codeCache.windowClosed")]?.();
  setTimeout(() => parentPort.postMessage({ work: t3 - t2, tot: t3 - t0, after: gcs.filter(([s]) => s >= t2).map((g) => g[2]), all: gcs.map((g) => g[2]), imp: t1 - t0, setup: t2 - t1, h1, gcs: gcs.filter(([s]) => s >= t1 && s < t2), gcsImport: gcs.filter(([s]) => s >= t0 && s < t1) }), 300);
})();`;
const [rounds, ...specs] = process.argv.slice(2);
const sides = specs.map((s) => s.split("="));
const one = (root) => new Promise((ok, fail) => { const w = new Worker(body, { eval: true, execArgv, workerData: { entry: `${root}/packages/vitest/dist/index.js` } }); w.once("message", (m) => { ok(m); w.terminate(); }); w.once("error", fail); });
const res = Object.fromEntries(sides.map(([l]) => [l, []]));
for (const [, r] of sides) { await one(r); await one(r); }
for (let i = 0; i < +rounds; i++) for (const [l, r] of sides) res[l].push(await one(r));
const med = (a) => { a = [...a].sort((x, y) => x - y); return a[a.length >> 1]; };
for (const [l] of sides) { const a = res[l];
  const maj = (x) => x.gcs.some((g) => g[2] === 4);
  const w = a.filter(maj), wo = a.filter((x) => !maj(x));
  console.log(l, "work", med(a.map((x) => x.work)).toFixed(1), "import+setup+work", med(a.map((x) => x.tot)).toFixed(1), "setup", med(a.map((x) => x.setup)).toFixed(1), "majorInWork", (a.reduce((s, x) => s + x.after.filter((k) => k === 4).length, 0) / a.length).toFixed(2));
  console.log(l, "rounds with major GC in setup", w.length, "setup median with", w.length ? med(w.map((x) => x.setup)).toFixed(1) : "-", "without", wo.length ? med(wo.map((x) => x.setup)).toFixed(1) : "-",
    "major GCs per worker: import", (a.reduce((s, x) => s + x.gcsImport.filter((g) => g[2] === 4).length, 0) / a.length).toFixed(2),
    "setup", (a.reduce((s, x) => s + x.gcs.filter((g) => g[2] === 4).length, 0) / a.length).toFixed(2),
    "after(300ms)", (a.reduce((s, x) => s + x.after.filter((k) => k === 4).length, 0) / a.length).toFixed(2));
  console.log(l, "setup", med(a.map((x) => x.setup)).toFixed(1), "import", med(a.map((x) => x.imp)).toFixed(1),
   "gcInSetup/round", (a.reduce((s, x) => s + x.gcs.length, 0) / a.length).toFixed(2),
   "gcMsInSetup", (a.reduce((s, x) => s + x.gcs.reduce((t, g) => t + g[1], 0), 0) / a.length).toFixed(2),
   "kinds", JSON.stringify(a.flatMap((x) => x.gcs.map((g) => g[2])).reduce((m, k) => (m[k] = (m[k] ?? 0) + 1, m), {})),
   "gcInImport", (a.reduce((s, x) => s + x.gcsImport.length, 0) / a.length).toFixed(2),
   "heapAfterImport MB", (med(a.map((x) => x.h1)) / 1e6).toFixed(2)); }
