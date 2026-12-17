import vm from "node:vm";
const { SourceTextModule } = vm;
const context = vm.createContext({}, {});
const N = 2000, R = 6;
async function mk(i) { const m = new SourceTextModule(`export const a${i} = ${i}; export default ${i};`, { context }); m.linkRequests([]); m.instantiate(); await m.evaluate(); return m; }
const src = "import * as n from 'm';";
let cached; { const h = new SourceTextModule(src, { context }); cached = h.createCachedData(); }
const fns = {
  plain(m) { const h = new SourceTextModule(src, { context }); h.linkRequests([m]); h.instantiate(); },
  cachedData(m) { const h = new SourceTextModule(src, { context, cachedData: cached }); h.linkRequests([m]); h.instantiate(); },
};
const res = { plain: [], cachedData: [] };
for (let r = 0; r < R; r++) for (const name of (r % 2 ? ["plain", "cachedData"] : ["cachedData", "plain"])) {
  const mods = []; for (let i = 0; i < N; i++) mods.push(await mk(r * 1e5 + i + (name === "plain" ? 5e4 : 0)));
  const t = performance.now(); for (const m of mods) fns[name](m); res[name].push((performance.now() - t) * 1000 / N);
}
for (const k in res) console.log(k, res[k].map((v) => v.toFixed(1)).join(" "));
console.log("cachedData rejected?", new SourceTextModule(src, { context, cachedData: cached }).cachedDataRejected);
