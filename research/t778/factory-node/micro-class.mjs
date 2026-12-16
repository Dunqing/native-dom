// Class definition cost by feature: 400 class evaluations per run, each run in a new vm
// context. Usage: node micro-class.mjs [iterations]
import vm from "node:vm";
const iters = Number(process.argv[2] ?? 150);
const body = {
  methods: `m0() { return 0; } m1() { return 1; } m2() { return 2; } m3() { return 3; } m4() { return 4; } m5() { return 5; }`,
  accessors: `get a0() { return 0; } set a0(v) {} get a1() { return 1; } set a1(v) {} get a2() { return 2; } get a3() { return 3; }`,
  instanceFields: `f0 = 0; f1 = 1; f2 = null; m0() { return 0; }`,
  privateFields: `#f0 = 0; #f1 = 1; #f2 = null; m0() { return this.#f0; }`,
  privateMethods: `#m0() { return 0; } #m1() { return 1; } get #g() { return 2; } m0() { return this.#m0(); }`,
  staticField: `static s = 1; m0() { return 0; }`,
  staticBlock: `static { this.s = 1; } m0() { return 0; }`,
  empty: ``
};
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
for (const [name, members] of Object.entries(body)) {
  const source = `for (let i = 0; i < 400; i++) { const C = class { ${members} }; }`;
  const script = new vm.Script(source, { filename: name + ".js" });
  const times = [];
  for (let i = 0; i < iters + 20; i++) {
    const context = vm.createContext({});
    const t0 = performance.now();
    script.runInContext(context);
    if (i >= 20) times.push(performance.now() - t0);
  }
  console.log(JSON.stringify({ node: process.version, case: name, medianMs: +med(times).toFixed(3) }));
}
