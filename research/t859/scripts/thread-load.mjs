// t859: runtime import time in fresh worker threads vs a fresh process, warm code cache. usage: node thread-load.mjs <runtime index.js> [n]
import { Worker } from "node:worker_threads";
import { execFileSync } from "node:child_process";
const [, , runtime, nArg] = process.argv;
const n = Number(nArg ?? 8);
const code = `const t0=performance.now();const {Window}=await import(${JSON.stringify("file://" + runtime)});const t1=performance.now();const w=new Window({url:"http://localhost/"});const t2=performance.now();w.close();const r={importMs:+(t1-t0).toFixed(1),windowMs:+(t2-t1).toFixed(1)};`;
const thread = () => new Promise((resolve) => {
  const w = new Worker(`${code} require("node:worker_threads").parentPort.postMessage(r);`.replace("await import", "await import"), { eval: true, type: "module" });
  w.once("message", (m) => { resolve(m); w.terminate(); });
});
const res = { thread: [], process: [] };
for (let i = 0; i < n; i++) {
  res.thread.push(await new Promise((resolve) => {
    const w = new Worker(new URL(`data:text/javascript,${encodeURIComponent(code + "import('node:worker_threads').then(m=>m.parentPort.postMessage(r));")}`));
    w.once("message", (m) => { resolve(m); w.terminate(); });
    w.once("error", (e) => resolve({ error: String(e) }));
  }));
  res.process.push(JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code + "console.log(JSON.stringify(r))"]).toString()));
}
const med = (xs, k) => { const v = xs.map((x) => x[k]).sort((a, b) => a - b); return v[v.length >> 1]; };
console.log(JSON.stringify({ thread: { importMs: med(res.thread, "importMs"), windowMs: med(res.thread, "windowMs") }, process: { importMs: med(res.process, "importMs"), windowMs: med(res.process, "windowMs") }, raw: res }));
