import vm from "node:vm";
const { SourceTextModule } = vm;
const src = "import * as n from 'm';";
const N = 300, R = Number(process.argv[3] ?? 60), mode = process.argv[2];
let id = 0;
const times = [];
for (let r = 0; r < R; r++) {
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY);
  const mods = [];
  for (let i = 0; i < N; i++) { const m = new SourceTextModule(`export const a = ${i}; export default 1;`, { context }); m.linkRequests([]); m.instantiate(); await m.evaluate(); mods.push(m); }
  const t = performance.now();
  for (const m of mods) { const h = mode === "uniqsrc" ? new SourceTextModule(src + `//${id++}`, { context }) : new SourceTextModule(src, mode === "ident" ? { context, identifier: `nd-ns(${id++})` } : { context }); h.linkRequests([m]); h.instantiate(); }
  times.push((performance.now() - t) * 1000 / N); if (globalThis.gc && process.env.GC) gc();
}
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
console.log(mode, "first10", med(times.slice(0, 10)).toFixed(1), "last10", med(times.slice(-10)).toFixed(1), "us/helper");
