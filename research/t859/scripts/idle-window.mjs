// t859: cost of an idle window (held open) and of a closed one, per window. usage: node --expose-gc idle-window.mjs <runtime> <k> [open|closed|styled|layout]
import { readFileSync } from "node:fs";
import v8 from "node:v8";
import { createRequire } from "node:module";
const live = process.env.T859_BINDING ? createRequire(import.meta.url)(process.env.T859_BINDING) : null;
const [, , runtime, kArg, mode = "open"] = process.argv;
const k = Number(kArg);
const { Window } = await import(runtime);
const gc = async () => { for (let i = 0; i < 4; i++) { globalThis.gc(); await new Promise((r) => setImmediate(r)); } };
const rss = () => Number(/VmRSS:\s+(\d+)/.exec(readFileSync("/proc/self/status", "utf8"))[1]) * 1024;
const snap = () => ({ heap: process.memoryUsage().heapUsed, phys: v8.getHeapStatistics().total_physical_size, rust: live ? live.rustLiveBytes()[0] : 0, rss: rss(), ctx: v8.getHeapStatistics().number_of_native_contexts });
const make = () => {
  const w = new Window({ url: "http://localhost/", ...(mode === "layout" ? { layout: true } : {}) });
  if (mode === "styled" || mode === "layout") { w.document.body.innerHTML = "<div>x</div>"; w.getComputedStyle(w.document.body.firstChild).color; }
  if (mode === "layout") w.document.body.firstChild.getBoundingClientRect();
  return w;
};
make()?.close?.(); await gc();
const held = [];
const a = snap();
for (let i = 0; i < k; i++) { const w = make(); if (mode === "closed") w.close(); else held.push(w); }
await gc();
const b = snap();
const per = (key) => Math.round((b[key] - a[key]) / k);
console.log(JSON.stringify({ mode, k, heapB: per("heap"), physB: per("phys"), rustB: per("rust"), rssB: per("rss"), ctx: b.ctx }));
