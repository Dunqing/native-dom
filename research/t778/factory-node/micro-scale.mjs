// Whether a case's Node 24/26 excess is per context (fixed) or per class (scales with count).
// Usage: node micro-scale.mjs [iterations]
import vm from "node:vm";
const iters = Number(process.argv[2] ?? 150);
const sameContext = process.argv.includes("--same-context");
const only = process.argv.find((a) => a.startsWith("--n="))?.slice(4);
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const kinds = {
  emptyClass: (n) => `for (let i = 0; i < ${n}; i++) { const C = class {}; }`,
  methodsClass: (n) => `for (let i = 0; i < ${n}; i++) { const C = class { m0() {} m1() {} m2() {} get a() { return 1; } set a(v) {} }; }`,
  closures: (n) => `const o = []; for (let i = 0; i < ${n}; i++) { o.push(function f() { return i; }); }`,
  objectLiterals: (n) => `const o = []; for (let i = 0; i < ${n}; i++) { o.push({ configurable: true, enumerable: true, get() { return i; } }); }`,
  nothing: () => `0`
};
for (const [kind, make] of Object.entries(kinds)) {
  for (const n of only ? [Number(only)] : [100, 400, 1600]) {
    const shared = vm.createContext({});
    const script = new vm.Script(make(n), { filename: kind + n + ".js" });
    const times = [];
    for (let i = 0; i < iters + 20; i++) {
      const context = sameContext ? shared : vm.createContext({});
      const t0 = performance.now();
      script.runInContext(context);
      if (i >= 20) times.push(performance.now() - t0);
    }
    console.log(JSON.stringify({ node: process.version, case: `${kind} x${n}`, flags: process.execArgv.join(" ") + (sameContext ? " same-context" : ""), medianMs: +med(times).toFixed(4) }));
    if (kind === "nothing") break;
  }
}
