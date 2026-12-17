import vm from "node:vm";
const { SourceTextModule, SyntheticModule } = vm;
const context = vm.createContext({}, {});
const N = 3000;
async function mk(i) { const m = new SourceTextModule(`export const a${i} = ${i}; export default ${i};`, { context }); m.linkRequests([]); m.instantiate(); await m.evaluate(); return m; }
const mods = []; for (let i = 0; i < N * 3; i++) mods.push(await mk(i));
const src = "import * as n from 'm';";
let cached; { const h = new SourceTextModule(src, { context }); cached = h.createCachedData(); }
function plain(m) { const h = new SourceTextModule(src, { context }); h.linkRequests([m]); h.instantiate(); }
function withCache(m) { const h = new SourceTextModule(src, { context, cachedData: cached }); h.linkRequests([m]); h.instantiate(); }
function ctorOnly(m) { new SourceTextModule(src, { context }); }
for (const [name, fn, off] of [["plain", plain, 0], ["cachedData", withCache, N], ["ctorOnly", ctorOnly, 2 * N]]) {
  const t = performance.now(); for (let i = 0; i < N; i++) fn(mods[off + i]); const d = performance.now() - t;
  console.log(name, (d * 1000 / N).toFixed(1), "us/module");
}
const t = performance.now(); for (let i = 0; i < N; i++) mods[i].namespace; console.log("namespace read", ((performance.now() - t) * 1000 / N).toFixed(2), "us");
