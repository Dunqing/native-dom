import { readFileSync } from "node:fs";
import vm from "node:vm";
const { environment } = await import("/home/user/native-dom/packages/vitest/dist/index.js");
const src = readFileSync("/home/user/native-dom/packages/runtime/src/interface-tags.ts", "utf8");
const names = [...src.match(/taggedInterfaceNames[^=]*= \[([\s\S]*?)\];/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
// Run the scan's parts as realm code (cold closures in the realm, as the runtime's).
const script = new vm.Script(`(function (names) {
  const w = globalThis; const t = [];
  let t0 = performance.now(); const vals = names.map((n) => w[n]); t.push(performance.now() - t0);
  t0 = performance.now();
  const ok = vals.map((v, i) => typeof v === "function" && typeof v.prototype === "object" && v.prototype.constructor === v && (v.name === names[i] || v.name === "Window" + names[i]));
  t.push(performance.now() - t0);
  t0 = performance.now();
  for (let i = 0; i < vals.length; i++) Object.defineProperty(vals[i].prototype, Symbol.toStringTag, { configurable: true, value: names[i] });
  t.push(performance.now() - t0);
  return t;
})`);
const acc = [[], [], []];
for (let i = 0; i < 120; i++) {
  const v = await environment.setupVM({ "@native-dom/vitest/realmPool": true });
  const r = script.runInContext(v.getVmContext())(names);
  if (i >= 20) r.forEach((x, j) => acc[j].push(x));
  await v.teardown();
}
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1].toFixed(3);
console.log(process.version, "read", med(acc[0]), "check", med(acc[1]), "define", med(acc[2]));
