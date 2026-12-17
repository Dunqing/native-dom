// mw-bench.mjs <lib.mjs> <mode>: per-realm cost of creating, linking and evaluating one ES module the way
// Vitest's vm executor does. Modes: nocache | pre (cache made before evaluation, Vitest 5.1.2) |
// post (cache made after the first realm evaluated it) | noidm (pre, without importModuleDynamically).
import fs from "node:fs"; import vm from "node:vm";
const [file, mode] = process.argv.slice(2); const code = fs.readFileSync(file, "utf8"); const url = "file://" + file;
const idm = async () => { throw new Error("no"); };
const R = 30; let cache; const ctor = [], total = []; const first = [];
for (let r = 0; r < R; r++) {
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY);
  vm.runInContext("globalThis.window = globalThis; globalThis.navigator = { userAgent: 'x' }; globalThis.document = undefined;", context);
  const opts = { identifier: url, context, ...(mode.startsWith("noidm") ? {} : { importModuleDynamically: idm }), ...(cache && !mode.endsWith("nocache") ? { cachedData: cache } : {}) };
  const t0 = performance.now();
  const m = new vm.SourceTextModule(code, opts);
  const t1 = performance.now();
  if (r === 0 && mode !== "post" && !mode.endsWith("nocache")) cache = m.createCachedData();
  m.linkRequests([]); m.instantiate();
  try { await m.evaluate(); } catch (e) { if (r === 0) console.error("eval error", String(e).slice(0, 100)); }
  if (r === 0 && mode === "post") { try { cache = m.createCachedData(); } catch (e) { console.error("post-eval createCachedData:", e.code ?? e.message); process.exit(2); } }
  const t2 = performance.now();
  if (r > 0) { ctor.push(t1 - t0); total.push(t2 - t0); } else first.push(t1 - t0, t2 - t0);
  if (r === 1 && opts.cachedData && m.cachedDataRejected) console.error("rejected");
}
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
console.log(mode.padEnd(8), "realm0 ctor/total", first.map((x) => x.toFixed(2)).join("/"), "cache", cache ? (cache.length / 1024).toFixed(0) + " KB" : "-", "ctor ms", med(ctor).toFixed(2), "ctor+link+eval ms", med(total).toFixed(2));
