// Heap allocated by 1600 class evaluations in one vm context (no GC in between).
import vm from "node:vm";
const v8 = await import("node:v8");
const script = new vm.Script(`for (let i = 0; i < 1600; i++) { const C = class { m() {} get a() { return 1; } }; }`);
const ctxs = [];
for (let i = 0; i < 30; i++) script.runInContext(vm.createContext({}));
let total = 0;
for (let i = 0; i < 20; i++) {
  const c = vm.createContext({});
  globalThis.gc();
  const before = v8.getHeapStatistics().total_allocated_bytes ?? 0;
  const u0 = process.memoryUsage().heapUsed;
  script.runInContext(c);
  const u1 = process.memoryUsage().heapUsed;
  total += u1 - u0;
}
console.log(process.version, "heapUsed delta per 1600 classes (KB):", Math.round(total / 20 / 1024));
