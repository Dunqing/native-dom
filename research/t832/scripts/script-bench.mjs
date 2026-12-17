// script-bench.mjs <file> <pre|post>: per-realm run of a classic script with a code cache made before or after its first run.
import fs from "node:fs"; import vm from "node:vm";
const [file, mode] = process.argv.slice(2); const code = fs.readFileSync(file, "utf8"); let cache; const t = [];
for (let r = 0; r < 30; r++) {
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY);
  vm.runInContext("globalThis.window = globalThis; globalThis.navigator = { userAgent: 'x' };", context);
  const t0 = performance.now();
  const s = new vm.Script(code, { filename: file, cachedData: cache });
  if (r === 0 && mode === "pre") cache = s.createCachedData();
  try { s.runInContext(context); } catch (e) { if (r === 0) console.error(String(e).slice(0, 80)); }
  if (r === 0 && mode === "post") cache = s.createCachedData();
  if (r > 0) t.push(performance.now() - t0);
}
const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
console.log(mode, "cache KB", (cache.length / 1024).toFixed(0), "compile+run ms", med(t).toFixed(2));
