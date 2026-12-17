import vm from "node:vm";
const { SourceTextModule } = vm;
const src = "import * as n from 'm';";
const N = 400, R = 10;
function makeRealm() {
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY);
  // A window-sized global: thousands of accessors and values, as native-dom installs.
  vm.runInContext("for (let i = 0; i < 3000; i++) Object.defineProperty(globalThis, 'p' + i, { get() { return i; }, configurable: true }); for (let i = 0; i < 1000; i++) globalThis['v' + i] = i;", context);
  return context;
}
async function realmMods(context, base) { const out = []; for (let i = 0; i < N; i++) { const m = new SourceTextModule(`export const a = ${base + i}; export default 1;`, { context, identifier: "x" + i }); m.linkRequests([]); m.instantiate(); await m.evaluate(); out.push(m); } return out; }
let id = 0;
const fns = {
  plain(m, context) { const h = new SourceTextModule(src, { context }); h.linkRequests([m]); h.instantiate(); },
  ident(m, context) { const h = new SourceTextModule(src, { context, identifier: `nd-ns(${id++})` }); h.linkRequests([m]); h.instantiate(); },
};
const res = { plain: [], ident: [] };
for (let r = 0; r < R; r++) for (const name of (r % 2 ? ["plain", "ident"] : ["ident", "plain"])) {
  const context = makeRealm(); const mods = await realmMods(context, r * 1e4);
  // Prime the per-context counter as Vitest's own modules would.
  new SourceTextModule("", { context });
  const t = performance.now(); for (const m of mods) fns[name](m, context); res[name].push((performance.now() - t) * 1000 / N);
}
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
for (const k in res) console.log(k, "median us", med(res[k]).toFixed(1), res[k].map((v) => v.toFixed(1)).join(" "));
