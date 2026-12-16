// Times the native-dom runtime factory (index.script.js's top level, run in a fresh vm
// context, as realm mode does per file) and `new Window()` in that realm.
// Usage: node factory-bench.mjs <runtime dist dir> <iterations> [--shared] [--json]
// The first 20 iterations are warmup and left out of the result.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import vm from "node:vm";

const [dist, itersArg] = process.argv.slice(2);
const iters = Number(itersArg ?? 200);
const shared = process.argv.includes("--shared");
// --ballast=<MB>: keep that much of small live objects, as a Vitest worker's module graph.
const gcEvery = Number(process.argv.find((a) => a.startsWith("--gc-every="))?.slice(11) ?? 25);
const ballastMb = Number(process.argv.find((a) => a.startsWith("--ballast="))?.slice(10) ?? 0);
const ballast = [];
for (let i = 0; i < ballastMb * 1024 * 8; i++) ballast.push({ a: i, b: "x" + i, c: [i] });
const filename = join(dist, "index.script.js");
const source = readFileSync(filename, "latin1");
let script = new vm.Script(source, { filename });
const url = pathToFileURL(filename).href;
const values = new Map();
const realmSharedData = Object.freeze({
  data(key, compute) {
    if (values.has(key)) return values.get(key);
    const value = JSON.parse(JSON.stringify(compute()));
    values.set(key, value);
    return value;
  }
});
const key = Symbol.for("native-dom.realm-shared-data");
// As @native-dom/vitest's createRealmContext (realm-context.ts): a DONT_CONTEXTIFY context
// with the host's globals as lazy accessors.
const special = new Set(["GLOBAL", "root", "global", "Buffer", "ArrayBuffer", "Uint8Array"]);
const hostGlobals = Object.entries(Object.getOwnPropertyDescriptors(globalThis)).filter(
  ([k]) => !special.has(k)
);
function realmContext() {
  const context = vm.createContext(vm.constants.DONT_CONTEXTIFY);
  for (const [k, d] of hostGlobals) {
    if (Object.hasOwn(context, k)) continue;
    if (!d.configurable) {
      Object.defineProperty(context, k, d);
      continue;
    }
    Object.defineProperty(context, k, {
      configurable: true,
      enumerable: d.enumerable,
      get() {
        const value = Reflect.get(globalThis, k);
        Object.defineProperty(context, k, { configurable: true, enumerable: d.enumerable, value, writable: true });
        return value;
      },
      set(value) {
        Object.defineProperty(context, k, { configurable: true, enumerable: d.enumerable, value, writable: true });
      }
    });
  }
  context.global = context;
  context.Buffer = Buffer;
  context.ArrayBuffer = ArrayBuffer;
  context.Uint8Array = Uint8Array;
  return context;
}
// --code-cache: run once, then use a Script deserialized from its code cache, as the
// runtime's code-cache loader gives realm mode.
const codeCache = process.argv.includes("--code-cache");
if (codeCache) {
  script.runInContext(realmContext())(createRequire, pathToFileURL(filename).href);
  const cachedData = script.createCachedData();
  script = new vm.Script(source, { filename, cachedData });
  if (script.cachedDataRejected) throw new Error("code cache rejected");
}
const factoryMs = [];
const windowMs = [];
const keep = [];
for (let i = 0; i < iters + 20; i++) {
  const context = realmContext();
  const global = context;
  Object.defineProperty(global, Symbol.for("native-dom.realm"), { value: true });
  if (shared) Object.defineProperty(global, key, { configurable: true, value: realmSharedData });
  const factory = script.runInContext(context);
  const t0 = performance.now();
  const out = factory(createRequire, url);
  const t1 = performance.now();
  delete global[key];
  const Window = out.find((v) => typeof v === "function" && v.name === "Window");
  const t2 = performance.now();
  const win = new Window({ url: "http://localhost/" });
  const t3 = performance.now();
  win.close?.();
  if (i >= 20) {
    factoryMs.push(t1 - t0);
    windowMs.push(t3 - t2);
  }
  keep.push(context);
  if (keep.length > 4) keep.shift();
  // --gc-every=<n>: a full GC every n realms, as realmPool's teardown collection.
  if (i % gcEvery === 0) globalThis.gc?.();
}
const med = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s[s.length >> 1];
};
const pct = (a, q) => [...a].sort((x, y) => x - y)[Math.floor(a.length * q)];
const res = {
  node: process.version,
  v8: process.versions.v8,
  iters,
  shared,
  ballastMb,
  gcEvery,
  codeCache,
  flags: process.execArgv.filter((f) => f !== "--expose-gc").join(" "),
  factoryMedianMs: +med(factoryMs).toFixed(3),
  factoryP10Ms: +pct(factoryMs, 0.1).toFixed(3),
  factoryP90Ms: +pct(factoryMs, 0.9).toFixed(3),
  windowMedianMs: +med(windowMs).toFixed(3)
};
console.log(JSON.stringify(res));
