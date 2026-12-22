// t859: what a closed, unreferenced window leaves. usage: node --expose-gc closed-window-snap.mjs <runtime> <outdir>
import v8 from "node:v8";
const [, , runtime, out] = process.argv;
const { Window } = await import(runtime);
const gc = async () => { for (let i = 0; i < 4; i++) { globalThis.gc(); await new Promise((r) => setTimeout(r, 5)); } };
const cycle = (k) => { for (let i = 0; i < k; i++) new Window({ url: "http://localhost/" }).close(); };
cycle(10); await gc(); const h1 = process.memoryUsage().heapUsed; v8.writeHeapSnapshot(`${out}/wa.heapsnapshot`);
cycle(50); await gc(); const h2 = process.memoryUsage().heapUsed; v8.writeHeapSnapshot(`${out}/wb.heapsnapshot`);
console.log(JSON.stringify({ perWindow: (h2 - h1) / 50 }));
