// Per-realm setup as realmPool() runs it: environment.setupVM(), then the VM's teardown, in
// a loop in one process (a worker's 2nd and later files). Prints the median setupVM time.
// Usage: node --expose-gc realm-bench.mjs <checkout root> <iterations>
// The first 20 realms are warmup and left out.
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const [root, itersArg] = process.argv.slice(2);
const iters = Number(itersArg ?? 200);
const { environment } = await import(pathToFileURL(join(root, "packages/vitest/dist/index.js")).href);
const options = { "@native-dom/vitest/realmPool": true };
const times = [];
for (let i = 0; i < iters + 20; i++) {
  const t0 = performance.now();
  const vm = await environment.setupVM(options);
  const t1 = performance.now();
  await vm.teardown();
  if (i >= 20) times.push(t1 - t0);
  if (i % 25 === 0) globalThis.gc?.();
}
const sorted = [...times].sort((a, b) => a - b);
const q = (p) => +sorted[Math.floor(sorted.length * p)].toFixed(3);
console.log(JSON.stringify({ node: process.version, root, iters, setupVMMedianMs: q(0.5), p25: q(0.25), p75: q(0.75) }));
