import vm from "node:vm";
const { SourceTextModule } = vm;
const N = 300, R = 80, mode = process.argv[2]; let id = 0;
const body = "export const VAR = 1; export function f(a) { return a + 1; }\n";
const times = [];
for (let r = 0; r < R; r++) {
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY);
  const t = performance.now();
  for (let i = 0; i < N; i++) { const m = new SourceTextModule(`// module ${i}\n` + body.replaceAll("VAR", "v" + i), { context, identifier: mode === "same" ? `file:///m${i}.js` : `file:///m${i}.js?r=${id++}` }); m.linkRequests([]); m.instantiate(); }
  times.push((performance.now() - t) * 1000 / N); if (globalThis.gc && process.env.GC) gc();
}
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
console.log(mode, "first10", med(times.slice(0, 10)).toFixed(1), "last10", med(times.slice(-10)).toFixed(1), "us/module");
