import vm from "node:vm";
const { SourceTextModule } = vm;
const src = "import * as n from 'm';";
const N = 400, R = 10; let cached;
async function realmMods(context, base) { const out = []; for (let i = 0; i < N; i++) { const m = new SourceTextModule(`export const a = ${base + i}; export default 1;`, { context }); m.linkRequests([]); m.instantiate(); await m.evaluate(); out.push(m); } return out; }
const fns = {
  plain(m, context) { const h = new SourceTextModule(src, { context }); h.linkRequests([m]); h.instantiate(); },
  cached(m, context) { const h = new SourceTextModule(src, { context, cachedData: cached }); if (cached === undefined) cached = h.createCachedData(); h.linkRequests([m]); h.instantiate(); },
};
const res = { plain: [], cached: [] };
for (let r = 0; r < R; r++) for (const name of (r % 2 ? ["plain", "cached"] : ["cached", "plain"])) {
  const context = vm.createContext({}); const mods = await realmMods(context, r * 1e4);
  const t = performance.now(); for (const m of mods) fns[name](m, context); res[name].push((performance.now() - t) * 1000 / N);
}
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
for (const k in res) console.log(k, "median us", med(res[k]).toFixed(1), res[k].map((v) => v.toFixed(1)).join(" "));
