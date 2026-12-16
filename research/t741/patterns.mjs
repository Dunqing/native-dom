// Layouts and time per iteration with browser mode's resting mouse, three mutation patterns.
// usage: node patterns.mjs <runtime dist index.js> <pointer 0|1> <pattern raf|timer|burst> [n=2000] [iters=30]
import { performance } from "node:perf_hooks";
const [, , dist, pointerArg, pattern, nArg = "2000", itersArg = "30"] = process.argv;
const { Window } = await import(dist);
const window = new Window({ width: 800, height: 600, layout: true });
const doc = window.document;
let html = "";
for (let i = 0; i < Number(nArg); i++) html += `<div class=c${i % 7}><span>item ${i}</span></div>`;
doc.body.innerHTML = html;
doc.documentElement.getBoundingClientRect();
const hook = window[Symbol.for("nativeDom.userInput")].bind(window);
let hits = 0;
if (pointerArg === "1") hook({ type: "stationaryPointer", update: (c) => { if (c) { hits++; doc.elementFromPoint(50, 50); } return null; } });
const target = doc.body.children[1000];
const frame = () => new Promise((r) => window.requestAnimationFrame(() => r()));
const timeout = (ms) => new Promise((r) => window.setTimeout(r, ms));
const mutate = (i) => { target.style.width = (i % 2 ? 100 : 200) + "px"; };
await frame(); await frame(); await timeout(30);
const layouts = () => doc._native.layoutStats()[0];
const l0 = layouts(); hits = 0;
const t0 = performance.now();
const iters = Number(itersArg);
for (let i = 0; i < iters; i++) {
  if (pattern === "raf") { mutate(i); await frame(); }
  else if (pattern === "timer") { await timeout(0); mutate(i); await frame(); }
  else if (pattern === "burst") { mutate(i); await timeout(40); }
}
const ms = performance.now() - t0;
console.log(JSON.stringify({ pointer: pointerArg, pattern, layoutsPerIter: +((layouts() - l0) / iters).toFixed(2), hitsPerIter: +(hits / iters).toFixed(2), msPerIter: +(ms / iters).toFixed(2) }));
process.exit(0);
